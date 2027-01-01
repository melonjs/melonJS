/**
 * melonJS — Solitaire: the title and a button, before the first deal.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	BitmapText,
	device,
	type GlyphEffect,
	math,
	Tween,
	UIPanel,
} from "melonjs";
import { BOLD_FONT, PANEL_WIDTH } from "../constants";
import { Title } from "./title";

const TITLE_SIZE = 13;
const TITLE_WIDTH = 900;
const BUTTON_WIDTH = 440;
const BUTTON_HEIGHT = 92;
const GAP = 64;

// the button breathes: wider, then taller, so that it looks soft
const BREATH_TIME = 550;
const BREATH = 0.035;
/** and shakes its head from time to time, to be noticed, in milliseconds */
const WIGGLE_PAUSE = 2000;
const WIGGLE_TIME = 600;
const WIGGLES = 2;
const WIGGLE_ANGLE = math.degToRad(4);

const LEAVING_TIME = 250;

/** A wave that runs through the letters. */
const wave: GlyphEffect = (out, { index, time }) => {
	out.offsetY = Math.sin(time / 180 - index * 0.55) * 5;
};

/** The red button that cannot wait to be pressed. */
class DealButton extends UIPanel {
	/** held down */
	isPressed = false;
	private squeeze = 0;
	/** from -1, taller, to 1, wider */
	private breath = -1;
	/** goes from 1 to 0 as it shakes its head */
	private wiggle = 1;

	constructor() {
		super(0, 0, {
			width: BUTTON_WIDTH,
			height: BUTTON_HEIGHT,
			fillColor: "#d1655b",
			borderColor: "#ffffff",
			borderWidth: 4,
			shadowColor: "#00000090",
			shadowOffsetY: 12,
			radius: 24,
			blocking: false,
		});
		const label = new BitmapText(BUTTON_WIDTH / 2, BUTTON_HEIGHT / 2, {
			font: BOLD_FONT,
			size: 4,
			fillStyle: "#ffffff",
			textAlign: "center",
			textBaseline: "middle",
			text: `${device.isMobile ? "TAP" : "CLICK"} TO DEAL`,
			glyphEffect: wave,
		});
		this.addChild(label);
	}

	override onActivateEvent() {
		super.onActivateEvent();
		new Tween(this)
			.to(
				{ breath: 1 },
				{
					duration: BREATH_TIME,
					easing: Tween.Easing.Sinusoidal.InOut,
					yoyo: true,
					repeat: Infinity,
				},
			)
			.start();
		new Tween(this)
			.to(
				{ wiggle: 0 },
				{ duration: WIGGLE_TIME, repeat: Infinity, repeatDelay: WIGGLE_PAUSE },
			)
			.start();
	}

	override update(dt: number) {
		this.squeeze = math.damp(
			this.squeeze,
			this.isPressed ? 1 : 0,
			25,
			dt / 1000,
		);
		const breath = this.breath * BREATH;
		const swing = Math.sin(this.wiggle * WIGGLES * math.TAU) * this.wiggle;
		const angle = swing * WIGGLE_ANGLE;
		const size = 1 - this.squeeze * 0.1;
		// around its middle
		this.currentTransform
			.identity()
			.translate(this.width / 2, this.height / 2)
			.rotate(angle)
			.scale(size * (1 + breath), size * (1 - breath))
			.translate(-this.width / 2, -this.height / 2);
		super.update(dt);
		return true;
	}
}

/**
 * A browser keeps a page silent until the player touches it: cards dealt as the
 * game opens would make no sound. The whole table takes the press.
 */
export class DealPrompt extends UIPanel {
	private readonly gameName = new Title(["SOLITAIRE"], TITLE_SIZE, TITLE_WIDTH);
	private readonly button = new DealButton();
	private isLeaving = false;

	constructor(private readonly onDeal: () => void) {
		super(0, 0, {
			width: 0,
			height: 0,
			fillColor: "#00000028",
			borderColor: null,
		});
		this.addChild(this.gameName);
		this.addChild(this.button);
	}

	/** Cover the table, but not the panel, whose buttons can be used. */
	cover(width: number, height: number) {
		this.setPosition(PANEL_WIDTH, 0);
		this.resize(width - PANEL_WIDTH, height);
		const { gameName, button } = this;
		const top = (height - gameName.height - GAP - button.height) / 2;
		gameName.setPosition((this.width - gameName.width) / 2, top);
		button.setPosition(
			(this.width - button.width) / 2,
			top + gameName.height + GAP,
		);
	}

	/** The cards are dealt: fade away. */
	leave() {
		this.isLeaving = true;
		new Tween(this)
			.to({ alpha: 0 }, { duration: LEAVING_TIME })
			.onComplete(() => {
				this.parentApp.world.removeChild(this);
			})
			.start();
	}

	override onClick() {
		this.button.isPressed = true;
		return false;
	}

	/** Once let go: a finger has to be lifted for the browser to allow sounds. */
	override onRelease() {
		if (!this.isLeaving) {
			this.onDeal();
		}
		return false;
	}
}
