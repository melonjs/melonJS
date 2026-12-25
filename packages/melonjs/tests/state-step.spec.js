import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
	Application,
	boot,
	event,
	input,
	level,
	Rect,
	Renderable,
	Sprite,
	state,
	Tween,
	timer,
	video,
} from "../src/index.js";
import GLTFScene from "../src/level/gltf/GLTFScene.js";
import TMXTileset from "../src/level/tiled/TMXTileset.js";
import { imgList } from "../src/loader/cache.js";

/**
 * `state.step()`: a paused game advanced by whole frames, left paused.
 *
 * A stepped frame is a frame of the running game, of the length asked for:
 * the same events in the same order, the world and the stage updated, a
 * draw, then `STATE_STEP`. Everything that stops for a pause runs it, and
 * nothing of it leaks into the frames of the paused loop around it, nor into
 * the game once it resumes.
 *
 * The tests run synchronously wherever they can: no animation frame of the
 * browser comes between two lines of a test that does not await, so what a
 * step does is all that happens. Those that await let the paused loop run,
 * which is what they check is not counted.
 */

const FRAME = 1000 / 60;

/** a renderable that records its updates, its draws, and what it saw */
class Probe extends Renderable {
	constructor(x = 10, y = 10) {
		super(x, y, 16, 16);
		this.anchorPoint.set(0, 0);
		this.alwaysUpdate = true;
		this.updates = [];
		this.pausedSeen = [];
		this.draws = 0;
		this.onUpdate = null;
	}

	update(dt) {
		this.updates.push(dt);
		this.pausedSeen.push(state.isPaused());
		if (this.onUpdate !== null) {
			this.onUpdate(this.updates.length);
		}
		return false;
	}

	draw() {
		this.draws++;
	}
}

/** wait for `n` animation frames of the browser: the loop runs them */
const realFrames = async (n) => {
	for (let i = 0; i < n; i++) {
		await new Promise((resolve) => {
			requestAnimationFrame(() => {
				resolve();
			});
		});
	}
};

const wait = (ms) => {
	return new Promise((resolve) => {
		setTimeout(resolve, ms);
	});
};

