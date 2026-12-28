import type Application from "../application/application.ts";
import { pauseTrack, resumeTrack } from "./../audio/audio.ts";
import type Camera2d from "../camera/camera2d.ts";
import type CameraEffect from "../camera/effects/camera_effect.ts";
import FadeEffect from "../camera/effects/fade_effect.ts";
import MaskEffect, {
	isRenderable,
	type MaskCenter,
	type MaskShape,
} from "../camera/effects/mask_effect.ts";
import PixelateTransitionEffect from "../camera/effects/pixelate_transition_effect.ts";
import { warnOnce } from "../lang/console.ts";
import DefaultLoadingScreen from "./../loader/loadingscreen.js";
import type Renderable from "./../renderable/renderable.js";
import Stage from "./../state/stage.ts";
import {
	BLUR,
	BOOT,
	emit,
	GAME_INIT,
	on,
	once,
	STATE_CHANGE,
	STATE_PAUSE,
	STATE_RESTART,
	STATE_RESUME,
	STATE_STOP,
	TICK,
	VIDEO_INIT,
} from "../system/event.ts";
import { defer } from "../utils/function.ts";
import type Renderer from "../video/renderer.js";

interface StageEntry {
	stage: Stage;
	transition: boolean;
}

// current state
let _state: number = -1;

// requestAnimeFrame Id
let _animFrameId: number = -1;

// whether the game state is "paused"
let _isPaused: boolean = false;

// whether a frame of `state.step()` is being run: the game is paused, and
// runs that frame as it would running
let _stepping: boolean = false;

// the stepped frames run so far, counted from 1: the current one while one runs
let _steppedFrame: number = 0;

// list of stages
const _stages: Record<number, StageEntry> = {};

// transition type and parameters
let _transitionType: "fade" | "mask" | "pixelate" = "fade";

const _transitionConfig: {
	color: string;
	duration: number;
	shape?: MaskShape | undefined;
	// where a mask transition closes and opens, and whether it is inverted
	center?: MaskCenter | undefined;
	invert?: boolean | undefined;
	// a sprite shape the change took with its level was used, and let go:
	// later changes are an iris until it is set again
	released?: boolean | undefined;
	// the largest blocks of a pixelate transition, in screen pixels
	size?: number | undefined;
} = {
	color: "",
	duration: 0,
};

/**
 * Whether a state change takes this away: a renderable in the world, unless
 * the child of the world it is, or is under, is persistent. The world is
 * reset with its stage, and spares its persistent children with all they
 * hold; a renderable in no world (one the game made and keeps for itself) is
 * not its to destroy.
 * @param value - the shape or the center of a mask transition
 * @returns true for a renderable the next state change takes away
 */
function goesWithTheStage(value: unknown): boolean {
	if (!isRenderable(value)) {
		return false;
	}
	let node: Renderable = value;
	let kept = false;
	// `ancestor` is undefined on a renderable that is in no container
	let parent = node.ancestor as Renderable | undefined;
	while (parent !== undefined) {
		// persistent is a word to the container a renderable is a child of:
		// only the world's own children are asked
		kept = node.isPersistent;
		node = parent;
		parent = node.ancestor;
	}
	return node === _app.world && !kept;
}

// callback when state switch is done
/**
 * @ignore
 * @internal
 */
let _onSwitchComplete: (() => void) | null = null;

/**
 * A change a transition's cover is up for: the state it switches to, the
 * camera the cover is on, and the switch itself, which does nothing once the
 * change has been made or dropped.
 * @ignore
 * @internal
 */
type PendingChange = {
	stateId: number;
	camera: Camera2d;
	cover: CameraEffect;
	finish: () => void;
};

/**
 * The change a transition is covering the screen for, from the `change()`
 * that put its cover up until its switch is made, or `null`.
 *
 * A further `change()` in that time takes this one to its own state rather
 * than putting up a cover of its own: two covers shared the single
 * `_onSwitchComplete`, and the one whose way down was overwritten stayed on
 * the camera for good (#1787).
 * @ignore
 * @internal
 */
let _pendingChange: PendingChange | null = null;

/**
 * The switch a `change()` deferred to the next turn of the event loop, until
 * it is made, or `null`.
 *
 * A later change cancels it, so the last change asked for wins: a change
 * made at once (`forceChange`) used to be undone by the one asked for before
 * it, made after it. The loader's switch to the loading screen, deferred
 * while assets already loaded completed at once, landed after the game had
 * started, and reset its world.
 * @ignore
 * @internal
 */
let _deferredSwitch: ReturnType<typeof setTimeout> | null = null;

/**
 * Make a switch on the next turn of the event loop, in place of any other
 * still waiting there.
 * @param stateId - the state to switch to
 * @ignore
 * @internal
 */
function _deferSwitch(stateId: number): void {
	_cancelDeferredSwitch();
	_deferredSwitch = setTimeout(() => {
		_deferredSwitch = null;
		_switchState(stateId);
	}, 0);
}

/**
 * Cancel the switch a `change()` deferred, if one is still waiting.
 * @ignore
 * @internal
 */
