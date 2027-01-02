/**
 * File-based playback — load audio assets, then play / pause / fade /
 * seek / etc. Every function in this module operates on the shared
 * `audioState.tracks` map exposed from `backend.ts`, so the audio module's
 * other surfaces (track helpers, mix, unload) can see the same set of
 * loaded sounds.
 */

import { warnOnce } from "../lang/console.ts";
import { clamp } from "../math/math.ts";
import { isDataUrl } from "../utils/string.ts";
import { unload } from "./audio.ts";
import { Sound } from "./backend/core.ts";
import { failureOf } from "./backend/errors.ts";
import type { SpatialSound } from "./backend/spatial.ts";
import type { Voice } from "./backend/voice.ts";
import { pauseHeld, resumeHeld, stopHeld, vary } from "./procedural.ts";
import {
	applySpatialPlacement,
	releaseSpatialClip,
	releaseSpatialPlacement,
} from "./spatial.ts";
import {
	state as audioState,
	failedClips,
	getSoundOrThrow,
	hasClip,
	soundLoadError,
	stopAllPlayback,
	stopOnAudioError,
} from "./state.ts";
import type {
	LoadSettings,
	PannerAttributes,
	PlayOptions,
	SoundAsset,
} from "./types.ts";

/**
 * Load an audio file.
 *
 * `sound.src` is treated as a base path / prefix; the URL is built as
 * `${sound.src}${sound.name}.${ext}` for each extension configured by
 * {@link init}, until one loads. Data URLs (`data:audio/...`) are
 * used as-is and skip the prefix-and-extension dance.
 * @param sound - The {@link SoundAsset} descriptor — logical `name`,
 *   `src` base path / prefix (or data URL), and optional playback
 *   flags (`autoplay`, `loop`, `stream`, `html5`).
 * @param onloadcb - Called when the resource has finished loading.
 * @param onerrorcb - Called when loading fails.
 * @param settings - Optional {@link LoadSettings} — `nocache` (query
 *   string appended for cache busting) and `withCredentials` (forwarded
 *   to the underlying XHR for cross-origin authenticated requests).
 * @returns The number of assets loaded (always `1` on success).
 * @category Audio
 */
