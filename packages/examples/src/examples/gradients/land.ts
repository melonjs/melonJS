/**
 * Gradients: the mountains, the lake and its shore.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { Color, type Gradient, math, Polygon } from "melonjs";
import type { Day } from "./day";
import {
	createGlow,
	drawGlow,
	forMoods,
	HEIGHT,
	HORIZON,
	Layer,
	type Renderer,
	withColors,
} from "./layer";
import { type Mood, PALETTES } from "./palette";

/** how many rows of mountains there are, the farthest first */
const ROWS = 5;

/** The outline of a row of mountains, from the left to the right. */
const createRidge = (row: number, width: number) => {
	const high = 215 - row * 38;
	const wide = 1 + row * 0.35;
	const count = Math.ceil(width / 10) + 2;
	const tops = Array.from({ length: count }, (_, i) => {
		const x = i * 10;
		const at = (x / 330) * wide + row * 7.3;
		// high tops, with smaller ones on their sides
		const shape =
			(1 - Math.abs(Math.sin(at))) * 0.6 +
			(1 - Math.abs(Math.sin(at * 2.7 + 1))) * 0.28 +
			(1 - Math.abs(Math.sin(at * 7.1 + 2))) * 0.1;
		return { x, y: -high * (0.18 + shape * 0.82) };
	});
	return new Polygon(0, 0, [
		{ x: count * 10, y: 0 },
		{ x: 0, y: 0 },
		{ x: 0, y: -1 },
		...tops,
	]);
};

/** Paler with the distance, and with the mist at their feet. */
export class Mountains extends Layer {
	private rows: { ridge: Polygon; colors: Record<Mood, Gradient> }[] = [];

	protected override prepare(renderer: Renderer) {
		this.rows = Array.from({ length: ROWS }, (_, row) => ({
			ridge: createRidge(row, this.width),
			colors: forMoods((mood) => {
				const [far, near] = PALETTES[mood].mountains;
				const color = new Color().parseCSS(far);
				color.lerp(new Color().parseCSS(near), row / (ROWS - 1));
				const mist = color.clone().lerp(new Color().parseCSS(far), 0.55);
				return withColors(renderer.createLinearGradient(0, -190, 0, 0), [
					color.toRGBA(),
					color.toRGBA(),
					mist.toRGBA(),
				]);
			}),
		}));
	}

	override draw(renderer: Renderer) {
		renderer.translate(0, HORIZON);
		this.drawRows(renderer);
	}

	/** Upside down, and shorter, for the lake. */
	drawReflection(renderer: Renderer) {
		renderer.save();
		renderer.translate(0, HORIZON);
		renderer.scale(1, -0.7);
		this.drawRows(renderer);
		renderer.restore();
	}

	private drawRows(renderer: Renderer) {
		for (const { ridge, colors } of this.rows) {
			this.drawMoods(renderer, (mood) => {
				renderer.setColor(colors[mood]);
				renderer.fill(ridge);
			});
		}
	}
}

export class Lake extends Layer {
	private waters!: Record<Mood, Gradient>;
	private sunlight!: Gradient;
	private moonlight!: Gradient;
	private ripple!: Gradient;
	private readonly ripples = Array.from({ length: 70 }, () => ({
		x: Math.random(),
		// closer to one another far away
		depth: Math.random() ** 1.6,
		phase: math.randomFloat(0, 6),
	}));

	constructor(
		day: Day,
		private readonly mountains: Mountains,
	) {
		super(day);
	}

	protected override prepare(renderer: Renderer) {
		this.waters = forMoods((mood) =>
			withColors(
				renderer.createLinearGradient(0, HORIZON, 0, HEIGHT),
				PALETTES[mood].lake,
			),
		);
		this.sunlight = createGlow(renderer, "255, 226, 160", 0.9);
		this.moonlight = createGlow(renderer, "190, 210, 255", 0.6);
		this.ripple = createGlow(renderer, "255, 255, 255", 0.35);
	}

	override draw(renderer: Renderer) {
		const alpha = renderer.getGlobalAlpha();
		renderer.clipRect(0, HORIZON, this.width, HEIGHT - HORIZON);
		// the mountains are seen through the water
		this.drawWater(renderer);
		this.mountains.drawReflection(renderer);
		renderer.setGlobalAlpha(alpha * 0.6);
		this.drawWater(renderer);
		renderer.setGlobalAlpha(alpha);

		for (const { x, depth, phase } of this.ripples) {
			drawGlow(
				renderer,
				this.ripple,
				x * this.width + Math.sin(this.time * 0.4 + phase) * 30,
				HORIZON + 4 + depth * 260,
				(60 + depth * 240) * (0.7 + 0.3 * Math.sin(this.time + phase)),
				2 + depth * 5,
			);
		}
		this.drawPath(renderer, this.day.orbit(), this.sunlight);
		this.drawPath(renderer, this.day.orbit(0.5), this.moonlight);
	}

