import type { Renderable } from "melonjs";
import { Store } from "../util/store.ts";

/** how many selections are remembered: the oldest are let go past it */
const LONGEST = 50;

/** says whether a renderable is still part of the game */
type IsAlive = (target: Renderable) => boolean;

/**
 * The renderables that were selected, in order, to go back through and
 * forward again as a browser goes through its pages. It holds no selection
 * of its own: it is told each one, and says which to select next.
 *
 * A renderable that left the game is passed over, and forgotten. Selecting
 * something new after going back drops what was ahead.
 *
 * It tells whoever listens when it changes. Whether there is somewhere to
 * go also depends on what is still in the game, which it is not told of:
 * ask again when the scene was read.
 */
export class SelectionHistory extends Store {
	private entries: Renderable[] = [];
	/** where in the entries the selection is; -1 before the first */
	private cursor = -1;

	/**
	 * A renderable was selected. One that is where the history already
	 * stands (it led there itself) changes nothing; `null` is no place to
	 * come back to.
	 * @param target - what is selected now
	 */
	visit(target: Renderable | null): void {
		if (target === null || target === this.entries[this.cursor]) {
			return;
		}
		// what was ahead is another branch now
		this.entries.length = this.cursor + 1;
		this.entries.push(target);
		if (this.entries.length > LONGEST) {
			this.entries.shift();
		}
		this.cursor = this.entries.length - 1;
		this.changed();
	}

	/**
	 * Whether there is something to go back to.
	 * @param isAlive - whether a renderable is still part of the game
	 * @param current - what is selected now: with nothing selected, where
	 * the history stands is itself a place to go back to
	 */
	canGoBack(isAlive: IsAlive, current: Renderable | null): boolean {
		return this.find(-1, isAlive, current) !== -1;
	}

	/**
	 * Whether there is something to go forward to.
	 * @param isAlive - whether a renderable is still part of the game
	 */
	canGoForward(isAlive: IsAlive): boolean {
		return this.find(1, isAlive, this.entries[this.cursor] ?? null) !== -1;
	}

	/**
	 * Go back one selection.
	 * @param isAlive - whether a renderable is still part of the game
	 * @param current - what is selected now
	 * @returns the renderable to select, or `null` when there is none before
	 */
	back(isAlive: IsAlive, current: Renderable | null): Renderable | null {
		return this.go(-1, isAlive, current);
	}

	/**
	 * Go forward one selection, after going back.
	 * @param isAlive - whether a renderable is still part of the game
	 * @returns the renderable to select, or `null` when there is none after
	 */
	forward(isAlive: IsAlive): Renderable | null {
		return this.go(1, isAlive, this.entries[this.cursor] ?? null);
	}

	/**
	 * Let go of what left the game, so that nothing here holds on to it.
	 * @param isAlive - whether a renderable is still part of the game
	 */
	prune(isAlive: IsAlive): void {
		if (this.entries.every(isAlive)) {
			return;
		}
		const kept: Renderable[] = [];
		let cursor = -1;
		this.entries.forEach((entry, at) => {
			if (isAlive(entry)) {
				kept.push(entry);
			}
			if (at === this.cursor) {
				// where it stood, or the one before when that one is gone
				cursor = kept.length - 1;
			}
		});
		this.entries = kept;
		this.cursor = cursor;
		this.changed();
	}

	/** forget everything */
	clear(): void {
		this.entries = [];
		this.cursor = -1;
		this.changed();
	}

	// where the next renderable still in the game is, one way or the other
	private find(
		step: -1 | 1,
		isAlive: IsAlive,
		current: Renderable | null,
	): number {
		// with the selection cleared, back leads to where the history stands
		let index =
			step === -1 && current !== this.entries[this.cursor]
				? this.cursor
				: this.cursor + step;
		while (index >= 0 && index < this.entries.length) {
			if (this.entries[index] !== current && isAlive(this.entries[index])) {
				return index;
			}
			index += step;
		}
		return -1;
	}

	private go(
		step: -1 | 1,
		isAlive: IsAlive,
		current: Renderable | null,
	): Renderable | null {
		const index = this.find(step, isAlive, current);
		if (index === -1) {
			return null;
		}
		const target = this.entries[index];
		// what left the game is not kept: nothing holds on to a level that
		// was unloaded
		const kept: Renderable[] = [];
		this.entries.forEach((entry, at) => {
			if (at === index) {
				this.cursor = kept.length;
			}
			if (at === index || isAlive(entry)) {
				kept.push(entry);
			}
		});
		this.entries = kept;
		this.changed();
		return target;
	}
}
