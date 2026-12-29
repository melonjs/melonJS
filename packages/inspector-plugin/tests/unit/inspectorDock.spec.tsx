import { Renderable } from "melonjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Selection, WatchList } from "../../src/index.ts";
import type { InspectorGroup } from "../../src/types.ts";
import { InspectorDock } from "../../src/ui/docks/inspectorDock.tsx";
import { InspectorModel } from "../../src/ui/docks/inspectorModel.ts";
import type { DockSection } from "../../src/ui/docks/sections/dockSection.ts";
import { NodePath } from "../../src/util/nodePath.ts";
import { sections, shown } from "../helpers/dom.ts";
import { type Mounted, mount } from "../helpers/mount.ts";

/**
 * The Inspector dock on its own: given a selection, sections and widgets,
 * with no plugin and no game around it.
 */
describe("InspectorDock", () => {
	let selection: Selection;
	let watches: WatchList;
	let groups: InspectorGroup[];
	/** what the dock reads, and the dock drawing it */
	let model: InspectorModel;
	let view: Mounted;
	let dock: HTMLElement;
	let alive: Set<Renderable>;
	let hero: Renderable & { health: number };
	let coin: Renderable;
	/** a widget that shows for the hero only, and counts what is asked of it */
	let preview: DockSection & { refreshed: number; destroyed: boolean };
	const previewShows = (): boolean => dock.querySelector(".a-preview") !== null;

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
		preview = {
			title: "Preview",
			after: "Node",
			Body: ({ hidden }) => (
				<div className="a-preview" hidden={hidden}>
					a preview
				</div>
			),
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
		model = new InspectorModel({
			selection,
			groups,
			watches,
			consoleHandle: () => "$me",
			isAlive: (target) => alive.has(target),
			widgets: [preview],
		});
		// in a dock, as the plugin puts it
		view = mount(<InspectorDock model={model} />, "mji-inspector");
		dock = view.element;
	});
	afterEach(() => {
		model.destroy();
		view.unmount();
	});

	it("says what to do while nothing is selected", () => {
		expect(dock.querySelector(".mji-empty")?.textContent).toContain(
			"Click something",
		);
		selection.set(hero);
		expect(dock.querySelector(".mji-empty")).toBeNull();
		selection.set(null);
		expect(dock.querySelector(".mji-empty")).not.toBeNull();
	});

	it("shows the sections that have something for the selection, and no empty row", () => {
		selection.set(hero);
		expect(sections()).toEqual(["Node", "Preview", "Game"]);
		expect(shown("Name")).toBe("hero");
		expect(shown("Health")).toBe("3");
		expect(shown("Nothing")).toBeUndefined();
		// the name, its class beside it, and how the console reaches it
		const head = dock.querySelector(".mji-head");
		expect(head?.querySelector(".mji-name")?.textContent).toBe("hero");
		expect(head?.querySelector(".mji-class")?.textContent).toBe("Renderable");
		expect(head?.querySelector(".mji-handle")?.textContent).toBe("$me");
		selection.set(coin);
		expect(sections()).toEqual(["Node"]);
	});

	it("reads the values again when asked, without laying the rows out again", () => {
		selection.set(hero);
		const row = dock.querySelector(".mji-prop");
		hero.health = 2;
		model.refresh();
		expect(shown("Health")).toBe("2");
		expect(dock.querySelector(".mji-prop")).toBe(row);
		// a section that gains a row is laid out again
		groups[1] = {
			title: "Game",
			properties: () => [
				{ label: "Health", get: () => hero.health },
				{ label: "Lives", get: () => 1 },
			],
		};
		model.refresh();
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
		expect(previewShows()).toBe(true);
		const before = preview.refreshed;
		model.refresh();
		expect(preview.refreshed).toBe(before + 1);
		// closed, it is taken out and no longer asked
		title("Preview").click();
		expect(previewShows()).toBe(false);
		const closed = preview.refreshed;
		model.refresh();
		expect(preview.refreshed).toBe(closed);
		title("Preview").click();
		expect(previewShows()).toBe(true);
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
		const watched = dock.querySelector(".mji-watch-row");
		expect(watched?.textContent).toContain("hero Health");
		expect(watched?.querySelector(".mji-prop-value")?.textContent).toBe("3");
		alive.delete(hero);
		model.refresh();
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

	describe("its filter", () => {
		const type = (text: string): void => {
			const filter = dock.querySelector("input") as HTMLInputElement;
			filter.value = text;
			filter.dispatchEvent(new Event("input"));
		};
		const visible = (): string[] =>
			Array.from(dock.querySelectorAll<HTMLElement>(".mji-scroll .mji-prop"))
				.filter((row) => !row.hidden)
				.map((row) => row.querySelector(".mji-prop-label")?.textContent ?? "");
		const visibleSections = (): string[] =>
			Array.from(
				dock.querySelectorAll<HTMLElement>(".mji-scroll .mji-group-title"),
			)
				.filter((node) => !node.hidden)
				.map((node) => node.textContent.replace(/[▾▸]/, "").trim());

		beforeEach(() => {
			groups[1] = {
				title: "Game",
				properties: () => [
					{ label: "Health", get: () => hero.health },
					{ label: "State", get: () => "walking" },
				],
			};
			selection.set(hero);
		});

		it("keeps the rows whose label or value holds the text, and hides the sections left empty", () => {
			expect(dock.querySelector("input")?.getAttribute("aria-label")).toBe(
				"Filter properties",
			);
			type("heal");
			expect(visible()).toEqual(["Health"]);
			expect(visibleSections()).toEqual(["Game"]);
			// by value
			type("WALK");
			expect(visible()).toEqual(["State"]);
			// either side of a bar
			type("name|state");
			expect(visible()).toEqual(["Name", "State"]);
			expect(visibleSections()).toEqual(["Node", "Game"]);
			type("");
			expect(visible()).toEqual(["Name", "Health", "State"]);
			expect(visibleSections()).toEqual(["Node", "Preview", "Game"]);
		});

		it("says so when nothing matches, and follows a value as it changes", () => {
			const nothing = dock.querySelector<HTMLElement>(".mji-nothing");
			type("7");
			expect(visible()).toEqual([]);
			expect(visibleSections()).toEqual([]);
			expect(nothing?.hidden).toBe(false);
			hero.health = 7;
			model.refresh();
			expect(visible()).toEqual(["Health"]);
			expect(nothing?.hidden).toBe(true);
		});

		it("keeps a closed section in sight when what is in it matches", () => {
			title("Game").click();
			type("health");
			expect(visibleSections()).toEqual(["Game"]);
			type("name");
			expect(visibleSections()).toEqual(["Node"]);
		});

		it("keeps what is typed in it to itself", () => {
			const filter = dock.querySelector("input") as HTMLInputElement;
			let heard = 0;
			const listen = (): void => {
				heard++;
			};
			globalThis.addEventListener("keydown", listen);
			filter.dispatchEvent(
				new KeyboardEvent("keydown", { key: "h", bubbles: true }),
			);
			globalThis.removeEventListener("keydown", listen);
			expect(heard).toBe(0);
		});
	});

	describe("a value that leads somewhere", () => {
		const cellOf = (label: string): HTMLElement => {
			const row = Array.from(
				dock.querySelectorAll<HTMLElement>(".mji-scroll .mji-prop"),
			).find(
				(node) => node.querySelector(".mji-prop-label")?.textContent === label,
			);
			return row?.querySelector(".mji-prop-value") as HTMLElement;
		};
		let stats: Record<string, unknown>;

		beforeEach(() => {
			stats = { hp: 3, mood: "angry" };
			groups[1] = {
				title: "Game",
				properties: (target) =>
					target === hero
						? [
								{ label: "Target", get: () => coin },
								{ label: "Stats", get: () => stats },
								{
									label: "Path",
									get: () => new NodePath([coin, hero], ["coin", "hero"]),
								},
							]
						: [],
			};
			selection.set(hero);
		});

		it("goes to a renderable from the arrow beside it, while it is in the game", () => {
			const jump = cellOf("Target").querySelector<HTMLElement>(".mji-jump");
			expect(jump?.getAttribute("aria-label")).toBe("Select Renderable");
			jump?.click();
			expect(selection.target).toBe(coin);
			// one that left the game is named, with nowhere to go
			selection.set(hero);
			alive.delete(coin);
			model.refresh();
			expect(cellOf("Target").querySelector(".mji-jump")).toBeNull();
			expect(shown("Target")).toBe("Renderable");
		});

		it("selects an ancestor from its part of a path", () => {
			const crumbs = cellOf("Path").querySelectorAll<HTMLElement>(".mji-crumb");
			// each part but the last, which is the selection itself
			expect(Array.from(crumbs).map((node) => node.textContent)).toEqual([
				"coin",
			]);
			expect(cellOf("Path").querySelector(".mji-crumb-here")?.textContent).toBe(
				"hero",
			);
			crumbs[0].click();
			expect(selection.target).toBe(coin);
		});

		it("opens a plain object in place, and reads what is in it again", () => {
			const mark = (): HTMLElement =>
				cellOf("Stats").querySelector(".mji-expand") as HTMLElement;
			expect(mark().getAttribute("aria-expanded")).toBe("false");
			expect(shown("hp")).toBeUndefined();
			mark().click();
			expect(mark().getAttribute("aria-expanded")).toBe("true");
			expect(shown("hp")).toBe("3");
			expect(shown("mood")).toBe("angry");
			stats.hp = 2;
			model.refresh();
			expect(shown("hp")).toBe("2");
			// what is no longer an object has nothing under it
			const kept = stats;
			stats = [] as unknown as Record<string, unknown>;
			model.refresh();
			expect(shown("hp")).toBeUndefined();
			expect(cellOf("Stats").querySelector(".mji-expand")).toBeNull();
			stats = kept;
			model.refresh();
			expect(shown("hp")).toBe("2");
			mark().click();
			expect(shown("hp")).toBeUndefined();
		});

		it("does not open what a row writes out whole", () => {
			groups[1] = {
				title: "Game",
				properties: () => [{ label: "At", get: () => ({ x: 1, y: 2 }) }],
			};
			model.refresh();
			expect(shown("At")).toBe("1, 2");
			expect(cellOf("At").querySelector(".mji-expand")).toBeNull();
		});
	});

	it("lets go of its widgets and of the selection when destroyed", () => {
		selection.set(hero);
		model.destroy();
		view.unmount();
		expect(preview.destroyed).toBe(true);
		expect(dock.querySelector(".mji-inspector-body")).toBeNull();
		const refreshed = preview.refreshed;
		selection.set(coin);
		expect(preview.refreshed).toBe(refreshed);
	});

	it("tells its widgets when nothing is selected any more", () => {
		const told: (Renderable | null)[] = [];
		preview.show = (target) => {
			told.push(target);
			return target === hero;
		};
		selection.set(hero);
		selection.set(null);
		// or one would keep the last it showed, with its pictures
		expect(told.at(0)).toBe(hero);
		expect(told.at(-1)).toBeNull();
	});
});
