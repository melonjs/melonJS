/**
 * What a game written in TypeScript passes to the game objects and to the
 * level director. The type check (`pnpm test:types`) is the test here: these
 * did not compile when their types came from the comments of a JavaScript
 * file. None of the functions is called.
 */
import { describe, expect, it } from "vitest";
import { Collectable, ColorLayer, level, Trigger } from "../src/index.js";

describe("the types of the game objects", () => {
	it("compile as a game uses them", () => {
		const uses = [
			() => {
				// a sprite's settings
				return new Collectable(0, 0, { image: "coin", framewidth: 32 });
			},
			() => {
				// what a level gives the objects it places
				return new Trigger(0, 0, { width: 8, type: "door", id: 3, to: "cave" });
			},
			() => {
				return [
					new ColorLayer("sky", "#202020", 1),
					new ColorLayer(0, 0, { width: 8, height: 8, color: "#fff" }),
				];
			},
			async () => {
				// the parameters of the callbacks need no type of their own
				const loaded: boolean = level.load("cave", {
					onLoaded: (id) => {
						return id;
					},
					objects: (settings) => {
						return settings.id !== 1;
					},
				});
				const awaited: boolean = await level.next({ async: true });
				return [loaded, awaited];
			},
		];
		expect(uses.length).toBe(4);
	});
});
