import { Renderable } from "melonjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Selection, WatchList } from "../../src/index.ts";
import type { InspectorGroup } from "../../src/types.ts";
import { InspectorDock } from "../../src/ui/docks/inspectorDock.ts";
import type { DockWidget } from "../../src/ui/docks/sections/dockWidget.ts";
import { sections, shown } from "../helpers/dom.ts";

/**
 * The Inspector dock on its own: given a selection, sections and widgets,
 * with no plugin and no game around it.
 */
describe("InspectorDock", () => {
	let selection: Selection;
	let watches: WatchList;
	let groups: InspectorGroup[];
	let dock: InspectorDock;
	let alive: Set<Renderable>;
	let hero: Renderable & { health: number };
	let coin: Renderable;
	/** a widget that shows for the hero only, and counts what is asked of it */
	let preview: DockWidget & { refreshed: number; destroyed: boolean };

	const title = (name: string): HTMLElement => {
		const found = Array.from(
			document.querySelectorAll<HTMLElement>(".mji-inspector .mji-group-title"),
		).find((node) => node.textContent.includes(name));
		if (found === undefined) {
			throw new Error(`no section "${name}"`);
		}
		return found;
	};
	const pinOf = (label: string): HTMLElement => {
		const row = Array.from(
			document.querySelectorAll<HTMLElement>(".mji-scroll .mji-prop"),
		).find(
			(node) => node.querySelector(".mji-prop-label")?.textContent === label,
		);
		return row?.querySelector(".mji-pin") as HTMLElement;
	};

	beforeEach(() => {
		selection = new Selection();
		watches = new WatchList();
		hero = Object.assign(new Renderable(0, 0, 4, 4), { health: 3 });
		hero.name = "hero";
		coin = new Renderable(0, 0, 4, 4);
		alive = new Set([hero, coin]);
		groups = [
			{
				title: "Node",
				properties: () => [{ label: "Name", get: (target) => target.name }],
			},
			{
				title: "Game",
				properties: (target) =>
					target === hero
						? [
								{ label: "Health", get: () => hero.health },
								{ label: "Nothing", get: () => undefined },
							]
						: [],
			},
		];
		const element = document.createElement("div");
		element.textContent = "a preview";
		preview = {
			title: "Preview",
			after: "Node",
			element,
			refreshed: 0,
			destroyed: false,
			show: (target) => target === hero,
			refresh: () => {
				preview.refreshed++;
			},
			destroy: () => {
				preview.destroyed = true;
			},
		};
		dock = new InspectorDock({
			selection,
			groups,
			watches,
			consoleHandle: () => "$me",
			isAlive: (target) => alive.has(target),
			widgets: [preview],
		});
		document.body.append(dock.element);
	});
	afterEach(() => {
		dock.destroy();
	});

	it("says what to do while nothing is selected", () => {
		expect(dock.element.querySelector(".mji-empty")?.textContent).toContain(
			"Click something",
		);
		selection.set(hero);
		expect(dock.element.querySelector(".mji-empty")).toBeNull();
		selection.set(null);
		expect(dock.element.querySelector(".mji-empty")).not.toBeNull();
	});

	it("shows the sections that have something for the selection, and no empty row", () => {
		selection.set(hero);
		expect(sections()).toEqual(["Node", "Preview", "Game"]);
		expect(shown("Name")).toBe("hero");
		expect(shown("Health")).toBe("3");
		expect(shown("Nothing")).toBeUndefined();
		// the name, its class beside it, and how the console reaches it
		const head = dock.element.querySelector(".mji-head");
		expect(head?.querySelector(".mji-name")?.textContent).toBe("hero");
		expect(head?.querySelector(".mji-class")?.textContent).toBe("Renderable");
		expect(head?.querySelector(".mji-handle")?.textContent).toBe("$me");
		selection.set(coin);
		expect(sections()).toEqual(["Node"]);
	});

	it("reads the values again when asked, without laying the rows out again", () => {
		selection.set(hero);
		const row = dock.element.querySelector(".mji-prop");
		hero.health = 2;
		dock.refresh();
		expect(shown("Health")).toBe("2");
		expect(dock.element.querySelector(".mji-prop")).toBe(row);
		// a section that gains a row is laid out again
		groups[1] = {
			title: "Game",
			properties: () => [
				{ label: "Health", get: () => hero.health },
				{ label: "Lives", get: () => 1 },
			],
		};
		dock.refresh();
		expect(shown("Lives")).toBe("1");
	});

	it("closes and opens a section from its title, and keeps it so for the next selection", () => {
		selection.set(hero);
		title("Game").click();
		expect(shown("Health")).toBeUndefined();
		expect(title("Game").getAttribute("aria-expanded")).toBe("false");
		expect(shown("Name")).toBe("hero");
		selection.set(coin);
		selection.set(hero);
		expect(shown("Health")).toBeUndefined();
		title("Game").click();
		expect(shown("Health")).toBe("3");
		expect(title("Game").getAttribute("aria-expanded")).toBe("true");
	});

	it("gives a widget its place after the section it names, and asks it to draw", () => {
		selection.set(hero);
		expect(preview.element.isConnected).toBe(true);
		const before = preview.refreshed;
		dock.refresh();
		expect(preview.refreshed).toBe(before + 1);
		// closed, it is taken out and no longer asked
		title("Preview").click();
		expect(preview.element.isConnected).toBe(false);
		const closed = preview.refreshed;
		dock.refresh();
		expect(preview.refreshed).toBe(closed);
		title("Preview").click();
		expect(preview.element.isConnected).toBe(true);
	});

	it("puts a widget first when the section it names is not shown", () => {
		groups.shift();
		selection.set(hero);
		expect(sections()).toEqual(["Preview", "Game"]);
	});

	it("pins a value to the watch list, and shows which are pinned", () => {
		selection.set(hero);
		expect(pinOf("Health").classList.contains("mji-pinned")).toBe(false);
		pinOf("Health").click();
		expect(
			watches.entries.map((watch) => [
				watch.target,
				watch.group,
				watch.property.label,
			]),
		).toEqual([[hero, "Game", "Health"]]);
		expect(pinOf("Health").classList.contains("mji-pinned")).toBe(true);
		expect(pinOf("Health").title).toBe("Stop watching");
		// kept in view whatever is selected, and said to be gone with its owner
		selection.set(coin);
		const watched = dock.element.querySelector(".mji-watch-row");
		expect(watched?.textContent).toContain("hero Health");
		expect(watched?.querySelector(".mji-prop-value")?.textContent).toBe("3");
		alive.delete(hero);
		dock.refresh();
		expect(watched?.querySelector(".mji-prop-value")?.textContent).toBe(
			"(gone)",
		);
		alive.add(hero);
		selection.set(hero);
		pinOf("Health").click();
		expect(watches.entries).toEqual([]);
	});

	it("goes on when a section or a value cannot be read", () => {
		groups.push({
			title: "Broken",
			properties: () => {
				throw new Error("not for this one");
			},
		});
		groups.push({
			title: "Half",
			properties: () => [
				{
					label: "Target",
					get: () => {
						throw new Error("none");
					},
				},
			],
		});
		selection.set(hero);
		expect(sections()).toEqual(["Node", "Preview", "Game", "Half"]);
		expect(shown("Target")).toBe("(could not be read)");
	});

	it("lets go of its widgets and of the selection when destroyed", () => {
		selection.set(hero);
		dock.destroy();
		expect(preview.destroyed).toBe(true);
		expect(dock.element.isConnected).toBe(false);
		const refreshed = preview.refreshed;
		selection.set(coin);
		expect(preview.refreshed).toBe(refreshed);
	});
});
