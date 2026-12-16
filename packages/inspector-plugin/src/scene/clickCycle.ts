import type { Renderable } from "melonjs";

/** how far apart, in screen pixels, two clicks are still on the same spot */
const SAME_SPOT = 3;

/**
 * Which of the things under a click it selects: the one on top, and at the
 * next click on the same spot the one under what is selected, round to the
 * top again after the last. It remembers where the last click was.
 */
export class ClickCycle {
	private lastX = Number.NaN;
	private lastY = Number.NaN;

	/**
	 * @param hits - what is under the click, the one on top first
	 * @param current - what is selected now, or `null`
	 * @param x - where the click landed, in screen pixels
	 * @param y - where the click landed, in screen pixels
	 * @returns what the click selects, or `null` for a click on nothing
	 */
	next(
		hits: readonly Renderable[],
		current: Renderable | null,
		x: number,
		y: number,
	): Renderable | null {
		const sameSpot = Math.hypot(x - this.lastX, y - this.lastY) <= SAME_SPOT;
		this.lastX = x;
		this.lastY = y;
		if (hits.length === 0) {
			return null;
		}
		const index = current === null ? -1 : hits.indexOf(current);
		return sameSpot && index !== -1 ? hits[(index + 1) % hits.length] : hits[0];
	}
}