export function load(
	sound: SoundAsset,
	onloadcb?: () => void,
	onerrorcb?: () => void,
	settings: LoadSettings = {},
): number {
	// already loaded? Return 0 ("cached", like every other asset parser) —
	// re-preloading a manifest (e.g. re-entering a stage that preloads) used
	// to silently replace the Sound and leak the old instance's decoded
	// buffers / HTML5 nodes. Unload first to genuinely reload a clip.
	if (hasClip(sound.name)) {
		return 0;
	}
	// one that failed to load makes way for the new attempt
	unload(sound.name);
	const urls: string[] = [];
	if (audioState.audioExts.length === 0) {
		throw new Error(
			"target audio extension(s) should be set through me.audio.init() before calling the preloader.",
		);
	}
	if (isDataUrl(sound.src)) {
		urls.push(sound.src);
	} else {
		for (let i = 0; i < audioState.audioExts.length; i++) {
			urls.push(
				`${sound.src + sound.name}.${audioState.audioExts[i]}${settings.nocache ?? ""}`,
			);
		}
	}

	// the spatial plugin augments every instance via its onSoundCreate hook
	const clip = new Sound({
		src: urls,
		// the clip's own level, not the global volume: that one is the master
		// gain (and the HTML5 multiplier), which every sound already goes
		// through, so passing it here as well applied it twice
		volume: 1,
		autoplay: sound.autoplay === true,
		loop: sound.loop === true,
		// forwarded only when set, so the backend keeps its own defaults
		...(sound.sprite !== undefined ? { sprite: sound.sprite } : {}),
		...(sound.pool !== undefined ? { pool: sound.pool } : {}),
		...(sound.rate !== undefined ? { rate: sound.rate } : {}),
		...(sound.mute !== undefined ? { mute: sound.mute } : {}),
		...(sound.preload !== undefined ? { preload: sound.preload } : {}),
		...(sound.format !== undefined ? { format: sound.format } : {}),
		// `on` is a melonJS-side grouping; the backend takes flat `onplay` etc.
		...(sound.on?.play !== undefined ? { onplay: sound.on.play } : {}),
		...(sound.on?.pause !== undefined ? { onpause: sound.on.pause } : {}),
		...(sound.on?.stop !== undefined ? { onstop: sound.on.stop } : {}),
		...(sound.on?.end !== undefined ? { onend: sound.on.end } : {}),
		...(sound.on?.fade !== undefined ? { onfade: sound.on.fade } : {}),
		...(sound.on?.seek !== undefined ? { onseek: sound.on.seek } : {}),
		...(sound.on?.rate !== undefined ? { onrate: sound.on.rate } : {}),
		...(sound.on?.volume !== undefined ? { onvolume: sound.on.volume } : {}),
		...(sound.on?.mute !== undefined ? { onmute: sound.on.mute } : {}),
		...(sound.on?.unlock !== undefined ? { onunlock: sound.on.unlock } : {}),
		// a clip fetched on its first play (`preload: false`) is streamed, so
		// it starts as soon as enough has arrived rather than after the whole
		// file has downloaded and decoded
		html5:
			sound.stream === true || sound.html5 === true || sound.preload === false,
		// the nested form the backend actually reads — the flat
		// `xhrWithCredentials` this used to pass is a pre-20.3 spelling that
		// the in-tree backend never looked at, so credentials were dropped
		...(settings.withCredentials !== undefined
			? { xhr: { withCredentials: settings.withCredentials } }
			: {}),
		onloaderror(_id: number | null, message: string, error?: unknown) {
			const onfailed = () => {
				// this one, and not whichever has its name by now. Nor one that
				// had loaded and breaks later: the game is using it
				if (clip.state() !== "loaded") {
					failedClips.add(clip);
				}
				onerrorcb?.();
			};
			soundLoadError(sound.name, onfailed, stopOnAudioError, onloadcb, {
				message,
				error,
			});
		},
		// A start that failed for a reason the game can act on says so, once
		// per clip and cause: nothing reported it before. Not a start the
		// autoplay policy refused (it starts on the next gesture), nor one
		// cut short by the clip being unloaded.
		onplayerror(_id: number, message: string, error?: unknown) {
			const failure = failureOf(error);
			if (failure !== "blocked" && failure !== "interrupted") {
				warnOnce(
					`melonJS: audio clip "${sound.name}" could not play. ${message}`,
				);
			}
		},
		onload() {
			delete audioState.retryCounters[sound.name];
			if (typeof onloadcb === "function") {
				onloadcb();
			}
		},
	}) as SpatialSound;
	audioState.tracks[sound.name] = clip;

	// `preload: false` asks the backend NOT to fetch anything now, so neither
	// `onload` nor `onloaderror` will ever fire — a preload manifest waiting on
	// this asset would never settle. The clip exists, and its first play
	// fetches and streams it, which is what the caller asked for, so report
	// it as done.
	if (sound.preload === false) {
		onloadcb?.();
	}

	return 1;
}

/**
 * Play the specified sound.
 * @param sound_name - Audio clip name (case-sensitive).
 * @param loopOrOptions - Whether to loop the clip (defaults to `false`), or a
 *   {@link PlayOptions} object. The object form is the only way to name a
 *   sprite region; the boolean form is unchanged.
 * @param onend - Called when the sound instance ends playing.
 * @param volume - This sound's own volume, `0.0..1.0`. Defaults to `1`.
 *   The global volume ({@link setVolume}) scales every sound on top of it.
 * @returns The sound instance ID.
 * @example
 * // play the "cling" audio clip
 * me.audio.play("cling");
 * // play & loop the "engine" audio clip
 * me.audio.play("engine", true);
 * // play the "gameover_sfx" audio clip and call myFunc when finished
 * me.audio.play("gameover_sfx", false, myFunc);
 * // play the "gameover_sfx" audio clip at half volume
 * me.audio.play("gameover_sfx", false, null, 0.5);
 * // play a named region of a sprite sheet, at half volume
 * me.audio.play("sfx", { sprite: "jump", volume: 0.5 });
 * // play the "laser" audio clip slower, and pitched down
 * me.audio.play("laser", { rate: 0.7 });
 * // a little higher or lower each time
 * me.audio.play("coin", { pitchVariation: 0.1 });
 * @category Audio
 */
