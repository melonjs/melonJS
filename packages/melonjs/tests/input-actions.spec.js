import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	Application,
	event,
	input,
	Renderable,
	Stage,
	state,
	Vector2d,
	video,
} from "../src/index.js";

const { KEY } = input;
const { AXES, BUTTONS } = input.GAMEPAD;

const ACTIONS = [
	[KEY.LEFT, "left"],
	[KEY.RIGHT, "right"],
	[KEY.UP, "up"],
	[KEY.DOWN, "down"],
	[KEY.SPACE, "jump"],
];

const makePad = (id = "Pad") => {
	return {
		index: 0,
		id,
		mapping: "standard",
		connected: true,
		timestamp: 0,
		buttons: Array.from({ length: 17 }, () => {
			return { pressed: false, value: 0 };
		}),
		axes: [0, 0, 0, 0],
	};
};

const press = (pad, button, value = 1) => {
	pad.buttons[button] = { pressed: value > 0, value };
};

describe("Actions: getAxis, getVector, bindGamepad for any slot", () => {
	let realGetGamepads;
	let pads;
	let bound;

	/** one frame's reading of the pads */
	const poll = () => {
		event.emit(event.GAME_BEFORE_UPDATE, 0);
	};

	const bind = (index, type, code, key, threshold) => {
		input.bindGamepad(index, { type, code, threshold }, key);
		bound.push([index, code, type]);
	};

	/** the left stick on the four directions */
	const bindStick = (index, threshold = 0.1) => {
		bind(index, "axes", AXES.LX, KEY.LEFT, -threshold);
		bind(index, "axes", AXES.LX, KEY.RIGHT, threshold);
		bind(index, "axes", AXES.LY, KEY.UP, -threshold);
		bind(index, "axes", AXES.LY, KEY.DOWN, threshold);
	};

	const bindDPad = (index) => {
		bind(index, "buttons", BUTTONS.LEFT, KEY.LEFT);
		bind(index, "buttons", BUTTONS.RIGHT, KEY.RIGHT);
		bind(index, "buttons", BUTTONS.UP, KEY.UP);
		bind(index, "buttons", BUTTONS.DOWN, KEY.DOWN);
	};

	const vector = (out) => {
		return input.getVector("left", "right", "up", "down", out);
	};

	beforeEach(() => {
		realGetGamepads = navigator.getGamepads;
		pads = [null, null, null, null];
		navigator.getGamepads = () => {
			return pads;
		};
		bound = [];
		for (const [key, action] of ACTIONS) {
			input.bindKey(key, action);
		}
	});

	afterEach(() => {
		pads.fill(null);
		poll();
		for (const [index, code, type] of bound) {
			input.unbindGamepad(index, code, type);
		}
		for (const [key] of ACTIONS) {
			input.triggerKeyEvent(key, false);
			input.unbindKey(key);
		}
		navigator.getGamepads = realGetGamepads;
	});

	describe("getAxis", () => {
		it("reads two keys as -1, 0 or 1", () => {
			expect(input.getAxis("left", "right")).toBe(0);
			input.triggerKeyEvent(KEY.RIGHT, true);
			expect(input.getAxis("left", "right")).toBe(1);
			expect(input.getAxis("right", "left")).toBe(-1);
			input.triggerKeyEvent(KEY.LEFT, true);
			expect(input.getAxis("left", "right")).toBe(0);
			input.triggerKeyEvent(KEY.RIGHT, false);
			expect(input.getAxis("left", "right")).toBe(-1);
		});

		it("is 0 for actions nothing is bound to", () => {
			expect(input.getAxis("nothing", "here")).toBe(0);
		});

		it("does not use up a locked key, nor miss one already read", () => {
			input.bindKey(KEY.RIGHT, "right", true);
			input.triggerKeyEvent(KEY.RIGHT, true);
			expect(input.getAxis("left", "right")).toBe(1);
			expect(input.isKeyPressed("right")).toBe(true);
			expect(input.isKeyPressed("right")).toBe(false);
			expect(input.getAxis("left", "right")).toBe(1);
		});

		it("follows a stick from where its binding presses to the end of its travel", () => {
			pads[0] = makePad();
			bindStick(0, 0.4);
			const read = (value) => {
				pads[0].axes[0] = value;
				poll();
				return input.getAxis("left", "right");
			};
			// deadzone 0.1 and threshold 0.4
			expect(read(0.45)).toBe(0);
			expect(input.keyStatus("right")).toBe(false);
			expect(read(0.75)).toBeCloseTo(0.5, 10);
			expect(input.keyStatus("right")).toBe(true);
			expect(read(1)).toBe(1);
			expect(read(-0.75)).toBeCloseTo(-0.5, 10);
			expect(read(-1)).toBe(-1);
			expect(read(0)).toBe(0);
		});

		it("follows an analog trigger, and a plain button all the way", () => {
			pads[0] = makePad();
			bind(0, "buttons", BUTTONS.R2, KEY.RIGHT);
			press(pads[0], BUTTONS.R2, 0.55);
			poll();
			expect(input.getAxis("left", "right")).toBeCloseTo(0.5, 10);
			press(pads[0], BUTTONS.R2, 1);
			poll();
			expect(input.getAxis("left", "right")).toBe(1);
			// a pad that gives no value for a pressed button
			pads[0].buttons[BUTTONS.R2] = { pressed: true, value: 0 };
			poll();
			expect(input.getAxis("left", "right")).toBe(1);
		});

		it("takes the furthest of a key and a stick", () => {
			pads[0] = makePad();
			bindStick(0);
			pads[0].axes[0] = 0.5;
			poll();
			expect(input.getAxis("left", "right")).toBeLessThan(1);
			input.triggerKeyEvent(KEY.RIGHT, true);
			expect(input.getAxis("left", "right")).toBe(1);
		});

		it("lets the D-pad work beside a stick at rest, or drifting a little", () => {
			pads[0] = makePad();
			bindStick(0);
			bindDPad(0);
			pads[0].axes[0] = 0.15;
			press(pads[0], BUTTONS.RIGHT);
			poll();
			expect(input.getAxis("left", "right")).toBe(1);
		});

		it("is 0 once the pad is unplugged, or its stick unbound", () => {
			pads[0] = makePad();
			bindStick(0);
			pads[0].axes[0] = 1;
			poll();
			expect(input.getAxis("left", "right")).toBe(1);
			const [pad] = pads;
			pads[0] = null;
			poll();
			expect(input.getAxis("left", "right")).toBe(0);
			pads[0] = pad;
			poll();
			expect(input.getAxis("left", "right")).toBe(1);
			input.unbindGamepad(0, AXES.LX, "axes");
			expect(input.getAxis("left", "right")).toBe(0);
		});
	});

	describe("on-screen controls, which lean a stick and press the D-pad as well", () => {
		let virtual;

		beforeEach(() => {
			virtual = makePad("Virtual");
			input.addVirtualGamepad(virtual, 0);
		});

		afterEach(() => {
			input.removeVirtualGamepad(virtual);
		});

		it("give how far the stick leans, not the D-pad's all or nothing", () => {
			bindStick("any");
			bindDPad("any");
			virtual.axes[0] = 0.6;
			press(virtual, BUTTONS.RIGHT);
			poll();
			expect(input.getAxis("left", "right")).toBeCloseTo(0.5, 10);
			expect(vector().x).toBeCloseTo(0.5, 10);
		});

		it("keep a button held while the stick leans", () => {
			// a car: gas on a button, the brake on the stick pulled right down
			bind("any", "buttons", BUTTONS.FACE_1, KEY.UP);
			bind("any", "axes", AXES.LY, KEY.DOWN, 0.7);
			press(virtual, BUTTONS.FACE_1);
			virtual.axes[0] = 0.9;
			virtual.axes[1] = 0.3;
			poll();
			expect(input.getAxis("down", "up")).toBe(1);
			expect(vector().y).toBe(-1);
		});

		it("do not jump to full speed before the stick's binding presses", () => {
			bindStick("any", 0.5);
			bindDPad("any");
			virtual.axes[0] = 0.55;
			press(virtual, BUTTONS.RIGHT);
			poll();
			expect(input.getAxis("left", "right")).toBe(0);
			expect(vector().x).toBe(0);
		});

		it("still press the D-pad for a game that binds that alone", () => {
			bindDPad("any");
			virtual.axes[0] = 0.6;
			press(virtual, BUTTONS.RIGHT);
			poll();
			expect(input.getAxis("left", "right")).toBe(1);
			expect(vector().x).toBe(1);
		});

		it("press a direction beside a real stick that drifts a little", () => {
			pads[0] = makePad();
			bindStick("any");
			bindDPad("any");
			pads[0].axes[0] = 0.12;
			press(virtual, BUTTONS.LEFT);
			poll();
			expect(input.getAxis("left", "right")).toBe(-1);
			expect(vector().x).toBe(-1);
		});

		it("leave a real pad's D-pad alone, in the same slot", () => {
			pads[0] = makePad();
			bindStick("any");
			bindDPad("any");
			press(pads[0], BUTTONS.LEFT);
			virtual.axes[0] = 0.12;
			poll();
			expect(input.getAxis("left", "right")).toBe(-1);
		});
	});

	describe("getVector", () => {
		it("is no longer than 1 on a diagonal", () => {
			input.triggerKeyEvent(KEY.RIGHT, true);
			expect([vector().x, vector().y]).toEqual([1, 0]);
			input.triggerKeyEvent(KEY.UP, true);
			const { x, y } = vector();
			expect(x).toBeCloseTo(Math.SQRT1_2, 10);
			expect(y).toBeCloseTo(-Math.SQRT1_2, 10);
		});

		it("keeps the stick's own direction, near an axis too", () => {
			pads[0] = makePad();
			bindStick(0);
			for (const [x, y] of [
				[0.9, 0.1],
				[-0.5, 0.05],
				[0.3, -0.4],
			]) {
				pads[0].axes = [x, y, 0, 0];
				poll();
				const move = vector();
				expect(Math.atan2(move.y, move.x)).toBeCloseTo(Math.atan2(y, x), 10);
				// deadzone 0.1 and threshold 0.1
				expect(move.length()).toBeCloseTo((Math.hypot(x, y) - 0.2) / 0.8, 10);
			}
		});

		it("ignores a stick inside its deadzone, and one pushed past the end", () => {
			pads[0] = makePad();
			bindStick(0);
			pads[0].axes = [0.12, 0.12, 0, 0];
			poll();
			expect(vector().length()).toBe(0);
			// the corner of a square stick
			pads[0].axes = [1, 1, 0, 0];
			poll();
			expect(vector().length()).toBeCloseTo(1, 10);
		});

		it("reads one axis from a stick and the other from buttons", () => {
			pads[0] = makePad();
			bind(0, "axes", AXES.LX, KEY.LEFT, -0.1);
			bind(0, "axes", AXES.LX, KEY.RIGHT, 0.1);
			bind(0, "buttons", BUTTONS.UP, KEY.UP);
			pads[0].axes[0] = 0.6;
			press(pads[0], BUTTONS.UP);
			poll();
			const { x, y } = vector();
			expect(x / y).toBeCloseTo(-0.5, 10);
		});

		it("writes into the vector it is given", () => {
			const out = new Vector2d(5, 5);
			input.triggerKeyEvent(KEY.DOWN, true);
			expect(vector(out)).toBe(out);
			expect([out.x, out.y]).toEqual([0, 1]);
			input.triggerKeyEvent(KEY.DOWN, false);
			vector(out);
			expect([out.x, out.y]).toEqual([0, 0]);
		});
	});

	describe('bindGamepad("any")', () => {
		it("answers to a pad in any slot, and to one plugged in later", () => {
			bind("any", "buttons", BUTTONS.FACE_1, KEY.SPACE);
			for (const slot of [2, 0, 3]) {
				pads[slot] = makePad();
				press(pads[slot], BUTTONS.FACE_1);
				poll();
				expect(input.keyStatus("jump")).toBe(true);
				expect(input.activeGamepad()).toBe(slot);
				press(pads[slot], BUTTONS.FACE_1, 0);
				poll();
				expect(input.keyStatus("jump")).toBe(false);
			}
		});

		it("holds the action until the last pad lets go of it", () => {
			bind("any", "buttons", BUTTONS.FACE_1, KEY.SPACE);
			pads[0] = makePad("One");
			pads[1] = makePad("Two");
			press(pads[0], BUTTONS.FACE_1);
			press(pads[1], BUTTONS.FACE_1);
			poll();
			press(pads[0], BUTTONS.FACE_1, 0);
			poll();
			expect(input.keyStatus("jump")).toBe(true);
			press(pads[1], BUTTONS.FACE_1, 0);
			poll();
			expect(input.keyStatus("jump")).toBe(false);
		});

		it("gives way to a slot's own binding, until that is unbound", () => {
			for (const own of ["before", "after"]) {
				if (own === "before") {
					input.bindGamepad(
						1,
						{ type: "buttons", code: BUTTONS.FACE_1 },
						KEY.UP,
					);
				}
				bind("any", "buttons", BUTTONS.FACE_1, KEY.SPACE);
				if (own === "after") {
					input.bindGamepad(
						1,
						{ type: "buttons", code: BUTTONS.FACE_1 },
						KEY.UP,
					);
				}
				pads[1] = makePad();
				press(pads[1], BUTTONS.FACE_1);
				poll();
				expect([input.keyStatus("up"), input.keyStatus("jump")]).toEqual([
					true,
					false,
				]);
				input.unbindGamepad(1, BUTTONS.FACE_1);
				// held as it was unbound: let go of
				expect(input.keyStatus("up")).toBe(false);
				poll();
				expect(input.keyStatus("jump")).toBe(true);
				pads[1] = null;
				poll();
			}
		});

		it("gives way one side of an axis at a time", () => {
			bind("any", "axes", AXES.LX, KEY.LEFT, -0.1);
			bind("any", "axes", AXES.LX, KEY.RIGHT, 0.1);
			bind(0, "axes", AXES.LX, KEY.UP, 0.1);
			pads[0] = makePad();
			pads[0].axes[0] = 1;
			poll();
			expect([input.keyStatus("up"), input.keyStatus("right")]).toEqual([
				true,
				false,
			]);
			pads[0].axes[0] = -1;
			poll();
			expect([input.keyStatus("up"), input.keyStatus("left")]).toEqual([
				false,
				true,
			]);
		});

		it("is unbound from every slot at once, a slot's own bindings kept", () => {
			bind("any", "buttons", BUTTONS.FACE_1, KEY.SPACE);
			bind("any", "axes", AXES.LX, KEY.RIGHT, 0.1);
			bind(0, "buttons", BUTTONS.FACE_2, KEY.UP);
			pads[0] = makePad();
			pads[2] = makePad();
			press(pads[2], BUTTONS.FACE_1);
			pads[0].axes[0] = 1;
			press(pads[0], BUTTONS.FACE_2);
			poll();
			expect(input.keyStatus("jump")).toBe(true);
			input.unbindGamepad("any", BUTTONS.FACE_1);
			input.unbindGamepad("any", AXES.LX, "axes");
			expect(input.keyStatus("jump")).toBe(false);
			expect(input.keyStatus("right")).toBe(false);
			poll();
			expect(input.keyStatus("jump")).toBe(false);
			expect(input.keyStatus("right")).toBe(false);
			expect(input.keyStatus("up")).toBe(true);
		});

		it("needs an action, and a slot bound by its number to unbind by it", () => {
			expect(() => {
				input.bindGamepad("any", { type: "buttons", code: 0 }, KEY.F9);
			}).toThrow(/no action/);
			bind("any", "buttons", BUTTONS.FACE_1, KEY.SPACE);
			pads[7] = makePad();
			poll();
			expect(() => {
				input.unbindGamepad(7, BUTTONS.FACE_1);
			}).toThrow(/no bindings for gamepad 7/);
			pads.length = 4;
		});
	});

	it("lets go of a button bound again while it is held", () => {
		pads[0] = makePad();
		bind(0, "buttons", BUTTONS.FACE_1, KEY.SPACE);
		press(pads[0], BUTTONS.FACE_1);
		poll();
		expect(input.keyStatus("jump")).toBe(true);
		bind(0, "buttons", BUTTONS.FACE_1, KEY.UP);
		poll();
		expect([input.keyStatus("jump"), input.keyStatus("up")]).toEqual([
			false,
			true,
		]);
	});
});