function _cancelDeferredSwitch(): void {
	if (_deferredSwitch !== null) {
		clearTimeout(_deferredSwitch);
		_deferredSwitch = null;
	}
}

/**
 * The longest a state's first frame waits for its stage's warm-ups, in ms.
 *
 * The wait is normally the time the pipelines take to compile, and that
 * time is spent either way: drawing sooner only moves it into the frame,
 * where whatever is still compiling is compiled a second time. The cap is
 * for a compile that never reports back, so a state cannot be held forever.
 * Past it the stage draws, and the frame builds what is still missing, as
 * it did before there was a wait.
 * @ignore
 * @internal
 */
const MAX_WARM_HOLD = 1500;

/**
 * The end of a state switch held back until its stage's warm-ups are built
 * (see `_switchState`), or `null` when none is waiting.
 * @ignore
 * @internal
 */
let _heldSwitch: (() => void) | null = null;

// just to keep track of possible extra arguments
let _extraArgs: unknown[] | null = null;

// store the elapsed time during pause/stop period
let _pauseTime: number = 0;

// freeze() bookkeeping
let _freezeTimer: ReturnType<typeof setTimeout> | null = null;
let _freezeEndsAt: number = 0;
let _freezeMusic: boolean = false;
// whether freeze() itself performed the pause (vs. the game was already paused)
let _freezeStartedPause: boolean = false;
let _freezeResolvers: Array<() => void> = [];

/**
 * @ignore
 * @internal
 */
function _startRunLoop(): void {
	// ensure nothing is running first and in valid state
	if (_animFrameId === -1 && _state !== -1) {
		// start the main loop
		_animFrameId = globalThis.requestAnimationFrame(_renderFrame);
	}
}

/**
 * Resume the game loop after a pause.
 * @ignore
 * @internal
 */
function _resumeRunLoop(): void {
	// ensure game is actually paused and in valid state
	if (_isPaused && _state !== -1) {
		_isPaused = false;
	}
}

/**
 * Pause the loop for most stage objects.
 * @ignore
 * @internal
 */
function _pauseRunLoop(): void {
	// Set the paused boolean to stop updates on (most) entities
	/**
	 * @ignore
	 * @internal
	 */
	_isPaused = true;
}

/**
 * Whether the paused game can be stepped now: the loop is started (it is
 * stopped while a level loads, and while a stage switch waits for its
 * warm-ups), and the loading screen is not up.
 * @returns true if a stepped frame can run
 * @ignore
 * @internal
 */
export function stepAllowed(): boolean {
	return _isPaused && _animFrameId !== -1 && _state !== state.LOADING;
}

/**
 * Mark the frames of a step as running, or the step as over: while they
 * run, `state.isPaused()` is false, so everything that stops for a pause
 * (the world's objects, pauseable timers, physics, a game's own checks)
 * runs them as it runs a frame of the running game.
 * @param value - true while the frames run
 * @ignore
 * @internal
 */
export function setStepping(value: boolean): void {
	_stepping = value;
}

/**
 * @returns true while the frames of a step run
 * @ignore
 * @internal
 */
export function isStepping(): boolean {
	return _stepping;
}

/**
 * Count a new stepped frame, at its start
 * @ignore
 * @internal
 */
export function nextSteppedFrame(): void {
	_steppedFrame++;
}

/**
 * @returns the stepped frame being run, a number unique to it; 0 outside
 * a step
 * @ignore
 * @internal
 */
export function steppedFrame(): number {
	return _stepping ? _steppedFrame : 0;
}

/**
 * Drain and resolve any pending freeze() promises.
 * @ignore
 * @internal
 */
function _resolveFreezeWaiters(): void {
	const resolvers = _freezeResolvers;
	/**
	 * @ignore
	 * @internal
	 */
	_freezeResolvers = [];
	for (const resolve of resolvers) {
		resolve();
	}
}

/**
 * End an active freeze on timer expiry: optionally resume the run loop
 * (only if freeze itself performed the pause), then resolve waiters.
 * @ignore
 * @internal
 */
function _endFreeze(): void {
	/**
	 * @ignore
	 * @internal
	 */
	_freezeTimer = null;
	/**
	 * @ignore
	 * @internal
	 */
	_freezeEndsAt = 0;
	const wasOwnedPause = _freezeStartedPause;
	/**
	 * @ignore
	 * @internal
	 */
	_freezeStartedPause = false;
	if (wasOwnedPause) {
		state.resume(_freezeMusic);
	}
	_resolveFreezeWaiters();
}

/**
 * End an active freeze before its time, as its timer would have: the game runs
 * again if the freeze is what paused it. Whoever ends it pauses or stops the
 * game next if it is to stay still, and is then the one who starts it again.
 * @ignore
 * @internal
 */
function _cutFreeze(): void {
	if (_freezeTimer !== null) {
		clearTimeout(_freezeTimer);
		_endFreeze();
	}
}

/**
 * Drop an active freeze: `state.resume()` is ending the pause itself. Clears
 * the timer and resolves pending waiters.
 * @ignore
 * @internal
 */