export function play(
	sound_name: string,
	loopOrOptions: boolean | PlayOptions = false,
	onend?: (() => void) | null,
	volume?: number,
): number {
	// The second parameter used to be `loop` only. An options object is accepted
	// in its place so sprites (and anything added later) do not have to be
	// appended after `volume` positionally. The positional form is unchanged.
	const options: PlayOptions =
		// the null test is not redundant at runtime: `typeof null` is "object",
		// and a JS caller reaching for a later positional argument writes
		// `play(name, null, onend)`
		// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
		typeof loopOrOptions === "object" && loopOrOptions !== null
			? loopOrOptions
			: { loop: loopOrOptions };
	const endCallback = options.onend ?? onend;
	const level = options.volume ?? volume;

	const sound = getSoundOrThrow(sound_name);
	// `play()` returns null when the named sprite is missing or no instance is
	// free. The clip is loaded (getSoundOrThrow), so the only reachable null is
	// an unknown sprite name — reported rather than passed on as a bad id.
	const id = sound.play(options.sprite);
	if (id === null) {
		throw new Error(
			options.sprite !== undefined
				? `melonJS: audio clip "${sound_name}" has no sprite named "${options.sprite}"`
				: `melonJS: audio clip "${sound_name}" could not be played`,
		);
	}
	// Left out, `loop` follows the clip: its own default, or the loop flag
	// of the region played (the third element of its sprite entry). The
	// positional form always says, so only the options form can leave it out
	const loop =
		options.loop ??
		(sound.loop() ||
			sound._sprite[options.sprite ?? "__default"]?.[2] === true);
	sound.loop(loop, id);
	// The voice's OWN level. The global volume is applied once, by the master
	// gain (and by the HTML5 path's multiplier), to every sound alike; it used
	// to be the default here as well, which played a new sound at the square
	// of the slider and left one started at volume 0 silent for good.
	sound.volume(typeof level === "number" ? clamp(level, 0.0, 1.0) : 1, id);
	if (options.pitchVariation !== undefined) {
		const rate = vary(options.rate ?? sound._rate, options.pitchVariation);
		sound.rate(clamp(rate, 0.5, 4), id);
	} else if (options.rate !== undefined) {
		sound.rate(options.rate, id);
	}
	if (typeof endCallback === "function") {
		if (loop) {
			sound.on("end", endCallback, id);
		} else {
			sound.once("end", endCallback, id);
		}
	}
	// Placed in the world only when the caller asked for it. Everything above
	// is the path every existing call already took, unchanged.
	if (options.follow !== undefined || options.at !== undefined) {
		applySpatialPlacement(sound_name, id, options);
		// a one-shot stops being tracked when it ends, so a scene full of
		// short placed sounds does not grow the follow table forever
		if (!loop) {
			sound.once(
				"end",
				() => {
					releaseSpatialPlacement(id);
				},
				id,
			);
		}
	}
	return id;
}

// the index last played from each list given to `playRandom`
const lastTakes = new WeakMap<readonly string[], number>();

/**
 * Play one of several takes of a sound, picked at random and never the same
 * one twice in a row. For a sound that plays often, such as a footstep or a
 * gun, where hearing the same take again is what stands out.
 *
 * Every take but the last one played is equally likely. The last one is
 * remembered for the array itself, so keep the array rather than writing it in
 * the call, and give two characters that share the same clips a copy each.
 * @param sound_names - Audio clip names (case-sensitive). A list of one plays
 *   that clip each time.
 * @param options - The same options as {@link play}.
 * @returns The sound instance ID.
 * @throws {Error} when the list is empty.
 * @example
 * const STEPS = ["step0", "step1", "step2", "step3"];
 * me.audio.playRandom(STEPS);
 * // quieter, and pitched down
 * me.audio.playRandom(STEPS, { volume: 0.3, rate: 0.7 });
 * @category Audio
 */
