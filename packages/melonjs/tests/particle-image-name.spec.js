import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	loader,
	ParticleEmitter,
	video,
} from "../src/index.js";

const image = (name, width) => {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = 8;
	return { name, type: "image", src: canvas.toDataURL("image/png") };
};

describe("a particle emitter's image by its name", () => {
	let app;

	beforeAll(async () => {
		boot();
		app = new Application(100, 100, {
			parent: "screen",
			renderer: video.CANVAS,
		});
		await app.init();
		await loader.load(image("particle-name-a", 16));
		await loader.load(image("particle-name-b", 24));
	});

	afterAll(() => {
		loader.unload(image("particle-name-a", 16));
		loader.unload(image("particle-name-b", 24));
	});

	const emit = (emitter) => {
		app.world.addChild(emitter);
		emitter.burstParticles(1);
		const particle = emitter.getChildren()[0];
		app.world.removeChildNow(emitter, true);
		return particle.image;
	};

	it("draws the image loaded under the name", () => {
		const emitter = new ParticleEmitter(0, 0, { image: "particle-name-a" });
		expect(emitter.settings.image).toBe(loader.getImage("particle-name-a"));
		expect(emit(emitter)).toBe(loader.getImage("particle-name-a"));
	});

	it("does not change the settings it was given", () => {
		const settings = Object.freeze({ image: "particle-name-a" });
		expect(() => {
			return new ParticleEmitter(0, 0, settings);
		}).not.toThrow();
	});

	it("takes a name given later, to reset() or to the settings", () => {
		const emitter = new ParticleEmitter(0, 0);
		emitter.reset({ image: "particle-name-b" });
		expect(emitter.settings.image).toBe(loader.getImage("particle-name-b"));
		emitter.settings.image = "particle-name-a";
		expect(emit(emitter)).toBe(loader.getImage("particle-name-a"));
	});

	it("cuts a named sheet into frames", () => {
		const emitter = new ParticleEmitter(0, 0, {
			image: "particle-name-b",
			framewidth: 8,
			frameheight: 8,
		});
		expect(emitter._particleFrames).toHaveLength(3);
	});

	it("says so when nothing is loaded under the name, and keeps its settings", () => {
		expect(() => {
			return new ParticleEmitter(0, 0, { image: "nothing" });
		}).toThrow(/'nothing' image not found/);
		const emitter = new ParticleEmitter(0, 0, { image: "particle-name-a" });
		expect(() => {
			emitter.reset({ image: "nothing", speed: 99 });
		}).toThrow(/'nothing' image not found/);
		expect(emitter.settings.image).toBe(loader.getImage("particle-name-a"));
		expect(emitter.settings.speed).not.toBe(99);
	});
});
