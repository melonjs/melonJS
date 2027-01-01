import {
	afterAll,
	afterEach,
	beforeAll,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { getSoundOrThrow } from "../src/audio/state.ts";
import { audio } from "../src/index.js";
import {
	AMPLITUDE,
	expectLevel,
	level,
	loadClip,
	settle,
	startEngine,
	stopEngine,
} from "./helpers/audio-output.js";

/**
 * A volume for the music and one for the effects, under the global one: the
 * two sliders of an options screen.
 */
describe("the volumes of the music and of the effects", () => {
	beforeAll(startEngine);
	afterAll(stopEngine);

	afterEach(() => {
		vi.restoreAllMocks();
		audio.stop();
		audio.stopTrack();
		audio.unloadAll();
		audio.setVolume(1);
		audio.setVolume(1, "music");
		audio.setVolume(1, "effects");
		audio.unmuteAll();
	});

	it("reads back what it was set to, brought between 0 and 1", () => {
		expect(audio.getVolume("music")).toBe(1);
		expect(audio.getVolume("effects")).toBe(1);
		audio.setVolume(0.3, "music");
		expect(audio.getVolume("music")).toBe(0.3);
		expect(audio.getVolume("effects")).toBe(1);
		expect(audio.getVolume()).toBe(1);
		audio.setVolume(7, "music");
		expect(audio.getVolume("music")).toBe(1);
		audio.setVolume(-1, "effects");
		expect(audio.getVolume("effects")).toBe(0);
	});

	it("refuses a channel that does not exist", () => {
		expect(() => {
			audio.setVolume(0.5, "sfx");
		}).toThrow(/no audio channel "sfx"/);
		expect(() => {
			audio.getVolume("sfx");
		}).toThrow(/no audio channel "sfx"/);
	});

	it("the music slider moves the track and leaves the effects", async () => {
		await loadClip("ch-theme");
		await loadClip("ch-hit");
		audio.playTrack("ch-theme");
		audio.play("ch-hit", true);
		await settle();
		expectLevel(level(), AMPLITUDE * 2);
		audio.setVolume(0.5, "music");
		expectLevel(level(), AMPLITUDE * 1.5);
		audio.setVolume(0, "music");
		expectLevel(level(), AMPLITUDE);
	});

	it("the effects slider moves what plays and what comes next", async () => {
		await loadClip("ch-theme2");
		await loadClip("ch-hit2");
		audio.playTrack("ch-theme2");
		audio.play("ch-hit2", true);
		await settle();
		audio.setVolume(0.5, "effects");
		expectLevel(level(), AMPLITUDE * 1.5);
		audio.play("ch-hit2", true);
		await settle();
		expectLevel(level(), AMPLITUDE * 2);
	});

	it("multiplies with the global volume and the sound's own", async () => {
		await loadClip("ch-mix");
		audio.setVolume(0.5);
		audio.setVolume(0.5, "music");
		audio.playTrack("ch-mix", 0.5);
		await settle();
		expectLevel(level(), AMPLITUDE * 0.125);
	});

	it("a voice used again for an effect leaves the music's volume", async () => {
		await loadClip("ch-same");
		const track = audio.playTrack("ch-same");
		await settle();
		audio.stopTrack();
		audio.setVolume(0, "music");
		audio.play("ch-same", true);
		await settle();
		expect(getSoundOrThrow("ch-same")._soundById(track)).toBe(null);
		expectLevel(level(), AMPLITUDE);
	});

	it("keeps the track on the music's volume through a pause and a resume", async () => {
		await loadClip("ch-pause");
		audio.playTrack("ch-pause");
		await settle();
		audio.pauseTrack();
		audio.resumeTrack();
		await settle();
		audio.setVolume(0.25, "music");
		expectLevel(level(), AMPLITUDE * 0.25);
		// stopped by its name, resumeTrack starts it again
		audio.stop("ch-pause");
		audio.resumeTrack();
		await settle();
		expectLevel(level(), AMPLITUDE * 0.25);
	});

	it("applies to streamed clips, which have no gain node", async () => {
		await loadClip("ch-stream", { stream: true });
		const id = audio.playTrack("ch-stream", 0.8);
		await settle();
		const element = () => {
			return getSoundOrThrow("ch-stream")._soundById(id)._node;
		};
		expect(element()).toBeInstanceOf(HTMLAudioElement);
		audio.setVolume(0.5, "music");
		expect(element().volume).toBeCloseTo(0.4, 5);
		audio.setVolume(0.5);
		expect(element().volume).toBeCloseTo(0.2, 5);
		audio.setVolume(0, "effects");
		expect(element().volume).toBeCloseTo(0.2, 5);
	});

	describe("pitchVariation on play", () => {
		const rateOf = (id) => {
			return getSoundOrThrow("ch-coin")._soundById(id)._rate;
		};

		it("moves the rate by that much at most, around the one asked", async () => {
			await loadClip("ch-coin");
			const random = vi.spyOn(Math, "random");
			random.mockReturnValue(0);
			expect(
				rateOf(audio.play("ch-coin", { pitchVariation: 0.1 })),
			).toBeCloseTo(0.9);
			// the highest it can give
			random.mockReturnValue(1 - 2 ** -53);
			expect(
				rateOf(audio.play("ch-coin", { pitchVariation: 0.1, rate: 2 })),
			).toBeCloseTo(2.2);
			expect(
				rateOf(audio.playRandom(["ch-coin"], { pitchVariation: 0.2 })),
			).toBeCloseTo(1.2);
			// and one played without it is back to normal
			expect(rateOf(audio.play("ch-coin"))).toBe(1);
		});
	});
});