export function playRandom(
	sound_names: readonly string[],
	options: PlayOptions = {},
): number {
	const count = sound_names.length;
	if (count === 0) {
		throw new Error("melonJS: audio.playRandom() needs at least one clip name");
	}
	const last = lastTakes.get(sound_names);
	let pick: number;
	// the list may have been shortened since
	if (last === undefined || last >= count || count === 1) {
		pick = Math.floor(Math.random() * count);
	} else {
		// pick among the others, then step over the last one
		pick = Math.floor(Math.random() * (count - 1));
		if (pick >= last) {
			pick++;
		}
	}
	const id = play(sound_names[pick], options);
	lastTakes.set(sound_names, pick);
	return id;
}

/**
 * Fade a currently playing sound between two volumes.
 * @param sound_name - Audio clip name (case-sensitive).
 * @param from - Volume to fade from, `0.0..1.0`.
 * @param to - Volume to fade to, `0.0..1.0`.
 * @param duration - Fade time in milliseconds.
 * @param id - Sound instance ID. When omitted, all sounds in the group
 *   are faded.
 * @category Audio
 */
export function fade(
	sound_name: string,
	from: number,
	to: number,
	duration: number,
	id?: number,
): void {
	getSoundOrThrow(sound_name).fade(from, to, duration, id);
}

/** @inheritDoc */
export function seek(sound_name: string): number;
/** @inheritDoc */
export function seek(sound_name: string, seek: number, id?: number): void;
/**
 * Get or set the playback position of a sound.
 * @param sound_name - Audio clip name (case-sensitive).
 * @param pos - Seek position in seconds. Omit to read.
 * @param id - Sound instance ID. When omitted, all sounds in the group
 *   are affected.
 * @returns The current seek position when called as a getter; nothing
 *   when called as a setter (the Sound object the backend returns from the
 *   setter form is an internal, not part of this API).
 * @example
 * // read the current position of the background music
 * let current_pos = me.audio.seek("dst-gameforest");
 * // rewind the background music to the beginning
 * me.audio.seek("dst-gameforest", 0);
 * @category Audio
 */
export function seek(
	sound_name: string,
	pos?: number,
	id?: number,
): number | void {
	const sound = getSoundOrThrow(sound_name);
	if (pos === undefined) {
		return sound.seek();
	}
	// forward the exact arity — the backend's core methods dispatch on argument
	// count, so an explicit trailing undefined would be parsed as an id
	if (id === undefined) {
		sound.seek(pos);
	} else {
		sound.seek(pos, id);
	}
}

/** @inheritDoc */
export function rate(sound_name: string): number;
/** @inheritDoc */
export function rate(sound_name: string, rate: number, id?: number): void;
/**
 * Get or set the playback rate of a sound.
 * @param sound_name - Audio clip name (case-sensitive).
 * @param rate - Playback rate (`0.5..4.0`, where `1.0` is normal
 *   speed). Omit to read.
 * @param id - Sound instance ID. When omitted, all sounds in the group
 *   are affected.
 * @returns The current playback rate when called as a getter; nothing
 *   when called as a setter (the Sound object the backend returns from the
 *   setter form is an internal, not part of this API).
 * @example
 * // read the current playback rate
 * let rate = me.audio.rate("dst-gameforest");
 * // speed it up 2×
 * me.audio.rate("dst-gameforest", 2.0);
 * @category Audio
 */
export function rate(
	sound_name: string,
	rate?: number,
	id?: number,
): number | void {
	const sound = getSoundOrThrow(sound_name);
	if (rate === undefined) {
		return sound.rate();
	}
	// forward the exact arity — the backend's core methods dispatch on argument
	// count, so an explicit trailing undefined would be parsed as an id
	if (id === undefined) {
		sound.rate(rate);
	} else {
		sound.rate(rate, id);
	}
}

