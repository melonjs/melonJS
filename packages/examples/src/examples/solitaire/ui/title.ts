/**
 * melonJS — Solitaire: the title, whose letters cannot keep still.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	BitmapText,
	Color,
	type GlyphEffect,
	Gradient,
	math,
	Tween,
	UIPanel,
} from "melonjs";
import { BOLD_FONT } from "../constants";

/** how tall a line is, in pixels of the font */
const LINE_HEIGHT = 11.5;
/** the letters are taller than in the font */
const STRETCH = 1.3;

/** the colors of the letters, which run through the title */
const COLORS = ["#ffd23f", "#ff6a4d", "#9be04f", "#5cbcff"];
/** how bright the side of a letter is, when its face is 1 */
const SIDE_BRIGHTNESS = 0.45;
const OUTLINE_COLOR = "#0c1311";
/** how long a letter keeps a color, in milliseconds, before the next one runs in */
const COLOR_TIME = 600;
/** the part of it that the change takes: two colors half mixed look dull */
const COLOR_CHANGE = 0.25;

/** Every color in turn, then the first one again: each comes in, then stays. */
const createColorCycle = (brightness: number) => {
	const cycle = new Gradient("linear", [0, 0, 1, 0]);
	const colors = COLORS.map((css) =>
		new Color().parseCSS(css).darken(brightness),
	);
	colors.forEach((color, i) => {
		const next = colors[(i + 1) % colors.length];
		cycle.addColorStop(i / colors.length, color);
		cycle.addColorStop((i + COLOR_CHANGE) / colors.length, next);
	});
	return cycle;
};

// Each letter is written many times to be this thick, from the back to the
// front. In pixels of the font: its dark outline, its side, then its face.
const OUTLINE = [-1, 0, 1, 2, 3].flatMap((y) => {
	return [-1.5, 0, 1.5].map((x) => {
		return [x, y];
	});
});
const SIDE = [
	[-0.35, 1.6],
	[0.35, 1.6],
	[-0.35, 0.8],
	[0.35, 0.8],
];
const FACE = [
	[-0.35, 0],
	[0.35, 0],
];

// a hop runs through the word, then the letters rest until the next one
const HOP_HEIGHT = 2;
/** how far up or down a letter is from the next one */
const UNEVENNESS = 0.6;
const HOP_TIME = 320;
const HOP_DELAY = 90;
const HOP_EVERY = 3200;

// the whole title is tilted, and rocks a little
const MIN_TILT = math.degToRad(-6);
const MAX_TILT = math.degToRad(-3);
const ROCKING_TIME = 1300;

export class Title extends UIPanel {
	private tilt = MIN_TILT;

	/**
	 * @param lines - the title, on one line or more
	 * @param fontSize - how many times larger than the font it is
	 * @param width - the room for it, which it is in the middle of
	 */
	constructor(
		lines: string[],
		private readonly fontSize: number,
		width: number,
	) {
		const lineHeight = LINE_HEIGHT * fontSize;
		super(0, 0, {
			width,
			height: lineHeight * lines.length,
			fillColor: "#00000000",
			borderColor: null,
			blocking: false,
		});
		for (const [copies, cycle] of [
			[OUTLINE, undefined],
			[SIDE, createColorCycle(SIDE_BRIGHTNESS)],
			[FACE, createColorCycle(1)],
		] as const) {
			let firstLetter = 0;
			lines.forEach((text, i) => {
				const middle = (i - (lines.length - 1) / 2) * lineHeight;
				const effect = this.createHop(firstLetter, cycle);
				for (const [x, y] of copies) {
					const dy = middle / fontSize / STRETCH + y;
					const color = cycle ? "#ffffff" : OUTLINE_COLOR;
					this.addLetters(text, x, dy, color, effect);
				}
				firstLetter += text.length;
			});
		}
	}

	/** One letter up, one letter down, and each hops in its turn. */
	private createHop(firstLetter: number, cycle?: Gradient): GlyphEffect {
		return (out, { index, time }) => {
			const letter = firstLetter + index;
			const sinceHop = (time % HOP_EVERY) - letter * HOP_DELAY;
			const progress = math.clamp(sinceHop / HOP_TIME, 0, 1);
			const unevenness = letter % 2 === 0 ? -UNEVENNESS : UNEVENNESS;
			const hop = Math.sin(progress * Math.PI) * HOP_HEIGHT;
			out.offsetY = (unevenness - hop) * this.fontSize;
			if (cycle) {
				const turn = (letter - time / COLOR_TIME) / COLORS.length;
				cycle.getColorAt(math.wrap(turn, 0, 1), out.tint);
			}
		};
	}

	/** Write a line once, this far from the middle, in pixels of the font. */
	private addLetters(
		text: string,
		x: number,
		y: number,
		color: string,
		glyphEffect: GlyphEffect,
	) {
		const size = this.fontSize;
		this.addChild(
			new BitmapText(this.width / 2 + x * size, this.height / 2 + y * size, {
				font: BOLD_FONT,
				size,
				fillStyle: color,
				textAlign: "center",
				textBaseline: "middle",
				text,
				glyphEffect,
			}),
		);
	}

	override onActivateEvent() {
		super.onActivateEvent();
		new Tween(this)
			.to(
				{ tilt: MAX_TILT },
				{
					duration: ROCKING_TIME,
					easing: Tween.Easing.Sinusoidal.InOut,
					yoyo: true,
					repeat: Infinity,
				},
			)
			.start();
	}

	override update(dt: number) {
		// around its middle
		this.currentTransform
			.identity()
			.translate(this.width / 2, this.height / 2)
			.rotate(this.tilt)
			.scale(1, STRETCH)
			.translate(-this.width / 2, -this.height / 2);
		super.update(dt);
		return true;
	}
}