describe("isKeyJustPressed", () => {
	let app;
	/** what each update of the watcher saw */
	let seen;

	class Watcher extends Renderable {
		constructor() {
			super(0, 0, 1, 1);
			this.alwaysUpdate = true;
		}

		update() {
			seen.push(input.isKeyJustPressed("jump"));
			return false;
		}
	}

	const down = (key = KEY.SPACE) => {
		input.triggerKeyEvent(key, true);
	};
	const up = (key = KEY.SPACE) => {
		input.triggerKeyEvent(key, false);
	};
	/** updates of the running game, one by one */
	const update = (count = 1) => {
		seen = [];
		for (let i = 0; i < count; i++) {
			app._updateOnce(0);
		}
		return seen;
	};

	beforeEach(async () => {
		app = new Application(32, 32, {
			parent: "screen",
			renderer: video.CANVAS,
		});
		await app.init();
		state.stop();
		app.world.addChild(new Watcher());
		input.bindKey(KEY.SPACE, "jump");
		input.bindKey(KEY.X, "jump");
		update();
	});

	afterEach(() => {
		up();
		up(KEY.X);
		input.unbindKey(KEY.SPACE);
		input.unbindKey(KEY.X);
		app.destroy();
	});

	it("is true for one update, however long the key is held", () => {
		down();
		expect(update(3)).toEqual([true, false, false]);
		// what the keyboard sends while a key is held
		down();
		down();
		expect(update(2)).toEqual([false, false]);
		up();
		expect(update()).toEqual([false]);
		down();
		expect(update(2)).toEqual([true, false]);
	});

	it("sees a press shorter than a frame", () => {
		down();
		up();
		expect(input.isKeyPressed("jump")).toBe(false);
		expect(update(2)).toEqual([true, false]);
	});

	it("counts the action, not the keys: a second one held is no new press", () => {
		down();
		update();
		down(KEY.X);
		expect(update()).toEqual([false]);
		up();
		up(KEY.X);
		down(KEY.X);
		expect(update()).toEqual([true]);
	});

	it("gives everything that asks during an update the same answer", () => {
		const other = new Watcher();
		app.world.addChild(other);
		// pressed by the game, in the middle of an update
		const presser = new Watcher();
		presser.update = () => {
			down();
			return false;
		};
		app.world.addChild(presser, 0.5);
		expect(update()).toEqual([false, false]);
		app.world.removeChildNow(presser);
		expect(update()).toEqual([true, true]);
		expect(update()).toEqual([false, false]);
	});

	it("works with a locked key, before and after it is read", () => {
		input.bindKey(KEY.SPACE, "jump", true);
		down();
		expect(input.isKeyPressed("jump")).toBe(true);
		expect(update(2)).toEqual([true, false]);
	});

	it("does not see a press made while the game was paused", () => {
		state.restart();
		state.pause();
		down();
		state.resume();
		state.stop();
		expect(update()).toEqual([false]);
	});

	it("does not see the press that resumes the game", () => {
		state.restart();
		state.pause();
		const listener = () => {
			state.resume();
		};
		event.on(event.KEYDOWN, listener);
		down();
		event.off(event.KEYDOWN, listener);
		expect(state.isPaused()).toBe(false);
		state.stop();
		expect(update()).toEqual([false]);
		up();
		down();
		expect(update()).toEqual([true]);
	});

	it("pauses and resumes with one key, a press at a time", () => {
		state.restart();
		const stage = state.current();
		const { update: own } = stage;
		stage.update = () => {
			if (input.isKeyJustPressed("jump")) {
				if (state.isPaused()) {
					state.resume();
				} else {
					state.pause();
				}
			}
			return false;
		};
		const pausedAfter = () => {
			down();
			update();
			up();
			const after = state.isPaused();
			update(3);
			// and it does not change its mind
			expect(state.isPaused()).toBe(after);
			return after;
		};
		expect([pausedAfter(), pausedAfter(), pausedAfter()]).toEqual([
			true,
			false,
			true,
		]);
		stage.update = own;
		state.resume();
		state.stop();
	});

	it("does not see, in a stage, the press that left the one before", async () => {
		class Next extends Stage {}
		state.set(state.PLAY, new Next());
		const started = new Promise((resolve) => {
			event.once(event.STATE_CHANGE, resolve);
		});
		down();
		state.change(state.PLAY, true);
		await started;
		state.stop();
		app.world.addChild(new Watcher());
		expect(update().at(-1)).toBe(false);
	});

	it("tells each application on the page once", async () => {
		const other = new Application(32, 32, {
			parent: "screen",
			renderer: video.CANVAS,
		});
		down();
		expect(update()).toEqual([true]);
		other._pressesSeen = app._pressesSeen - 1;
		seen = [];
		const { world } = app;
		other.world = world;
		other._updateOnce(0);
		expect(seen).toEqual([true]);
		expect(update()).toEqual([false]);
	});

	it("is false for an action with no key, or one bound again since", () => {
		expect(input.isKeyJustPressed("nothing")).toBe(false);
		down();
		input.bindKey(KEY.SPACE, "jump");
		expect(update()).toEqual([false]);
	});
});