/** @inheritDoc */
export function volume(sound_name: string): number;
/** @inheritDoc */
export function volume(sound_name: string, volume: number, id?: number): void;
/**
 * Get or set the volume of a sound, also while it plays: an engine that gets
 * louder with the speed, a river fading in as the player walks up to it.
 *
 * The global volume ({@link setVolume}) scales it on top, and the volume a
 * later {@link play} is given replaces it for that one. To go from one volume
 * to another over a time, see {@link fade}.
 * @param sound_name - Audio clip name (case-sensitive).
 * @param volume - Volume, `0.0..1.0`; a value outside is brought to the
 *   nearest of the two. Omit to read.
 * @param id - Sound instance ID, as {@link play} returned it. When omitted,
 *   all sounds in the group are affected.
 * @returns The volume of the group when called as a getter; nothing when
 *   called as a setter.
 * @example
 * const engine = audio.play("engine", { loop: true, volume: 0 });
 * // then every frame: the faster, the louder and the higher
 * audio.volume("engine", speed / topSpeed, engine);
 * audio.rate("engine", 0.6 + speed / topSpeed, engine);
 * @since 20.24.0
 * @category Audio
 */
export function volume(
	sound_name: string,
	volume?: number,
	id?: number,
): number | void {
	const sound = getSoundOrThrow(sound_name);
	if (volume === undefined) {
		return sound.volume();
	}
	sound.volume(clamp(volume, 0, 1), id);
}

/** @inheritDoc */
export function stereo(sound_name: string): number;
/** @inheritDoc */
export function stereo(sound_name: string, pan: number, id?: number): void;
/**
 * Get or set the stereo panning for a sound.
 *
 * Call with just `sound_name` to read back the group's current pan;
 * call with a `pan` value (and optionally `id`) to write it.
 * @param sound_name - Audio clip name (case-sensitive).
 * @param pan - Pan value, `-1.0` (full left) to `1.0` (full right).
 *   Omit to read the current value.
 * @param id - Sound instance ID. When omitted, all sounds in the group
 *   are affected.
 * @returns The current pan value when called as a getter; nothing when
 *   called as a setter.
 * @example
 * me.audio.stereo("cling", -1);   // set
 * me.audio.stereo("cling");        // read
 * @category Audio
 */
export function stereo(
	sound_name: string,
	pan?: number,
	id?: number,
): number | void {
	const sound = getSoundOrThrow(sound_name);
	if (pan === undefined) {
		// the backend keeps the group pan at null until it's first set — the
		// documented return type is a number, so map that to centered
		return (sound.stereo() as number | null) ?? 0;
	}
	sound.stereo(pan, id);
}

/** @inheritDoc */
export function position(sound_name: string): [number, number, number];
/** @inheritDoc */
export function position(
	sound_name: string,
	x: number,
	y?: number,
	z?: number,
	id?: number,
): void;
/**
 * Get or set the 3D spatial position of a sound.
 *
 * Call with just `sound_name` to read back the group's current
 * position; call with `x` (and optionally `y` / `z` / `id`) to write
 * it. Missing `y` / `z` default to `0` and `-0.5` respectively.
 * @param sound_name - Audio clip name (case-sensitive).
 * @param x - X-coordinate of the audio source. Omit to read.
 * @param y - Y-coordinate. Defaults to `0` when setting.
 * @param z - Z-coordinate. Defaults to `-0.5` when setting.
 * @param id - Sound instance ID. When omitted, all sounds in the group
 *   are affected.
 * @returns The current `[x, y, z]` when called as a getter; nothing
 *   when called as a setter.
 * @category Audio
 */
export function position(
	sound_name: string,
	x?: number,
	y?: number,
	z?: number,
	id?: number,
): [number, number, number] | void {
	const sound = getSoundOrThrow(sound_name);
	if (x === undefined) {
		// the backend keeps the group position at null until it's first set — the
		// documented return type is a tuple, so map that to the origin
		return (sound.pos() as [number, number, number] | null) ?? [0, 0, 0];
	}
	sound.pos(x, y, z, id);
}

