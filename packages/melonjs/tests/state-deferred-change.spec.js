import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	loader,
	Stage,
	state,
	video,
} from "../src/index.js";

/**
 * A `state.change()` with no transition is made on the next turn of the
 * event loop, unless forced. A later change cancels it, so the last change
 * asked for wins: a forced change used to be undone by the one asked for
 * before it. The loader's switch to the loading screen, deferred while
 * assets already loaded completed at once, landed after the game had
 * started PLAY in its callback, and reset its world.
 */
describe("a change of state that another follows before it is made", () => {
	const A = state.USER + 1;
	const B = state.USER + 2;
	let app;
	let resets;

	/** a turn of the event loop, and a little more, for deferred switches */
	const turn = () => {
		return new Promise((resolve) => {
			setTimeout(resolve, 20);
		});
	};

	/**
	 * a stage that writes down, in `resets`, each time it is built
	 * @param {string} name - what it writes
	 * @returns {Stage} the stage
	 */
	const stage = (name) => {
		return new Stage({
			onResetEvent: () => {
				resets.push(name);
			},
		});
	};

	beforeEach(async () => {
		boot();
		app = new Application(320, 240, {
			parent: "screen",
			scale: "auto",
			renderer: video.CANVAS,
		});
		await app.init();
		// each test from the default state (the state module outlives an
		// application, so the last test's state is still running)
		state.change(state.DEFAULT, true);
		await turn();
		resets = [];
		state.set(A, stage("a"));
		state.set(B, stage("b"));
	});

	afterEach(() => {
		app?.destroy();
	});

	it("ends on a change made at once, the earlier one never made", async () => {
		state.change(A);
		state.change(B, true);
		await turn();
		expect(state.isCurrent(B)).toBe(true);
		expect(resets).toEqual(["b"]);
	});

	it("ends on the last of two deferred changes, the first never made", async () => {
		state.change(A);
		state.change(B);
		await turn();
		expect(state.isCurrent(B)).toBe(true);
		expect(resets).toEqual(["b"]);
	});

	it("makes a deferred change no other follows", async () => {
		state.change(A);
		expect(state.isCurrent(A)).toBe(false);
		await turn();
		expect(state.isCurrent(A)).toBe(true);
		expect(resets).toEqual(["a"]);
	});

	it("still makes a deferred change when the current state is asked for after it", async () => {
		expect(state.isCurrent(state.DEFAULT)).toBe(true);
		state.change(A);
		// ignored, as with a transition: it is the state already running
		state.change(state.DEFAULT);
		await turn();
		expect(state.isCurrent(A)).toBe(true);
	});

	it("starts PLAY from a preload of loaded assets, not the loading screen", async () => {
		state.set(state.PLAY, stage("play"));
		const pixel = {
			name: "deferred-change-pixel",
			type: "image",
			src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
		};
		await loader.preload([pixel], undefined, false);
		// loaded already: this preload completes before its switch to the
		// loading screen would have been made
		loader.preload([pixel], () => {
			state.change(state.PLAY, true);
		});
		await turn();
		await turn();
		expect(state.isCurrent(state.PLAY)).toBe(true);
		expect(state.isCurrent(state.LOADING)).toBe(false);
		expect(resets).toEqual(["play"]);
	});
});
