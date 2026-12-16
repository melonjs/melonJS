import {
	Application,
	Camera2d,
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
	vi,
} from "vitest";
import { page } from "vitest/browser";
import { InspectorPlugin } from "../src/index.ts";
import { popoutsKey } from "../src/reload/popoutStore.ts";
import { wait } from "./helpers/dom.ts";
import { cleanUp, restoreSession, savedSession } from "./helpers/lifecycle.ts";

/**
 * Panes moved into a browser window of their own: drawn there as part of
 * the same inspector, and put back by a button or by closing the window.
 */
describe("panes in a window of their own", () => {
	let app: Application;
	let inspector: InspectorPlugin;
	let hero: Renderable & { health: number };
	let enemy: Renderable;

	// what a window shows, read as a person reads it
	const rowsIn = (view: Document): string[] =>
		Array.from(view.querySelectorAll(".mji-row .mji-name")).map(
			(node) => node.textContent,
		);
	const shownIn = (view: Document, label: string): string | undefined =>
		Array.from(view.querySelectorAll(".mji-prop"))
			.find(
				(row) => row.querySelector(".mji-prop-label")?.textContent === label,
			)
			?.querySelector(".mji-prop-value")?.textContent ?? undefined;
	const tabs = (dock: string): string[] =>
		Array.from(document.querySelectorAll(`${dock} .mji-tab`)).map(
			(node) => node.textContent,
		);
	const frontTab = (dock: string): string | undefined =>
		document.querySelector(`${dock} .mji-tab[aria-pressed="true"]`)
			?.textContent;
	const popOutButton = (within: string): HTMLButtonElement =>
		document.querySelector(`${within} .mji-popout-button`) as HTMLButtonElement;
	// the window of a pane, which is expected to be out
	const windowOf = (title: string): Window => {
		const view = opened.find(
			(candidate) =>
				!candidate.closed && candidate.document.title.startsWith(title),
		);
		if (view === undefined) {
			throw new Error(`no window for ${title}`);
		}
		return view;
	};
	/** every window that was opened, to find them and to close what is left */
	let opened: Window[] = [];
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
		const scene = state.USER + 81;
		state.set(scene, new Stage({ cameraClass: Camera2d }));
		state.change(scene, true);
		state.stop();
		hero = Object.assign(new Renderable(40, 40, 40, 40), { health: 3 });
		hero.name = "hero";
		enemy = new Renderable(200, 100, 40, 40);
		enemy.name = "slime";
		app.world.addChild(hero, 1);
		app.world.addChild(enemy, 2);
		app.world.sortNow(true);
		app.world.update(16);
	});
	afterAll(() => {
		app.destroy();
	});
	beforeEach(() => {
		const open = window.open.bind(window);
		vi.spyOn(window, "open").mockImplementation((...args) => {
			const view = open(...args);
			if (view !== null && !opened.includes(view)) {
				opened.push(view);
			}
			return view;
		});
		inspector = new InspectorPlugin({}, app);
		inspector.open();
	});
	afterEach(() => {
		cleanUp(inspector);
		vi.restoreAllMocks();
		for (const view of opened) {
			view.close();
		}
		opened = [];
		hero.name = "hero";
		hero.health = 3;
	});

	describe("a tab of a dock", () => {
		it("moves out from the button at the end of the tabs, with what it showed", () => {
			expect(inspector.poppedOut).toEqual([]);
			expect(tabs(".mji-scene")).toEqual(["Scene", "Assets"]);
			popOutButton(".mji-scene").click();
			expect(inspector.poppedOut).toEqual(["scene"]);
			const view = windowOf("Scene").document;
			// the inspector's own look, in a document of its own
			expect(view.getElementById("mji-style")).not.toBeNull();
			expect(view.body.classList.contains("mji")).toBe(true);
			expect(rowsIn(view)).toEqual(
				expect.arrayContaining(["rootContainer", "hero", "slime"]),
			);
			// and no longer in the dock, where the next tab takes its turn
			expect(rowsIn(document)).toEqual([]);
			expect(tabs(".mji-scene")).toEqual(["Assets"]);
			expect(frontTab(".mji-scene")).toBe("Assets");
			expect(document.querySelector<HTMLElement>(".mji-assets")?.hidden).toBe(
				false,
			);
		});

		it("is laid out by the style of the inspector there, filling its window", () => {
			inspector.popOut("scene");
			const view = windowOf("Scene");
			const body = view.document.body;
			expect(view.getComputedStyle(body).backgroundColor).not.toBe(
				"rgba(0, 0, 0, 0)",
			);
			const pane = body.querySelector(".mji-body") as HTMLElement;
			const box = pane.getBoundingClientRect();
			expect(box.width).toBeGreaterThan(view.innerWidth - 40);
			expect(box.height).toBeGreaterThan(view.innerHeight - 80);
			// its rows can be clicked: the root lets the pointer through to none
			expect(view.getComputedStyle(pane).pointerEvents).toBe("auto");
		});

		it("is live there: it follows the game, and what is clicked in it", async () => {
			inspector.popOut("scene");
			inspector.popOut("inspector");
			const scene = windowOf("Scene").document;
			const values = windowOf("Inspector").document;
			// a click in one window, read in the other
			Array.from(scene.querySelectorAll<HTMLElement>(".mji-row"))
				.find((row) => row.querySelector(".mji-name")?.textContent === "hero")
				?.click();
			expect(inspector.selection.target).toBe(hero);
			expect(shownIn(values, "health")).toBe("3");
			expect(
				scene.querySelector(".mji-row.mji-selected .mji-name")?.textContent,
			).toBe("hero");
			// the game goes on
			hero.health = 9;
			hero.name = "player";
			await wait(350);
			expect(shownIn(values, "health")).toBe("9");
			expect(rowsIn(scene)).toContain("player");
			// from code, as with the docks
			inspector.select(enemy);
			expect(shownIn(values, "Name")).toBe("slime");
		});

		it("comes back from the Dock button of its window", () => {
			inspector.popOut("scene");
			const view = windowOf("Scene");
			view.document.querySelector<HTMLElement>(".mji-popout-dock")?.click();
			expect(inspector.poppedOut).toEqual([]);
			expect(view.closed).toBe(true);
			expect(tabs(".mji-scene")).toEqual(["Scene", "Assets"]);
			expect(frontTab(".mji-scene")).toBe("Scene");
			expect(rowsIn(document)).toContain("hero");
		});

		it("comes back when its window is closed", async () => {
			inspector.popOut("assets");
			expect(tabs(".mji-scene")).toEqual(["Scene"]);
			windowOf("Assets").close();
			await wait(150);
			expect(inspector.poppedOut).toEqual([]);
			expect(tabs(".mji-scene")).toEqual(["Scene", "Assets"]);
			// what was put back is what is looked at
			expect(frontTab(".mji-scene")).toBe("Assets");
		});

		it("comes back from code, and asking for what is out or docked again changes nothing", () => {
			expect(inspector.popOut("actions")).toBe(true);
			const view = windowOf("Actions");
			expect(inspector.popOut("actions")).toBe(true);
			expect(opened.filter((candidate) => !candidate.closed)).toHaveLength(1);
			inspector.dock("actions");
			inspector.dock("actions");
			expect(view.closed).toBe(true);
			expect(inspector.poppedOut).toEqual([]);
			expect(frontTab(".mji-inspector")).toBe("Actions");
		});

		it("leaves its dock's room to the game once nothing is left in it", () => {
			const canvas = app.renderer.getCanvas();
			const before = canvas.getBoundingClientRect();
			inspector.popOut("scene");
			expect(
				document.querySelector<HTMLElement>(".mji-dock.mji-scene")?.hidden,
			).toBe(false);
			inspector.popOut("assets");
			expect(inspector.poppedOut).toEqual(["scene", "assets"]);
			expect(
				document.querySelector<HTMLElement>(".mji-dock.mji-scene")?.hidden,
			).toBe(true);
			// the game is fitted again, in the wider room
			const after = canvas.getBoundingClientRect();
			expect(after.left + after.width / 2).toBeLessThan(
				before.left + before.width / 2,
			);
			inspector.dock("assets");
			expect(
				document.querySelector<HTMLElement>(".mji-dock.mji-scene")?.hidden,
			).toBe(false);
			expect(canvas.getBoundingClientRect().left).toBeCloseTo(before.left, 0);
		});

		it("keeps the filter it had, in its window and back in its dock", () => {
			inspector.select(hero);
			const type = (view: Document, text: string): void => {
				const filter = view.querySelector(
					".mji-inspector-body input",
				) as HTMLInputElement;
				filter.value = text;
				filter.dispatchEvent(new Event("input"));
			};
			type(document, "health");
			inspector.popOut("inspector");
			const view = windowOf("Inspector").document;
			expect(
				view.querySelector<HTMLInputElement>(".mji-inspector-body input")
					?.value,
			).toBe("health");
			expect(shownIn(view, "health")).toBe("3");
			type(view, "");
			inspector.dock("inspector");
			expect(
				document.querySelector<HTMLInputElement>(".mji-inspector-body input")
					?.value,
			).toBe("");
		});
	});

	describe("a panel under the viewport", () => {
		const strip = (name: string): HTMLElement | null =>
			document.querySelector<HTMLElement>(
				name === "events" ? ".mji-events" : ".mji-profiler:not(.mji-events)",
			);

		it("moves out from its own button, and gives its room back to the game", () => {
			inspector.toggleProfiler(true);
			expect(strip("profiler")?.hidden).toBe(false);
			popOutButton(".mji-profiler:not(.mji-events)").click();
			expect(inspector.poppedOut).toEqual(["profiler"]);
			// the strip is closed: the panel is drawn in its window alone
			expect(strip("profiler")).toBeNull();
			const view = windowOf("Profiler");
			const graph = view.document.querySelector(
				".mji-graph-canvas",
			) as HTMLCanvasElement;
			expect(graph.clientWidth).toBeGreaterThan(50);
			// drawn for the screen it is on, at the size it has there
			expect(graph.width).toBe(
				Math.round(graph.clientWidth * view.devicePixelRatio),
			);
			// the other panel has the strip to itself meanwhile
			inspector.toggleEvents(true);
			expect(strip("events")?.hidden).toBe(false);
			expect(view.closed).toBe(false);
		});

		it("is brought back into the strip by its Dock button", () => {
			inspector.popOut("events");
			const view = windowOf("Events");
			expect(view.document.querySelector(".mji-events")).not.toBeNull();
			expect(strip("events")).toBeNull();
			view.document.querySelector<HTMLElement>(".mji-popout-dock")?.click();
			expect(inspector.poppedOut).toEqual([]);
			expect(strip("events")?.hidden).toBe(false);
		});

		it("lists the engine's events as they come, in its window", async () => {
			inspector.popOut("events");
			const view = windowOf("Events").document;
			state.resume();
			state.pause();
			await wait(350);
			const names = Array.from(view.querySelectorAll(".mji-event-name")).map(
				(node) => node.textContent,
			);
			expect(names).toEqual(
				expect.arrayContaining(["STATE_RESUME", "STATE_PAUSE"]),
			);
		});

		it("is shown in its window when asked for, and put away by closing it", () => {
			inspector.popOut("profiler");
			const view = windowOf("Profiler");
			inspector.toggleProfiler();
			// out already: nothing is shown twice
			expect(inspector.poppedOut).toEqual(["profiler"]);
			expect(strip("profiler")).toBeNull();
			inspector.toggleProfiler(false);
			expect(view.closed).toBe(true);
			expect(inspector.poppedOut).toEqual([]);
			expect(strip("profiler")?.hidden).toBe(true);
		});
	});

	describe("a browser that opens no window", () => {
		it("leaves the pane in its dock, and says why", () => {
			vi.mocked(window.open).mockReturnValue(null);
			expect(inspector.popOut("scene")).toBe(false);
			expect(inspector.poppedOut).toEqual([]);
			expect(rowsIn(document)).toContain("hero");
			expect(tabs(".mji-scene")).toEqual(["Scene", "Assets"]);
			const notice = document.querySelector(
				".mji-status-notice",
			) as HTMLElement;
			expect(notice.hidden).toBe(false);
			expect(notice.textContent).toContain("Allow pop-ups");
			expect(popOutButton(".mji-scene").title).toContain("Allow pop-ups");
		});

		it("says so in the dock, until that is dismissed", () => {
			vi.mocked(window.open).mockReturnValue(null);
			inspector.popOut("scene");
			const said = document.querySelector(
				".mji-scene .mji-dock-notice",
			) as HTMLElement;
			expect(said.textContent).toContain("No window for Scene");
			(
				said.querySelector(".mji-dock-notice-close") as HTMLButtonElement
			).click();
			expect(document.querySelector(".mji-dock-notice")).toBeNull();
		});

		it("says that one window was given, when a second is refused", () => {
			expect(inspector.popOut("inspector")).toBe(true);
			vi.mocked(window.open).mockReturnValue(null);
			expect(inspector.popOut("actions")).toBe(false);
			expect(inspector.poppedOut).toEqual(["inspector"]);
			expect(document.querySelector(".mji-dock-notice")?.textContent).toContain(
				"refuses another",
			);
		});

		it("does not throw from the button either, and says no more once one opens", () => {
			const refuse = vi.mocked(window.open).getMockImplementation();
			vi.mocked(window.open).mockImplementation(() => {
				throw new DOMException("sandboxed", "SecurityError");
			});
			expect(() => {
				popOutButton(".mji-scene").click();
			}).not.toThrow();
			expect(inspector.poppedOut).toEqual([]);
			vi.mocked(window.open).mockImplementation(refuse as typeof window.open);
			popOutButton(".mji-scene").click();
			expect(inspector.poppedOut).toEqual(["scene"]);
			expect(
				document.querySelector<HTMLElement>(".mji-status-notice")?.hidden,
			).toBe(true);
		});
	});

	describe("the keyboard in a pane's window", () => {
		const press = (view: Window, keyCode: number, target?: Element): void => {
			(target ?? view.document.body).dispatchEvent(
				new KeyboardEvent("keydown", { keyCode, bubbles: true }),
			);
		};

		it("answers the inspector's keys", () => {
			inspector.popOut("scene");
			const view = windowOf("Scene");
			inspector.select(hero);
			press(view, input.KEY.ESC);
			expect(inspector.selection.target).toBeNull();
			press(view, input.KEY.E);
			expect(document.querySelector<HTMLElement>(".mji-events")?.hidden).toBe(
				false,
			);
		});

		it("leaves a key typed in a field of that window alone", () => {
			inspector.popOut("scene");
			const view = windowOf("Scene");
			const filter = view.document.querySelector("input") as HTMLInputElement;
			filter.focus();
			press(view, input.KEY.E, filter);
			expect(document.querySelector<HTMLElement>(".mji-events")?.hidden).toBe(
				true,
			);
			// also a key that got past the field
			press(view, input.KEY.E);
			expect(document.querySelector<HTMLElement>(".mji-events")?.hidden).toBe(
				true,
			);
			filter.blur();
		});

		it("closes the inspector, and its windows with it, on its key", () => {
			inspector.popOut("scene");
			const view = windowOf("Scene");
			press(view, input.KEY.I);
			expect(inspector.isOpen).toBe(false);
			expect(view.closed).toBe(true);
		});
	});

	describe("with the inspector", () => {
		it("closes its windows when the inspector closes, and opens them again with it", () => {
			inspector.popOut("scene");
			inspector.popOut("profiler");
			const first = windowOf("Scene");
			inspector.close();
			expect(first.closed).toBe(true);
			expect(inspector.poppedOut).toEqual([]);
			inspector.open();
			expect(inspector.poppedOut).toEqual(["scene", "profiler"]);
			expect(rowsIn(windowOf("Scene").document)).toContain("hero");
		});

		it("closes its windows for good when the inspector is destroyed", () => {
			inspector.popOut("scene");
			inspector.popOut("events");
			inspector.destroy();
			expect(opened.every((view) => view.closed)).toBe(true);
		});

		it("is out again after the page is loaded again", () => {
			inspector.popOut("inspector");
			inspector.select(hero);
			reload();
			expect(inspector.isOpen).toBe(true);
			expect(inspector.poppedOut).toEqual(["inspector"]);
			expect(tabs(".mji-inspector")).toEqual(["Actions"]);
			// a pane that was put back stays so
			inspector.dock("inspector");
			reload();
			expect(inspector.poppedOut).toEqual([]);
		});

		it("returns to its dock after a reload where no window opens", () => {
			inspector.popOut("inspector");
			vi.mocked(window.open).mockReturnValue(null);
			reload();
			expect(inspector.isOpen).toBe(true);
			expect(inspector.poppedOut).toEqual([]);
			expect(tabs(".mji-inspector")).toEqual(["Inspector", "Actions"]);
		});

		it("remembers where each window was, for the page", () => {
			inspector.popOut("scene");
			const view = windowOf("Scene");
			const size = { width: view.innerWidth, height: view.innerHeight };
			inspector.dock("scene");
			const kept = JSON.parse(localStorage.getItem(popoutsKey()) ?? "{}") as {
				scene?: unknown;
			};
			expect(kept.scene).toMatchObject(size);
			// and keeps nothing where the page asked to start afresh
			localStorage.removeItem(popoutsKey());
			inspector.destroy();
			inspector = new InspectorPlugin({ restore: false }, app);
			inspector.open();
			inspector.popOut("scene");
			inspector.dock("scene");
			expect(localStorage.getItem(popoutsKey())).toBeNull();
		});

		it("is not offered while the inspector is closed", () => {
			inspector.close();
			expect(inspector.popOut("scene")).toBe(false);
			expect(opened).toEqual([]);
		});
	});

	describe("on a narrow screen", () => {
		afterEach(async () => {
			await page.viewport(1280, 800);
		});

		it("is not offered, and what was out comes back", async () => {
			inspector.popOut("scene");
			const view = windowOf("Scene");
			await page.viewport(500, 800);
			window.dispatchEvent(new Event("resize"));
			expect(inspector.poppedOut).toEqual([]);
			expect(view.closed).toBe(true);
			expect(inspector.popOut("scene")).toBe(false);
			expect(getComputedStyle(popOutButton(".mji-scene")).display).toBe("none");
			expect(
				document.querySelector(".mji-status-notice")?.textContent,
			).toContain("narrow screen");
		});
	});
});
