/**
 * Gradients: the time of the day, which all the others follow.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */

import type { Application, Pointer } from "melonjs";
import { event, input, math, Tween } from "melonjs";
import { HORIZON } from "./layer";
import { MOODS, type Mood } from "./palette";

/** how long a day takes, in milliseconds */
const LENGTH = 60000;

/** How much of each mood there is, every hour and a half from midnight. */
const MOMENTS: Record<Mood, number[]> = {
	night: [1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1],
	dawn: [0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
	day: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0],
	dusk: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0],
};

export class Day {
	/** 0 at midnight, 0.5 at noon, and more than 1 the day after */
	time: number;
	private readonly clock = new Tween(this);
	private dragged = false;
	private lastX = 0;

	constructor(
		private readonly app: Application,
		start: number,
	) {
		this.time = start;
		this.run();
		// drag the sky to change the time
		input.registerPointerEvent("pointerdown", app.viewport, this.grab);
		input.registerPointerEvent("pointermove", app.viewport, this.drag);
		event.on(event.POINTERUP, this.release);
	}

	destroy() {
		this.clock.stop();
		input.releasePointerEvent("pointerdown", this.app.viewport);
		input.releasePointerEvent("pointermove", this.app.viewport);
		event.off(event.POINTERUP, this.release);
	}

	/** from 0 (midnight) to 1 (the next one) */
	get now() {
		return math.wrap(this.time, 0, 1);
	}

	/** How much of a mood there is, from 0 to 1. */
	amountOf(mood: Mood) {
		return math.lerpArray(MOMENTS[mood], this.now);
	}

	/** The mood there is the most of. */
	get mood() {
		return MOODS.reduce((most, mood) =>
			this.amountOf(mood) > this.amountOf(most) ? mood : most,
		);
	}

	/**
	 * Where the sun or the moon is, on its way over the lake.
	 * @param late - half a day for the moon, which rises as the sun sets
	 */
	orbit(late = 0) {
		const angle = (this.now - 0.25 - late) * Math.PI * 2;
		const { width } = this.app.viewport;
		return {
			x: width * (0.5 - Math.cos(angle) * 0.4),
			// at its highest below the title
			y: HORIZON + 30 - Math.sin(angle) * 210,
		};
	}

	private run() {
		this.clock
			.stop()
			.to(
				{ time: this.time + 1 },
				{ duration: LENGTH, repeat: Infinity, autoStart: true },
			);
	}

	private readonly grab = ({ gameScreenX }: Pointer) => {
		this.clock.stop();
		this.dragged = true;
		this.lastX = gameScreenX;
	};

	private readonly drag = ({ gameScreenX }: Pointer) => {
		if (this.dragged) {
			// the sun crosses the sky in half a day
			this.time += (gameScreenX - this.lastX) / this.app.viewport.width / 2;
			this.lastX = gameScreenX;
		}
	};

	private readonly release = () => {
		if (this.dragged) {
			this.dragged = false;
			this.time = this.now;
			this.run();
		}
	};
}
