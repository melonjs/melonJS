/**
 * melonJS — 3D Platformer: the sky.
 *
 * A `Camera3d` clears to one flat colour, so the sky is a renderable of its
 * own: a `floating` one, drawn in screen space behind the whole scene, filled
 * with a gradient the renderer makes (`createLinearGradient`).
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	type CanvasRenderer,
	type Gradient,
	Renderable,
	type WebGLRenderer,
} from "melonjs";
import { SKY_HORIZON, SKY_TOP } from "../constants/look";

export class Sky extends Renderable {
	private gradient: Gradient | null = null;
	private gradientHeight = 0;

	constructor() {
		super(0, 0, 1, 1);
		// screen space: the camera's turn and perspective do not apply
		this.floating = true;
		this.anchorPoint.set(0, 0);
	}

	override draw(renderer: CanvasRenderer | WebGLRenderer) {
		const { width, height } = renderer;
		// made once, and again when the view is resized
		if (this.gradient === null || this.gradientHeight !== height) {
			this.gradient = renderer.createLinearGradient(0, 0, 0, height);
			this.gradient.addColorStop(0, SKY_TOP);
			this.gradient.addColorStop(0.75, SKY_HORIZON);
			this.gradient.addColorStop(1, SKY_HORIZON);
			this.gradientHeight = height;
		}
		renderer.setColor(this.gradient);
		renderer.fillRect(0, 0, width, height);
	}
}
