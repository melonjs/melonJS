/**
 * The game's sounds while the inspector has it paused: they stop with it,
 * and go on with it. Heard for real: the page is clicked first, as a browser
 * asks for before it plays anything.
 */
import {
	Application,
	audio,
	Camera2d,
	event,
	Renderable,
	Stage,
	state,
	video,
} from "melonjs";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
} from "vitest";
import { userEvent } from "vitest/browser";
import { InspectorPlugin } from "../src/index.ts";
import { wait } from "./helpers/dom.ts";
import { cleanUp, forgetInspector } from "./helpers/lifecycle.ts";

/** two seconds of silence, as a WAV file */
function silence(): string {
	const rate = 8000;
	const bytes = new Uint8Array(44 + rate * 4);
	const view = new DataView(bytes.buffer);
	const text = (at: number, letters: string): void => {
		for (let i = 0; i < letters.length; i++) {
			bytes[at + i] = letters.charCodeAt(i);
		}
	};
	text(0, "RIFF");
	view.setUint32(4, bytes.length - 8, true);
	text(8, "WAVEfmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, rate, true);
	view.setUint32(28, rate * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	text(36, "data");
	view.setUint32(40, rate * 4, true);
	return `data:audio/wav;base64,${btoa(String.fromCharCode(...bytes))}`;
}

describe("the game's sounds", () => {
	const GAME = state.USER + 31;
	let app: Application;
	let inspector: InspectorPlugin;
	let engine: number;

	const play = (): Element | null => document.querySelector(".mji-run");
	const running = (): boolean => audio.playing("engine", engine);

	beforeAll(async () => {
		app = new Application(320, 200, {
			parent: document.body,
			renderer: video.CANVAS,
		});
		await app.init();
		state.set(GAME, new Stage({ cameraClass: Camera2d }));
		state.change(GAME, true);
		audio.init("wav");
		for (const name of ["engine", "bump"]) {
			await new Promise<void>((resolve, reject) => {
				audio.load({ name, src: silence() }, resolve, reject);
			});
		}
		await userEvent.click(document.body);
	});
	afterAll(() => {
		audio.unloadAll();
		app.destroy();
	});
	beforeEach(async () => {
		inspector = new InspectorPlugin({}, app);
		engine = audio.play("engine", { loop: true });
		await expect.poll(running).toBe(true);
	});
	afterEach(() => {
		cleanUp(inspector);
		if (state.isPaused()) {
			state.resume();
		}
		audio.stop();
	});

	it("stop when it opens, and go on when it closes", async () => {
		inspector.open();
		expect(running()).toBe(false);
		inspector.close();
		await expect.poll(running).toBe(true);
	});

	it("stop and go on with the toolbar's Play and Pause", async () => {
		inspector.open();
		(play() as HTMLElement).click();
		await expect.poll(running).toBe(true);
		(play() as HTMLElement).click();
		expect(state.isPaused()).toBe(true);
		expect(running()).toBe(false);
	});

	it("go on when the game itself runs again", async () => {
		inspector.open();
		state.resume();
		await expect.poll(running).toBe(true);
	});

	it("play on when it opens without pausing the game", () => {
		cleanUp(inspector);
		inspector = new InspectorPlugin({ pause: false }, app);
		inspector.open();
		expect(running()).toBe(true);
	});

	it("play on in a game that was paused already: its menu's music", () => {
		state.pause();
		inspector.open();
		expect(running()).toBe(true);
		inspector.close();
		expect(state.isPaused()).toBe(true);
		expect(running()).toBe(true);
	});

	it("stay silent when the game had silenced them itself", async () => {
		// a menu over a game that goes on
		audio.pauseAll();
		inspector.open();
		inspector.close();
		await wait(100);
		expect(running()).toBe(false);
		audio.resumeAll();
		await expect.poll(running).toBe(true);
	});

	it("started by a stepped frame, wait for the game to run", async () => {
		// the stage's loop is what steps
		await wait(50);
		inspector.open();
		let bump = 0;
		const bumps = (): void => {
			bump = audio.play("bump");
			event.off(event.GAME_UPDATE, bumps);
		};
		event.on(event.GAME_UPDATE, bumps);
		expect(inspector.step(3)).toBe(true);
		expect(bump).toBeGreaterThan(0);
		expect([running(), audio.playing("bump", bump)]).toEqual([false, false]);
		inspector.close();
		await expect.poll(() => audio.playing("bump", bump)).toBe(true);
		expect(running()).toBe(true);
	});

	it("stop for a query that steps or traces the running game", async () => {
		const { query } = inspector;
		await wait(50);
		expect(query.step(2, { pause: true })).toBe(true);
		expect(running()).toBe(false);
		expect(query.step(1, { resume: true })).toBe(true);
		await expect.poll(running).toBe(true);
		const car = app.world.addChild(new Renderable(0, 0, 10, 10));
		car.name = "car";
		query.trace(query.find({ name: "car" })[0].id, ["pos.x"], 2);
		expect(state.isPaused()).toBe(true);
		expect(running()).toBe(false);
	});
});

afterAll(forgetInspector);