/** @inheritDoc */
export function orientation(sound_name: string): [number, number, number];
/** @inheritDoc */
export function orientation(
	sound_name: string,
	x: number,
	y?: number,
	z?: number,
	id?: number,
): void;
/**
 * Get or set the direction the audio source is pointing in 3D space.
 * Combined with the {@link PannerAttributes} cone settings, a sound
 * pointing away from the listener will be quieter or silent.
 *
 * Call with just `sound_name` to read back the group's current
 * orientation; call with `x` (and optionally `y` / `z` / `id`) to write
 * it.
 * @param sound_name - Audio clip name (case-sensitive).
 * @param x - X-component of the orientation vector. Omit to read.
 * @param y - Y-component. Defaults to the current value when setting.
 * @param z - Z-component. Defaults to the current value when setting.
 * @param id - Sound instance ID. When omitted, all sounds in the group
 *   are affected.
 * @returns The current `[x, y, z]` when called as a getter; nothing
 *   when called as a setter.
 * @category Audio
 */
export function orientation(
	sound_name: string,
	x?: number,
	y?: number,
	z?: number,
	id?: number,
): [number, number, number] | void {
	const sound = getSoundOrThrow(sound_name);
	if (x === undefined) {
		return sound.orientation() as [number, number, number];
	}
	sound.orientation(x, y, z, id);
}

/**
 * Get or set the panner-node attributes for a sound or sound group.
 * @param sound_name - Audio clip name (case-sensitive).
 * @param attributes - The {@link PannerAttributes} to apply (cone angles,
 *   distance model, panning algorithm, …). See the interface for
 *   per-field defaults.
 * @param id - Sound instance ID. When omitted, all sounds in the group
 *   are affected.
 * @returns The resulting {@link PannerAttributes} after the update.
 * @example
 * me.audio.panner("cling", {
 *     panningModel: "HRTF",
 *     refDistance: 0.8,
 *     rolloffFactor: 2.5,
 *     distanceModel: "exponential",
 * });
 * @category Audio
 */
export function panner(
	sound_name: string,
	attributes?: PannerAttributes,
	id?: number,
): PannerAttributes {
	const sound = getSoundOrThrow(sound_name);
	if (attributes !== undefined) {
		// "set" overload returns the Sound for chaining; we still want
		// to hand the caller the current attribute snapshot back. Our
		// `distanceModel` covers the full WebAudio union (including
		// `"exponential"`) while the backend's declared parameter type only
		// lists `"linear" | "inverse"` — its runtime accepts all three.
		// Cast at the boundary so the type check passes; the backend's
		// declaration is incomplete here.
		const attrs = attributes as Parameters<SpatialSound["pannerAttr"]>[0];
		if (id !== undefined) sound.pannerAttr(attrs, id);
		else sound.pannerAttr(attrs);
	}
	return (
		id !== undefined ? sound.pannerAttr(id) : sound.pannerAttr()
	) as PannerAttributes;
}

/**
 * Stop the specified sound on all channels.
 * @param sound_name - Audio clip name (case-sensitive). When omitted,
 *   every sound currently playing is stopped, a {@link tone} or a
 *   {@link noise} with no end included. One with an end plays to it.
 * @param id - Sound instance ID. When omitted, all sounds in the group
 *   are stopped.
 * @example
 * me.audio.stop("cling");
 * @category Audio
 */
export function stop(sound_name?: string, id?: number): void {
	// a stopped sound is no longer somewhere, so it stops being followed.
	// Without this the frame handler writes positions to a dead voice forever
	// and the Map pins the renderable it was following.
	if (sound_name === undefined) {
		releaseSpatialClip();
	} else if (id === undefined) {
		releaseSpatialClip(sound_name);
	} else {
		releaseSpatialPlacement(id);
	}
	if (sound_name === undefined) {
		stopAllPlayback();
		stopHeld();
		return;
	}
	const sound = getSoundOrThrow(sound_name);
	sound.stop(id);
	// remove the onend callbacks `play()` registered for the voices stopped
	if (id !== undefined) {
		sound.off("end", undefined, id);
	} else {
		// Every per-voice one, and only those. `off("end")` with no id is the
		// backend's "remove EVERY end listener", which also dropped the clip's
		// own `on.end` given at load, so it never fired again. Those are the
		// listeners registered with no voice id.
		sound._onend = sound._onend.filter((listener) => {
			return listener.id === undefined;
		});
	}
}

