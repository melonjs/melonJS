import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
} from "vitest";
import { audioEngine } from "../src/audio/backend/core.ts";
import { getSoundOrThrow } from "../src/audio/state.ts";
import { audio, state } from "../src/index.js";
import {
	AMPLITUDE,
	expectLevel,
	level,
	loadClip,
	makeWavDataUrl,
	settle,
	startEngine,
	stopEngine,
	wait,
} from "./helpers/audio-output.js";

/**
 * `audio.pauseAll()` stops everything that is playing where it is, and
 * `audio.resumeAll()` goes on with that, and with nothing else. The level is
 * what the engine makes audible (see `helpers/audio-output.js`).
 */
describe("pauseAll / resumeAll", () => {
	beforeAll(startEngine);
	afterAll(stopEngine);

	beforeEach(async () => {
		await loadClip("pa-music", {}, 3);
		await loadClip("pa-engine", {}, 3);
		await loadClip("pa-click", {}, 3);
	});
	afterEach(() => {
		audio.resumeAll();
		audio.stop();
		audio.stopTrack();
		audio.unloadAll();
	});

	it("pauses the music and the effects, and goes on with each voice from where it was", async () => {
		const music = audio.playTrack("pa-music");
		const engine = audio.play("pa-engine", { loop: true, volume: 0.5 });
		const other = audio.play("pa-engine", { loop: true, volume: 0.5 });
		await wait(120);
		expectLevel(level(), AMPLITUDE * 2);

		audio.pauseAll();
		expectLevel(level(), 0);
		for (const [name, id] of [
			["pa-music", music],
			["pa-engine", engine],
			["pa-engine", other],
		]) {
			expect(audio.playing(name, id)).toBe(false);
		}
		const at = getSoundOrThrow("pa-engine")._soundById(engine);
		// (a test's audio clock stands still: put it further on)
		at._seek = 1.25;

		audio.resumeAll();
		await settle();
		expectLevel(level(), AMPLITUDE * 2);
		expect(audio.playing("pa-music", music)).toBe(true);
		expect(audio.playing("pa-engine", other)).toBe(true);
		// the same voice, not another
		expect(getSoundOrThrow("pa-engine")._soundById(engine)).toBe(at);
		expect(at._loop).toBe(true);
		expect(at._seek).toBe(1.25);
	});

	it("leaves paused what was paused before", async () => {
		const music = audio.playTrack("pa-music");
		const engine = audio.play("pa-engine", { loop: true });
		await settle();
		audio.pauseTrack();
		audio.pauseAll();
		audio.resumeAll();
		await settle();
		expect(audio.playing("pa-music", music)).toBe(false);
		expect(audio.playing("pa-engine", engine)).toBe(true);
		expectLevel(level(), AMPLITUDE);
	});

	it("lets what is played afterwards be heard", async () => {
		audio.play("pa-engine", { loop: true });
		audio.pauseAll();
		audio.play("pa-click");
		await settle();
		expectLevel(level(), AMPLITUDE);
		audio.resumeAll();
		await settle();
		expectLevel(level(), AMPLITUDE * 2);
	});

	it("pauses more when called again, and goes on with all of it at once", async () => {
		const engine = audio.play("pa-engine", { loop: true });
		audio.pauseAll();
		const click = audio.play("pa-click");
		await settle();
		audio.pauseAll();
		expectLevel(level(), 0);
		audio.resumeAll();
		await settle();
		expect(audio.playing("pa-engine", engine)).toBe(true);
		expect(audio.playing("pa-click", click)).toBe(true);
		// and no more than once
		audio.pause("pa-click");
		audio.resumeAll();
		await settle();
		expect(audio.playing("pa-click", click)).toBe(false);
	});

	it("waits for everyone who asked, in any order", async () => {
		const engine = audio.play("pa-engine", { loop: true });
		await settle();
		for (const [first, second] of [
			[undefined, "ad"],
			["ad", undefined],
		]) {
			audio.pauseAll();
			audio.pauseAll("ad");
			audio.resumeAll(first);
			await settle();
			expect(audio.playing("pa-engine", engine)).toBe(false);
			audio.resumeAll(second);
			await settle();
			expect(audio.playing("pa-engine", engine)).toBe(true);
		}
		// one that asked for nothing has nothing to give back
		audio.pauseAll();
		audio.resumeAll("ad");
		await settle();
		expect(audio.playing("pa-engine", engine)).toBe(false);
		audio.resumeAll();
	});

	it("does not bring back what was stopped, unloaded or ended meanwhile", async () => {
		audio.play("pa-engine", { loop: true });
		audio.play("pa-click");
		audio.playTrack("pa-music");
		await settle();
		audio.pauseAll();
		audio.stop("pa-engine");
		audio.stopTrack();
		audio.unload("pa-click");
		audio.resumeAll();
		await settle();
		expectLevel(level(), 0);
		await loadClip("pa-click");
	});

	describe("beside the functions that pause one sound", () => {
		let music;
		let engine;
		beforeEach(async () => {
			music = audio.playTrack("pa-music");
			engine = audio.play("pa-engine", { loop: true });
			await settle();
		});
		const playing = async () => {
			await settle();
			return {
				music: audio.playing("pa-music", music),
				engine: audio.playing("pa-engine", engine),
				level: Math.round(level() / AMPLITUDE),
			};
		};

		it("leaves paused the music paused meanwhile, until resumeTrack", async () => {
			audio.pauseAll();
			audio.pauseTrack();
			audio.resumeAll();
			expect(await playing()).toEqual({ music: false, engine: true, level: 1 });
			audio.resumeTrack();
			expect(await playing()).toEqual({ music: true, engine: true, level: 2 });
		});

		it("leaves paused the sound paused meanwhile, one voice of it or all", async () => {
			const other = audio.play("pa-engine", { loop: true });
			audio.pauseAll();
			audio.pause("pa-engine", engine);
			audio.resumeAll();
			expect(await playing()).toEqual({ music: true, engine: false, level: 2 });
			expect(audio.playing("pa-engine", other)).toBe(true);
			audio.pauseAll();
			audio.pause("pa-engine");
			audio.resumeAll();
			expect(await playing()).toEqual({ music: true, engine: false, level: 1 });
			expect(audio.playing("pa-engine", other)).toBe(false);
		});

		it("does not play twice the music resumed meanwhile", async () => {
			audio.pauseAll();
			audio.resumeTrack();
			expect(await playing()).toEqual({ music: true, engine: false, level: 1 });
			audio.resumeAll();
			expect(await playing()).toEqual({ music: true, engine: true, level: 2 });
		});

		it("goes on with the new track alone when the music changed meanwhile", async () => {
			audio.pauseAll();
			const next = audio.playTrack("pa-click");
			expect(await playing()).toEqual({
				music: false,
				engine: false,
				level: 1,
			});
			audio.resumeAll();
			expect(await playing()).toEqual({ music: false, engine: true, level: 2 });
			expect(audio.playing("pa-click", next)).toBe(true);
		});

		it("undoes its own part alone with state.pause(true), in any order", async () => {
			const steps = {
				pauseAll: audio.pauseAll,
				resumeAll: audio.resumeAll,
				pause: () => {
					state.pause(true);
				},
				resume: () => {
					state.resume(true);
				},
			};
			for (const order of [
				["pauseAll", "pause", "resumeAll", "resume"],
				["pauseAll", "pause", "resume", "resumeAll"],
				["pause", "pauseAll", "resumeAll", "resume"],
				["pause", "pauseAll", "resume", "resumeAll"],
			]) {
				for (const step of order.slice(0, 2)) {
					steps[step]();
				}
				expect(state.isPaused(), order.join()).toBe(true);
				expect((await playing()).level, order.join()).toBe(0);
				for (const step of order.slice(2)) {
					steps[step]();
				}
				expect(await playing(), order.join()).toEqual({
					music: true,
					engine: true,
					level: 2,
				});
			}
		});
	});

	it("does nothing when nothing plays, or nothing was paused", async () => {
		audio.resumeAll();
		audio.pauseAll();
		audio.resumeAll();
		await settle();
		expectLevel(level(), 0);
	});

	it("holds a clip that is still loading, and starts it once resumed", async () => {
		const loaded = new Promise((resolve) => {
			audio.load({ name: "pa-late", src: makeWavDataUrl(3) }, resolve);
		});
		const id = audio.play("pa-late", { loop: true });
		audio.pauseAll();
		await loaded;
		await settle();
		expectLevel(level(), 0);
		audio.resumeAll();
		await settle();
		expect(audio.playing("pa-late", id)).toBe(true);
		expectLevel(level(), AMPLITUDE);
	});

	describe("before the browser lets the page be heard", () => {
		let state;
		beforeEach(() => {
			state = audioEngine.state;
			audioEngine.state = "suspended";
			// a browser that waits for the player: no answer until then
			audio.getAudioContext().resume = () => {
				return new Promise(() => {});
			};
		});
		// the player's first gesture
		const unlock = async () => {
			audioEngine.state = "running";
			for (const sound of audioEngine.sounds) {
				sound._emit("resume");
			}
			await settle();
		};
		afterEach(() => {
			audioEngine.state = state;
			audio.getAudioContext().resume = () => {
				return Promise.resolve();
			};
		});

		it("holds what waits to start, whichever comes first", async () => {
			const music = audio.playTrack("pa-music");
			audio.pauseAll();
			await unlock();
			expectLevel(level(), 0);
			audio.resumeAll();
			await settle();
			expect(audio.playing("pa-music", music)).toBe(true);
			expectLevel(level(), AMPLITUDE);
		});

		it("starts it with the gesture when it was resumed before", async () => {
			const music = audio.playTrack("pa-music");
			audio.pauseAll();
			audio.resumeAll();
			await unlock();
			expect(audio.playing("pa-music", music)).toBe(true);
			expectLevel(level(), AMPLITUDE);
		});

		it("leaves paused the music that was paused while it waited", async () => {
			const music = audio.playTrack("pa-music");
			audio.pauseTrack();
			audio.pauseAll();
			audio.resumeAll();
			await unlock();
			expect(audio.playing("pa-music", music)).toBe(false);
			expectLevel(level(), 0);
		});
	});
});
