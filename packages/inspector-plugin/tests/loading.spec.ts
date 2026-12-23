import { Application, Camera2d, Stage, state, video } from "melonjs";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	onTestFinished,
	vi,
} from "vitest";
import { InspectorPlugin } from "../src/index.ts";
import { cleanUp } from "./helpers/lifecycle.ts";

// A game asks for its loading screen on the next turn of the event loop, so
// an inspector reopened after a reload (a file changed, another renderer)
// has paused it before: the loading screen would load nothing.
describe("a pause around a loading screen", () => {
	const GAME = state.USER + 21;
	let app: Application;
	let inspector: InspectorPlugin;

	// a state, as the game changes to it, without its run loop
	const change = (to: number): void => {
		state.change(to, true);
		state.stop();
	};
	const frame = (): void => {
		app.repaint();
		app.draw();
	};

	beforeAll(async () => {
		app = new Application(320, 200, {
			parent: document.body,
			renderer: video.CANVAS,
		});
		await app.init();
		state.set(GAME, new Stage({ cameraClass: Camera2d }));
		change(GAME);
	});
	afterAll(() => {
		app.destroy();
	});
	beforeEach(() => {
		inspector = new InspectorPlugin({}, app);
		inspector.open();
		expect(state.isPaused()).toBe(true);
	});
	afterEach(() => {
		cleanUp(inspector);
		change(GAME);
	});

	it("is over once the game has drawn a frame of its own", () => {
		const loading = () => inspector.query.overview().loading;
		inspector.close();
		expect(loading()).toBe(false);
		change(state.LOADING);
		frame();
		expect(loading()).toBe(true);
		// nothing of the game was updated yet
		change(GAME);
		expect(loading()).toBe(true);
		frame();
		expect(loading()).toBe(false);
		// paused before its first frame, it has none coming
		change(state.LOADING);
		expect(loading()).toBe(true);
		change(GAME);
		state.pause();
		expect(loading()).toBe(false);
		state.resume();
	});

	it("lets the loading screen load, and pauses the game once it is down", () => {
		change(state.LOADING);
		expect(state.isPaused()).toBe(false);
		change(GAME);
		frame();
		expect(state.isPaused()).toBe(true);
		// closing gives the game back running, as it was before the inspector
		inspector.close();
		expect(state.isPaused()).toBe(false);
	});

	it("waits for the cameras' effects to end, so as not to pause behind them", () => {
		change(state.LOADING);
		change(GAME);
		// a transition's cover coming down
		app.viewport.fadeOut("#fff", 250);
		frame();
		expect(state.isPaused()).toBe(false);
		for (const effect of [...app.viewport.cameraEffects]) {
			app.viewport.removeCameraEffect(effect);
		}
		frame();
		expect(state.isPaused()).toBe(true);
	});

	it("waits a second at most", () => {
		change(state.LOADING);
		change(GAME);
		app.viewport.fadeOut("#fff", 60000);
		onTestFinished(() => {
			for (const effect of [...app.viewport.cameraEffects]) {
				app.viewport.removeCameraEffect(effect);
			}
		});
		frame();
		expect(state.isPaused()).toBe(false);
		const now = performance.now();
		const later = vi.spyOn(performance, "now").mockReturnValue(now + 1500);
		try {
			frame();
		} finally {
			later.mockRestore();
		}
		expect(state.isPaused()).toBe(true);
	});

	it("leaves the game running where the inspector is closed before it is loaded", () => {
		change(state.LOADING);
		inspector.close();
		change(GAME);
		frame();
		expect(state.isPaused()).toBe(false);
	});
});
