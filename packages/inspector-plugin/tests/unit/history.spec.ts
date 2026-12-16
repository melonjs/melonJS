import { Renderable } from "melonjs";
import { beforeEach, describe, expect, it } from "vitest";
import { SelectionHistory } from "../../src/scene/selectionHistory.ts";

/**
 * The history of what was selected, on its own: told each selection, asked
 * where back and forward lead.
 */
describe("SelectionHistory", () => {
	let history: SelectionHistory;
	let a: Renderable;
	let b: Renderable;
	let c: Renderable;
	let gone: Set<Renderable>;
	const alive = (target: Renderable): boolean => !gone.has(target);

	beforeEach(() => {
		history = new SelectionHistory();
		[a, b, c] = [0, 1, 2].map(() => new Renderable(0, 0, 1, 1));
		gone = new Set();
	});

	it("has nowhere to go before anything was selected, or after one selection", () => {
		expect(history.canGoBack(alive, null)).toBe(false);
		expect(history.canGoForward(alive)).toBe(false);
		expect(history.back(alive, null)).toBeNull();
		history.visit(a);
		expect(history.canGoBack(alive, a)).toBe(false);
		expect(history.canGoForward(alive)).toBe(false);
	});

	it("goes back through what was selected, and forward again", () => {
		history.visit(a);
		history.visit(b);
		history.visit(c);
		expect(history.canGoBack(alive, c)).toBe(true);
		expect(history.back(alive, c)).toBe(b);
		// the selection it led to is no new place
		history.visit(b);
		expect(history.back(alive, b)).toBe(a);
		history.visit(a);
		expect(history.canGoBack(alive, a)).toBe(false);
		expect(history.forward(alive)).toBe(b);
		history.visit(b);
		expect(history.forward(alive)).toBe(c);
		history.visit(c);
		expect(history.canGoForward(alive)).toBe(false);
	});

	it("drops what was ahead when something new is selected after going back", () => {
		history.visit(a);
		history.visit(b);
		expect(history.back(alive, b)).toBe(a);
		history.visit(a);
		history.visit(c);
		expect(history.canGoForward(alive)).toBe(false);
		expect(history.back(alive, c)).toBe(a);
	});

	it("passes over what left the game, and forgets it", () => {
		history.visit(a);
		history.visit(b);
		history.visit(c);
		gone.add(b);
		expect(history.back(alive, c)).toBe(a);
		history.visit(a);
		// b is not found again once it is back in the game: it was let go
		gone.delete(b);
		expect(history.forward(alive)).toBe(c);
		gone.add(a);
		history.visit(c);
		expect(history.canGoBack(alive, c)).toBe(false);
	});

	it("leads back to the last selection once nothing is selected", () => {
		history.visit(a);
		history.visit(b);
		// deselecting is no place to come back to
		history.visit(null);
		expect(history.canGoBack(alive, null)).toBe(true);
		expect(history.back(alive, null)).toBe(b);
		history.visit(b);
		expect(history.back(alive, b)).toBe(a);
	});

	it("does not count a selection made twice in a row", () => {
		history.visit(a);
		history.visit(a);
		expect(history.canGoBack(alive, a)).toBe(false);
		history.visit(b);
		history.visit(a);
		expect(history.back(alive, a)).toBe(b);
		history.visit(b);
		expect(history.back(alive, b)).toBe(a);
	});

	it("keeps the latest selections only", () => {
		const many = Array.from({ length: 60 }, () => new Renderable(0, 0, 1, 1));
		for (const target of many) {
			history.visit(target);
		}
		let current = many[59];
		let steps = 0;
		for (;;) {
			const before = history.back(alive, current);
			if (before === null) {
				break;
			}
			history.visit(before);
			current = before;
			steps++;
		}
		expect(steps).toBe(49);
		expect(current).toBe(many[10]);
	});

	it("lets go of what left the game when told, and stays where it was", () => {
		history.visit(a);
		history.visit(b);
		history.visit(c);
		expect(history.back(alive, c)).toBe(b);
		history.visit(b);
		gone.add(a);
		history.prune(alive);
		expect(history.canGoBack(alive, b)).toBe(false);
		expect(history.forward(alive)).toBe(c);
		// the one it stood on is gone: it stands on the one before
		history.visit(c);
		gone.add(c);
		history.prune(alive);
		expect(history.canGoForward(alive)).toBe(false);
		expect(history.back(alive, null)).toBe(b);
		gone.add(b);
		history.prune(alive);
		expect(history.canGoBack(alive, null)).toBe(false);
		gone.delete(a);
		expect(history.canGoBack(alive, null)).toBe(false);
	});

	it("forgets everything when cleared", () => {
		history.visit(a);
		history.visit(b);
		history.clear();
		expect(history.canGoBack(alive, b)).toBe(false);
		expect(history.canGoBack(alive, null)).toBe(false);
	});
});