/** what {@link pauseAll} paused, and who asked for it */
let pausedVoices: { sound: SpatialSound; id: number; by: Set<string> }[] = [];

/**
 * Pause a clip by its name: {@link resumeAll} does not bring it back then.
 * @param sound - the clip
 * @param id - the voice, or all of the clip's
 * @ignore
 * @internal
 */
export function pauseVoices(sound: SpatialSound, id?: number): void {
	pausedVoices = pausedVoices.filter((voice) => {
		return voice.sound !== sound || (id !== undefined && voice.id !== id);
	});
	sound.pause(id);
}

/**
 * Pause the specified sound on all channels. Does not reset the
 * current playback position.
 * @param sound_name - Audio clip name (case-sensitive).
 * @param id - Sound instance ID. When omitted, all sounds in the group
 *   are paused.
 * @example
 * me.audio.pause("cling");
 * @category Audio
 */
export function pause(sound_name: string, id?: number): void {
	pauseVoices(getSoundOrThrow(sound_name), id);
}

/**
 * Resume the specified sound on all channels.
 * @param sound_name - Audio clip name (case-sensitive).
 * @param id - Sound instance ID. When omitted, all sounds in the group
 *   are resumed.
 * @example
 * // play an audio clip
 * let id = me.audio.play("myClip");
 * // ...
 * // pause it
 * me.audio.pause("myClip", id);
 * // ...
 * // resume
 * me.audio.resume("myClip", id);
 * @category Audio
 */
export function resume(sound_name: string, id?: number): void {
	const sound = getSoundOrThrow(sound_name);
	if (typeof id !== "undefined") {
		sound.play(id);
		return;
	}
	// "all sounds in the group are resumed" (see JSDoc above): the backend's bare
	// play() only auto-resumes when EXACTLY ONE instance is paused — with two
	// or more (e.g. pause() without id pauses the whole group) it spawns a
	// brand-new instance from 0 and leaves the paused ones stuck. The backend has
	// no public instance list, so read _sounds directly (same justified
	// private access as the `_muted` read in audio.ts).
	const sounds = (
		sound as unknown as {
			_sounds: { _paused: boolean; _ended: boolean; _id: number }[];
		}
	)._sounds;
	const paused = sounds.filter((s) => {
		return s._paused && !s._ended;
	});
	if (paused.length === 0) {
		// nothing to resume — keep the legacy start-playback behavior
		sound.play();
		return;
	}
	for (const s of paused) {
		sound.play(s._id);
	}
}

// Whether a voice plays, or will as soon as it can: its clip loaded, the
// browser letting the page be heard. Not one that ended or was paused.
function isOn(sound: SpatialSound, voice: Voice): boolean {
	if (voice._ended || !voice._paused) {
		return !voice._ended;
	}
	if (!sound._playLock && sound.state() === "loaded") {
		return voice._gestureWait !== undefined || voice._startTimer !== undefined;
	}
	// what was asked of the clip meanwhile waits in its queue
	const asked = sound._queue.filter(({ event }) => {
		return event === "play" || event === "pause" || event === "stop";
	});
	return asked.length === 0 || asked[asked.length - 1].event === "play";
}

/**
 * Go on with a paused voice, from where it is.
 * @param sound - its clip
 * @param id - the voice
 * @returns false when it ended or was stopped, and there is nothing to resume
 * @ignore
 * @internal
 */
export function resumeVoice(sound: SpatialSound, id: number): boolean {
	const voice = sound._soundById(id);
	if (voice === null || voice._ended) {
		return false;
	}
	if (sound._playLock || sound.state() !== "loaded") {
		// The voice is still starting (its clip loading, or the context not
		// running yet), so a pause was queued behind that start, and the
		// resume queues behind the pause. Played now, it would start the
		// voice a second time underneath the first.
		sound._queue.push({
			event: "play",
			action: () => {
				sound.play(id);
			},
		});
	} else if (voice._paused) {
		sound.play(id);
	}
	return true;
}

