import { afterEach, describe, expect, it, vi } from "vitest";
import { collision } from "../src/index.js";

/**
 * `collision.maxChildren` and `collision.maxDepth`, deprecated in 20.21.0: the
 * world's broadphase needs no setting. They still hold a value, and say they
 * are deprecated the first time either is read or set.
 *
 * Its own spec file: the warning fires once per page, and another file could
 * spend it first.
 */
describe("collision.maxChildren and collision.maxDepth", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	/** capture what the warnings print */
	const capture = () => {
		const seen = [];
		vi.spyOn(console, "groupCollapsed").mockImplementation((...args) => {
			seen.push(args.join(" "));
		});
		vi.spyOn(console, "warn").mockImplementation(() => {});
		vi.spyOn(console, "groupEnd").mockImplementation(() => {});
		return seen;
	};

	it("warn the first time one is read, naming it and the version", () => {
		const seen = capture();
		expect(collision.maxDepth).toBe(4);
		expect(seen.length).toBe(1);
		expect(seen[0]).toMatch(/collision\.maxDepth/);
		expect(seen[0]).toMatch(/deprecated since version/);
		expect(seen[0]).toMatch(/20\.21\.0/);
		// once only
		expect(collision.maxDepth).toBe(4);
		expect(seen.length).toBe(1);
	});

	it("each has its own warning, the first time it is set too", () => {
		const seen = capture();
		collision.maxChildren = 5;
		expect(seen.length).toBe(1);
		expect(seen[0]).toMatch(/collision\.maxChildren/);
	});

	it("still hold the value they are given", () => {
		capture();
		collision.maxChildren = 12;
		collision.maxDepth = 9;
		expect(collision.maxChildren).toBe(12);
		expect(collision.maxDepth).toBe(9);
		collision.maxChildren = 8;
		collision.maxDepth = 4;
	});
});
