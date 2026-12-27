/**
 * Raptor Rush: the colors of the picture come apart for a moment, in a crash.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { ChromaticAberrationEffect, type Renderer, Tween } from "melonjs";

/** how far apart they start, in pixels */
const DISTANCE = 10;
/** how long they take to come together, in milliseconds */
const DURATION = 500;

export class ColorSplit extends ChromaticAberrationEffect {
	private readonly colors = { apart: 0 };
	private readonly joining = new Tween(this.colors)
		.onUpdate(() => {
			this.setOffset(this.colors.apart);
		})
		.onComplete(() => {
			this.enabled = false;
		});

	constructor(renderer: Renderer) {
		super(renderer, { offset: 0 });
		// it costs nothing until it is needed
		this.enabled = false;
	}

	start() {
		this.enabled = true;
		this.colors.apart = DISTANCE;
		this.joining
			.stop()
			.to({ apart: 0 }, { duration: DURATION, autoStart: true });
	}
}
