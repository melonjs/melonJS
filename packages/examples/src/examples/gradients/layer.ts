/**
 * Gradients: what every part of the landscape is made from.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { event, type Gradient, Renderable } from "melonjs";
import type { Day } from "./day";
import { MOODS, type Mood } from "./palette";

export type Renderer = Parameters<Renderable["draw"]>[0];

/** the view is always this tall, and as wide as the window */
export const HEIGHT = 720;
/** where the lake meets the mountains */
export const HORIZON = 450;

/** A part of the landscape, as wide as the view. */
export abstract class Layer extends Renderable {
	/** in seconds */
	protected time = 0;

	constructor(protected readonly day: Day) {
		super(0, 0, 1, HEIGHT);
		this.anchorPoint.set(0, 0);
	}

	/** Make what does not change from one frame to the next. */
	protected prepare?(renderer: Renderer): void;

	override onActivateEvent() {
		this.fit();
		event.on(event.VIEWPORT_ONRESIZE, this.fit, this);
	}

	override onDeactivateEvent() {
		event.off(event.VIEWPORT_ONRESIZE, this.fit, this);
	}

	private fit() {
		this.resize(this.parentApp.viewport.width, HEIGHT);
		this.prepare?.(this.parentApp.renderer);
	}

	override update(dt: number) {
		this.time += dt / 1000;
		return true;
	}

	/** Draw in the colors of the moment: from one mood fading into the next. */
	protected drawMoods(renderer: Renderer, draw: (mood: Mood) => void) {
		const { from, to, amount } = this.day.mix;
		const alpha = renderer.getGlobalAlpha();
		if (from === to) {
			draw(from);
			return;
		}
		// what is under the second one, for both to add up to `alpha`
		const over = alpha * amount;
		renderer.setGlobalAlpha((alpha - over) / (1 - over));
		draw(from);
		renderer.setGlobalAlpha(over);
		draw(to);
		renderer.setGlobalAlpha(alpha);
	}
}

/** Give a gradient its colors, evenly spaced. */
export const withColors = (gradient: Gradient, colors: string[]) => {
	colors.forEach((color, i) => {
		gradient.addColorStop(i / (colors.length - 1), color);
	});
	return gradient;
};

/** One of something for each mood. */
export const forMoods = <T>(make: (mood: Mood) => T) => {
	return Object.fromEntries(MOODS.map((mood) => [mood, make(mood)])) as Record<
		Mood,
		T
	>;
};

/** how fast a light fades from its middle to its edge */
const LIGHT = [1, 0.45, 0.16, 0.04, 0];
export const MIST = [1, 0.85, 0.5, 0.15, 0];

/** A soft round light, of a radius of 100 around the origin: scale it. */
export const createGlow = (
	renderer: Renderer,
	rgb: string,
	strength = 1,
	fade = LIGHT,
) => {
	const glow = renderer.createRadialGradient(0, 0, 0, 0, 0, 100);
	return withColors(
		glow,
		fade.map((a) => `rgba(${rgb}, ${a * strength})`),
	);
};

/** Draw one of those lights. */
export const drawGlow = (
	renderer: Renderer,
	glow: Gradient,
	x: number,
	y: number,
	width: number,
	height = width,
) => {
	renderer.save();
	renderer.translate(x, y);
	renderer.scale(width / 200, height / 200);
	renderer.setColor(glow);
	renderer.fillRect(-100, -100, 200, 200);
	renderer.restore();
};
