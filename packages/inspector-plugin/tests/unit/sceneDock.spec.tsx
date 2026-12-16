import { Body, Container, Rect, Renderable } from "melonjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Bookmarks, Selection } from "../../src/index.ts";
import { NodeBadges } from "../../src/scene/nodeBadges.ts";
import { parentOf } from "../../src/scene/nodeKind.ts";
import { Visibility } from "../../src/scene/visibility.ts";
import { SceneDock } from "../../src/ui/docks/sceneDock.tsx";
import { SceneModel } from "../../src/ui/docks/sceneModel.ts";
import { installTheme } from "../../src/ui/theme.ts";
import { sceneRows } from "../helpers/dom.ts";
import { type Mounted, mount } from "../helpers/mount.ts";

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
	let bookmarks: Bookmarks;
	let badges: NodeBadges;
	/** the time the badges go by, moved by hand */
	let clock: number;
	/** what the dock reads, and the dock drawing it */
	let dock: SceneModel;
	let view: Mounted;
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
		clock = 0;
		badges = new NodeBadges(() => clock);
		bookmarks = new Bookmarks({
			root: () => root,
			isAlive: (target) => parentOf(target) !== undefined,
		});
		dock = new SceneModel({
			roots: () => [root],
			selection,
			visibility,
			onActivate: (target) => activated.push(target),
			badges: (target) => badges.of(target),
			bookmarks,
		});
		// in the inspector's own element, where its style applies
		view = mount(<SceneDock model={dock} />, "mji");
		host = view.element;
		host.style.pointerEvents = "auto";
		dock.refresh();
	});
	afterEach(() => {
		dock.destroy();
		view.unmount();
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

	describe("what a row says its node has", () => {
		const marks = (name: string): string[] =>
			Array.from(row(name).querySelectorAll(".mji-badge")).map(
				(node) => node.textContent,
			);
		// a sprite, as far as the marks can tell: frames, and effects
		const withAnimations = (frames: number): Record<string, unknown> => ({
			anim: {
				walk: { frames: Array.from({ length: frames }, () => ({})) },
				idle: { frames: [{}] },
			},
		});

		it("marks a body, shader effects and animations, each said in words", () => {
			const hero = root.getChildByName("hero")[0];
			expect(marks("hero")).toEqual([]);
			hero.body = new Body(hero, new Rect(0, 0, 4, 4));
			Object.assign(hero, withAnimations(3), { postEffects: [{}, {}] });
			clock += 2000;
			dock.refresh();
			expect(marks("hero")).toEqual(["B", "fx", "A"]);
			const [body, effects, animations] = Array.from(
				row("hero").querySelectorAll<HTMLElement>(".mji-badge"),
			);
			expect(body.title).toBe("Has a physics body");
			expect(body.getAttribute("aria-label")).toBe("Has a physics body");
			expect(body.getAttribute("role")).toBe("img");
			expect(effects.title).toBe("Has 2 shader effects");
			expect(animations.title).toBe("Has 2 animations");
			// before the count and the eye, at the end of the row
			const end = row("hero").querySelector(".mji-row-end");
			expect(end?.firstElementChild).toBe(body);
			expect(end?.lastElementChild?.classList.contains("mji-eye")).toBe(true);
		});

		it("has no mark for a sprite of one picture", () => {
			const hero = root.getChildByName("hero")[0];
			Object.assign(hero, { anim: { default: { frames: [{}] } } });
			clock += 2000;
			dock.refresh();
			expect(marks("hero")).toEqual([]);
		});

		it("does not read a node again at every refresh", () => {
			const hero = root.getChildByName("hero")[0];
			let reads = 0;
			Object.defineProperty(hero, "postEffects", {
				get: () => {
					reads++;
					return [{}];
				},
			});
			clock += 2000;
			dock.refresh();
			const once = reads;
			expect(once).toBeGreaterThan(0);
			for (let i = 0; i < 10; i++) {
				clock += 20;
				dock.refresh(true);
			}
			expect(reads).toBe(once);
			// believed for a moment, not for good
			clock += 2000;
			dock.refresh();
			expect(reads).toBeGreaterThan(once);
			// and read again at once when told the level changed
			const before = reads;
			badges.forget();
			dock.refresh();
			expect(reads).toBeGreaterThan(before);
		});
	});

	describe("the lines of the tree", () => {
		const guides = (name: string): string[] =>
			Array.from(row(name).querySelectorAll(".mji-guide")).map((node) =>
				node.className.replace(/mji-guide-?/g, "").trim(),
			);

		it("link each node to what holds it, down to the last child", () => {
			row("enemies").querySelector<HTMLElement>(".mji-twisty")?.click();
			expect(guides("world")).toEqual([]);
			// a child with others after it, then the last of the world
			expect(guides("hero")).toEqual(["tee"]);
			expect(guides("enemies")).toEqual(["end"]);
			// under the last child no line goes by
			expect(guides("slime")).toEqual(["", "tee"]);
			expect(guides("bat")).toEqual(["", "end"]);
			root.addChild(named(new Renderable(0, 0, 4, 4), "coin"));
			dock.refresh();
			// no longer the last: the line goes on past its children
			expect(guides("enemies")).toEqual(["tee"]);
			expect(guides("slime")).toEqual(["line", "tee"]);
			expect(guides("coin")).toEqual(["end"]);
		});

		it("are left out of a filter's flat list", () => {
			type("slime");
			expect(guides("slime")).toEqual([]);
		});
	});

	it("collapses the whole tree, and expands it", () => {
		const [expand, collapse] = Array.from(
			host.querySelectorAll<HTMLButtonElement>(".mji-dock-head button"),
		);
		expect(expand.getAttribute("aria-label")).toBe("Expand all");
		expect(collapse.getAttribute("aria-label")).toBe("Collapse all");
		const nest = named(new Container(0, 0, 10, 10), "nest");
		nest.addChild(named(new Renderable(0, 0, 1, 1), "egg"));
		enemies.addChild(nest);
		expand.click();
		expect(sceneRows()).toEqual([
			"world",
			"hero",
			"enemies",
			"slime",
			"bat",
			"nest",
			"egg",
		]);
		collapse.click();
		// as it was first shown: the world open, what is in it closed
		expect(sceneRows()).toEqual(["world", "hero", "enemies"]);
		row("enemies").querySelector<HTMLElement>(".mji-twisty")?.click();
		expect(sceneRows()).toEqual([
			"world",
			"hero",
			"enemies",
			"slime",
			"bat",
			"nest",
		]);
	});

	describe("bookmarks", () => {
		const listed = (): string[] =>
			Array.from(host.querySelectorAll(".mji-bookmark-name")).map(
				(node) => node.textContent,
			);
		const panel = (): HTMLElement =>
			host.querySelector(".mji-bookmarks") as HTMLElement;

		it("stars a node from its row, and lists it under the tree", () => {
			expect(panel().hidden).toBe(true);
			const star = row("hero").querySelector<HTMLElement>(".mji-star");
			expect(star?.getAttribute("aria-pressed")).toBe("false");
			star?.click();
			const hero = root.getChildByName("hero")[0];
			expect(bookmarks.has(hero)).toBe(true);
			// the star is not a click on the row
			expect(selection.target).toBeNull();
			expect(
				row("hero").querySelector(".mji-star")?.getAttribute("aria-pressed"),
			).toBe("true");
			expect(panel().hidden).toBe(false);
			expect(listed()).toEqual(["hero"]);
			row("hero").querySelector<HTMLElement>(".mji-star")?.click();
			expect(bookmarks.has(hero)).toBe(false);
			expect(panel().hidden).toBe(true);
		});

		it("goes to a bookmark on a click, and lets it go from its cross", () => {
			const bat = enemies.getChildByName("bat")[0];
			bookmarks.add(bat);
			bookmarks.add(root.getChildByName("hero")[0]);
			expect(listed()).toEqual(["bat", "hero"]);
			host.querySelector<HTMLElement>(".mji-bookmark")?.click();
			expect(activated).toEqual([bat]);
			host.querySelector<HTMLElement>(".mji-bookmark-remove")?.click();
			expect(bookmarks.entries.map((target) => target.name)).toEqual(["hero"]);
			expect(listed()).toEqual(["hero"]);
			// the cross is not a click on the bookmark
			expect(activated).toEqual([bat]);
		});

		it("closes and opens its list, and follows a name that changes", () => {
			const hero = root.getChildByName("hero")[0];
			bookmarks.add(hero);
			hero.name = "player";
			dock.refresh();
			expect(listed()).toEqual(["player"]);
			const title = panel().querySelector<HTMLElement>(".mji-group-title");
			expect(title?.textContent).toContain("1");
			title?.click();
			expect(listed()).toEqual([]);
			expect(title?.getAttribute("aria-expanded")).toBe("false");
			title?.click();
			expect(listed()).toEqual(["player"]);
		});
	});

	describe("keeping the selection in sight", () => {
		let list: HTMLElement;
		const visible = (name: string): boolean => {
			const box = row(name).getBoundingClientRect();
			const frame = list.getBoundingClientRect();
			return box.top >= frame.top - 1 && box.bottom <= frame.bottom + 1;
		};

		beforeEach(() => {
			for (let i = 0; i < 60; i++) {
				root.addChild(named(new Renderable(0, 0, 4, 4), `coin${String(i)}`));
			}
			dock.refresh();
			list = host.querySelector(".mji-scroll") as HTMLElement;
			// a list shorter than what it holds, whatever the page gives it
			list.style.flex = "none";
			list.style.height = "120px";
			list.style.overflow = "auto";
			expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
		});

		// the row at the end of the list, and the one in its middle
		const lastName = (): string => sceneRows().at(-1) as string;
		const middleName = (): string => sceneRows()[30];
		const node = (name: string): Renderable => root.getChildByName(name)[0];

		it("scrolls to what becomes the selection", () => {
			expect(list.scrollTop).toBe(0);
			const last = lastName();
			selection.set(node(last));
			expect(list.scrollTop).toBeGreaterThan(0);
			expect(visible(last)).toBe(true);
		});

		it("leaves the list where it was scrolled to while the tree is read again", () => {
			const last = lastName();
			selection.set(node(last));
			list.scrollTop = 0;
			expect(visible(last)).toBe(false);
			// the game goes on: the tree is read again, and a row changes
			dock.refresh();
			node("hero").name = "player";
			dock.refresh();
			expect(sceneRows()).toContain("player");
			expect(list.scrollTop).toBe(0);
			// another selection is gone to
			const middle = middleName();
			selection.set(node(middle));
			expect(visible(middle)).toBe(true);
			expect(list.scrollTop).toBeGreaterThan(0);
		});

		it("scrolls to the selection when its row is first drawn, and once", () => {
			const last = lastName();
			// a filter that keeps it out of the list
			type("hero");
			selection.set(node(last));
			expect(sceneRows()).not.toContain(last);
			type("");
			expect(visible(last)).toBe(true);
			list.scrollTop = 0;
			dock.refresh();
			expect(list.scrollTop).toBe(0);
		});
	});

	it("stops following the selection once destroyed", () => {
		dock.destroy();
		selection.set(root.getChildByName("hero")[0]);
		expect(host.querySelector(".mji-selected")).toBeNull();
	});
});
