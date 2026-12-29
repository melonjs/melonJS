import { Container, Renderable } from "melonjs";
import { afterEach, describe, expect, it } from "vitest";
import { WatchList } from "../../src/index.ts";
import {
	SessionKeeper,
	type SessionTarget,
} from "../../src/reload/sessionKeeper.ts";
import {
	clearSession,
	follow,
	loadSession,
	pathTo,
	type SessionState,
	saveSession,
	sessionKey,
} from "../../src/reload/sessionState.ts";
import type { InspectorGroup } from "../../src/types.ts";

class Enemy extends Renderable {}

const named = <T extends Renderable>(target: T, name: string): T => {
	target.name = name;
	return target;
};

// a world of two groups, the second holding two enemies and a coin
function world() {
	const root = new Container(0, 0, 100, 100);
	const hud = named(new Container(0, 0, 10, 10), "hud");
	const level = named(new Container(0, 0, 10, 10), "level");
	const first = named(new Enemy(0, 0, 4, 4), "slime");
	const second = named(new Enemy(10, 0, 4, 4), "slime");
	const coin = named(new Renderable(20, 0, 4, 4), "coin");
	root.addChild(hud);
	root.addChild(level);
	level.addChild(first);
	level.addChild(second);
	level.addChild(coin);
	return { root, hud, level, first, second, coin };
}

const LOOK = {
	open: true,
	paused: true,
	profiler: false,
	events: false,
	overlays: { bounds: false, shapes: true, velocity: false, lights: false },
	pick: true,
	pickRunning: false,
	outline: true,
	popouts: [],
};

afterEach(() => {
	clearSession();
});

describe("the way down the tree to a renderable", () => {
	it("is its name, class and place at each level", () => {
		const { root, second } = world();
		expect(pathTo(second, root)).toEqual([
			{ name: "level", class: "Container", index: 1 },
			{ name: "slime", class: "Enemy", index: 1 },
		]);
		expect(pathTo(root, root)).toEqual([]);
		// one that is not under the root has no way to it
		expect(pathTo(new Renderable(0, 0, 1, 1), root)).toBeNull();
	});

	it("leads to the same place in a world built again", () => {
		const before = world();
		const path = pathTo(before.second, before.root);
		const again = world();
		expect(follow(path ?? [], again.root)).toBe(again.second);
		expect(follow([], again.root)).toBe(again.root);
	});

	it("finds one that moved by its name and class, and none that is gone", () => {
		const { root, level, first, second, coin } = world();
		const path = pathTo(coin, root) ?? [];
		// another child before it: its place is one further now
		level.addChildAt(named(new Renderable(0, 0, 1, 1), "new"), 0);
		expect(follow(path, root)).toBe(coin);
		// of two of the same name and class, the one at the place kept
		expect(follow(pathTo(second, root) ?? [], root)).toBe(second);
		level.removeChildNow(second);
		// else the first of that name and class
		expect(
			follow(
				[
					{ name: "level", class: "Container", index: 1 },
					{ name: "slime", class: "Enemy", index: 7 },
				],
				root,
			),
		).toBe(first);
		level.removeChildNow(coin);
		expect(follow(path, root)).toBeNull();
		// a way through what is no container leads nowhere
		expect(
			follow(
				[...(pathTo(first, root) ?? []), { name: "x", class: "X", index: 0 }],
				root,
			),
		).toBeNull();
	});
});

describe("what is kept from one load of the page to the next", () => {
	const state: SessionState = {
		...LOOK,
		selection: [{ name: "coin", class: "Renderable", index: 2 }],
		watches: [
			{
				path: [{ name: "coin", class: "Renderable", index: 2 }],
				group: "Transform",
				label: "Position",
			},
		],
	};

	it("comes back as it was kept", () => {
		expect(loadSession()).toBeNull();
		saveSession(state);
		expect(loadSession()).toEqual(state);
		clearSession();
		expect(loadSession()).toBeNull();
	});

	it("is kept for this page, not for another of the same site", () => {
		expect(sessionKey()).toContain(location.pathname);
		saveSession(state);
		const here = location.href;
		history.replaceState(null, "", "/another-game/index.html");
		try {
			expect(sessionKey()).toContain("/another-game/index.html");
			expect(loadSession()).toBeNull();
		} finally {
			history.replaceState(null, "", here);
		}
		expect(loadSession()).toEqual(state);
	});

	it("reads what something else wrote there without trusting it", () => {
		const write = (value: unknown): void => {
			sessionStorage.setItem(sessionKey(), JSON.stringify(value));
		};
		sessionStorage.setItem(sessionKey(), "{ not json");
		expect(loadSession()).toBeNull();
		write("text");
		expect(loadSession()).toBeNull();
		write({});
		expect(loadSession()).toEqual({
			open: false,
			paused: true,
			pick: true,
			pickRunning: false,
			outline: true,
			popouts: [],
			profiler: false,
			events: false,
			// the lights are drawn unless turned off: a session saved before
			// they could be still shows them
			overlays: { bounds: false, shapes: false, velocity: false, lights: true },
			selection: null,
			watches: [],
		});
		// a way that is no way, a watch that names nothing
		write({
			open: true,
			selection: [{ name: "a" }, null],
			watches: [
				null,
				{ path: "x", group: "g", label: "l" },
				{ path: [], group: "Transform", label: "Position" },
				{ path: [{ name: "a", class: "B", index: 0 }], group: 3, label: "l" },
			],
		});
		expect(loadSession()).toMatchObject({
			open: true,
			selection: null,
			watches: [{ path: [], group: "Transform", label: "Position" }],
		});
	});
});

