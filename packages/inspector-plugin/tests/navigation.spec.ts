import {
	Application,
	Camera2d,
	Container,
	input,
	Renderable,
	Stage,
	state,
	video,
} from "melonjs";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
} from "vitest";
import { page } from "vitest/browser";
import { InspectorPlugin } from "../src/index.ts";
import { bookmarksKey } from "../src/reload/bookmarkStore.ts";
import { userActionsKey } from "../src/reload/userActionStore.ts";
import { buttonNamed, sections, shown, wait } from "./helpers/dom.ts";
import {
	clickAt,
	dragAt,
	keyDown,
	pointerAt,
	wheelAt,
} from "./helpers/input.ts";
import { cleanUp, restoreSession, savedSession } from "./helpers/lifecycle.ts";

/** a game's own class: what its developer comes to read */
class Enemy extends Renderable {
	health = 3;
	state = "patrol";
	target: Renderable | null = null;
	stats = { speed: 2, mood: "angry" };
	loot = ["key", "coin"];
	/** an engine's innards look like this: a graph, not listed */
	brain = { memory: new Map<string, number>() };
}

/**
 * Finding one's way around a scene: back and forward through what was
 * selected, bookmarks, the way to a node, a game's own values and actions,
 * and who the pointer on the game belongs to.
 */
