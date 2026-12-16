import { Container, Renderable } from "melonjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	bookmarkStorage,
	bookmarksKey,
} from "../../src/reload/bookmarkStore.ts";
import type { PathStep } from "../../src/reload/sessionState.ts";
import { type BookmarkStorage, Bookmarks } from "../../src/scene/bookmarks.ts";
import { isInScene } from "../../src/scene/sceneTree.ts";

// a scene of a hero, and enemies in a container of their own
function scene() {
	const named = <T extends Renderable>(target: T, name: string): T => {
		target.name = name;
		return target;
	};
	const root = named(new Container(0, 0, 100, 100), "world");
	const hero = root.addChild(named(new Renderable(0, 0, 4, 4), "hero"));
	const enemies = named(new Container(0, 0, 100, 100), "enemies");
	root.addChild(enemies);
	const slime = enemies.addChild(named(new Renderable(0, 0, 4, 4), "slime"));
	return { root, hero, enemies, slime };
}

/**
 * The bookmarks on their own: a list, a scene to find nodes in, and
 * somewhere to keep them, here a list in memory.
 */
describe("Bookmarks", () => {
	let world: ReturnType<typeof scene>;
	let kept: PathStep[][];
	let storage: BookmarkStorage;
	let bookmarks: Bookmarks;
	let changes: number;

	const make = (root = world.root): Bookmarks => {
		const made = new Bookmarks({
			root: () => root,
			isAlive: (target) => isInScene(target, root),
			storage,
		});
		made.onChange(() => changes++);
		return made;
	};

	beforeEach(() => {
		world = scene();
		kept = [];
		storage = {
			load: () => kept,
			save: (paths) => {
				kept = paths;
			},
		};
		changes = 0;
		bookmarks = make();
	});

	it("adds, removes and toggles, and tells who listens", () => {
		bookmarks.add(world.hero);
		bookmarks.add(world.hero);
		expect(bookmarks.entries).toEqual([world.hero]);
		expect(changes).toBe(1);
		bookmarks.toggle(world.slime);
		expect(bookmarks.has(world.slime)).toBe(true);
		bookmarks.toggle(world.hero);
		expect(bookmarks.entries).toEqual([world.slime]);
		bookmarks.remove(world.hero);
		expect(changes).toBe(3);
		bookmarks.clear();
		expect(bookmarks.entries).toEqual([]);
		expect(changes).toBe(4);
	});

	it("keeps each as the way down the tree to its node", () => {
		bookmarks.add(world.slime);
		expect(kept).toEqual([
			[
				{ name: "enemies", class: "Container", index: 1 },
				{ name: "slime", class: "Renderable", index: 0 },
			],
		]);
		bookmarks.remove(world.slime);
		expect(kept).toEqual([]);
	});

	it("drops a bookmark whose node left the scene", () => {
		bookmarks.add(world.hero);
		bookmarks.add(world.slime);
		world.enemies.removeChildNow(world.slime, true);
		bookmarks.sync();
		expect(bookmarks.entries).toEqual([world.hero]);
		expect(kept).toHaveLength(1);
		// nothing changed: nobody is told
		const before = changes;
		bookmarks.sync();
		expect(changes).toBe(before);
	});

	it("finds them again in a scene built anew, as after a reload", () => {
		bookmarks.add(world.slime);
		bookmarks.add(world.hero);
		// another load of the page: another scene of the same shape
		const again = scene();
		const restored = make(again.root);
		expect(restored.entries).toEqual([]);
		restored.sync();
		expect(restored.entries).toEqual([again.slime, again.hero]);
		// and they are still kept for the load after that
		expect(kept).toHaveLength(2);
	});

	it("waits for a node that is built later, and keeps it for the next load meanwhile", () => {
		bookmarks.add(world.slime);
		const again = scene();
		again.enemies.removeChildNow(again.slime, true);
		const restored = make(again.root);
		restored.sync();
		expect(restored.entries).toEqual([]);
		// something else bookmarked meanwhile does not lose the one waited for
		restored.add(again.hero);
		expect(kept).toHaveLength(2);
		again.enemies.addChild(again.slime);
		restored.sync();
		expect(restored.entries).toEqual([again.hero, again.slime]);
	});

	it("gives up on a node that never comes back", () => {
		bookmarks.add(world.slime);
		const again = scene();
		again.enemies.removeChildNow(again.slime, true);
		const restored = make(again.root);
		for (let tries = 0; tries < 50; tries++) {
			restored.sync();
		}
		expect(kept).toEqual([]);
		again.enemies.addChild(again.slime);
		restored.sync();
		expect(restored.entries).toEqual([]);
	});

	it("works with nowhere to keep them", () => {
		const loose = new Bookmarks({
			root: () => world.root,
			isAlive: () => true,
		});
		loose.add(world.hero);
		loose.sync();
		expect(loose.entries).toEqual([world.hero]);
	});
});

describe("where the bookmarks are kept", () => {
	afterEach(() => {
		localStorage.removeItem(bookmarksKey());
	});

	it("is the browser's local storage, for this page", () => {
		const storage = bookmarkStorage();
		expect(bookmarksKey()).toContain(location.pathname);
		expect(storage.load()).toEqual([]);
		const path = [{ name: "hero", class: "Renderable", index: 0 }];
		storage.save([path]);
		expect(JSON.parse(localStorage.getItem(bookmarksKey()) ?? "")).toEqual([
			path,
		]);
		expect(bookmarkStorage().load()).toEqual([path]);
		// none left: nothing is kept
		storage.save([]);
		expect(localStorage.getItem(bookmarksKey())).toBeNull();
	});

	it("reads what something else wrote there without trusting it", () => {
		const storage = bookmarkStorage();
		localStorage.setItem(bookmarksKey(), "{ not json");
		expect(storage.load()).toEqual([]);
		localStorage.setItem(bookmarksKey(), JSON.stringify({ a: 1 }));
		expect(storage.load()).toEqual([]);
		localStorage.setItem(
			bookmarksKey(),
			JSON.stringify([
				[{ name: "hero", class: "Renderable", index: 0 }],
				[{ name: "no index" }],
				"text",
			]),
		);
		expect(storage.load()).toHaveLength(1);
	});
});