function _cancelFreeze(): void {
	if (_freezeTimer !== null) {
		clearTimeout(_freezeTimer);
		_freezeTimer = null;
		_freezeEndsAt = 0;
		_freezeStartedPause = false;
		_resolveFreezeWaiters();
	}
}

/**
 * this is only called when using requestAnimFrame stuff
 * @param time - current timestamp in milliseconds
 * @ignore
 * @internal
 */
function _renderFrame(time: number): void {
	emit(TICK, time);
	// schedule the next frame update
	if (_animFrameId !== -1) {
		_animFrameId = globalThis.requestAnimationFrame(_renderFrame);
	}
}

/**
 * stop the SO main loop
 * @ignore
 * @internal
 */
function _stopRunLoop(): void {
	// first, as ending a held switch runs game code that may start the loop
	_endHeldSwitches();
	// cancel any previous animationRequestFrame
	globalThis.cancelAnimationFrame(_animFrameId);
	/**
	 * @ignore
	 * @internal
	 */
	_animFrameId = -1;
}

/**
 * End every switch still waiting to draw, without starting the loop: whoever
 * ended it decides when the loop runs again. Ended rather than dropped, so
 * its `STATE_CHANGE` is still sent and its transition still takes away the
 * cover it put up.
 *
 * Until none is left, because ending one can start another: a
 * `STATE_CHANGE` listener is free to call `state.change`, and that switch
 * may be held in turn.
 * @ignore
 * @internal
 */
function _endHeldSwitches(): void {
	while (_heldSwitch !== null) {
		const finish = _heldSwitch;
		_heldSwitch = null;
		finish();
	}
}

/**
 * start the SO main loop
 * @ignore
 * @internal
 */
function _switchState(stateId: number): void {
	// clear previous interval if any
	_stopRunLoop();

	// call the stage destroy method
	// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
	if (_stages[_state]) {
		_stages[_state].stage.destroy(_app);
	}

	// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
	if (_stages[stateId]) {
		// set the global variable
		_state = stateId;

		// Taken before the reset, so it stays this switch's own: a stage may
		// change state again from its `onResetEvent`, and a change asked for
		// while this one is held sets its own.
		const onSwitchComplete = _onSwitchComplete;
		_onSwitchComplete = null;
		const finish = () => {
			try {
				// publish the state change
				emit(STATE_CHANGE);
			} finally {
				// the transition's cover comes down even if a listener throws
				onSwitchComplete?.();
			}
		};

		// call the reset function with the app reference and any extra args
		if (_extraArgs) {
			_stages[_state].stage.reset(_app, ..._extraArgs);
		} else {
			_stages[_state].stage.reset(_app);
		}

		// The first frame waits for what the stage just built to be compiled.
		// It used to draw some milliseconds later regardless, and a pipeline
		// still compiling then was compiled again, on the spot, inside that
		// frame: the warm-ups only helped when they were fast enough not to
		// be needed. Everything after the start waits with it, so the timer
		// and a transition's reveal begin on the frame that is drawn, rather
		// than having run their course behind a screen that was not.
		// Optional all the way: there is no application yet when the display
		// is brought up without one (a stub renderer in a test), and a custom
		// renderer need not extend `Renderer` (see `Application#init`).
		const renderer = (_app as Application | undefined)?.renderer as
			| Partial<Renderer>
			| undefined;
		const warmed = renderer?._whenWarmed?.();
		// a switch the stage made from its own reset may be waiting to draw
		// a stage that is no longer current: it ends here, before this one
		// takes its place
		_endHeldSwitches();
		if (warmed === undefined) {
			// nothing being built: start now, as a stage always has
			_startRunLoop();
			finish();
			return;
		}
		_heldSwitch = finish;
		let cap: ReturnType<typeof setTimeout> | undefined;
		const start = () => {
			clearTimeout(cap);
			// stopped, or replaced by another switch, while it waited
			if (_heldSwitch !== finish) {
				return;
			}
			_heldSwitch = null;
			_startRunLoop();
			finish();
		};
		// a warm-up that fails is one the draw builds on first use, as it
		// did before there was a wait: the state starts either way
		void Promise.race([
			warmed,
			new Promise<void>((resolve) => {
				cap = setTimeout(resolve, MAX_WARM_HOLD);
			}),
		]).then(start, start);
	}
}

// the active application instance
let _app: Application;

// initialize me.state on system boot
once(BOOT, () => {
	// set the built-in loading stage
	state.set(state.LOADING, new DefaultLoadingScreen());
	// set and enable the default stage
	state.set(state.DEFAULT, new Stage());
	// store the application reference when initialized
	on(GAME_INIT, (app: Application) => {
		_app = app;
		// A transition the last application was destroyed under never
		// completes, and is not this one's to finish. Its cover is taken
		// off all the same: every stage without a camera class of its own
		// shares one camera, this application's included.
		if (_pendingChange !== null) {
			_pendingChange.camera.removeCameraEffect(_pendingChange.cover);
			_pendingChange = null;
		}
		_onSwitchComplete = null;
	});
	// enable by default as soon as the display is initialized
	once(VIDEO_INIT, () => {
		state.change(state.DEFAULT, true);
	});
	// end any in-flight freeze when the window loses focus — the visual
	// hit-stop is short enough that by the time the user comes back the
	// "moment" is over. The pause goes with it: Application._onBlur, which
	// listens after this, pauses a running game for the time away, and only
	// resumes on focus what it paused itself.
	on(BLUR, () => {
		_cutFreeze();
	});
});

