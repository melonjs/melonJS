/**
 * Gradients: the sky, and all there is in it.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Gradient, math, Polygon, type Renderer } from "melonjs";
import {
	createGlow,
	drawGlow,
	forMoods,
	HORIZON,
	Layer,
	MIST,
	withColors,
} from "./layer";
import { type Mood, PALETTES } from "./palette";

/** The sky: a gradient for each mood, which does not change. */
export class Sky extends Layer {
	private skies!: Record<Mood, Gradient>;

	protected override prepare(renderer: Renderer) {
		this.skies = forMoods((mood) =>
			withColors(
				renderer.createLinearGradient(0, 0, 0, HORIZON),
				PALETTES[mood].sky,
			),
		);
	}

	override draw(renderer: Renderer) {
		this.drawMoods(renderer, (mood) => {
			renderer.setColor(this.skies[mood]);
			renderer.fillRect(0, 0, this.width, HORIZON);
		});
	}
}

export class Stars extends Layer {
	private readonly stars = Array.from({ length: 160 }, () => ({
		x: Math.random(),
		y: Math.random() ** 1.5 * HORIZON,
		size: math.randomFloat(0.8, 2.4),
		phase: math.randomFloat(0, 6),
	}));

	override draw(renderer: Renderer) {
		const alpha = renderer.getGlobalAlpha() * this.day.amountOf("night");
		if (alpha === 0) {
			return;
		}
		renderer.setColor("#ffffff");
		for (const { x, y, size, phase } of this.stars) {
			const twinkle = 0.6 + 0.4 * Math.sin(this.time * 2 + phase);
			renderer.setGlobalAlpha(alpha * twinkle);
			renderer.fillRect(x * this.width, y, size, size);
		}
	}
}

/** Curtains of light, each made of tall soft rays side by side. */
export class Aurora extends Layer {
	private rays!: Gradient[];

	protected override prepare(renderer: Renderer) {
		this.rays = ["60, 255, 170", "70, 190, 255", "190, 110, 255"].map((rgb) =>
			createGlow(renderer, rgb, 0.3),
		);
		this.blendMode = "additive";
	}

	override draw(renderer: Renderer) {
		const alpha = renderer.getGlobalAlpha() * this.day.amountOf("night");
		if (alpha === 0) {
			return;
		}
		this.rays.forEach((ray, curtain) => {
			const time = this.time * 0.25 + curtain * 2;
			for (let x = 0; x < this.width + 60; x += 34) {
				const fold = Math.sin(x / 190 + time) + Math.sin(x / 83 - time * 1.7);
				const light = 0.55 + 0.45 * Math.sin(x / 120 - time * 2.3);
				renderer.setGlobalAlpha(alpha * light);
				drawGlow(
					renderer,
					ray,
					x + fold * 24,
					150 + curtain * 26 + fold * 26,
					120,
					330 - curtain * 40,
				);
			}
		});
	}
}

/** The sun, its rays and its halo, and the moon that takes its place. */
export class SunAndMoon extends Layer {
	private halo!: Gradient;
	private moonlight!: Gradient;
	private ray!: Gradient;
	private readonly beam = new Polygon(0, 0, [
		{ x: 0, y: 0 },
		{ x: 420, y: -22 },
		{ x: 420, y: 22 },
	]);
	private skylight!: Gradient;
	private sun!: Gradient;
	private moon!: Gradient;

	protected override prepare(renderer: Renderer) {
		this.halo = createGlow(renderer, "255, 214, 140", 0.8);
		this.moonlight = createGlow(renderer, "170, 195, 255", 0.5);
		this.ray = withColors(renderer.createRadialGradient(0, 0, 30, 0, 0, 420), [
			"rgba(255, 236, 190, 0.22)",
			"rgba(255, 236, 190, 0)",
		]);
		this.sun = withColors(renderer.createRadialGradient(0, 0, 0, 0, 0, 44), [
			"#ffffff",
			"#fff6cf",
			"#ffd566",
		]);
		this.skylight = withColors(
			renderer.createRadialGradient(0, 0, 0, 0, 0, 700),
			[
				"rgba(255, 226, 170, 0.45)",
				"rgba(255, 190, 150, 0.12)",
				"rgba(255, 190, 150, 0)",
			],
		);
		// lit from its top left
		this.moon = withColors(
			renderer.createRadialGradient(-12, -12, 2, -4, -4, 40),
			["#ffffff", "#e4eaff", "#8c9bd0"],
		);
	}

	override draw(renderer: Renderer) {
		const sun = this.day.orbit();
		if (sun.y < HORIZON + 60) {
			this.drawSkylight(renderer, sun);
			drawGlow(renderer, this.halo, sun.x, sun.y, 520);
			renderer.save();
			renderer.translate(sun.x, sun.y);
			renderer.setColor(this.sun);
			renderer.fillEllipse(0, 0, 44, 44);
			this.drawRays(renderer);
			renderer.restore();
		}
		const moon = this.day.orbit(0.5);
		if (moon.y < HORIZON + 60) {
			drawGlow(renderer, this.moonlight, moon.x, moon.y, 380);
			renderer.save();
			renderer.translate(moon.x, moon.y);
			renderer.setColor(this.moon);
			renderer.fillEllipse(0, 0, 32, 32);
			renderer.restore();
		}
	}

	/** The whole sky is lighter around the sun: this gradient moves with it. */
	private drawSkylight(renderer: Renderer, { x, y }: { x: number; y: number }) {
		renderer.save();
		renderer.translate(x, y);
		renderer.setColor(this.skylight);
		renderer.fillRect(-x, -y, this.width, HORIZON);
		renderer.restore();
	}

	private drawRays(renderer: Renderer) {
		renderer.setColor(this.ray);
		renderer.rotate(this.time * 0.06);
		for (let i = 0; i < 12; i++) {
			renderer.save();
			renderer.rotate((i / 12) * Math.PI * 2);
			renderer.scale(1, 1 + 0.5 * Math.sin(this.time * 0.7 + i * 2));
			renderer.fill(this.beam);
			renderer.restore();
		}
	}
}

/** Clouds of a few soft lights each, which cross the sky. */
export class Clouds extends Layer {
	private puffs!: Record<Mood, Gradient>;
	private readonly clouds = Array.from({ length: 7 }, (_, i) => ({
		x: i / 7 + math.randomFloat(-0.05, 0.05),
		y: math.randomFloat(90, 290),
		speed: math.randomFloat(0.004, 0.009),
		puffs: Array.from({ length: 9 }, (__, j) => ({
			x: (j - 4) * 34,
			y: math.randomFloat(-14, 14),
			size: math.randomFloat(130, 210) * (1 - Math.abs(j - 4) / 7),
		})),
	}));

	protected override prepare(renderer: Renderer) {
		this.puffs = forMoods((mood) =>
			createGlow(
				renderer,
				PALETTES[mood].cloud,
				mood === "night" ? 0.08 : 0.32,
				MIST,
			),
		);
	}

	override draw(renderer: Renderer) {
		const room = this.width + 500;
		for (const { x, y, speed, puffs } of this.clouds) {
			const left = math.wrap(x + this.time * speed, 0, 1) * room - 250;
			this.drawMoods(renderer, (mood) => {
				for (const puff of puffs) {
					drawGlow(
						renderer,
						this.puffs[mood],
						left + puff.x,
						y + puff.y,
						puff.size,
						puff.size * 0.6,
					);
				}
			});
		}
	}
}
