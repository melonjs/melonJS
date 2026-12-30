/**
 * The sky and the ground: two gradients that meet at the horizon.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Camera3d, Gradient, Renderable, type Renderer } from "melonjs";
import { computeHorizonY } from "./horizonMath";

/** a gradient from top to bottom, one unit tall */
function vertical(stops: [number, string][]) {
	const gradient = new Gradient("linear", [0, 0, 0, 1]);
	for (const [offset, color] of stops) {
		gradient.addColorStop(offset, color);
	}
	return gradient;
}

// how far they go past the screen, for no corner to show when it banks
const PAD = 200;

export class SkyGradient extends Renderable {
	private readonly sky = vertical([
		[0, "#0d1442"], // deep blue
		[0.55, "#4a2a82"], // purple
		[0.85, "#d4476a"], // pink
		[1, "#ff9c4a"], // orange, at the horizon
	]);

	// many close browns: two would show bands
	private readonly ground = vertical([
		[0, "#2a1408"],
		[0.18, "#3b1d10"],
		[0.38, "#562a18"],
		[0.58, "#754023"],
		[0.8, "#9b5230"],
		[1, "#b8623c"],
	]);

	constructor() {
		super(0, 0, 1, 1);
		this.alwaysUpdate = true;
	}

	override draw(renderer: Renderer, viewport: Camera3d) {
		const horizon = computeHorizonY(viewport, renderer.height);
		this.fill(renderer, this.sky, -PAD, horizon);
		this.fill(renderer, this.ground, horizon, renderer.height + PAD);
	}

	/** Stretched to its place, a gradient never changes: it is painted once. */
	private fill(
		renderer: Renderer,
		gradient: Gradient,
		top: number,
		bottom: number,
	) {
		renderer.save();
		renderer.translate(0, top);
		renderer.scale(1, bottom - top);
		renderer.setColor(gradient);
		renderer.fillRect(-PAD, 0, renderer.width + PAD * 2, 1);
		renderer.restore();
	}
}