/**
 * a State Manager (state machine)
 */
const state = {
	/**
	 * default state ID for Loading Stage
	 */
	LOADING: 0 as const,

	/**
	 * default state ID for Menu Stage
	 */
	MENU: 1 as const,

	/**
	 * default state ID for "Ready" Stage
	 */
	READY: 2 as const,

	/**
	 * default state ID for Play Stage
	 */
	PLAY: 3 as const,

	/**
	 * default state ID for Game Over Stage
	 */
	GAMEOVER: 4 as const,

	/**
	 * default state ID for Game End Stage
	 */
	GAME_END: 5 as const,

	/**
	 * default state ID for High Score Stage
	 */
	SCORE: 6 as const,

	/**
	 * default state ID for Credits Stage
	 */
	CREDITS: 7 as const,

	/**
	 * default state ID for Settings Stage
	 */
	SETTINGS: 8 as const,

	/**
	 * default state ID for the default Stage
	 * (the default stage is the one running as soon as melonJS is started)
	 */
	DEFAULT: 9 as const,

	/**
	 * default state ID for user defined constants<br>
	 * @example
	 * const STATE_INFO = state.USER + 0;
	 * const STATE_WARN = state.USER + 1;
	 * const STATE_ERROR = state.USER + 2;
	 * const STATE_CUTSCENE = state.USER + 3;
	 */
	USER: 100 as const,

	/**
	 * Stop the current stage.
	 * @param [shouldPauseTrack=false] - pause current track on screen stop.
	 */
	stop(shouldPauseTrack: boolean = false): void {
		// only stop when we are not loading stuff
		if (_state !== this.LOADING && this.isRunning()) {
			// end any in-flight freeze, its pause included: `restart()` does
			// not end one
			_cutFreeze();
			// stop the main loop
			_stopRunLoop();

			// current music stop
			if (shouldPauseTrack) {
				pauseTrack();
			}

			// store time when stopped
			_pauseTime = globalThis.performance.now();

			// publish the stop notification
			emit(STATE_STOP);
		}
	},

	/**
	 * pause the current stage. The sounds play on, but for the music track when
	 * asked: {@link audio.pauseAll} pauses them all.
	 * @param [music=false] - pause current music track on screen pause
	 */
	pause(music: boolean = false): void {
		// only pause when we are not loading stuff; the pause itself, which a
		// stepped frame does not end (`isPaused()` is false while it runs)
		if (_state !== this.LOADING && !_isPaused) {
			// stop the main loop
			_pauseRunLoop();
			// current music stop
			if (music) {
				pauseTrack();
			}

			// store time when paused
			_pauseTime = globalThis.performance.now();

			// publish the pause event
			emit(STATE_PAUSE);
		} else if (_freezeStartedPause) {
			// only a freeze holds the game: from here on this pause does, and
			// the end of the freeze leaves it, with the music as asked here
			_freezeStartedPause = false;
			if (music && !_freezeMusic) {
				pauseTrack();
			} else if (!music && _freezeMusic) {
				resumeTrack();
			}
		}
	},

	/**
	 * Restart the current stage from a full stop.
	 * @param [music=false] - resume current music track on screen resume
	 */
	restart(music: boolean = false): void {
		if (!this.isRunning()) {
			// restart the main loop
			_startRunLoop();
			// current music stop
			if (music) {
				resumeTrack();
			}

			// calculate the elpased time
			_pauseTime = globalThis.performance.now() - _pauseTime;

			// publish the restart notification
			emit(STATE_RESTART, _pauseTime);
		}
	},

	/**
	 * resume the current stage
	 * @param [music=false] - resume current music track on screen resume
	 */
	resume(music: boolean = false): void {
		if (_isPaused) {
			// caller is taking over — drop any in-flight freeze
			_cancelFreeze();
			// resume the main loop
			_resumeRunLoop();
			// current music stop
			if (music) {
				resumeTrack();
			}

			// calculate the elpased time
			_pauseTime = globalThis.performance.now() - _pauseTime;

			// publish the resume event
			emit(STATE_RESUME, _pauseTime);
		}
	},

	/**
	 * Freeze the current stage for a fixed duration, then automatically resume.
	 * Useful for hit-stop / hit-pause effects on impact.
	 *
	 * Behaviour notes:
	 * - If `freeze()` is called again while a freeze is already active, the
	 *   freeze is *extended* to whichever end-time is later (calls do not
	 *   stack). The `music` flag from the initial call is preserved.
	 * - If the game was already paused when `freeze()` was called, the freeze
	 *   timer will *not* unpause it on expiry — the game stays paused. The
	 *   same goes for a game paused with `state.pause()` during the freeze.
	 * - Calling `state.resume()` or `state.stop()` while a freeze is active
	 *   cancels the timer and resolves the returned promise immediately.
	 * - The freeze also ends when the window loses focus (BLUR) since
	 *   the hit-stop's "moment" is short enough that the user has missed it
	 *   by the time they return. The regular `pauseOnBlur` and
	 *   `resumeOnFocus` behaviour then pauses the game while away and
	 *   resumes it on return.
	 * - Negative, `NaN`, and `Infinity` durations silently no-op.
	 * @param duration - duration of the freeze in milliseconds
	 * @param [music=false] - also pause the current music track during the freeze
	 * @returns a Promise that resolves once the freeze ends (or is cancelled)
	 * @example
	 * // simple hit-stop on impact
	 * state.freeze(80);
	 *
	 * // chain VFX after the freeze
	 * await state.freeze(120);
	 * spawnImpactParticles();
	 */
	freeze(duration: number, music: boolean = false): Promise<void> {
		// guard against NaN, Infinity, and negative durations — silently no-op
		// (mirrors how state.pause/resume quietly ignore invalid states)
		if (!Number.isFinite(duration) || duration < 0) {
			return Promise.resolve();
		}
		const now = globalThis.performance.now();
		const newEndsAt = now + duration;

		if (_freezeTimer !== null) {
			// already frozen: only extend if the new end-time is later
			if (newEndsAt > _freezeEndsAt) {
				clearTimeout(_freezeTimer);
				_freezeEndsAt = newEndsAt;
				_freezeTimer = setTimeout(_endFreeze, newEndsAt - now);
			}
		} else {
			// start a new freeze
			_freezeMusic = music;
			_freezeEndsAt = newEndsAt;
			// only own the pause if the game wasn't already paused — that way
			// _endFreeze() won't unpause a manually-paused game on timer expiry
			_freezeStartedPause = !_isPaused;
			if (_freezeStartedPause) {
				this.pause(music);
			}
			_freezeTimer = setTimeout(_endFreeze, duration);
		}

		return new Promise<void>((resolve) => {
			_freezeResolvers.push(resolve);
		});
	},

	/**
	 * return the running state of the state manager
	 * @returns true if a "process is running"
	 */
	isRunning(): boolean {
		// a switch waiting for its stage's warm-ups is running, about to draw
		return _animFrameId !== -1 || _heldSwitch !== null;
	},

	/**
	 * Return the pause state of the state manager.
	 *
	 * False during a frame run by {@link state.step}: the game is paused,
	 * and runs that frame as it would running. True again once `step()`
	 * returns.
	 * @returns true if the game is paused
	 */
	isPaused(): boolean {
		return _isPaused && !_stepping;
	},

	/**
	 * Advance the paused game by whole frames, and leave it paused: a
	 * debugger's "step one frame", to catch what lasts a frame (a collision
	 * response, the first frame of an animation, a flicker), and to drive a
	 * game exactly the same way on every run, from a test or a script.
	 *
	 * Each frame is a frame of the running game, of the length given rather
	 * than the time it takes: `GAME_BEFORE_UPDATE`, `GAME_UPDATE`, the world
	 * and the stage updated with `dt`, `GAME_AFTER_UPDATE`, then a draw
	 * (`GAME_BEFORE_DRAW`, `GAME_AFTER_DRAW`), then {@link event.STATE_STEP}.
	 * Everything that stops for a pause runs it: the world's objects,
	 * pauseable timers, tweens, the built-in physics and the adapters.
	 * `state.isPaused()` reads false while it runs, and `STATE_PAUSE` /
	 * `STATE_RESUME` are not sent.
	 *
	 * It is synchronous: when it returns, the frames are updated and drawn,
	 * and the next line reads the world as they left it. What sat paused
	 * before is not counted, and `state.resume()` afterwards goes on from
	 * there, with no catching up.
	 *
	 * It steps the application the state manager runs (the last one
	 * initialized); {@link Application#step} steps a given one.
	 * @param [frames=1] - the number of frames to run
	 * @param [dt] - the length of each frame, in milliseconds: one logic
	 * step by default, `1000 / world.fps` (1000 / 60 unless the game set
	 * `world.fps`)
	 * @returns true once the frames have run; false, and nothing run, when
	 * the game is not paused, when the loop is stopped (`state.stop()`, a
	 * level loading) or the loading screen is up, when called from inside a
	 * frame (an update, a draw, an event of the loop, another step), or when
	 * `frames` is less than 1 or `dt` is not a positive number
	 * @example
	 * state.pause();
	 * state.step();                // one frame of one logic step
	 * state.step(30);              // thirty frames
	 * state.step(1, 1000 / 30);    // one frame of a given length, in ms
	 * state.isPaused();            // true
	 */
	step(frames: number = 1, dt?: number): boolean {
		const app = _app as Application | undefined;
		return app !== undefined && app.step(frames, dt);
	},

	/**
	 * associate the specified state with a Stage
	 * @param stateId - State ID (see constants)
	 * @param stage - Instantiated Stage to associate with state ID
	 * @param [start = false] - if true the state will be changed immediately after adding it.
	 * @example
	 * class MenuScreen extends Stage {
	 *     onResetEvent(app) {
	 *         // Load background image
	 *         app.world.addChild(
	 *             new ImageLayer(0, 0, {
	 *                 image : "bg",
	 *                 z: 0 // z-index
	 *             })
	 *         );
	 *
	 *         // Play music
	 *         audio.playTrack("menu");
	 *     }
	 *
	 *     onDestroyEvent() {
	 *         // Stop music
	 *         audio.stopTrack();
	 *     }
	 * }
	 *
	 * state.set(state.MENU, new MenuScreen());
	 */
	set(stateId: number, stage: Stage, start: boolean = false): void {
		if (!(stage instanceof Stage)) {
			throw new Error(`${String(stage)} is not an instance of me.Stage`);
		}
		_stages[stateId] = {
			stage,
			transition: true,
		};

		if (start) {
			this.change(stateId);
		}
	},

	/**
	 * returns the stage associated with the specified state
	 * (or the current one if none is specified)
	 * @param [stateId] - State ID (see constants)
	 * @returns the Stage instance associated with the given state ID, or undefined
	 */
	get(stateId: number = _state): Stage | undefined {
		if (typeof _stages[stateId] !== "undefined") {
			return _stages[stateId].stage;
		} else {
			return undefined;
		}
	},

	/**
	 * return a reference to the current stage<br>
	 * useful to call a object specific method
	 * @returns the current Stage instance, or undefined if no stage is active
	 */
	current(): Stage | undefined {
		return this.get();
	},

	/**
	 * specify a global transition effect
	 * @param effect - "fade" for a color fade, "mask" for a shape-based mask
	 * transition, "pixelate" for the screen breaking up into ever larger
	 * blocks, changing behind the largest, and coming back sharp (see
	 * {@link PixelateTransitionEffect}). A pixelate transition is a shader
	 * effect: on the Canvas renderer it does nothing, and the state changes
	 * directly.
	 * @param color - a CSS color value (not used by "pixelate")
	 * @param [duration=1000] - expressed in milliseconds, for each half: the
	 * cover, then the reveal
	 * @param [shape] - for "mask" (required) the mask shape: an `Ellipse` or
	 * `Polygon` (unit-sized, centred on the origin), an image or the name of a
	 * preloaded one (its silhouette), or a `Sprite` (the silhouette of the
	 * frame it shows when the transition starts); see {@link MaskEffect}. A
	 * sprite the game keeps for itself (in no level, or persistent) is kept
	 * with the transition, and shapes every change. One that is part of the
	 * level shapes the next change, which destroys it, and is then let go:
	 * later changes are an iris until it is set again. For "pixelate", the
	 * size of the largest blocks, in screen pixels (32 by default)
	 * @param [options] - for "mask" only
	 * @param [options.center] - where the shape closes and opens: a
	 * renderable, such as the player, at the place it is drawn when the
	 * transition starts, or a point on screen. The centre of the screen by
	 * default. The reveal opens from the same place. A renderable is kept or
	 * let go as a sprite `shape` is
	 * @param [options.invert=false] - make the shape the cover rather than
	 * the window: filled with the color, it grows out of `center` until it
	 * covers the screen, and shrinks away to reveal it
	 * @example
	 * // classic fade to black
	 * state.transition("fade", "#000", 500);
	 * @example
	 * // iris (circle) mask transition
	 * state.transition("mask", "#000", 500, new Ellipse(0, 0, 1, 1));
	 * @example
	 * // diamond mask transition
	 * state.transition("mask", "#000", 400, new Polygon(0, 0, [
	 *     { x: 0, y: -1 }, { x: 1, y: 0 },
	 *     { x: 0, y: 1 }, { x: -1, y: 0 },
	 * ]));
	 * @example
	 * // a star wipe, from a preloaded silhouette image
	 * state.transition("mask", "#000", 500, "star_mask");
	 * @example
	 * // the player's own silhouette, closing on the player: set right before
	 * // the change, as the player of one level is not the next one's
	 * state.transition("mask", "#000", 500, player, { center: player });
	 * state.change(state.GAME_END);
	 * @example
	 * // a sprite of the game's own, in no level: set once, for every change
	 * const logo = atlas.createSpriteFromName("logo");
	 * state.transition("mask", "#000", 500, logo);
	 * @example
	 * // a black circle growing out of the player until it covers the screen
	 * state.transition("mask", "#000", 400, new Ellipse(0, 0, 1, 1), {
	 *     center: player,
	 *     invert: true,
	 * });
	 * @example
	 * // the screen breaks up into 32 pixel blocks, and comes back
	 * state.transition("pixelate", "#000", 300);
	 * // into 16 pixel blocks
	 * state.transition("pixelate", "#000", 300, 16);
	 */
	transition(
		effect: "fade" | "mask" | "pixelate",
		color: string,
		duration: number = 1000,
		shape?: MaskShape | number,
		options?: { center?: MaskCenter | undefined; invert?: boolean | undefined },
	): void {
		_transitionType = effect;
		_transitionConfig.color = color;
		_transitionConfig.duration = duration;
		_transitionConfig.shape = typeof shape === "number" ? undefined : shape;
		_transitionConfig.size = typeof shape === "number" ? shape : undefined;
		_transitionConfig.center = options?.center;
		_transitionConfig.invert = options?.invert;
		_transitionConfig.released = false;
	},

	/**
	 * enable/disable the transition to a particular state (by default enabled for all)
	 * @param stateId - State ID (see constants)
	 * @param enable - true to enable transition, false to disable
	 */
	setTransition(stateId: number, enable: boolean): void {
		_stages[stateId].transition = enable;
	},

	/**
	 * change the game/app state
	 *
	 * With a transition (see {@link state.transition}), the state changes once
	 * the transition covers the screen. A change asked for until then is made
	 * by that same transition rather than a second one: it switches to the
	 * last state asked for, with the last arguments given. A change to a state
	 * whose transition is off (see {@link state.setTransition}) does not wait
	 * for it, and the cover comes down as the state changes.
	 *
	 * Without a transition, the state changes on the next turn of the event
	 * loop, or at once with `forceChange`. A change asked for in between
	 * cancels the one still waiting, so there too the last state asked for
	 * wins: a change made at once is not undone by one asked for before it.
	 * @param stateId - State ID (see constants)
	 * @param [forceChange=false] - if true the state will be changed immediately (without waiting for the next frame); ignored when a transition makes the change
	 * @param extraArgs - extra arguments to be passed to the reset functions
	 * @example
	 * // The onResetEvent method on the play screen will receive two args:
	 * // "level_1" and the number 3
	 * state.change(state.PLAY, false, "level_1", 3);
	 * @example
	 * // asked twice, by a key pressed twice on a menu: one transition, to PLAY
	 * state.transition("fade", "#000", 250);
	 * state.change(state.PLAY);
	 * state.change(state.PLAY);
	 */
	change(
		stateId: number,
		forceChange: boolean = false,
		...extraArgs: unknown[]
	): void {
		// Protect against undefined Stage
		if (typeof _stages[stateId] === "undefined") {
			throw new Error(`Undefined Stage for state '${stateId}'`);
		}

		// do nothing if already the current state
		if (!this.isCurrent(stateId)) {
			// a switch an earlier change deferred is not made: this one wins
			_cancelDeferredSwitch();
			// store extra arguments if any
			_extraArgs = extraArgs.length > 0 ? extraArgs : null;
			const transitions =
				Boolean(_transitionConfig.duration) && _stages[stateId].transition;
			// A transition already covering the screen makes this change, to
			// this state and with these arguments, rather than a second cover
			// going up: the last change asked for wins, as it does without a
			// transition.
			if (_pendingChange !== null) {
				const pending = _pendingChange;
				if (pending.camera.cameraEffects.includes(pending.cover)) {
					pending.stateId = stateId;
					// a change with no transition of its own does not wait
					// for the cover: made now, or on the next frame, as
					// before, and the cover comes down as it is made
					if (!transitions) {
						if (forceChange) {
							pending.finish();
						} else {
							defer(pending.finish, null);
						}
					}
					return;
				}
				// its cover was taken off before it completed, so it will never
				// switch: dropped, and its way down with it
				_pendingChange = null;
				_onSwitchComplete = null;
			}
			// apply transition effect if configured
			if (transitions) {
				// set once the cover is up
				let pending: PendingChange | null = null;
				const onComplete = () => {
					// no cover was put up (see below): a switch of its own
					if (pending === null) {
						_deferSwitch(stateId);
					} else {
						defer(pending.finish, null);
					}
				};
				const covering = (cover: CameraEffect) => {
					const change: PendingChange = {
						stateId,
						camera: _app.viewport,
						cover,
						finish: () => {
							// made already, or dropped (its cover taken off,
							// its application destroyed): nothing to do
							if (_pendingChange !== change) {
								return;
							}
							_pendingChange = null;
							// to whichever state was asked for last
							_switchState(change.stateId);
						},
					};
					pending = change;
					_pendingChange = change;
				};

				switch (_transitionType) {
					case "fade": {
						const color = _transitionConfig.color;
						const duration = _transitionConfig.duration;
						const fadeEffect = new FadeEffect(_app.viewport, {
							color,
							duration,
							direction: "in",
							onComplete,
						});
						// Persistent, so the camera keeps it after it has
						// completed and through the stage reset: it is what
						// holds the screen covered across the deferred switch.
						// Taken away here, by its owner, which is what a
						// persistent effect means.
						fadeEffect.isPersistent = true;
						const hidCamera = _app.viewport;
						_onSwitchComplete = () => {
							// the camera it was ADDED to, which a stage is
							// free to have replaced by now
							hidCamera.removeCameraEffect(fadeEffect);
							// create reveal with the post-switch viewport
							_app.viewport.addCameraEffect(
								new FadeEffect(_app.viewport, {
									color,
									duration,
									direction: "out",
								}),
							);
						};
						_app.viewport.addCameraEffect(fadeEffect);
						covering(fadeEffect);
						break;
					}
					case "mask": {
						if (!_transitionConfig.shape && !_transitionConfig.released) {
							warnOnce(
								"melonJS: mask transition requires a shape, falling back to direct switch",
							);
							onComplete();
							break;
						}
						if (!_transitionConfig.shape) {
							// said here and not where the sprite is let go: a
							// game that sets it again before each change is
							// doing the right thing, and never gets this far
							warnOnce(
								"melonJS: the sprite shaping the mask transition went with its level, an iris is used instead: set state.transition() again, with a sprite of the new level, before each state.change()",
							);
						}
						const maskEffect = new MaskEffect(_app.viewport, {
							shape: _transitionConfig.shape,
							color: _transitionConfig.color,
							duration: _transitionConfig.duration,
							direction: "hide",
							center: _transitionConfig.center,
							invert: _transitionConfig.invert,
							onComplete,
						});
						// The transition is set once and kept, and so is a sprite
						// the game keeps for itself. One this change destroys,
						// one level's player, is read now and let go, rather
						// than held (and read again, destroyed or recycled into
						// something else) by every later change
						if (goesWithTheStage(_transitionConfig.shape)) {
							_transitionConfig.shape = undefined;
							_transitionConfig.released = true;
						}
						if (goesWithTheStage(_transitionConfig.center)) {
							_transitionConfig.center = undefined;
						}
						// see the note in the fade case: persistent is what
						// keeps the closed iris on screen until the switch
						// lands, and the owner is what takes it away again
						maskEffect.isPersistent = true;
						const hidCamera = _app.viewport;
						_onSwitchComplete = () => {
							// The reveal opens from where the hide closed, with
							// the shape it closed with: both were settled when
							// the hide started, from a sprite and a renderable
							// the switch may well have destroyed since. Made
							// before the hide is taken away, which frees them.
							const reveal = new MaskEffect(
								_app.viewport,
								maskEffect.reverseOptions(),
							);
							hidCamera.removeCameraEffect(maskEffect);
							// create reveal with the post-switch viewport
							_app.viewport.addCameraEffect(reveal);
						};
						_app.viewport.addCameraEffect(maskEffect);
						covering(maskEffect);
						break;
					}
					case "pixelate": {
						// a shader: on a renderer without them (Canvas) it does
						// nothing, and the state changes directly
						if (_app.renderer.shaderLanguage === null) {
							onComplete();
							break;
						}
						const renderer = _app.renderer;
						const size = _transitionConfig.size;
						const duration = _transitionConfig.duration;
						const coverEffect = new PixelateTransitionEffect(_app.viewport, {
							renderer,
							size,
							duration,
							direction: "hide",
							onComplete,
						});
						// see the note in the fade case: persistent is what
						// keeps the largest blocks on screen until the switch
						// lands, and the owner is what takes them away again
						coverEffect.isPersistent = true;
						const hidCamera = _app.viewport;
						_onSwitchComplete = () => {
							hidCamera.removeCameraEffect(coverEffect);
							// create reveal with the post-switch viewport
							_app.viewport.addCameraEffect(
								new PixelateTransitionEffect(_app.viewport, {
									renderer,
									size,
									duration,
									direction: "reveal",
								}),
							);
						};
						_app.viewport.addCameraEffect(coverEffect);
						covering(coverEffect);
						break;
					}
					default:
						throw new Error(
							`Invalid transition type: ${_transitionType as string}`,
						);
				}
			}
			// no transition — switch directly
			else {
				// wait for the last frame to be
				// "finished" before switching
				if (forceChange) {
					_switchState(stateId);
				} else {
					_deferSwitch(stateId);
				}
			}
		}
	},

	/**
	 * Build the current stage again, for a "play again" button, a level
	 * restart or a retry: what {@link state.change} does when it switches
	 * to another state (the stage's `onDestroyEvent`, the world reset, then
	 * its `onResetEvent`), for the state already running, which
	 * `change()` leaves alone. It runs without the transition set with
	 * {@link state.transition}.
	 * @param [forceChange=false] - if true the stage is built again at once;
	 * otherwise on the next frame, as with `change()`
	 * @param extraArgs - the arguments passed to `onResetEvent`; left out,
	 * the ones the current state was last entered with
	 * @throws {Error} when no state has been entered yet
	 * @example
	 * // a button on the game-over card
	 * new UITextButton(x, y, { text: "Play again", onClick: () => state.reload() });
	 * @example
	 * // the same level again, or the next one
	 * state.reload(false, "level1");
	 */
	reload(forceChange: boolean = false, ...extraArgs: unknown[]): void {
		// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- no stage before the first change()
		if (_stages[_state] === undefined) {
			throw new Error("state.reload(): no state has been entered yet");
		}
		if (extraArgs.length > 0) {
			_extraArgs = extraArgs;
		}
		if (forceChange) {
			_switchState(_state);
		} else {
			defer(_switchState, this, _state);
		}
	},

	/**
	 * return true if the specified state is the current one
	 * @param stateId - State ID (see constants)
	 * @returns true if the specified state is the current one
	 */
	isCurrent(stateId: number): boolean {
		return _state === stateId;
	},
};
export default state;
