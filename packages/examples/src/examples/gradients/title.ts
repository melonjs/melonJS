/**
 * Gradients: the title and the time, letters filled with gradients too.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	BitmapText,
	DropShadowEffect,
	event,
	type Gradient,
	ShineEffect,
	timer,
} from "melonjs";
import type { Day } from "./day";
import { forMoods, withColors } from "./layer";
import { type Mood, PALETTES } from "./palette";

const NAMES: Record<Mood, string> = {
	night: "Night",
	dawn: "Dawn",
	day: "Day",
	dusk: "Dusk",
};

/** A label in the middle of the view, in the colors of the moment. */
abstract class Label extends BitmapText {
	private colors!: Record<Mood, Gradient>;
	/** its width at full size */
	private readonly fullWidth: number;

	constructor(
		protected readonly day: Day,
		y: number,
		font: string,
		text: string,
	) {
		super(0, y, { font, text, textAlign: "center", textBaseline: "middle" });
		this.floating = true;
		this.fullWidth = this.metrics.width;
	}

	override onActivateEvent() {
		this.addPostEffect(
			new DropShadowEffect(this.parentApp.renderer, {
				offsetX: 0,
				offsetY: 4,
				opacity: 0.35,
			}),
		);
		this.fit();
		event.on(event.VIEWPORT_ONRESIZE, this.fit, this);
	}

	override onDeactivateEvent() {
		event.off(event.VIEWPORT_ONRESIZE, this.fit, this);
	}

	/** In the middle, and smaller when the view is not wide enough. */
	private fit() {
		const { renderer, viewport } = this.parentApp;
		this.pos.x = viewport.width / 2;
		this.resize(Math.min(1, (viewport.width * 0.9) / this.fullWidth));
		this.colors = forMoods((mood) =>
			withColors(
				renderer.createLinearGradient(0, 0, 0, this.metrics.height),
				PALETTES[mood].text,
			),
		);
	}

	override update(dt: number) {
		const color = this.colors[this.day.mood];
		if (this.fillGradient !== color) {
			this.fillStyle = color;
		}
		return super.update(dt);
	}
}

export class Title extends Label {
	private shine!: ShineEffect;

	constructor(day: Day) {
		super(day, 96, "fredoka-title", "GRADIENTS");
	}

	override onActivateEvent() {
		this.shine = new ShineEffect(this.parentApp.renderer, {
			speed: 0.25,
			width: 0.12,
		});
		this.addPostEffect(this.shine);
		super.onActivateEvent();
	}

	override update(dt: number) {
		this.shine.setTime(timer.getTime() / 1000);
		super.update(dt);
		return true;
	}
}

export class Clock extends Label {
	constructor(day: Day) {
		super(day, 176, "fredoka-small", "00:00  Night");
	}

	override update(dt: number) {
		// every ten minutes
		const minutes = Math.floor(this.day.now * 144) * 10;
		const hour = String(Math.floor(minutes / 60)).padStart(2, "0");
		const minute = String(minutes % 60).padStart(2, "0");
		this.setText(`${hour}:${minute}  ${NAMES[this.day.mood]}`);
		return super.update(dt);
	}
}
