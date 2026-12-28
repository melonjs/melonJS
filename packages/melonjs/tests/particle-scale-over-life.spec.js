/**
 * The scale of a particle over its life, from its start scale to its end scale.
 *
 * A particle that grows had its start scale divided by what is left of its
 * life, so one that starts at 0 stayed at 0 and was never drawn, whatever its
 * end scale. Popping in from nothing is an ordinary effect, and 0 is in the
 * range the Particle Editor offers for the start scale.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Application, boot, ParticleEmitter, video } from "../src/index.js";

describe("particle scale over life", () => {
	let app;

	beforeAll(async () => {
		boot();
		app = new Application(64, 64, {
			parent: "screen",
			renderer: video.CANVAS,
			scale: "1.0",
		});
		await app.init();
	});

	afterEach(() => {
		app.world.reset();
	});

	afterAll(() => {
		app?.destroy();
	});

	/** one particle with a 1000 ms life, at rest */
	const launch = (start, end) => {
		const emitter = new ParticleEmitter(32, 32, {
			width: 1,
			height: 1,
			speed: 0,
			speedVariation: 0,
			minLife: 1000,
			maxLife: 1000,
			minStartScale: start,
			maxStartScale: start,
			minEndScale: end,
			maxEndScale: end,
		});
		app.world.addChild(emitter);
		emitter.burstParticles(1);
		return emitter.getChildren()[0];
	};

	/** its scale at 100 ms, 200 ms... up to 900 ms */
	const scalesOf = (particle) => {
		const scales = [];
		for (let i = 0; i < 9; i++) {
			particle.update(100);
			// not rotated: the first entry of its matrix is the scale
			scales.push(particle.currentTransform.val[0]);
		}
		return scales;
	};

	const expectScales = (particle, expected) => {
		const scales = scalesOf(particle);
		expected.forEach((scale, i) => {
			expect(scales[i]).toBeCloseTo(scale, 5);
		});
	};

	it("grows from 0 to its end scale", () => {
		expectScales(launch(0, 2), [0.2, 0.4, 0.6, 0.8, 1, 1.2, 1.4, 1.6, 1.8]);
	});

	it("covers an area once it has grown from 0", () => {
		const particle = launch(0, 1);
		// the built-in square, 8 pixels wide by default
		for (let i = 0; i < 5; i++) {
			particle.update(100);
		}
		expect(particle.getBounds().width).toBeCloseTo(4, 5);
		expect(particle.getBounds().height).toBeCloseTo(4, 5);
	});

	it("shrinks to 0 as evenly", () => {
		expectScales(launch(2, 0), [1.8, 1.6, 1.4, 1.2, 1, 0.8, 0.6, 0.4, 0.2]);
	});

	it("stays at 0 when it starts and ends there", () => {
		expectScales(launch(0, 0), new Array(9).fill(0));
	});

	it("grows from any other scale as before, up to its end scale", () => {
		expectScales(launch(0.5, 2), [
			0.5 / 0.9,
			0.5 / 0.8,
			0.5 / 0.7,
			0.5 / 0.6,
			1,
			0.5 / 0.4,
			0.5 / 0.3,
			2,
			2,
		]);
	});
});