describe("SessionKeeper", () => {
	const groups: InspectorGroup[] = [
		{
			title: "Game",
			properties: (target) =>
				target instanceof Enemy ? [{ label: "health", get: () => 3 }] : [],
		},
	];

	// what a keeper selects and watches, as it finds them
	function target(selected: Renderable | null = null) {
		const found = {
			selected,
			watched: [] as [Renderable, string, string][],
		};
		const hooks: SessionTarget = {
			get selected() {
				return found.selected;
			},
			groups,
			select: (renderable) => {
				found.selected = renderable;
			},
			watch: (owner, group, property) => {
				found.watched.push([owner, group, property.label]);
			},
		};
		return { found, hooks };
	}

	// keep a world's selection and watch, as a page going away does
	function keep(open = true) {
		const before = world();
		const watches = new WatchList();
		watches.add(before.second, "Game", groups[0].properties(before.second)[0]);
		new SessionKeeper(true).save(
			{ ...LOOK, open },
			before.root,
			before.coin,
			watches.entries,
		);
	}

	it("keeps nothing, and finds nothing kept, when it is turned off", () => {
		keep();
		const off = new SessionKeeper(false);
		expect(off.saved).toBeNull();
		expect(off.isRestoring).toBe(false);
		clearSession();
		off.save(LOOK, world().root, null, []);
		expect(loadSession()).toBeNull();
	});

	it("finds the selection and the watches again in a world built again", () => {
		keep();
		const keeper = new SessionKeeper(true);
		expect(keeper.saved).toMatchObject(LOOK);
		expect(keeper.isRestoring).toBe(true);
		const after = world();
		const { found, hooks } = target();
		keeper.restore(after.root, hooks);
		expect(found.selected).toBe(after.coin);
		expect(found.watched).toEqual([[after.second, "Game", "health"]]);
		expect(keeper.isRestoring).toBe(false);
	});

	it("waits for a world that is built later, and not for ever", () => {
		keep();
		const keeper = new SessionKeeper(true);
		const empty = new Container(0, 0, 10, 10);
		const { found, hooks } = target();
		keeper.restore(empty, hooks);
		expect(found.selected).toBeNull();
		expect(keeper.isRestoring).toBe(true);
		// what is still looked for is kept for the load after this one
		keeper.save(LOOK, empty, null, []);
		expect(loadSession()?.selection).toHaveLength(2);
		expect(loadSession()?.watches).toHaveLength(1);
		const after = world();
		keeper.restore(after.root, hooks);
		expect(found.selected).toBe(after.coin);

		keep();
		const patient = new SessionKeeper(true);
		for (let i = 0; i < 60 && patient.isRestoring; i++) {
			patient.restore(empty, hooks);
		}
		expect(patient.isRestoring).toBe(false);
	});

	it("leaves alone a selection made since", () => {
		keep();
		const keeper = new SessionKeeper(true);
		const after = world();
		const { found, hooks } = target(after.first);
		keeper.restore(after.root, hooks);
		expect(found.selected).toBe(after.first);
		// and does not come back to it once that one is let go
		found.selected = null;
		keeper.restore(after.root, hooks);
		expect(found.selected).toBeNull();
	});

	it("looks for no selection when the inspector was closed, and still for the watches", () => {
		keep(false);
		const keeper = new SessionKeeper(true);
		const after = world();
		const { found, hooks } = target();
		keeper.restore(after.root, hooks);
		expect(found.selected).toBeNull();
		expect(found.watched).toHaveLength(1);
	});

	it("waits for a watched property its owner does not have yet", () => {
		const before = world();
		const watches = new WatchList();
		watches.add(before.coin, "Game", { label: "health", get: () => 1 });
		new SessionKeeper(true).save(LOOK, before.root, null, watches.entries);
		const keeper = new SessionKeeper(true);
		const after = world();
		const { found, hooks } = target();
		// a coin has no health: the section gives nothing for it
		keeper.restore(after.root, hooks);
		expect(found.watched).toEqual([]);
		expect(keeper.isRestoring).toBe(true);
	});

	it("keeps nothing more once stopped", () => {
		const keeper = new SessionKeeper(true);
		keeper.stop();
		keeper.save(LOOK, world().root, null, []);
		expect(loadSession()).toBeNull();
	});
});
