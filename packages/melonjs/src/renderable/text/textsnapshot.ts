import type { Color } from "../../math/color.ts";
import { hasDOM } from "../../system/dom.ts";
import type { Gradient } from "../../video/gradient.js";
import { sameLines } from "./textmetrics.js";

/** what the picture of a label is made from */
interface Label {
	_text: string[];
	font: string;
	fillStyle: Color;
	fillGradient?: Gradient;
	gradientPerLine: boolean;
	strokeStyle: Color;
	lineWidth: number;
	lineJoin: string;
	miterLimit: number;
	paintOrder: string;
	textAlign: string;
	textBaseline: string;
	visibleCharacters: number;
	metrics: {
		height: number;
		inkPadLeft: number;
		inkPadTop: number;
		lineHeight(): number;
	};
}

/** the fonts of the page, undefined where there is none */
const pageFonts = () => {
	return hasDOM() ? globalThis.document.fonts : undefined;
};

/**
 * What a label was painted with. Painting it again, and uploading it to the GPU
 * again, is only worth it when something of it changed: a label that moves by
 * whole pixels, turns, fades or is given the same words has the same picture.
 * @ignore
 * @internal
 */
export class TextSnapshot {
	private lines: string[] | undefined;
	private values: unknown[] = [];
	private next: unknown[] = [];

	/**
	 * Whether the label is no longer what it was painted with, which is kept
	 * for the next time.
	 * @param label - the label
	 * @param x - where its text starts in its canvas
	 * @param y - where its text starts in its canvas
	 * @returns true if it has to be painted
	 */
	changed(label: Label, x: number, y: number): boolean {
		const { fillStyle, strokeStyle, metrics } = label;
		const next = this.next;
		let i = 0;
		next[i++] = x;
		next[i++] = y;
		next[i++] = metrics.height;
		next[i++] = metrics.lineHeight();
		next[i++] = metrics.inkPadLeft;
		next[i++] = metrics.inkPadTop;
		next[i++] = label.visibleCharacters;
		next[i++] = label.font;
		// a font of the page can take the place of the one it fell back to
		next[i++] = pageFonts()?.size;
		next[i++] = fillStyle.r;
		next[i++] = fillStyle.g;
		next[i++] = fillStyle.b;
		next[i++] = fillStyle.alpha;
		next[i++] = label.fillGradient;
		next[i++] = label.fillGradient?._revision;
		next[i++] = label.gradientPerLine;
		next[i++] = strokeStyle.r;
		next[i++] = strokeStyle.g;
		next[i++] = strokeStyle.b;
		next[i++] = strokeStyle.alpha;
		next[i++] = label.lineWidth;
		next[i++] = label.lineJoin;
		next[i++] = label.miterLimit;
		next[i++] = label.paintOrder;
		next[i++] = label.textAlign;
		next[i] = label.textBaseline;

		const last = this.values;
		if (
			typeof this.lines !== "undefined" &&
			sameLines(this.lines, label._text) &&
			next.every((value, at) => {
				return Object.is(value, last[at]);
			})
		) {
			return false;
		}
		this.lines = label._text.slice();
		this.values = next;
		this.next = last;
		return true;
	}

	/**
	 * To call once the label is painted: with a font still loading, it was
	 * painted with another one, and has to be painted again.
	 */
	painted(): void {
		if (pageFonts()?.status === "loading") {
			this.forget();
		}
	}

	/** The picture is lost, or not wanted: the label has to be painted. */
	forget(): void {
		this.lines = undefined;
	}
}