describe("state.step()", () => {
	let app;
	const added = [];
	const listeners = [];
	const tweens = [];

	const add = (child) => {
		app.world.addChild(child);
		added.push(child);
		return child;
	};

	/** record the events named, in order, with what they carried */
	const record = (...names) => {
		const log = [];
		for (const name of names) {
			const fn = (...args) => {
				log.push([name, ...args]);
			};
			event.on(name, fn);
			listeners.push([name, fn]);
		}
		return log;
	};

	const listen = (name, fn) => {
		event.on(name, fn);
		listeners.push([name, fn]);
	};

	const tween = (target) => {
		const t = new Tween(target);
		tweens.push(t);
		return t;
	};

	/** a renderable with a dynamic built-in body, in the world */
	const box = (x, y, gravityScale = 0) => {
		const r = new Renderable(x, y, 16, 16);
		r.anchorPoint.set(0, 0);
		r.isKinematic = false;
		r.alwaysUpdate = true;
		r.bodyDef = {
			type: "dynamic",
			shapes: [new Rect(0, 0, 16, 16)],
			gravityScale,
		};
		return add(r);
	};

	/**
	 * frames of the running loop, driven by hand: each `ms` after the last,
	 * through the loop's own `TICK`. A microsecond more, as the time between
	 * two large timestamps can come out a hair short of `ms`, and a frame a
	 * hair short of a step takes no update.
	 */
	const runningFrames = (n, ms = FRAME) => {
		app.accumulator = 0;
		let time = timer.getTime();
		for (let i = 0; i < n; i++) {
			time += ms + 0.001;
			// the loop skips an update after one that really took longer than a
			// frame, which a busy machine can make of any of these
			app.lastUpdateDelta = 0;
			event.emit(event.TICK, time);
		}
	};

	beforeAll(async () => {
		boot();
		app = new Application(320, 240, {
			parent: "screen",
			renderer: video.CANVAS,
			consoleHeader: false,
		});
		await app.init();
		// the loop running
		await realFrames(2);
	});

	afterEach(() => {
		for (const [name, fn] of listeners.splice(0)) {
			event.off(name, fn);
		}
		for (const t of tweens.splice(0)) {
			t.stop();
		}
		for (const child of added.splice(0)) {
			if (child.ancestor) {
				app.world.removeChildNow(child);
			}
		}
		state.resume();
		timer.interpolation = false;
		app.world.fps = 60;
		app.updateFrameRate();
		vi.restoreAllMocks();
	});

	describe("a stepped frame", () => {
		it("is one frame of one logic step, and leaves the game paused", () => {
			const probe = add(new Probe());
			state.pause();
			expect(state.step()).toBe(true);
			expect(probe.updates).toEqual([app.stepSize]);
			expect(state.isPaused()).toBe(true);
		});

		it("runs as many frames as asked, each a whole frame, in the running loop's order", () => {
			add(new Probe());
			state.pause();
			const log = record(
				event.GAME_BEFORE_UPDATE,
				event.GAME_UPDATE,
				event.GAME_AFTER_UPDATE,
				event.GAME_BEFORE_DRAW,
				event.GAME_AFTER_DRAW,
				event.STATE_STEP,
			);
			state.step(3);
			const frame = [
				event.GAME_BEFORE_UPDATE,
				event.GAME_UPDATE,
				event.GAME_AFTER_UPDATE,
				event.GAME_BEFORE_DRAW,
				event.GAME_AFTER_DRAW,
				event.STATE_STEP,
			];
			expect(
				log.map(([name]) => {
					return name;
				}),
			).toEqual([...frame, ...frame, ...frame]);
			// STATE_STEP carries the frame's length
			expect(
				log
					.filter(([name]) => {
						return name === event.STATE_STEP;
					})
					.map(([, dt]) => {
						return dt;
					}),
			).toEqual([app.stepSize, app.stepSize, app.stepSize]);
		});

		it("is as long as asked, not as long as it takes", () => {
			const probe = add(new Probe());
			const stage = vi.spyOn(state.current(), "update");
			const world = vi.spyOn(app.world, "update");
			state.pause();
			state.step(2, 1000 / 30);
			expect(probe.updates).toEqual([1000 / 30, 1000 / 30]);
			expect(world.mock.calls).toEqual([[1000 / 30], [1000 / 30]]);
			expect(stage.mock.calls).toEqual([[1000 / 30], [1000 / 30]]);
		});

		it("is one logic step by default: 1000 / world.fps", () => {
			const probe = add(new Probe());
			app.world.fps = 30;
			app.updateFrameRate();
			state.pause();
			state.step();
			expect(probe.updates).toEqual([1000 / 30]);
		});

		it("sends neither STATE_PAUSE nor STATE_RESUME", () => {
			add(new Probe());
			state.pause();
			const log = record(event.STATE_PAUSE, event.STATE_RESUME);
			state.step(5);
			expect(log).toEqual([]);
		});

		it("reads as running inside, and as paused once it returns", () => {
			const probe = add(new Probe());
			state.pause();
			state.step(2);
			expect(probe.pausedSeen).toEqual([false, false]);
			expect(state.isPaused()).toBe(true);
		});

		it("updates a child that runs while paused once a frame, not twice", () => {
			const plain = add(new Probe());
			const runsPaused = add(new Probe(40, 10));
			runsPaused.updateWhenPaused = true;
			state.pause();
			state.step(4);
			expect(runsPaused.updates).toHaveLength(4);
			expect(plain.updates).toHaveLength(4);
		});

		it("is the only thing that updates what a pause stops", async () => {
			const plain = add(new Probe());
			const runsPaused = add(new Probe(40, 10));
			runsPaused.updateWhenPaused = true;
			state.pause();
			const log = record(event.GAME_UPDATE);
			await realFrames(5);
			// the loop ran (what runs paused was updated), and stopped the rest
			expect(runsPaused.updates.length).toBeGreaterThan(0);
			expect(plain.updates).toEqual([]);
			expect(log).toEqual([]);
			state.step(2);
			expect(plain.updates).toEqual([app.stepSize, app.stepSize]);
			expect(log).toHaveLength(2);
		});

		it("does not count how long the game sat paused", async () => {
			const probe = add(new Probe());
			const fired = [];
			state.pause();
			timer.setTimeout(
				() => {
					fired.push("timer");
				},
				FRAME * 2,
				true,
			);
			await wait(150);
			await realFrames(3);
			state.step();
			expect(probe.updates).toEqual([app.stepSize]);
			// one frame of time, not the pause plus a frame
			expect(fired).toEqual([]);
			state.step();
			expect(fired).toEqual(["timer"]);
		});

		it("draws each frame, even one where nothing moved", () => {
			const probe = add(new Probe());
			// a world that reports no change: the running loop would not draw
			// it (adding a child marks it changed, and it stays so)
			app.world.isDirty = false;
			state.pause();
			const log = record(event.GAME_AFTER_DRAW);
			state.step(3);
			expect(probe.draws).toBe(3);
			expect(log).toHaveLength(3);
		});

		it("reads a key held through its frames on each of them", () => {
			input.bindKey(input.KEY.RIGHT, "state-step-right");
			try {
				const held = [];
				const probe = add(new Probe());
				probe.onUpdate = () => {
					held.push(input.isKeyPressed("state-step-right"));
				};
				state.pause();
				input.triggerKeyEvent(input.KEY.RIGHT, true);
				state.step(3);
				input.triggerKeyEvent(input.KEY.RIGHT, false);
				state.step();
				expect(held).toEqual([true, true, true, false]);
			} finally {
				input.unbindKey(input.KEY.RIGHT);
			}
		});

		it("draws what the frame updated", () => {
			// a red square that moves 20 px right on each update
			class Mover extends Renderable {
				constructor() {
					super(0, 100, 20, 20);
					this.anchorPoint.set(0, 0);
					this.alwaysUpdate = true;
				}
				update() {
					this.pos.x += 20;
					return true;
				}
				draw(renderer) {
					renderer.setColor("#ff0000");
					renderer.fillRect(this.pos.x, this.pos.y, 20, 20);
				}
			}
			add(new Mover());
			state.pause();
			state.step(3);
			const context = app.renderer.getCanvas().getContext("2d");
			// drawn at x 60 once three frames have run, not where it was
			const at = (x) => {
				return Array.from(context.getImageData(x, 110, 1, 1).data);
			};
			expect(at(70)).toEqual([255, 0, 0, 255]);
			expect(at(50)).not.toEqual([255, 0, 0, 255]);
			expect(at(90)).not.toEqual([255, 0, 0, 255]);
		});
	});

	describe("the time a stepped frame is", () => {
		it("moves a pauseable timer by the stepped time only", () => {
			const fired = [];
			state.pause();
			timer.setTimeout(
				() => {
					fired.push(1);
				},
				100,
				true,
			);
			// five frames are 83 ms
			state.step(5);
			expect(fired).toEqual([]);
			// the sixth is 100
			state.step();
			expect(fired).toEqual([1]);
		});

		it("moves a timer that runs through the pause once a frame", () => {
			const fired = [];
			state.pause();
			timer.setInterval(
				() => {
					fired.push(1);
				},
				FRAME * 2 - 0.001,
				false,
			);
			state.step(6);
			// one every two frames: what the step moved it by, once a frame
			expect(fired).toEqual([1, 1, 1]);
		});

		it("gives each frame the time asked for, and puts the clock back after", () => {
			const seen = [];
			const probe = add(new Probe());
			probe.onUpdate = () => {
				seen.push([timer.getTime(), timer.getDelta()]);
			};
			state.pause();
			const before = [timer.last, timer.now, timer.delta, timer.tick];
			const accumulator = app.accumulator;
			state.step(3, 20);
			expect(seen).toEqual([
				[before[1] + 20, 20],
				[before[1] + 40, 20],
				[before[1] + 60, 20],
			]);
			// the next real frame counts from the last real one
			expect([timer.last, timer.now, timer.delta, timer.tick]).toEqual(before);
			expect(app.accumulator).toBe(accumulator);
		});

		it("ticks by its length in logic steps, as the built-in bodies need", () => {
			const ticks = [];
			const probe = add(new Probe());
			probe.onUpdate = () => {
				ticks.push(timer.tick);
			};
			state.pause();
			state.step(1);
			state.step(1, FRAME * 2);
			state.step(1, FRAME / 2);
			expect(ticks).toEqual([1, 2, 0.5]);
		});

		it("ticks as a frame of its length does, with interpolation", () => {
			const ticks = [];
			const probe = add(new Probe());
			probe.onUpdate = () => {
				ticks.push(timer.tick);
			};
			timer.interpolation = true;
			state.pause();
			state.step(1);
			state.step(1, FRAME * 2);
			// a frame barely late is not scaled, as in the running loop
			state.step(1, FRAME * 1.1);
			expect(ticks).toEqual([1, timer.tickOf(FRAME * 2), 1]);
			expect(ticks[1]).toBeCloseTo(2, 9);
		});

		it("goes on after resume() with no jump and no catching up", () => {
			const probe = add(new Probe());
			state.pause();
			state.step(30);
			expect(probe.updates).toHaveLength(30);
			state.resume();
			// the first frame after: one update, of one step
			runningFrames(1);
			expect(probe.updates).toHaveLength(31);
			expect(probe.updates[30]).toBe(app.stepSize);
		});

		it("turns a sprite's animation on the frame it is due", () => {
			const image = document.createElement("canvas");
			image.width = 32;
			image.height = 16;
			const sprite = new Sprite(10, 10, {
				image,
				framewidth: 16,
				frameheight: 16,
			});
			sprite.alwaysUpdate = true;
			sprite.addAnimation("blink", [0, 1], 100);
			sprite.setCurrentAnimation("blink");
			add(sprite);
			state.pause();
			// 5 frames are 83 ms: still the first image
			state.step(5);
			expect(sprite.getCurrentAnimationFrame()).toBe(0);
			// the 6th makes 100
			state.step();
			expect(sprite.getCurrentAnimationFrame()).toBe(1);
		});
	});

	describe("animated tiles", () => {
		it("turn on the stepped frame they are due, each frame counted", () => {
			const image = document.createElement("canvas");
			image.width = 64;
			image.height = 32;
			imgList["state-step-tiles"] = image;
			const tileset = new TMXTileset({
				firstgid: 1,
				name: "state-step-tiles",
				tilewidth: 32,
				tileheight: 32,
				spacing: 0,
				margin: 0,
				tilecount: 2,
				columns: 2,
				image: "state-step-tiles.png",
				tiles: [
					{
						id: 0,
						animation: [
							{ tileid: 0, duration: 100 },
							{ tileid: 1, duration: 100 },
						],
					},
				],
			});
			// updated as a tile layer updates it: twice a frame when two
			// layers share it, which it counts once a frame
			const probe = add(new Probe());
			probe.onUpdate = () => {
				tileset.update(app.updateDelta);
				tileset.update(app.updateDelta);
			};
			state.pause();
			state.step(5);
			expect(tileset.getViewTileId(1)).toBe(0);
			state.step();
			expect(tileset.getViewTileId(1)).toBe(1);
		});
	});

	describe("built-in bodies", () => {
		it("move by their velocity once a frame", () => {
			const r = box(10, 50);
			r.body.vel.set(3, 0);
			state.pause();
			state.step(10);
			expect(r.pos.x).toBe(40);
			expect(r.pos.y).toBe(50);
		});

		it("do not move while merely paused", async () => {
			const r = box(10, 50);
			r.body.vel.set(3, 0);
			state.pause();
			const x = r.pos.x;
			await realFrames(5);
			expect(r.pos.x).toBe(x);
			state.step(2);
			expect(r.pos.x).toBe(x + 6);
		});

		/** where a falling body is after `run` */
		const fall = (run) => {
			const r = box(10, 10, 1);
			r.body.vel.set(1, 0);
			run();
			const where = [r.pos.x, r.pos.y, r.body.vel.y];
			app.world.removeChildNow(r);
			return where;
		};

		it("land where frames of the running game put them", () => {
			const running = fall(() => {
				runningFrames(12);
			});
			const stepped = fall(() => {
				state.pause();
				state.step(12);
				state.resume();
			});
			expect(stepped).toEqual(running);
			// and fell
			expect(running[1]).toBeGreaterThan(10);
		});

		it("land where the running game puts them, with interpolation, at any frame length", () => {
			timer.interpolation = true;
			for (const ms of [FRAME, FRAME * 2, FRAME * 3.5]) {
				const running = fall(() => {
					runningFrames(8, ms);
				});
				const stepped = fall(() => {
					state.pause();
					state.step(8, ms);
					state.resume();
				});
				// a frame's length there is the time between two timestamps,
				// the microsecond added included: a frame more or less would
				// be pixels apart
				for (let i = 0; i < 3; i++) {
					expect(stepped[i]).toBeCloseTo(running[i], 2);
				}
			}
		});
	});

	describe("tweens", () => {
		/** a tween of `target.x` from 0 to 100 over 1 s, linear */
		const linear = (target, duration = 1000) => {
			return tween(target).to({ x: 100 }, { duration });
		};

		/** two frames of the running game: the first starts the clock */
		const twoFrames = () => {
			event.emit(event.TICK, 1000);
			event.emit(event.TICK, 1000 + FRAME);
		};

		it("move one paused with the game by the stepped time only", () => {
			const target = { x: 0 };
			linear(target).start();
			twoFrames();
			expect(target.x).toBeCloseTo(100 / 60, 9);
			state.pause();
			state.step(6);
			expect(target.x).toBeCloseTo(100 / 60 + 10, 9);
		});

		it("wait, started during the pause, for the game or a step", async () => {
			const target = { x: 0 };
			state.pause();
			linear(target).start();
			await realFrames(5);
			expect(target.x).toBe(0);
			// the first frame starts its clock, as in the running game
			state.step(3);
			expect(target.x).toBeCloseTo((100 / 60) * 2, 9);
		});

		it("hold one started inside a stepped frame still between steps", async () => {
			const target = { x: 0 };
			const probe = add(new Probe());
			probe.onUpdate = (n) => {
				if (n === 1) {
					linear(target).start();
				}
			};
			state.pause();
			state.step(4);
			const x = target.x;
			expect(x).toBeGreaterThan(0);
			await realFrames(5);
			expect(target.x).toBe(x);
		});

		it("started inside a frame move as in the running game", () => {
			/** a tween started on the 2nd frame, read after `run` */
			const play = (run) => {
				const target = { x: 0 };
				const probe = add(new Probe());
				probe.onUpdate = (n) => {
					if (n === 2) {
						linear(target).start();
					}
				};
				run();
				app.world.removeChildNow(probe);
				return target.x;
			};
			const running = play(() => {
				runningFrames(6);
			});
			const stepped = play(() => {
				state.pause();
				state.step(6);
				state.resume();
			});
			// started on frame 2, its clock started on frame 3: three frames of it
			expect(running).toBeCloseTo((100 / 60) * 3, 2);
			expect(stepped).toBeCloseTo(running, 2);
		});

		it("run through the pause when told to, and once a stepped frame", async () => {
			const target = { x: 0 };
			state.pause();
			const t = linear(target);
			t.updateWhenPaused = true;
			t.start();
			await realFrames(5);
			const x = target.x;
			expect(x).toBeGreaterThan(0);
			state.step(3);
			expect(target.x).toBeCloseTo(x + 5, 9);
		});

		it("go on after resume() from where the steps left them", () => {
			const target = { x: 0 };
			const t = linear(target).start();
			// two frames of the running game: the first sets the clock
			event.emit(event.TICK, 1000);
			event.emit(event.TICK, 1000 + FRAME);
			expect(target.x).toBeCloseTo(100 / 60, 9);
			state.pause();
			state.step(6);
			expect(target.x).toBeCloseTo(100 / 60 + 10, 9);
			state.resume();
			// the pause is not the next frame's length: it only sets the clock
			event.emit(event.TICK, 1500);
			expect(target.x).toBeCloseTo(100 / 60 + 10, 9);
			event.emit(event.TICK, 1500 + FRAME);
			expect(target.x).toBeCloseTo((100 / 60) * 2 + 10, 9);
			expect(t._isPaused).toBe(false);
		});

		it("keep moving through a resume and a pause with no frame between", () => {
			const target = { x: 0 };
			linear(target).start();
			twoFrames();
			state.pause();
			state.resume();
			state.pause();
			state.step(3);
			expect(target.x).toBeCloseTo(100 / 60 + 5, 9);
		});

		it("start on the stepped frame their delay ends", () => {
			const target = { x: 0 };
			const started = [];
			state.pause();
			linear(target)
				.delay(FRAME * 3 - 0.001)
				.onStart(() => {
					started.push(1);
				})
				.start();
			// the first frame starts its clock; three more are the delay
			state.step(3);
			expect(started).toEqual([]);
			state.step();
			expect(started).toEqual([1]);
		});

		it("chain, inside a step, to one that goes on stepping", () => {
			const first = { x: 0 };
			const second = { x: 0 };
			state.pause();
			const next = linear(second);
			linear(first, FRAME * 6 - 0.001)
				.chain(next)
				.start();
			// a frame to start its clock, six to run
			state.step(7);
			expect(first.x).toBe(100);
			// started as the seventh ended: the next frame starts its clock,
			// the ones after move it, as in the running game
			expect(second.x).toBe(0);
			state.step(3);
			expect(second.x).toBeCloseTo((100 / 60) * 2, 9);
		});

		it("do not jump after a frame over a second long", () => {
			const target = { x: 0 };
			linear(target).start();
			event.emit(event.TICK, 1000);
			event.emit(event.TICK, 2500);
			expect(target.x).toBe(0);
			event.emit(event.TICK, 2500 + FRAME);
			expect(target.x).toBeCloseTo(100 / 60, 9);
		});
	});

	describe("refused", () => {
		it("while the game runs: nothing is run", () => {
			const probe = add(new Probe());
			const log = record(event.GAME_UPDATE, event.STATE_STEP);
			expect(state.step()).toBe(false);
			expect(state.step(5)).toBe(false);
			expect(probe.updates).toEqual([]);
			expect(log).toEqual([]);
		});

		it("from inside a frame of the running loop", () => {
			const results = [];
			listen(event.GAME_UPDATE, () => {
				state.pause();
				results.push(state.step());
			});
			runningFrames(1);
			expect(results).toEqual([false]);
		});

		it("from inside a frame of the paused loop", () => {
			state.pause();
			const results = [];
			listen(event.GAME_AFTER_DRAW, () => {
				results.push(state.step());
			});
			app.repaint();
			runningFrames(1);
			expect(results).toEqual([false]);
		});

		it("from inside its own frames: an update, a draw, its event", () => {
			const probe = add(new Probe());
			const results = [];
			probe.onUpdate = () => {
				results.push(["update", state.step()]);
			};
			listen(event.GAME_AFTER_DRAW, () => {
				results.push(["draw", state.step()]);
			});
			listen(event.STATE_STEP, () => {
				results.push(["step", state.step()]);
			});
			state.pause();
			expect(state.step(2)).toBe(true);
			expect(results).toEqual([
				["update", false],
				["draw", false],
				["step", false],
				["update", false],
				["draw", false],
				["step", false],
			]);
			expect(probe.updates).toHaveLength(2);
		});

		it("once the loop is stopped, as it is while a level loads", () => {
			const probe = add(new Probe());
			state.pause();
			state.stop();
			try {
				expect(state.step()).toBe(false);
				expect(probe.updates).toEqual([]);
			} finally {
				state.restart();
			}
			expect(state.step()).toBe(true);
		});

		it("while a level loads", async () => {
			const addTo = vi
				.spyOn(GLTFScene.prototype, "addTo")
				.mockImplementation(() => {});
			level.add("gltf", "state-step-level");
			state.pause();
			const loading = level.load("state-step-level", {
				container: app.world,
				async: true,
			});
			// stopped until the level is in
			expect(state.step()).toBe(false);
			await loading;
			expect(addTo).toHaveBeenCalledTimes(1);
			expect(state.isPaused()).toBe(true);
			expect(state.step()).toBe(true);
		});

		it("on the loading screen", () => {
			state.pause();
			state.change(state.LOADING, true);
			try {
				expect(state.step()).toBe(false);
			} finally {
				state.change(state.DEFAULT, true);
			}
			expect(state.step()).toBe(true);
		});

		it("for no frame, or not a number of them", () => {
			const probe = add(new Probe());
			state.pause();
			for (const frames of [0, -1, 0.5, Number.NaN, Infinity, -Infinity]) {
				expect(state.step(frames)).toBe(false);
			}
			expect(probe.updates).toEqual([]);
			// a fraction of a frame is not run
			expect(state.step(2.9)).toBe(true);
			expect(probe.updates).toHaveLength(2);
		});

		it("for frames of no length, or not a number", () => {
			const probe = add(new Probe());
			state.pause();
			for (const dt of [0, -16, Number.NaN, Infinity]) {
				expect(state.step(1, dt)).toBe(false);
			}
			expect(probe.updates).toEqual([]);
		});

		it("on an application not initialized", () => {
			const unready = new Application(64, 64, {
				parent: "screen",
				renderer: video.CANVAS,
				consoleHeader: false,
			});
			state.pause();
			expect(unready.step()).toBe(false);
		});
	});

	describe("game code in a stepped frame", () => {
		it("that resumes the game ends the step on that frame", () => {
			const probe = add(new Probe());
			const log = record(event.STATE_RESUME);
			probe.onUpdate = (n) => {
				if (n === 2) {
					state.resume();
				}
			};
			state.pause();
			expect(state.step(5)).toBe(true);
			expect(probe.updates).toHaveLength(2);
			expect(log).toHaveLength(1);
			expect(state.isPaused()).toBe(false);
		});

		it("that pauses sends no STATE_PAUSE, and every frame runs", () => {
			const probe = add(new Probe());
			probe.onUpdate = () => {
				state.pause();
			};
			state.pause();
			const log = record(event.STATE_PAUSE);
			state.step(3);
			expect(log).toEqual([]);
			expect(probe.updates).toHaveLength(3);
			expect(state.isPaused()).toBe(true);
		});

		it("that freezes does not end, after, the pause it did not start", async () => {
			const probe = add(new Probe());
			probe.onUpdate = (n) => {
				if (n === 1) {
					void state.freeze(20);
				}
			};
			state.pause();
			state.step();
			await wait(60);
			expect(state.isPaused()).toBe(true);
		});

		it("that throws leaves the game paused, its clock back, and steppable", () => {
			const probe = add(new Probe());
			probe.onUpdate = (n) => {
				if (n === 2) {
					throw new Error("in a stepped frame");
				}
			};
			state.pause();
			const now = timer.now;
			expect(() => {
				state.step(3);
			}).toThrow("in a stepped frame");
			expect(state.isPaused()).toBe(true);
			expect(timer.now).toBe(now);
			probe.onUpdate = null;
			expect(state.step()).toBe(true);
			expect(probe.updates).toHaveLength(3);
		});
	});
});
