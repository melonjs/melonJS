import { Container, Renderable } from "melonjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Selection } from "../../src/index.ts";
import { Visibility } from "../../src/scene/visibility.ts";
import { SceneDock } from "../../src/ui/docks/sceneDock.ts";
import { installTheme } from "../../src/ui/theme.ts";
import { sceneRows } from "../helpers/dom.ts";

/**
 * The Scene dock on its own: given a tree, a selection and what is hidden,
 * with no plugin, no camera and no game around it.
 */
describe("SceneDock", () => {
	let root: Container;
	let enemies: Container;
	let selection: Selection;
	let visibility: Visibility;
	let activated: Renderable[];
	let dock: SceneDock;
	let host: HTMLElement;

	const named = <T extends Renderable>(target: T, name: string): T => {
		target.name = name;
		return target;
	};
	const row = (name: string): HTMLElement => {
		const found = Array.from(
			document.querySelectorAll<HTMLElement>(".mji-row"),
		).find((node) => node.querySelector(".mji-name")?.textContent === name);
		if (found === undefined) {
			throw new Error(`no row "${name}"`);
		}
		return found;
	};
	const type = (text: string): void => {
		const filter = host.querySelector("input") as HTMLInputElement;
		filter.value = text;
		filter.dispatchEvent(new Event("input"));
	};

	beforeEach(() => {
		installTheme();
		root = named(new Container(0, 0, 100, 100), "world");
		enemies = named(new Container(0, 0, 100, 100), "enemies");
		root.addChild(named(new Renderable(0, 0, 4, 4), "hero"));
		root.addChild(enemies);
		enemies.addChild(named(new Renderable(0, 0, 4, 4), "slime"));
		enemies.addChild(named(new Renderable(0, 0, 4, 4), "bat"));
		selection = new Selection();
		visibility = new Visibility(() => {
			dock.refresh();
		});
		activated = [];
		dock = new SceneDock({
			roots: () => [root],
			selection,
			visibility,
			onActivate: (target) => activated.push(target),
		});
		// in the inspector's own element, where its style applies
		host = document.createElement("div");
		host.className = "mji";
		host.style.pointerEvents = "auto";
		host.append(dock.element);
		document.body.append(host);
		dock.refresh();
	});
	afterEach(() => {
		dock.destroy();
		host.remove();
	});

	it("shows the first root open, and what is in it closed", () => {
		expect(sceneRows()).toEqual(["world", "hero", "enemies"]);
		row("enemies").querySelector<HTMLElement>(".mji-twisty")?.click();
		expect(sceneRows()).toEqual(["world", "hero", "enemies", "slime", "bat"]);
		row("enemies").querySelector<HTMLElement>(".mji-twisty")?.click();
		expect(sceneRows()).toEqual(["world", "hero", "enemies"]);
		// how many each holds is said beside it
		expect(row("enemies").querySelector(".mji-count")?.textContent).toBe("2");
	});

	it("follows the tree as the game changes it", () => {
		root.addChild(named(new Renderable(0, 0, 4, 4), "coin"));
		dock.refresh();
		expect(sceneRows()).toContain("coin");
		root.getChildByName("hero")[0].name = "player";
		dock.refresh();
		expect(sceneRows()).toContain("player");
		expect(sceneRows()).not.toContain("hero");
	});

	it("writes the selection on a click, and asks for the view on a double one", () => {
		row("hero").click();
		expect(selection.target?.name).toBe("hero");
		expect(row("hero").classList.contains("mji-selected")).toBe(true);
		row("hero").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
		expect(activated.map((target) => target.name)).toEqual(["hero"]);
	});

	it("opens the tree down to what is selected from elsewhere", () => {
		const bat = enemies.getChildByName("bat")[0];
		selection.set(bat);
		expect(sceneRows()).toContain("bat");
		expect(row("bat").classList.contains("mji-selected")).toBe(true);
	});

	it("lists what a filter names, as a flat list", () => {
		type("  SLIME ");
		expect(sceneRows()).toEqual(["slime"]);
		// by class too
		type("container");
		expect(sceneRows()).toEqual(["world", "enemies"]);
		type("nothing like it");
		expect(sceneRows()).toEqual([]);
		expect(host.querySelector(".mji-empty")?.textContent).toBe(
			"Nothing matches the filter.",
		);
		dock.setFilter("bat");
		expect(sceneRows()).toEqual(["bat"]);
		dock.setFilter("");
		expect(sceneRows()).toContain("hero");
	});

	it("keeps what is typed in its filter to itself", () => {
		const filter = host.querySelector("input") as HTMLInputElement;
		expect(filter.getAttribute("aria-label")).toBe("Filter nodes");
		let heard = 0;
		const listen = (): void => {
			heard++;
		};
		globalThis.addEventListener("keydown", listen);
		filter.dispatchEvent(
			new KeyboardEvent("keydown", { key: "i", bubbles: true }),
		);
		globalThis.removeEventListener("keydown", listen);
		expect(heard).toBe(0);
	});

	it("says so when a filter matches more than it lists", () => {
		const many = named(new Container(0, 0, 100, 100), "many");
		for (let i = 0; i < 520; i++) {
			many.addChild(named(new Renderable(0, 0, 1, 1), `spark${String(i)}`));
		}
		root.addChild(many);
		type("spark");
		const rows = host.querySelectorAll(".mji-row");
		expect(rows).toHaveLength(501);
		expect(rows[500].textContent).toContain("the first 500 are listed");
		// opened in the tree, a long list is cut too, with how many are left
		type("");
		row("many").querySelector<HTMLElement>(".mji-twisty")?.click();
		expect(host.querySelector(".mji-more")?.textContent).toBe("and 320 more");
	});

	it("tells a row's name in full, with what tells it from others", () => {
		expect(row("hero").title).toBe("hero (Renderable)");
		const unnamed = Object.assign(new Renderable(0, 0, 4, 4), {
			class: "Spike",
			id: 12,
		});
		root.addChild(unnamed);
		dock.refresh();
		expect(row("Renderable").title).toBe("Renderable (Spike #12)");
	});

	it("hides a node from its eye, and shows it again", () => {
		const hero = root.getChildByName("hero")[0];
		row("hero").querySelector<HTMLElement>(".mji-eye")?.click();
		expect(visibility.isHidden(hero)).toBe(true);
		expect(hero.visibilityLayer).toBe(0);
		expect(row("hero").classList.contains("mji-hidden-node")).toBe(true);
		// the eye is not a click on the row
		expect(selection.target).toBeNull();
		row("hero").querySelector<HTMLElement>(".mji-eye")?.click();
		expect(visibility.isHidden(hero)).toBe(false);
		expect(row("hero").classList.contains("mji-hidden-node")).toBe(false);
	});

	it("has no eye for what the game itself keeps off every camera", () => {
		const off = named(new Renderable(0, 0, 4, 4), "off");
		off.visibilityLayer = 0;
		root.addChild(off);
		dock.refresh();
		expect(row("off").querySelector(".mji-eye")).toBeNull();
		expect(row("off").classList.contains("mji-faded")).toBe(true);
	});

	it("stops following the selection once destroyed", () => {
		dock.destroy();
		selection.set(root.getChildByName("hero")[0]);
		expect(host.querySelector(".mji-selected")).toBeNull();
	});
});