/**
 * Pause every sound that is playing, the music and the effects, each where it
 * is: for a pause menu, or anything else the game stops for. {@link resumeAll}
 * goes on with them, and leaves alone what was paused before.
 *
 * What is played afterwards is heard, such as the clicks of that menu. A
 * {@link tone} or a {@link noise} already started plays to its end, and one
 * with no end is paused.
 * {@link muteAll} silences the game instead, its sounds playing on unheard,
 * and {@link pauseTrack} pauses the music alone. A sound paused by its name
 * meanwhile, or the music with `pauseTrack`, stays so after `resumeAll`.
 * @param by - for the engine's own tools, which must not undo a game's pause
 * @example
 * // the game and its sounds
 * me.state.pause();
 * me.audio.pauseAll();
 * // ... and back
 * me.audio.resumeAll();
 * me.state.resume();
 * @since 20.24.0
 * @category Audio
 */
export function pauseAll(by = "game"): void {
	pauseHeld(by);
	for (const voice of pausedVoices) {
		voice.by.add(by);
	}
	for (const sound of Object.values(audioState.tracks)) {
		if (sound === undefined) {
			continue;
		}
		for (const voice of sound._sounds) {
			if (isOn(sound, voice)) {
				const id = voice._id;
				sound.pause(id);
				pausedVoices.push({ sound, id, by: new Set([by]) });
			}
		}
	}
}

/**
 * Go on with the sounds {@link pauseAll} paused, each from where it was. One
 * stopped or unloaded since does not come back.
 * @param by - for the engine's own tools, as in {@link pauseAll}
 * @example
 * me.audio.resumeAll();
 * @since 20.24.0
 * @category Audio
 */
export function resumeAll(by = "game"): void {
	resumeHeld(by);
	const voices = pausedVoices.filter((voice) => {
		return voice.by.delete(by) && voice.by.size === 0;
	});
	pausedVoices = pausedVoices.filter((voice) => {
		return voice.by.size > 0;
	});
	for (const { sound, id } of voices) {
		resumeVoice(sound, id);
	}
}

/**
 * Get the duration of an audio clip, in seconds.
 *
 * With no `id`, returns the duration of the whole clip; with one, the duration
 * of the region that instance is playing, which differs when the instance was
 * started from a sprite.
 * @param sound_name - Audio clip name (case-sensitive).
 * @param id - Sound instance ID. Omit for the whole clip.
 * @returns Duration in seconds, or `0` while the clip is still loading.
 * @example
 * const total = me.audio.duration("theme");
 * @category Audio
 */
export function duration(sound_name: string, id?: number): number {
	return getSoundOrThrow(sound_name).duration(id);
}

/**
 * Check whether an audio clip is currently playing.
 *
 * With no `id`, reports whether *any* instance of the clip is playing; with
 * one, only that instance.
 * @param sound_name - Audio clip name (case-sensitive).
 * @param id - Sound instance ID. Omit to ask about the whole group.
 * @returns `true` when playing.
 * @example
 * if (!me.audio.playing("theme")) {
 *     me.audio.play("theme", true);
 * }
 * @category Audio
 */
export function playing(sound_name: string, id?: number): boolean {
	return getSoundOrThrow(sound_name).playing(id);
}

/**
 * Get the load state of an audio clip.
 *
 * Useful when a clip was declared with `preload: false`, or to tell "still
 * loading" apart from "loaded but silent".
 * @param sound_name - Audio clip name (case-sensitive).
 * @returns `"unloaded"`, `"loading"` or `"loaded"`.
 * @example
 * if (me.audio.state("theme") === "loaded") { ... }
 * @category Audio
 */
export function state(sound_name: string): "unloaded" | "loading" | "loaded" {
	return getSoundOrThrow(sound_name).state() as
		| "unloaded"
		| "loading"
		| "loaded";
}