describe("getting around a scene", () => {
	let app: Application;
	let inspector: InspectorPlugin;
	let hero: Renderable;
	let enemy: Enemy;
	let hud: Container;
	let score: Renderable;

	const box = <T extends Renderable>(target: T, name: string): T => {
		target.anchorPoint.set(0, 0);
		target.name = name;
		return target;
	};
	const toolbar = (label: string): HTMLButtonElement => {
		const found = Array.from(
			document.querySelectorAll<HTMLButtonElement>(".mji-toolbar button"),
		).find((button) => button.getAttribute("aria-label") === label);
		if (found === undefined) {
			throw new Error(`no button "${label}" in the toolbar`);
		}
		return found;
	};
	const cellOf = (label: string): HTMLElement => {
		const row = Array.from(
			document.querySelectorAll<HTMLElement>(".mji-inspector .mji-prop"),
		).find(
			(node) => node.querySelector(".mji-prop-label")?.textContent === label,
		);
		return row?.querySelector(".mji-prop-value") as HTMLElement;
	};
	// a new plugin on the page, as a reload makes one: nothing was closed
	const reload = (options = {}): void => {
		const saved = savedSession();
		inspector.destroy();
		if (state.isPaused()) {
			state.resume();
		}
		if (saved !== null) {
			restoreSession(saved);
		}
		inspector = new InspectorPlugin(options, app);
	};

	beforeAll(async () => {
		await page.viewport(1280, 800);
		app = new Application(320, 200, {
			parent: document.body,
			renderer: video.CANVAS,
		});
		await app.init();
		const scene = state.USER + 71;
		state.set(scene, new Stage({ cameraClass: Camera2d }));
		state.change(scene, true);
		state.stop();

		hero = box(new Renderable(40, 40, 40, 40), "hero");
		enemy = box(new Enemy(200, 100, 40, 40), "slime");
		enemy.target = hero;
		hud = new Container(0, 0, 320, 200);
		hud.name = "HUD";
		score = box(new Renderable(4, 4, 60, 12), "score");
		hud.addChild(score);
		app.world.addChild(hero, 1);
		app.world.addChild(enemy, 2);
		app.world.addChild(hud, 10);
		app.world.sortNow(true);
		app.world.update(16);
	});
	afterAll(() => {
		app.destroy();
	});
	beforeEach(() => {
		inspector = new InspectorPlugin({}, app);
	});
	afterEach(() => {
		cleanUp(inspector);
		app.viewport.zoom = 1;
		app.viewport.pos.set(0, 0);
	});

	describe("back and forward through what was selected", () => {
		it("has nowhere to go at first, and says so on its buttons", () => {
			inspector.open();
			expect(toolbar("Back to what was selected before").disabled).toBe(true);
			expect(toolbar("Forward to what was selected after").disabled).toBe(true);
			inspector.select(hero);
			expect(toolbar("Back to what was selected before").disabled).toBe(true);
		});

		it("goes back and forward from the toolbar", () => {
			inspector.open();
			inspector.select(hero);
			inspector.select(enemy);
			inspector.select(score);
			const back = toolbar("Back to what was selected before");
			const forward = toolbar("Forward to what was selected after");
			expect(back.disabled).toBe(false);
			expect(forward.disabled).toBe(true);
			back.click();
			expect(inspector.selection.target).toBe(enemy);
			expect(forward.disabled).toBe(false);
			back.click();
			expect(inspector.selection.target).toBe(hero);
			expect(back.disabled).toBe(true);
			forward.click();
			forward.click();
			expect(inspector.selection.target).toBe(score);
			expect(forward.disabled).toBe(true);
		});

		it("goes back and forward on [ and ], and from code", () => {
			inspector.open();
			inspector.select(hero);
			inspector.select(enemy);
			keyDown(input.KEY.OPEN_BRACKET);
			expect(inspector.selection.target).toBe(hero);
			keyDown(input.KEY.CLOSE_BRACKET);
			expect(inspector.selection.target).toBe(enemy);
			inspector.selectionBack();
			expect(inspector.selection.target).toBe(hero);
			inspector.selectionForward();
			expect(inspector.selection.target).toBe(enemy);
		});

		it("drops what was ahead when something else is selected, as a browser does", () => {
			inspector.open();
			inspector.select(hero);
			inspector.select(enemy);
			inspector.selectionBack();
			inspector.select(score);
			expect(toolbar("Forward to what was selected after").disabled).toBe(true);
			inspector.selectionBack();
			expect(inspector.selection.target).toBe(hero);
		});

		it("passes over a node that left the scene", () => {
			const coin = box(new Renderable(10, 150, 10, 10), "coin");
			app.world.addChild(coin, 3);
			inspector.open();
			inspector.select(hero);
			inspector.select(coin);
			inspector.select(enemy);
			app.world.removeChildNow(coin);
			inspector.selectionBack();
			expect(inspector.selection.target).toBe(hero);
			// and with only gone nodes behind, there is nowhere to go
			const gem = box(new Renderable(10, 150, 10, 10), "gem");
			app.world.addChild(gem, 3);
			inspector.select(gem);
			inspector.select(enemy);
			inspector.selectionBack();
			inspector.selectionBack();
			expect(inspector.selection.target).toBe(hero);
			app.world.removeChildNow(gem);
		});

		it("lets go of the selection the game destroys while it runs under the open inspector", () => {
			const slime = box(new Renderable(120, 150, 20, 20), "stomped");
			app.world.addChild(slime, 3);
			inspector.open();
			inspector.select(slime);
			// stomped on: taken out of the world, and destroyed with its bounds
			app.world.removeChildNow(slime);
			// the next frame drawn paints the outline of what is selected
			expect(() => {
				app.world.update(16);
				app.repaint();
				app.draw();
			}).not.toThrow();
			expect(inspector.selection.target).toBeNull();
			// and framing the selection, which is none now, does nothing
			expect(() => {
				inspector.frameSelection();
			}).not.toThrow();
		});

		it("comes back to the selection that Escape cleared", () => {
			inspector.open();
			inspector.select(hero);
			keyDown(input.KEY.ESC);
			expect(inspector.selection.target).toBeNull();
			expect(toolbar("Back to what was selected before").disabled).toBe(false);
			keyDown(input.KEY.OPEN_BRACKET);
			expect(inspector.selection.target).toBe(hero);
		});
	});

	describe("the Pick toggle", () => {
		let seen: string[];
		const hear = (event: Event): void => {
			seen.push(event.type);
		};
		const HEARD = ["pointerdown", "pointermove", "pointerup", "wheel"];

		beforeEach(() => {
			seen = [];
			for (const type of HEARD) {
				app.renderer.getCanvas().addEventListener(type, hear);
			}
		});
		afterEach(() => {
			for (const type of HEARD) {
				app.renderer.getCanvas().removeEventListener(type, hear);
			}
		});

		it("is on at first: a click on the game selects, and the game hears nothing", () => {
			inspector.open();
			const pick = buttonNamed(".mji-toolbar", "Pick");
			expect(inspector.isPicking).toBe(true);
			expect(pick.getAttribute("aria-pressed")).toBe("true");
			expect(pick.title).toContain("A click on the game selects");
			clickAt(app, 60, 60);
			expect(inspector.selection.target).toBe(hero);
			expect(seen).toEqual([]);
		});

		it("gives the pointer, touches and the wheel to the game when off", () => {
			inspector.open();
			const pick = buttonNamed(".mji-toolbar", "Pick");
			pick.click();
			expect(inspector.isPicking).toBe(false);
			expect(pick.getAttribute("aria-pressed")).toBe("false");
			expect(pick.title).toContain("the game's");
			clickAt(app, 60, 60);
			expect(inspector.selection.target).toBeNull();
			expect(seen).toEqual(["pointerdown", "pointerup"]);
			// a finger, as an on-screen stick is held
			seen = [];
			pointerAt(app, "pointerdown", 30, 170, {
				pointerType: "touch",
				pointerId: 7,
			});
			pointerAt(app, "pointermove", 40, 160, {
				pointerType: "touch",
				pointerId: 7,
			});
			pointerAt(app, "pointerup", 40, 160, {
				pointerType: "touch",
				pointerId: 7,
			});
			wheelAt(app, -120, 60, 60);
			expect(seen).toEqual([
				"pointerdown",
				"pointermove",
				"pointerup",
				"wheel",
			]);
		});

		it("leaves the view where it is while off, and the Scene dock still selects", () => {
			inspector.open();
			inspector.togglePick(false);
			const before = app.viewport.pos.clone();
			dragAt(app, { x: 160, y: 100 }, { x: 60, y: 30 });
			wheelAt(app, -240, 160, 100);
			expect(app.viewport.pos.x).toBe(before.x);
			expect(app.viewport.pos.y).toBe(before.y);
			expect(app.viewport.zoom).toBe(1);
			const row = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-scene .mji-row"),
			).find((node) => node.querySelector(".mji-name")?.textContent === "hero");
			row?.click();
			expect(inspector.selection.target).toBe(hero);
		});

		it("takes the pointer back when turned on again, and gives it back on closing", () => {
			inspector.open();
			inspector.togglePick(false);
			inspector.togglePick();
			clickAt(app, 60, 60);
			expect(inspector.selection.target).toBe(hero);
			expect(seen).toEqual([]);
			inspector.close();
			clickAt(app, 60, 60);
			expect(seen).toEqual(["pointerdown", "pointerup"]);
			// closed and opened again with it off: still the game's
			seen = [];
			inspector.togglePick(false);
			inspector.open();
			clickAt(app, 60, 60);
			expect(seen).toEqual(["pointerdown", "pointerup"]);
		});

		it("leaves the pointer to the game while it plays, and takes it on a pause", () => {
			inspector.open();
			const pick = buttonNamed(".mji-toolbar", "Pick");
			state.resume();
			expect(inspector.isPicking).toBe(false);
			expect(pick.getAttribute("aria-pressed")).toBe("false");
			clickAt(app, 60, 60);
			expect(seen).toEqual(["pointerdown", "pointerup"]);
			expect(inspector.selection.target).toBeNull();
			seen = [];
			state.pause();
			expect(inspector.isPicking).toBe(true);
			expect(pick.getAttribute("aria-pressed")).toBe("true");
			clickAt(app, 60, 60);
			expect(seen).toEqual([]);
			expect(inspector.selection.target).toBe(hero);
		});

		it("selects while the game plays once pressed, until pressed again", () => {
			inspector.open();
			const pick = buttonNamed(".mji-toolbar", "Pick");
			state.resume();
			pick.click();
			expect(inspector.isPicking).toBe(true);
			clickAt(app, 60, 60);
			expect(inspector.selection.target).toBe(hero);
			expect(seen).toEqual([]);
			// remembered from one pause to the next, and across a reload
			state.pause();
			state.resume();
			expect(inspector.isPicking).toBe(true);
			reload();
			state.resume();
			expect(inspector.isPicking).toBe(true);
			// off again for the running game: a paused one still selects
			buttonNamed(".mji-toolbar", "Pick").click();
			expect(inspector.isPicking).toBe(false);
			state.pause();
			expect(inspector.isPicking).toBe(true);
		});

		it("is the one or the other throughout when code or its option says so", () => {
			inspector.open();
			inspector.togglePick(true);
			state.resume();
			expect(inspector.isPicking).toBe(true);
			inspector.togglePick(false);
			state.pause();
			expect(inspector.isPicking).toBe(false);
			for (const picks of [true, false]) {
				inspector.destroy();
				sessionStorage.clear();
				inspector = new InspectorPlugin({ pick: picks, open: true }, app);
				expect(inspector.isPicking).toBe(picks);
				state.resume();
				expect(inspector.isPicking).toBe(picks);
			}
		});

		it("lets the game see the release of what was held when it was paused", () => {
			inspector.open();
			state.resume();
			const finger = { pointerType: "touch", pointerId: 7 };
			pointerAt(app, "pointerdown", 30, 170, finger);
			state.pause();
			pointerAt(app, "pointermove", 40, 160, finger);
			pointerAt(app, "pointerup", 40, 160, finger);
			expect(seen).toEqual(["pointerdown", "pointerup"]);
			// the next press is the inspector's, from its start to its end
			seen = [];
			clickAt(app, 60, 60);
			expect(inspector.selection.target).toBe(hero);
			expect(seen).toEqual([]);
		});

		it("starts off when asked to, and is kept across a reload", () => {
			inspector.destroy();
			inspector = new InspectorPlugin({ pick: false, open: true }, app);
			expect(inspector.isPicking).toBe(false);
			inspector.togglePick(true);
			reload({ pick: false });
			// what the page was left with, not what its options say
			expect(inspector.isOpen).toBe(true);
			expect(inspector.isPicking).toBe(true);
			inspector.togglePick(false);
			reload();
			expect(inspector.isPicking).toBe(false);
			clickAt(app, 60, 60);
			expect(inspector.selection.target).toBeNull();
		});
	});

	describe("the selection's outline", () => {
		const outline = (): HTMLElement | null =>
			document.querySelector<HTMLElement>(".mji-outline");
		const box = (): HTMLInputElement => {
			const item = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-menu-item"),
			).find((node) => node.textContent.includes("Selection outline"));
			return item?.querySelector("input") as HTMLInputElement;
		};

		it("is drawn at first, and turned off and on from the Overlays menu", () => {
			inspector.open();
			inspector.select(hero);
			expect(outline()?.hidden).toBe(false);
			expect(box().checked).toBe(true);
			box().click();
			expect(outline()?.hidden).toBe(true);
			expect(box().checked).toBe(false);
			// still selected: only what is drawn over the game is gone
			expect(inspector.selection.target).toBe(hero);
			expect(shown("Name")).toBe("hero");
			box().click();
			expect(outline()?.hidden).toBe(false);
		});

		it("answers to O, to code and to its option, and is kept across a reload", () => {
			inspector.open();
			inspector.select(hero);
			keyDown(input.KEY.O);
			expect(outline()?.hidden).toBe(true);
			inspector.toggleOutline(true);
			expect(outline()?.hidden).toBe(false);
			inspector.toggleOutline(false);
			reload();
			inspector.select(hero);
			expect(outline()?.hidden).toBe(true);
			expect(box().checked).toBe(false);
			inspector.destroy();
			sessionStorage.clear();
			inspector = new InspectorPlugin({ outline: false, open: true }, app);
			inspector.select(hero);
			expect(outline()?.hidden).toBe(true);
		});

		it("is not counted among the overlays the menu's button tells of", () => {
			inspector.open();
			expect(buttonNamed(".mji-viewbar", "Overlays").textContent).toBe(
				"Overlays ▾",
			);
		});
	});

	describe("a game's own values", () => {
		it("come first, after what the node is", () => {
			inspector.open();
			inspector.select(enemy);
			expect(sections().slice(0, 3)).toEqual([
				"Node",
				"Own fields",
				"Transform",
			]);
			expect(shown("health")).toBe("3");
			expect(shown("state")).toBe("patrol");
			// an object of other objects is not listed
			expect(shown("brain")).toBeUndefined();
		});

		it("lead to the renderable one points at", () => {
			inspector.open();
			inspector.select(enemy);
			expect(cellOf("target").textContent).toContain('Renderable "hero"');
			cellOf("target").querySelector<HTMLElement>(".mji-jump")?.click();
			expect(inspector.selection.target).toBe(hero);
			// and back again
			keyDown(input.KEY.OPEN_BRACKET);
			expect(inspector.selection.target).toBe(enemy);
		});

		it("open in place when they are a plain object or a list", () => {
			inspector.open();
			inspector.select(enemy);
			expect(shown("speed")).toBeUndefined();
			cellOf("stats").querySelector<HTMLElement>(".mji-expand")?.click();
			expect(shown("speed")).toBe("2");
			expect(shown("mood")).toBe("angry");
			cellOf("loot").querySelector<HTMLElement>(".mji-expand")?.click();
			expect(shown("0")).toBe("key");
			expect(shown("1")).toBe("coin");
		});

		it("are kept in the Watch panel, and found again after a reload", async () => {
			inspector.open();
			inspector.select(enemy);
			const row = cellOf("health").parentElement;
			row?.querySelector<HTMLElement>(".mji-pin")?.click();
			expect(inspector.watches.entries.map((watch) => watch.group)).toEqual([
				"Own fields",
			]);
			reload();
			await wait(400);
			expect(
				inspector.watches.entries.map((watch) => [
					watch.target,
					watch.property.label,
				]),
			).toEqual([[enemy, "health"]]);
		});

		it("are in what a query says of the node, under the same title", () => {
			const [found] = inspector.query.find({ name: "slime" });
			const report = inspector.query.inspect(found.id);
			expect(
				report?.sections.map((section) => section.title).slice(0, 2),
			).toEqual(["Node", "Own fields"]);
			const own = report?.sections[1].rows ?? [];
			expect(own.find((row) => row.label === "health")?.raw).toBe(3);
			expect(own.find((row) => row.label === "target")?.value).toBe(
				'Renderable "hero"',
			);
		});
	});

	describe("the way to a node", () => {
		it("is a row of the Node section, each ancestor a click away", () => {
			inspector.open();
			inspector.select(score);
			expect(shown("Path")).toBe("rootContainer/HUD/score");
			const crumbs = cellOf("Path").querySelectorAll<HTMLElement>(".mji-crumb");
			expect(Array.from(crumbs).map((node) => node.textContent)).toEqual([
				"rootContainer",
				"HUD",
			]);
			crumbs[1].click();
			expect(inspector.selection.target).toBe(hud);
			expect(shown("Path")).toBe("rootContainer/HUD");
			cellOf("Path").querySelector<HTMLElement>(".mji-crumb")?.click();
			expect(inspector.selection.target).toBe(app.world);
			// the root is on no way, and neither is a camera
			expect(shown("Path")).toBeUndefined();
			inspector.select(app.viewport);
			expect(shown("Path")).toBeUndefined();
		});

		it("reads as a line of text in a query", () => {
			const [found] = inspector.query.find({ name: "score" });
			const node = inspector.query
				.inspect(found.id)
				?.sections.find((section) => section.title === "Node");
			expect(node?.rows.find((row) => row.label === "Path")?.value).toBe(
				"rootContainer / HUD / score",
			);
		});
	});

	describe("the filter over the properties", () => {
		const type = (text: string): void => {
			const filter = document.querySelector(
				".mji-inspector input.mji-filter",
			) as HTMLInputElement;
			filter.value = text;
			filter.dispatchEvent(new Event("input"));
		};
		const visible = (): string[] =>
			Array.from(
				document.querySelectorAll<HTMLElement>(
					".mji-inspector .mji-scroll .mji-prop",
				),
			)
				.filter((row) => row.getBoundingClientRect().height > 0)
				.map((row) => row.querySelector(".mji-prop-label")?.textContent ?? "");

		it("keeps the rows that match, across the sections, for any selection", () => {
			inspector.open();
			inspector.select(enemy);
			type("health|opacity");
			expect(visible()).toEqual(["health", "Opacity"]);
			inspector.select(hero);
			expect(visible()).toEqual(["Opacity"]);
			type("");
			expect(visible().length).toBeGreaterThan(10);
		});

		it("does not take a letter typed in it for a shortcut", () => {
			inspector.open();
			inspector.select(hero);
			const filter = document.querySelector(
				".mji-inspector input.mji-filter",
			) as HTMLInputElement;
			filter.focus();
			// H would hide the selection, Esc clear it, I close the inspector
			keyDown(input.KEY.H);
			keyDown(input.KEY.I);
			expect(hero.visibilityLayer).not.toBe(0);
			expect(inspector.isOpen).toBe(true);
			filter.blur();
		});
	});

	describe("bookmarks", () => {
		const listed = (): string[] =>
			Array.from(document.querySelectorAll(".mji-bookmark-name")).map(
				(node) => node.textContent,
			);
		const starOf = (name: string): HTMLElement | null | undefined =>
			Array.from(document.querySelectorAll<HTMLElement>(".mji-scene .mji-row"))
				.find((node) => node.querySelector(".mji-name")?.textContent === name)
				?.querySelector<HTMLElement>(".mji-star");

		it("stars a node from its row, selects and frames it from the list", () => {
			inspector.open();
			starOf("slime")?.click();
			expect(inspector.bookmarks.entries).toEqual([enemy]);
			expect(listed()).toEqual(["slime"]);
			document.querySelector<HTMLElement>(".mji-bookmark")?.click();
			expect(inspector.selection.target).toBe(enemy);
			// brought to the middle of the view
			const view = app.viewport;
			expect(view.pos.x + view.width / 2).toBeCloseTo(220, 0);
			expect(view.pos.y + view.height / 2).toBeCloseTo(120, 0);
			document.querySelector<HTMLElement>(".mji-bookmark-remove")?.click();
			expect(inspector.bookmarks.entries).toEqual([]);
			expect(
				document.querySelector<HTMLElement>(".mji-bookmarks")?.hidden,
			).toBe(true);
		});

		it("drops the bookmark of a node that left the scene", async () => {
			const coin = box(new Renderable(10, 150, 10, 10), "coin");
			app.world.addChild(coin, 3);
			inspector.open();
			inspector.bookmarks.add(coin);
			inspector.bookmarks.add(hero);
			app.world.removeChildNow(coin);
			await wait(350);
			expect(inspector.bookmarks.entries).toEqual([hero]);
			expect(listed()).toEqual(["hero"]);
		});

		it("come back after the page is loaded again, by their place in the tree", async () => {
			inspector.open();
			inspector.bookmarks.add(score);
			inspector.bookmarks.add(enemy);
			expect(localStorage.getItem(bookmarksKey())).toContain("score");
			reload();
			// found again as soon as the docks read the scene
			await wait(350);
			expect(inspector.bookmarks.entries).toEqual([score, enemy]);
			expect(listed()).toEqual(["score", "slime"]);
			expect(starOf("slime")?.getAttribute("aria-pressed")).toBe("true");
		});

		it("are not kept by a page that asked to start afresh", () => {
			inspector.destroy();
			inspector = new InspectorPlugin({ restore: false }, app);
			inspector.bookmarks.add(hero);
			expect(localStorage.getItem(bookmarksKey())).toBeNull();
		});
	});

	describe("the game's own actions", () => {
		const tab = (label: string): HTMLButtonElement =>
			buttonNamed(".mji-inspector .mji-tabs", label);
		const actionButton = (label: string): HTMLButtonElement | undefined =>
			Array.from(
				document.querySelectorAll<HTMLButtonElement>(".mji-actions button"),
			).find((button) => button.textContent === label);
		const panel = (): HTMLElement =>
			document.querySelector(".mji-actions") as HTMLElement;

		it("are behind a tab of the Inspector dock, which says how to add one", () => {
			inspector.open();
			expect(panel().hidden).toBe(true);
			tab("Actions").click();
			expect(panel().hidden).toBe(false);
			expect(
				document.querySelector<HTMLElement>(".mji-inspector-body")?.hidden,
			).toBe(true);
			expect(panel().textContent).toContain("inspector.addAction(");
			tab("Inspector").click();
			expect(panel().hidden).toBe(true);
		});

		it("run on a click, and what they changed is read at once", async () => {
			inspector.open();
			inspector.select(enemy);
			inspector.addAction("Heal the slime", () => {
				enemy.health = 9;
			});
			inspector.addAction("Skip to level 3", () => undefined, {
				group: "Levels",
			});
			tab("Actions").click();
			expect(
				Array.from(panel().querySelectorAll(".mji-actions-group")).map(
					(node) => node.textContent,
				),
			).toEqual(["Levels"]);
			actionButton("Heal the slime")?.click();
			await wait(0);
			expect(enemy.health).toBe(9);
			tab("Inspector").click();
			expect(shown("health")).toBe("9");
			enemy.health = 3;
		});

		it("show an action that threw as failed, and leave the inspector working", async () => {
			inspector.open();
			inspector.addAction("Skip to level 9", () => {
				throw new Error("no such level");
			});
			tab("Actions").click();
			actionButton("Skip to level 9")?.click();
			await wait(0);
			expect(panel().querySelector(".mji-action-error")?.textContent).toBe(
				"no such level",
			);
			inspector.select(hero);
			tab("Inspector").click();
			expect(shown("Name")).toBe("hero");
			expect(inspector.isOpen).toBe(true);
		});

		it("are taken away by their label", () => {
			inspector.open();
			inspector.addAction("Give 100 coins", () => undefined);
			inspector.removeAction("Give 100 coins");
			inspector.removeAction("never added");
			expect(inspector.actions.entries).toEqual([]);
			expect(actionButton("Give 100 coins")).toBeUndefined();
		});

		it("are listed and run by a query, as plain data", async () => {
			let coins = 0;
			inspector.addAction("Give 100 coins", () => {
				coins += 100;
			});
			inspector.addAction(
				"Skip to level 9",
				() => {
					throw new Error("no such level");
				},
				{ group: "Levels" },
			);
			// with the inspector closed too
			expect(inspector.query.actions()).toEqual([
				{ label: "Give 100 coins", group: "", origin: "code" },
				{ label: "Skip to level 9", group: "Levels", origin: "code" },
			]);
			expect(await inspector.query.runAction("Give 100 coins")).toEqual({
				ran: true,
				error: null,
			});
			expect(coins).toBe(100);
			expect(await inspector.query.runAction("Skip to level 9")).toEqual({
				ran: false,
				error: "no such level",
			});
			expect(await inspector.query.runAction("nothing")).toEqual({
				ran: false,
				error: 'There is no action "nothing".',
			});
		});

		describe("written in the tab", () => {
			const write = (label: string, code: string): void => {
				inspector.userActions.set({ label, group: "", code });
			};

			it("run with the selection as $me and the plugin as inspector", async () => {
				inspector.open();
				inspector.select(enemy);
				tab("Actions").click();
				write("Heal", "$me.health = 9; inspector.select(null);");
				actionButton("Heal")?.click();
				await wait(0);
				expect(enemy.health).toBe(9);
				expect(inspector.selection.target).toBeNull();
				enemy.health = 3;
			});

			it("are told from the game's own by a query, and run by it", async () => {
				inspector.addAction("Give 100 coins", () => undefined);
				write("Hurt", "throw new Error('ouch');");
				expect(inspector.query.actions()).toEqual([
					{ label: "Give 100 coins", group: "", origin: "code" },
					{ label: "Hurt", group: "", origin: "user" },
				]);
				expect(await inspector.query.runAction("Hurt")).toEqual({
					ran: false,
					error: "ouch",
				});
				// a query reads and runs them: it has no way to write one
				const calls = Object.getOwnPropertyNames(
					Object.getPrototypeOf(inspector.query),
				).filter((name) => /action/i.test(name));
				expect(calls.sort()).toEqual(["actions", "runAction"]);
			});

			it("come back after the page is loaded again, and are not removed with the game's", async () => {
				write("Heal", "$me.health = 9;");
				expect(localStorage.getItem(userActionsKey())).toContain("Heal");
				reload();
				expect(inspector.userActions.entries).toEqual([
					{ label: "Heal", group: "", code: "$me.health = 9;" },
				]);
				expect(inspector.query.actions()).toEqual([
					{ label: "Heal", group: "", origin: "user" },
				]);
				// the game registers its own of that name after: it wins
				let coins = 0;
				inspector.addAction("Heal", () => {
					coins++;
				});
				await inspector.query.runAction("Heal");
				expect(coins).toBe(1);
				expect(inspector.query.actions()).toEqual([
					{ label: "Heal", group: "", origin: "code" },
				]);
				inspector.removeAction("Heal");
				expect(inspector.query.actions()).toEqual([
					{ label: "Heal", group: "", origin: "user" },
				]);
			});

			it("are not kept by a page that asked to start afresh", () => {
				write("Heal", "1;");
				inspector.destroy();
				inspector = new InspectorPlugin({ restore: false }, app);
				expect(inspector.userActions.entries).toEqual([]);
				write("Hurt", "1;");
				expect(localStorage.getItem(userActionsKey())).toContain("Heal");
				expect(localStorage.getItem(userActionsKey())).not.toContain("Hurt");
			});
		});

		it("bring the Inspector back in front on a click on the game", () => {
			inspector.open();
			tab("Actions").click();
			clickAt(app, 60, 60);
			expect(inspector.selection.target).toBe(hero);
			expect(panel().hidden).toBe(true);
		});
	});

	describe("on a narrow screen", () => {
		beforeEach(async () => {
			await page.viewport(390, 800);
			inspector.destroy();
			inspector = new InspectorPlugin({}, app);
			inspector.open();
		});
		afterEach(async () => {
			await page.viewport(1280, 800);
		});

		const sheetTab = (label: string): HTMLElement | undefined =>
			Array.from(document.querySelectorAll<HTMLElement>(".mji-sheet-tab")).find(
				(node) => node.textContent === label,
			);
		// whether something is on the screen, whole and wide enough for a finger
		const reachable = (node: Element | null | undefined): boolean => {
			const rect = node?.getBoundingClientRect();
			return (
				rect !== undefined &&
				rect.width >= 20 &&
				rect.height >= 20 &&
				rect.left >= 0 &&
				rect.right <= 390 &&
				rect.top >= 0 &&
				rect.bottom <= 800
			);
		};

		it("keeps the Pick toggle in the top bar, and leaves the history to the keys", () => {
			const pick = buttonNamed(".mji-toolbar", "Pick");
			expect(reachable(pick)).toBe(true);
			pick.click();
			expect(inspector.isPicking).toBe(false);
			// a tap on the game is the game's: the sheet stays on the Scene
			clickAt(app, 60, 60);
			expect(inspector.selection.target).toBeNull();
			expect(document.querySelector<HTMLElement>(".mji-scene")?.hidden).toBe(
				false,
			);
			expect(
				toolbar("Back to what was selected before").getBoundingClientRect()
					.width,
			).toBe(0);
		});

		it("shows the tree's controls, its lines and its bookmarks in the sheet", () => {
			inspector.bookmarks.add(score);
			inspector.select(score);
			const head = document.querySelector(".mji-scene .mji-dock-head");
			for (const button of head?.querySelectorAll("button") ?? []) {
				expect(reachable(button)).toBe(true);
			}
			const row = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-scene .mji-row"),
			).find(
				(node) => node.querySelector(".mji-name")?.textContent === "score",
			);
			expect(row?.querySelectorAll(".mji-guide")).toHaveLength(2);
			// the star and the eye show without a pointer to rest on the row
			const star = row?.querySelector<HTMLElement>(".mji-star");
			expect(getComputedStyle(star as HTMLElement).visibility).toBe("visible");
			// the row is not wider than the sheet
			expect(row?.scrollWidth).toBeLessThanOrEqual(row?.clientWidth ?? 0);
			expect(reachable(document.querySelector(".mji-bookmark"))).toBe(true);
			expect(reachable(document.querySelector(".mji-bookmark-remove"))).toBe(
				true,
			);
		});

		it("gives the Inspector sheet its tabs, its filter and the parts of a path", async () => {
			inspector.addAction("Give 100 coins", () => undefined);
			inspector.select(score);
			sheetTab("Inspector")?.click();
			expect(
				reachable(document.querySelector(".mji-inspector input.mji-filter")),
			).toBe(true);
			const crumb = document.querySelectorAll<HTMLElement>(
				".mji-inspector .mji-crumb",
			)[1];
			expect(crumb.getBoundingClientRect().height).toBeGreaterThanOrEqual(20);
			crumb.click();
			expect(inspector.selection.target).toBe(hud);
			const actions = buttonNamed(".mji-inspector .mji-tabs", "Actions");
			expect(reachable(actions)).toBe(true);
			actions.click();
			const run = Array.from(
				document.querySelectorAll<HTMLButtonElement>(".mji-actions button"),
			).find((button) => button.textContent === "Give 100 coins");
			expect(reachable(run)).toBe(true);
			expect(run?.getBoundingClientRect().height).toBeGreaterThanOrEqual(30);
		});

		it("turns the outline off from the Overlays menu", () => {
			inspector.select(hero);
			buttonNamed(".mji-viewbar", "Overlays").click();
			const item = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-menu-item"),
			).find((node) => node.textContent.includes("Selection outline"));
			expect(reachable(item)).toBe(true);
			item?.querySelector("input")?.click();
			expect(document.querySelector<HTMLElement>(".mji-outline")?.hidden).toBe(
				true,
			);
		});
	});
});
