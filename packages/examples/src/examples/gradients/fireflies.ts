/**
 * Gradients: the fireflies, particles which are a small gradient each.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	CanvasRenderTarget,
	event,
	ParticleEmitter,
	type Renderer,
} from "melonjs";
import type { Day } from "./day";
import { createGlow } from "./layer";

const SIZE = 32;

/** A soft round light, for the particles to give it its color. */
const paintLight = (renderer: Renderer) => {
	const target = new CanvasRenderTarget(SIZE, SIZE, { transparent: true });
	const context = target.context as CanvasRenderingContext2D;
	context.scale(SIZE / 200, SIZE / 200);
	context.fillStyle = createGlow(renderer, "255, 255, 255").toCanvasGradient(
		context,
	);
	context.translate(100, 100);
	context.fillRect(-100, -100, 200, 200);
	return target.canvas;
};

export class Fireflies extends ParticleEmitter {
	constructor(
		renderer: Renderer,
		private readonly day: Day,
	) {
		super(0, 600, {
			height: 190,
			image: paintLight(renderer),
			// they light up twice, black being no light at all
			tintOverLife: ["#000", "#d6ff78", "#000", "#d6ff78", "#000"],
			blendMode: "additive",
			totalParticles: 40,
			maxParticles: 1,
			frequency: 150,
			minLife: 4000,
			maxLife: 7000,
			angleVariation: Math.PI,
			speed: 0.3,
			speedVariation: 0.2,
			minEndScale: 1,
			maxEndScale: 1,
		});
	}

	override onActivateEvent() {
		super.onActivateEvent();
		this.fit();
		event.on(event.VIEWPORT_ONRESIZE, this.fit, this);
		this.streamParticles();
	}

	override onDeactivateEvent() {
		event.off(event.VIEWPORT_ONRESIZE, this.fit, this);
		super.onDeactivateEvent();
	}

	private fit() {
		this.pos.x = 0;
		this.resize(this.parentApp.viewport.width, this.height);
	}

	override update(dt: number) {
		this.setOpacity(this.day.amountOf("night"));
		return super.update(dt);
	}
}