	private drawWater(renderer: Renderer) {
		this.drawMoods(renderer, (mood) => {
			renderer.setColor(this.waters[mood]);
			renderer.fillRect(0, HORIZON, this.width, HEIGHT - HORIZON);
		});
	}

	/** The light of the sun or the moon, broken by the waves. */
	private drawPath(
		renderer: Renderer,
		{ x, y }: { x: number; y: number },
		light: Gradient,
	) {
		const strength = math.clamp((HORIZON + 40 - y) / 90, 0, 1);
		if (strength === 0) {
			return;
		}
		renderer.setBlendMode("additive");
		renderer.setGlobalAlpha(strength * renderer.getGlobalAlpha());
		for (let i = 0; i < 24; i++) {
			const depth = (i / 24) ** 1.5;
			const wave = Math.sin(this.time * 2.2 + i * 1.9);
			drawGlow(
				renderer,
				light,
				x + wave * (4 + depth * 22),
				HORIZON + 4 + depth * 250,
				(70 + depth * 190) * (0.75 + 0.25 * Math.sin(this.time * 3 + i * 2.7)),
				7 + depth * 16,
			);
		}
	}
}

/** A pine, from its foot: branches up one side, then down the other. */
const createPine = (x: number, height: number) => {
	const steps = 7;
	const right = Array.from({ length: steps }, (_, i) => {
		const level = -height * (0.1 + (0.9 * i) / steps);
		const width = height * 0.2 * (1 - i / steps);
		return [
			{ x: width, y: level },
			{ x: width * 0.5, y: level - (height * 0.75) / steps },
		];
	}).flat();
	const left = right.map((point) => ({ x: -point.x, y: point.y })).reverse();
	return new Polygon(x, HEIGHT + 6, [
		{ x: -3, y: 0 },
		{ x: 3, y: 0 },
		{ x: 3, y: -height * 0.1 },
		...right,
		{ x: 0, y: -height },
		...left,
	]);
};

/** Dark pines on both sides, for the rest to look far away. */
export class Shore extends Layer {
	private pines: Polygon[] = [];
	private bark!: Gradient;
	private grass!: Gradient;
	private firefly!: Gradient;
	private readonly fireflies = Array.from({ length: 26 }, () => ({
		x: Math.random(),
		y: math.randomFloat(500, 700),
		phase: math.randomFloat(0, 6),
	}));

	protected override prepare(renderer: Renderer) {
		const { width } = this;
		this.pines = [
			[0.01, 330],
			[0.055, 250],
			[0.1, 290],
			[0.15, 170],
			[0.86, 190],
			[0.905, 300],
			[0.95, 240],
			[0.99, 350],
		].map(([x, height]) => createPine(x * width, height));
		this.bark = withColors(renderer.createLinearGradient(0, -350, 0, 0), [
			"#16283a",
			"#0a1424",
			"#04070f",
		]);
		this.grass = withColors(
			renderer.createLinearGradient(0, HEIGHT - 60, 0, HEIGHT),
			["#0d1a2a", "#03060c"],
		);
		this.firefly = createGlow(renderer, "214, 255, 120");
	}

	override draw(renderer: Renderer) {
		const alpha = renderer.getGlobalAlpha();
		renderer.setColor(this.bark);
		for (const pine of this.pines) {
			renderer.fill(pine);
		}
		renderer.setColor(this.grass);
		renderer.fillEllipse(0, HEIGHT + 20, this.width * 0.3, 62);
		renderer.fillEllipse(this.width, HEIGHT + 20, this.width * 0.3, 62);

		if (this.day.darkness > 0) {
			renderer.setBlendMode("additive");
			for (const { x, y, phase } of this.fireflies) {
				const time = this.time * 0.6 + phase;
				const light = Math.max(0, Math.sin(time * 2.6));
				renderer.setGlobalAlpha(alpha * this.day.darkness * light);
				drawGlow(
					renderer,
					this.firefly,
					x * this.width + Math.sin(time) * 50,
					y + Math.sin(time * 1.7) * 24,
					26,
				);
			}
		}
	}
}
