import {
	Application,
	Body,
	Camera2d,
	Container,
	collision,
	Ellipse,
	event,
	input,
	Light2d,
	loader,
	Rect,
	Renderable,
	Sprite,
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
	onTestFinished,
	vi,
} from "vitest";
import packageJson from "../package.json" with { type: "json" };
import type { ScreenRect } from "../src/geometry/screenBounds.ts";
import { InspectorPlugin, pickAll } from "../src/index.ts";
import type { CostReport } from "../src/perf/costRecording.ts";
import { ProfilerData } from "../src/perf/profilerData.ts";
import { ProfilerPanel } from "../src/ui/panels/profilerPanel.tsx";
import { Signal } from "../src/util/store.ts";
import { PanZoomView } from "../src/view/panZoomView.ts";
import { resizePage, sceneRows as rows, shown, wait } from "./helpers/dom.ts";
import { clickAt, keyDown, pointerAt, wheelAt } from "./helpers/input.ts";
import {
	cleanUp,
	forgetInspector,
	restoreSession,
	savedSession,
} from "./helpers/lifecycle.ts";
import { mount } from "./helpers/mount.ts";

// a renderable of a given box, from its top left corner
function box(
	name: string,
	x: number,
	y: number,
	width: number,
	height: number,
): Renderable {
	const renderable = new Renderable(x, y, width, height);
	renderable.anchorPoint.set(0, 0);
	renderable.name = name;
	return renderable;
}

describe.each([
	["Canvas", video.CANVAS],
	["WebGL", video.WEBGL],
] as const)("inspector (%s)", (_name, renderer) => {
	let app: Application;
	let inspector: InspectorPlugin;
	let back: Renderable;
	let front: Renderable;
	let zone: Renderable;
	let hud: Renderable;
	let group: Container;
	let inner: Renderable;

	const pointer = (type: string, x: number, y: number, button = 0): void => {
		pointerAt(app, type, x, y, { button });
	};
	const click = (x: number, y: number): void => {
		clickAt(app, x, y);
	};
	const wheel = (deltaY: number, x: number, y: number): void => {
		wheelAt(app, deltaY, x, y);
	};
	const key = keyDown;

	beforeAll(async () => {
		// a desktop's width: a dock on each side of the game
		await resizePage(1280, 800);
		app = new Application(320, 200, {
			parent: document.body,
			renderer,
			antiAlias: false,
		});
		await app.init();
		const scene = state.USER + (renderer === video.CANVAS ? 11 : 12);
		state.set(scene, new Stage({ cameraClass: Camera2d }));
		state.change(scene, true);
		state.stop();

		// two boxes that overlap, `front` over `back`; a zone that paints
		// nothing over both; a box in a container; a HUD in screen space
		back = box("back", 100, 100, 40, 40);
		front = box("front", 120, 110, 40, 40);
		zone = box("zone", 90, 90, 100, 100);
		zone.alpha = 0;
		group = new Container(0, 0, 320, 200);
		group.name = "group";
		inner = box("inner", 20, 150, 30, 30);
		group.addChild(inner);
		hud = box("hud", 0, 0, 60, 20);
		hud.floating = true;
		app.world.addChild(back, 1);
		app.world.addChild(front, 2);
		app.world.addChild(group, 3);
		app.world.addChild(zone, 4);
		app.world.addChild(hud, 10);
		// a container sorts its children on the next frame: the stage is stopped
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
		app.viewport.unfollow();
	});

	describe("opening and closing", () => {
		it("is closed until asked, and adds nothing visible", () => {
			expect(inspector.isOpen).toBe(false);
			expect(document.querySelector<HTMLElement>(".mji")?.hidden).toBe(true);
		});

		it("shows a button over the game's bottom-left corner while closed, which opens it", () => {
			cleanUp(inspector);
			inspector = new InspectorPlugin({ button: true }, app);
			const button = document.querySelector<HTMLButtonElement>(".mji-launch");
			expect(button?.hidden).toBe(false);
			expect(button?.textContent).toBe("Inspector(I)");
			const canvas = app.renderer.getCanvas().getBoundingClientRect();
			const box = button?.getBoundingClientRect();
			expect(box?.left).toBeCloseTo(Math.max(canvas.left, 0) + 12, 0);
			expect(box?.bottom).toBeCloseTo(
				Math.min(canvas.bottom, globalThis.innerHeight) - 12,
				0,
			);
			button?.click();
			expect(inspector.isOpen).toBe(true);
			expect(button?.hidden).toBe(true);
			inspector.close();
			expect(button?.hidden).toBe(false);
			inspector.destroy();
			expect(document.querySelector(".mji-launch")).toBeNull();
		});

		it("shows no button when told not to, nor where a script drives the browser", () => {
			// these tests are such a browser
			expect(globalThis.navigator.webdriver).toBe(true);
			expect(document.querySelector(".mji-launch")).toBeNull();
			cleanUp(inspector);
			inspector = new InspectorPlugin({ button: false }, app);
			expect(document.querySelector(".mji-launch")).toBeNull();
		});

		it("opens on its key, pauses the game, and closes on the same key", () => {
			key(input.KEY.I);
			expect(inspector.isOpen).toBe(true);
			expect(state.isPaused()).toBe(true);
			expect(document.querySelector<HTMLElement>(".mji")?.hidden).toBe(false);
			event.emit(event.KEYUP, undefined, input.KEY.I);
			key(input.KEY.I);
			expect(inspector.isOpen).toBe(false);
			expect(state.isPaused()).toBe(false);
		});

		it("answers to another key when given one", () => {
			inspector.destroy();
			inspector = new InspectorPlugin({ toggleKey: input.KEY.F2 }, app);
			key(input.KEY.I);
			expect(inspector.isOpen).toBe(false);
			key(input.KEY.F2);
			expect(inspector.isOpen).toBe(true);
		});

		it("leaves paused a game that was paused before it opened", () => {
			state.pause();
			inspector.open();
			inspector.close();
			expect(state.isPaused()).toBe(true);
		});

		it("does not pause when told not to", () => {
			inspector.destroy();
			inspector = new InspectorPlugin({ pause: false }, app);
			inspector.open();
			expect(state.isPaused()).toBe(false);
		});

		it("runs and pauses the game from the toolbar without closing", () => {
			inspector.open();
			const run = document.querySelector<HTMLElement>(".mji-run");
			run?.click();
			expect(state.isPaused()).toBe(false);
			expect(inspector.isOpen).toBe(true);
			run?.click();
			expect(state.isPaused()).toBe(true);
		});

		it("removes everything it added when destroyed", () => {
			inspector.open();
			inspector.destroy();
			expect(document.querySelector(".mji")).toBeNull();
			expect(state.isPaused()).toBe(false);
			expect(app.renderer.getCanvas().style.transform).toBe("");
		});
	});

	describe("a frame at a time", () => {
		let ticker: Renderable & { ticks: number };
		const stepButton = (): HTMLButtonElement =>
			document.querySelector(".mji-step") as HTMLButtonElement;

		beforeEach(() => {
			ticker = Object.assign(box("ticker", 200, 20, 10, 10), { ticks: 0 });
			ticker.alwaysUpdate = true;
			ticker.update = () => {
				ticker.ticks++;
				return true;
			};
			app.world.addChild(ticker, 5);
			// a step is for a game whose loop runs: the stage here is stopped
			state.restart();
		});
		afterEach(() => {
			state.stop();
			app.world.removeChildNow(ticker, true);
		});

		it("runs the paused game by whole frames, and leaves it paused", () => {
			inspector.open();
			expect(state.isPaused()).toBe(true);
			const before = ticker.ticks;
			expect(inspector.step()).toBe(true);
			expect(ticker.ticks).toBe(before + 1);
			expect(inspector.step(5)).toBe(true);
			expect(ticker.ticks).toBe(before + 6);
			expect(state.isPaused()).toBe(true);
			// with the inspector closed too, on a game paused another way
			inspector.close();
			state.pause();
			expect(inspector.step(2)).toBe(true);
			expect(ticker.ticks).toBe(before + 8);
			state.resume();
		});

		it("runs nothing of a game that is not paused, or of no frame", () => {
			inspector.open();
			state.resume();
			const before = ticker.ticks;
			expect(inspector.step()).toBe(false);
			expect(ticker.ticks).toBe(before);
			state.pause();
			expect(inspector.step(0)).toBe(false);
			expect(ticker.ticks).toBe(before);
		});

		it("has a button for it beside Play, for a paused game only", () => {
			inspector.open();
			const before = ticker.ticks;
			expect(stepButton().disabled).toBe(false);
			stepButton().click();
			expect(ticker.ticks).toBe(before + 1);
			expect(state.isPaused()).toBe(true);
			document.querySelector<HTMLElement>(".mji-run")?.click();
			expect(state.isPaused()).toBe(false);
			expect(stepButton().disabled).toBe(true);
			document.querySelector<HTMLElement>(".mji-run")?.click();
			expect(stepButton().disabled).toBe(false);
		});

		it("steps on N, again while it is held, and not while a field is typed in", () => {
			inspector.open();
			const before = ticker.ticks;
			key(input.KEY.N);
			expect(ticker.ticks).toBe(before + 1);
			key(input.KEY.N, false);
			key(input.KEY.N, false);
			expect(ticker.ticks).toBe(before + 3);
			const filter = document.querySelector(
				".mji-scene input",
			) as HTMLInputElement;
			filter.focus();
			key(input.KEY.N);
			expect(ticker.ticks).toBe(before + 3);
			filter.blur();
			// the keyboard is the game's while it runs
			state.resume();
			const running = ticker.ticks;
			key(input.KEY.N);
			expect(inspector.step()).toBe(false);
			state.pause();
			expect(ticker.ticks).toBeGreaterThanOrEqual(running);
		});

		it("shows what the frame changed when the step returns", () => {
			inspector.open();
			inspector.select(ticker);
			const before = Number(shown("ticks"));
			expect(before).toBe(ticker.ticks);
			inspector.step(3);
			expect(shown("ticks")).toBe(String(before + 3));
		});

		it("gives the game its own camera for the frame, and keeps the view moved away from it", () => {
			inspector.open();
			// the game moves its camera at each frame
			let seen = Number.NaN;
			ticker.update = () => {
				seen = app.viewport.pos.x;
				app.viewport.pos.x += 10;
				return true;
			};
			// a view that was not moved goes with the game's camera
			inspector.step();
			expect(seen).toBe(0);
			expect(app.viewport.pos.x).toBe(10);
			// one that was moved stays where it was put
			wheel(-100, 160, 100);
			pointer("pointerdown", 100, 100);
			pointer("pointermove", 60, 100);
			pointer("pointerup", 60, 100);
			const zoom = app.viewport.zoom;
			const x = app.viewport.pos.x;
			expect(zoom).toBeGreaterThan(1);
			inspector.step();
			// the frame saw the camera where the game had left it
			expect(seen).toBe(10);
			expect(app.viewport.zoom).toBe(zoom);
			expect(app.viewport.pos.x).toBe(x);
			// and the game gets it back as its last frame left it
			inspector.close();
			expect(app.viewport.zoom).toBe(1);
			expect(app.viewport.pos.x).toBe(20);
		});
	});

	describe("after the page is loaded again", () => {
		// a new plugin on the page, as a reload makes one: nothing was closed
		function reload(options = {}): void {
			const saved = savedSession();
			inspector.destroy();
			if (state.isPaused()) {
				state.resume();
			}
			// what the page had kept when it went away, not what closing kept
			if (saved !== null) {
				restoreSession(saved);
			}
			inspector = new InspectorPlugin(options, app);
		}

		it("comes back open, with its overlays, its profiler and its selection", async () => {
			inspector.open();
			inspector.toggleOverlay("bounds", true);
			inspector.toggleProfiler(true);
			inspector.select(inner);
			reload();
			expect(inspector.isOpen).toBe(true);
			expect(state.isPaused()).toBe(true);
			expect(
				document.querySelector<HTMLElement>(".mji-bounds")?.dataset.count,
			).toBe("5");
			expect(document.querySelector<HTMLElement>(".mji-profiler")?.hidden).toBe(
				false,
			);
			// the selection is found again by its place in the tree
			await new Promise((resolve) => setTimeout(resolve, 400));
			expect(inspector.selection.target).toBe(inner);
		});

		it("comes back with what was watched", async () => {
			inspector.open();
			inspector.select(inner);
			Array.from(
				document.querySelectorAll<HTMLElement>(".mji-scroll .mji-prop"),
			)
				.find(
					(node) =>
						node.querySelector(".mji-prop-label")?.textContent === "Position",
				)
				?.querySelector<HTMLElement>(".mji-pin")
				?.click();
			expect(inspector.watches.entries).toHaveLength(1);
			reload();
			await new Promise((resolve) => setTimeout(resolve, 400));
			expect(
				inspector.watches.entries.map((watch) => [
					watch.target,
					watch.group,
					watch.property.label,
				]),
			).toEqual([[inner, "Transform", "Position"]]);
		});

		it("leaves the selection made since alone when the one of before turns up", async () => {
			inspector.open();
			inspector.select(inner);
			reload();
			// before the next reading of the scene looks for the old one
			inspector.select(front);
			await wait(400);
			expect(inspector.selection.target).toBe(front);
		});

		it("keeps nothing for another page of the same site", () => {
			inspector.open();
			inspector.select(inner);
			const saved = savedSession();
			expect(saved).not.toBeNull();
			const here = location.href;
			// another game, served from the same place
			history.replaceState(null, "", "/another-game/");
			try {
				expect(savedSession()).toBeNull();
				inspector.destroy();
				inspector = new InspectorPlugin({}, app);
				expect(inspector.isOpen).toBe(false);
			} finally {
				forgetInspector();
				history.replaceState(null, "", here);
			}
		});

		it("comes back running if it was left running", () => {
			inspector.open();
			document.querySelector<HTMLElement>(".mji-run")?.click();
			expect(state.isPaused()).toBe(false);
			reload();
			expect(inspector.isOpen).toBe(true);
			expect(state.isPaused()).toBe(false);
		});

		it("stays closed if it was closed", () => {
			inspector.open();
			inspector.close();
			reload();
			expect(inspector.isOpen).toBe(false);
		});

		it("forgets a selection that is not there any more", async () => {
			const gone = box("gone", 250, 150, 10, 10);
			app.world.addChild(gone, 5);
			inspector.open();
			inspector.select(gone);
			const saved = savedSession();
			app.world.removeChildNow(gone);
			restoreSession(saved ?? "");
			reload();
			await new Promise((resolve) => setTimeout(resolve, 400));
			expect(inspector.selection.target).toBeNull();
		});

		it("starts as its options say when told not to come back", () => {
			inspector.open();
			inspector.toggleOverlay("bounds", true);
			reload({ restore: false });
			expect(inspector.isOpen).toBe(false);
		});

		it("says that the dev server does the reloading, where one does", () => {
			// the tests are served by one
			inspector.open();
			expect(document.querySelector(".mji-status-watch")?.textContent).toBe(
				"reloads with the dev server",
			);
		});
	});

	describe("how the game runs", () => {
		const frame = (): void => {
			app.repaint();
			app.draw();
		};
		const costRows = (): string[] =>
			Array.from(document.querySelectorAll<HTMLElement>(".mji-cost-row")).map(
				(row) => row.dataset.name ?? "",
			);
		const recordButton = (): HTMLElement | null =>
			document.querySelector<HTMLElement>(".mji-record");
		const costButton = (label: string): HTMLElement | undefined =>
			document.querySelector<HTMLElement>(
				`.mji-costs [aria-label="${label}"]`,
			) ?? undefined;

		it("names the renderer and what the sounds play through, and offers the other renderers", async () => {
			const label = renderer === video.WEBGL ? "WebGL 2" : "Canvas";
			inspector.open();
			frame();
			await wait(300);
			const button = Array.from(
				document.querySelectorAll<HTMLButtonElement>(".mji-status-button"),
			).find((node) => node.textContent.startsWith(label));
			expect(button?.textContent).toBe(`${label} ▴`);
			// Chromium has Web Audio; the test page loaded no sound, so no
			// context was made, and none is made to say so
			expect(document.querySelector(".mji-status")?.textContent).toContain(
				"Web Audio",
			);

			const reloads: (string | null)[] = [];
			const reloadOn = vi
				.spyOn(inspector, "reloadOn")
				.mockImplementation((to) => {
					reloads.push(to);
				});
			onTestFinished(() => {
				reloadOn.mockRestore();
			});
			button?.click();
			const items = (): HTMLButtonElement[] =>
				Array.from(
					document.querySelectorAll<HTMLButtonElement>(
						".mji-menu-up .mji-menu-item",
					),
				);
			for (let tries = 0; items().length === 0 && tries < 50; tries++) {
				await wait(20);
			}
			expect(
				items().map(
					(item) => item.querySelector(".mji-menu-label")?.textContent,
				),
			).toEqual(["WebGPU", "WebGL 2", "Canvas"]);
			const current = items().filter(
				(item) => item.getAttribute("aria-checked") === "true",
			);
			expect(current.map((item) => item.textContent)).toEqual([
				`✓${label}#${renderer === video.WEBGL ? "webgl" : "canvas"}`,
			]);
			expect(current[0].disabled).toBe(true);

			// above the status bar, and not cut off by it
			const menu = document.querySelector(".mji-menu-up");
			const bar = document.querySelector(".mji-status");
			const box = menu?.getBoundingClientRect();
			expect(box?.bottom).toBeLessThanOrEqual(
				bar?.getBoundingClientRect().top ?? 0,
			);
			const seen = document.elementFromPoint(
				(box?.left ?? 0) + 20,
				(box?.top ?? 0) + 10,
			);
			expect(menu?.contains(seen)).toBe(true);

			// a 2D game can be drawn by either: the other one reloads the page on it
			const other = renderer === video.WEBGL ? "canvas" : "webgl";
			const choice = items().find((item) =>
				item.textContent.endsWith(`#${other}`),
			);
			expect(choice?.disabled).toBe(false);
			choice?.click();
			expect(reloads).toEqual([other]);
			expect(menu?.hasAttribute("hidden")).toBe(true);
		});

		it("counts the draw calls of a frame on WebGL, and has none to count on Canvas", async () => {
			// something that is drawn: a renderable draws nothing by itself
			const image = document.createElement("canvas");
			image.width = image.height = 16;
			const layer = new Sprite(40, 40, { image });
			app.world.addChild(layer, 0);
			app.world.update(16);
			onTestFinished(() => {
				app.world.removeChildNow(layer);
			});
			inspector.open();
			frame();
			await new Promise((resolve) => setTimeout(resolve, 400));
			const cell = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-status-item"),
			).find((node) => node.textContent.includes("draw calls"));
			if (renderer === video.WEBGL) {
				expect(cell?.hidden).toBe(false);
				expect(Number(cell?.querySelector("b")?.textContent)).toBeGreaterThan(
					0,
				);
				inspector.toggleProfiler(true);
				frame();
				expect(
					document.querySelector(".mji-graph-legend")?.textContent,
				).toMatch(/[\d,]+ draw calls[\d,]+ triangles/);
			} else {
				expect(cell?.hidden).toBe(true);
			}
			// the context has its own functions back once it closes
			inspector.close();
			const gl = (app.renderer as unknown as { gl?: object }).gl;
			if (gl !== undefined) {
				expect(Object.hasOwn(gl, "drawElements")).toBe(false);
			}
		});

		it("says how many frames were slow, and what the textures take", () => {
			inspector.open();
			inspector.toggleProfiler(true);
			frame();
			const [frames, memory] = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-graph-legend"),
			).map((node) => node.textContent);
			expect(frames).toMatch(/\d+ slow/);
			expect(memory).toMatch(/assets about [\d.]+ (B|kB|MB)/);
		});

		it("measures what each class costs once asked to, the dearest first", async () => {
			// a class that takes its time, and one that takes none
			class Slow extends Renderable {
				override update(): boolean {
					const until = performance.now() + 20;
					while (performance.now() < until) {
						// busy
					}
					return true;
				}
			}
			class Quick extends Renderable {
				override update(): boolean {
					return false;
				}
			}
			const slow = new Slow(10, 30, 10, 10);
			slow.alwaysUpdate = true;
			const quick = [new Quick(40, 30, 10, 10), new Quick(60, 30, 10, 10)];
			app.world.addChild(slow, 5);
			for (const one of quick) {
				app.world.addChild(one, 5);
			}
			// also when a check fails: the tests after this one count the objects
			onTestFinished(() => {
				for (const one of [slow, ...quick]) {
					app.world.removeChildNow(one);
				}
			});
			inspector.destroy();
			inspector = new InspectorPlugin({ pause: false }, app);
			inspector.open();
			inspector.toggleProfiler(true);
			expect(costRows()).toEqual([]);
			expect(document.querySelector(".mji-cost-hint")).not.toBeNull();
			recordButton()?.click();
			expect(recordButton()?.getAttribute("aria-pressed")).toBe("true");
			if (state.isPaused()) {
				state.resume();
			}
			for (let i = 0; i < 6; i++) {
				app.world.update(16);
				frame();
			}
			await new Promise((resolve) => setTimeout(resolve, 400));
			const classes = costRows();
			expect(classes[0]).toBe("Slow");
			expect(classes).toContain("Quick");
			const row = (name: string): HTMLElement | undefined =>
				Array.from(
					document.querySelectorAll<HTMLElement>(".mji-cost-row"),
				).find((node) => node.dataset.name === name);
			expect(row("Quick")?.querySelector(".mji-cost-count")?.textContent).toBe(
				"×2",
			);
			// about twenty milliseconds a frame, not the six frames together, and
			// its own, not the world's: far enough apart for a busy machine
			const cost = Number.parseFloat(
				row("Slow")?.querySelector(".mji-cost-ms")?.textContent ?? "0",
			);
			expect(cost).toBeGreaterThan(15);
			expect(cost).toBeLessThan(60);
			const world = Number.parseFloat(
				row("World")?.querySelector(".mji-cost-ms")?.textContent ?? "0",
			);
			expect(world).toBeLessThan(10);

			// a class's row lists its instances in the Scene panel
			row("Quick")?.click();
			expect(rows()).toEqual(["Quick", "Quick"]);

			// stopping gives every object its own methods back
			recordButton()?.click();
			expect(Object.hasOwn(slow, "update")).toBe(false);
			expect(Object.hasOwn(app.world, "draw")).toBe(false);
			expect(slow.update).toBe(Slow.prototype.update);

			// what was recorded stays, averaged over all of it
			expect(costRows()[0]).toBe("Slow");
			expect(document.querySelector(".mji-cost-length")?.textContent).toMatch(
				/^average of \d+ frames, \d+\.\d s$/,
			);
			expect(inspector.query.performance().costs).toEqual([]);
			// also once the inspector was closed and opened again
			inspector.close();
			inspector.open();
			expect(costRows()[0]).toBe("Slow");

			// downloaded: a file with all of it
			const files: { name: string; blob: Blob }[] = [];
			const make = vi
				.spyOn(URL, "createObjectURL")
				.mockImplementation((blob) => {
					files.push({ name: "", blob: blob as Blob });
					return "blob:recording";
				});
			const click = vi
				.spyOn(HTMLAnchorElement.prototype, "click")
				.mockImplementation(function (this: HTMLAnchorElement) {
					files[0].name = this.download;
				});
			costButton("Download the recording")?.click();
			make.mockRestore();
			click.mockRestore();
			expect(files).toHaveLength(1);
			expect(files[0].name).toMatch(/^melonjs-costs-[\d-]+\.json$/);
			const report = JSON.parse(await files[0].blob.text()) as CostReport;
			expect(report.inspector).toBe(packageJson.version);
			expect(report.renderer).toContain("Renderer");
			expect(report.frames).toBeGreaterThanOrEqual(6);
			expect(report.duration).toBeGreaterThan(300);
			expect(report.costs[0].name).toBe("Slow");
			expect(report.costs.find((row) => row.name === "Quick")?.count).toBe(2);
			expect(report.samples.length).toBeGreaterThan(0);

			// discarded: as before the first recording
			costButton("Discard the recording")?.click();
			expect(costRows()).toEqual([]);
			expect(costButton("Discard the recording")).toBeUndefined();
			expect(document.querySelector(".mji-cost-hint")).not.toBeNull();
		});

		it("records again in place of the last recording", async () => {
			inspector.destroy();
			inspector = new InspectorPlugin({ pause: false }, app);
			inspector.open();
			inspector.toggleProfiler(true);
			recordButton()?.click();
			// nothing ran: there is nothing to keep
			recordButton()?.click();
			expect(costButton("Discard the recording")).toBeUndefined();
			recordButton()?.click();
			for (let i = 0; i < 3; i++) {
				app.world.update(16);
				frame();
			}
			recordButton()?.click();
			expect(costRows().length).toBeGreaterThan(0);
			recordButton()?.click();
			expect(costRows()).toEqual([]);
			expect(costButton("Download the recording")).toBeUndefined();
			inspector.recordCosts(false);
		});

		it("stops recording when it is destroyed, also when it was closed", () => {
			const one = box("recorded", 10, 60, 10, 10);
			app.world.addChild(one, 5);
			// from code, without ever opening
			inspector.recordCosts(true);
			expect(Object.hasOwn(one, "update")).toBe(true);
			inspector.destroy();
			expect(Object.hasOwn(one, "update")).toBe(false);
			expect(Object.hasOwn(app.world, "draw")).toBe(false);
			app.world.removeChildNow(one);
		});

		it("leaves alone a method the game put on an object while it recorded", () => {
			const one = box("replaced", 10, 60, 10, 10);
			app.world.addChild(one, 5);
			inspector.open();
			inspector.recordCosts(true);
			const mine = (): boolean => true;
			one.update = mine;
			inspector.recordCosts(false);
			expect(one.update).toBe(mine);
			app.world.removeChildNow(one);
		});

		it("gives back a method an object had of its own, and stops when it closes", () => {
			const custom = box("custom", 10, 60, 10, 10);
			const mine = (): boolean => false;
			custom.update = mine;
			app.world.addChild(custom, 5);
			inspector.open();
			inspector.recordCosts(true);
			expect(custom.update).not.toBe(mine);
			inspector.close();
			expect(custom.update).toBe(mine);
			expect(Object.hasOwn(custom, "update")).toBe(true);
			app.world.removeChildNow(custom);
		});
	});

	describe("the assets", () => {
		// a picture made here, loaded through the loader as a game's is
		async function loadImage(name: string, width: number, height: number) {
			const canvas = document.createElement("canvas");
			canvas.width = width;
			canvas.height = height;
			const context = canvas.getContext("2d");
			if (context !== null) {
				context.fillStyle = "#e4572e";
				context.fillRect(0, 0, width, height);
			}
			await loader.load({ name, type: "image", src: canvas.toDataURL() });
		}

		const tab = (label: string): HTMLElement | undefined =>
			Array.from(
				document.querySelectorAll<HTMLElement>(".mji-scene .mji-tab"),
			).find((node) => node.textContent === label);
		const assetRows = (): string[] =>
			Array.from(document.querySelectorAll(".mji-asset .mji-asset-name")).map(
				(node) => node.textContent,
			);
		const rowOf = (name: string): HTMLElement | undefined =>
			Array.from(document.querySelectorAll<HTMLElement>(".mji-asset")).find(
				(node) => node.querySelector(".mji-asset-name")?.textContent === name,
			);

		beforeAll(async () => {
			await loadImage("hero-sheet", 64, 32);
			await loadImage("tiles", 128, 128);
			await loader.load({
				name: "level-data",
				type: "json",
				src: `data:application/json,${encodeURIComponent(
					JSON.stringify({ rooms: 3, name: "cave" }),
				)}`,
			});
		});
		afterAll(() => {
			loader.unload({ name: "hero-sheet", type: "image" });
			loader.unload({ name: "tiles", type: "image" });
			loader.unload({ name: "level-data", type: "json" });
		});

		it("is a second panel of the left dock, behind the scene", () => {
			inspector.open();
			const panel = document.querySelector<HTMLElement>(".mji-assets");
			expect(panel?.hidden).toBe(true);
			expect(tab("Scene")?.getAttribute("aria-pressed")).toBe("true");
			tab("Assets")?.click();
			expect(panel?.hidden).toBe(false);
			expect(tab("Assets")?.getAttribute("aria-pressed")).toBe("true");
			// the tree is behind it, and comes back
			expect(
				document.querySelector(".mji-row")?.closest("[hidden]"),
			).not.toBeNull();
			tab("Scene")?.click();
			expect(panel?.hidden).toBe(true);
			expect(
				document.querySelector(".mji-row")?.closest("[hidden]"),
			).toBeNull();
		});

		it("lists what the loader holds, by kind, with what each is", () => {
			inspector.open();
			tab("Assets")?.click();
			expect(assetRows()).toEqual(
				expect.arrayContaining(["hero-sheet", "tiles", "level-data"]),
			);
			const headings = Array.from(
				document.querySelectorAll(".mji-assets .mji-group-title"),
			).map((node) => node.textContent);
			expect(headings.some((text) => text.includes("Images"))).toBe(true);
			expect(headings.some((text) => text.includes("JSON"))).toBe(true);
			expect(
				rowOf("hero-sheet")?.querySelector(".mji-class")?.textContent,
			).toBe("64 × 32");
			expect(
				rowOf("level-data")?.querySelector(".mji-class")?.textContent,
			).toBe("2 keys");
			// an image has a thumbnail, drawn
			expect(
				rowOf("tiles")
					?.querySelector("canvas")
					?.classList.contains("mji-asset-nothumb"),
			).toBe(false);
		});

		it("lists an asset of a type a plugin adds, and where it came from", async () => {
			// a parser of a plugin's own, as Spine's: the loader keeps no copy
			// of what it loads, and lists it all the same
			loader.setParser(
				"skeleton",
				(_asset: unknown, onload?: () => void) => {
					onload?.();
					return 1;
				},
				{ unload: () => true },
			);
			// a preload announces each asset as it loads, with where it is
			await loader.preload(
				[{ name: "hero-skeleton", type: "skeleton", src: "data/hero.json" }],
				undefined,
				false,
			);
			inspector.open();
			tab("Assets")?.click();
			expect(assetRows()).toContain("hero-skeleton");
			const headings = Array.from(
				document.querySelectorAll(".mji-assets .mji-group-title"),
			).map((node) => node.textContent);
			// under its own type, for want of a name
			expect(headings.some((text) => text.includes("skeleton"))).toBe(true);
			rowOf("hero-skeleton")?.click();
			// seen as it loaded, so with its source
			expect(document.querySelector(".mji-assets")?.textContent).toContain(
				"data/hero.json",
			);
			// unloaded, it leaves the list: the loader no longer holds it
			loader.unload({ name: "hero-skeleton", type: "skeleton" });
			tab("Scene")?.click();
			tab("Assets")?.click();
			expect(assetRows()).not.toContain("hero-skeleton");
		});

		it("lists nothing the loader does not hold, whatever was announced", () => {
			event.emit(event.LOADER_PROGRESS, 1, {
				name: "never-loaded",
				type: "audio",
				src: "sfx/",
			});
			inspector.open();
			tab("Assets")?.click();
			expect(assetRows()).not.toContain("never-loaded");
		});

		it("shows an asset larger, with its size, on a click", () => {
			inspector.open();
			tab("Assets")?.click();
			const preview = document.querySelector<HTMLElement>(".mji-asset-preview");
			expect(preview?.hidden).toBe(true);
			rowOf("tiles")?.click();
			expect(preview?.hidden).toBe(false);
			expect(preview?.querySelector(".mji-asset-picture")).not.toBeNull();
			const lines = Array.from(
				preview?.querySelectorAll(".mji-prop") ?? [],
			).map((node) => node.textContent);
			expect(lines).toContain("Typeimage");
			expect(lines).toContain("Nametiles");
			expect(lines).toContain("Size128 × 128 pixels");
			// 128 × 128 × 4 bytes, as the texture it becomes
			expect(lines).toContain("In memoryabout 64 kB");
			// a click again lets it go
			rowOf("tiles")?.click();
			expect(preview?.hidden).toBe(true);
		});

		it("filters by name or kind, and closes a kind from its heading", () => {
			inspector.open();
			tab("Assets")?.click();
			const filter = document.querySelector<HTMLInputElement>(
				".mji-assets .mji-filter",
			);
			if (filter === null) {
				throw new Error("no filter");
			}
			filter.value = "hero";
			filter.dispatchEvent(new Event("input"));
			expect(assetRows()).toEqual(["hero-sheet"]);
			filter.value = "json";
			filter.dispatchEvent(new Event("input"));
			expect(assetRows()).toEqual(["level-data"]);
			filter.value = "";
			filter.dispatchEvent(new Event("input"));
			Array.from(
				document.querySelectorAll<HTMLElement>(".mji-assets .mji-group-title"),
			)
				.find((node) => node.textContent.includes("Images"))
				?.click();
			expect(assetRows()).not.toContain("tiles");
			expect(assetRows()).toContain("level-data");
		});

		it("says what it all takes in memory, by kind, in any browser", () => {
			inspector.open();
			tab("Assets")?.click();
			const total = document.querySelector(".mji-asset-memory-head b");
			// at least the two images: 64 × 32 and 128 × 128 pixels, 4 bytes each
			const text = total?.textContent ?? "";
			expect(text).toMatch(/^about [\d.]+ (kB|MB)$/);
			const kiloBytes =
				Number.parseFloat(text.replace("about ", "")) *
				(text.endsWith("MB") ? 1024 : 1);
			expect(kiloBytes).toBeGreaterThanOrEqual(72);
			// a part of the bar for each kind that takes room
			const parts = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-asset-memory-bar i"),
			).map((node) => node.title);
			expect(parts.some((title) => title.startsWith("Images: about"))).toBe(
				true,
			);
			expect(parts.some((title) => title.startsWith("JSON: about"))).toBe(true);
			// and each kind's heading says what the kind takes
			const images = Array.from(
				document.querySelectorAll(".mji-assets .mji-group-title"),
			).find((node) => node.textContent.includes("Images"));
			expect(images?.querySelector(".mji-count")?.textContent).toMatch(
				/^\d+ · [\d.]+ (kB|MB)$/,
			);
		});

		it("follows what is loaded and unloaded: another level, another list", async () => {
			inspector.open();
			tab("Assets")?.click();
			const total = (): string =>
				document.querySelector(".mji-asset-memory-head b")?.textContent ?? "";
			await loadImage("level2-tiles", 256, 256);
			// the loader says a level's assets are in: read at once, not later
			event.emit(event.LOADER_COMPLETE);
			expect(assetRows()).toContain("level2-tiles");
			const withLevel = total();
			rowOf("level2-tiles")?.click();
			expect(
				document.querySelector<HTMLElement>(".mji-asset-preview")?.hidden,
			).toBe(false);
			// the level is left: its assets go, with the memory they took
			loader.unload({ name: "level2-tiles", type: "image" });
			event.emit(event.LEVEL_LOADED, "level3");
			expect(assetRows()).not.toContain("level2-tiles");
			expect(total()).not.toBe(withLevel);
			// and what was shown of it is no longer shown
			expect(
				document.querySelector<HTMLElement>(".mji-asset-preview")?.hidden,
			).toBe(true);
		});

		it("shows a file again when another is loaded under its name", async () => {
			inspector.open();
			tab("Assets")?.click();
			await loadImage("swap", 16, 16);
			event.emit(event.LOADER_COMPLETE);
			expect(rowOf("swap")?.querySelector(".mji-class")?.textContent).toBe(
				"16 × 16",
			);
			loader.unload({ name: "swap", type: "image" });
			await loadImage("swap", 64, 64);
			event.emit(event.LOADER_COMPLETE);
			expect(rowOf("swap")?.querySelector(".mji-class")?.textContent).toBe(
				"64 × 64",
			);
			loader.unload({ name: "swap", type: "image" });
		});

		it("takes in what loads later, with where it came from", async () => {
			inspector.open();
			tab("Assets")?.click();
			expect(assetRows()).not.toContain("late-data");
			await loader.preload(
				[
					{
						name: "late-data",
						type: "json",
						src: "data:application/json,%7B%22level%22%3A2%7D",
					},
				],
				undefined,
				false,
			);
			await new Promise((resolve) => setTimeout(resolve, 400));
			expect(assetRows()).toContain("late-data");
			rowOf("late-data")?.click();
			expect(
				document.querySelector(".mji-asset-preview")?.textContent,
			).toContain("Sourcedata:application/json");
			loader.unload({ name: "late-data", type: "json" });
		});
	});

	describe("what is under the pointer", () => {
		// a click from a script reaches a button the pointer does not
		const reached = (node: Element): boolean => {
			const rect = node.getBoundingClientRect();
			const top = document.elementFromPoint(
				rect.x + rect.width / 2,
				rect.y + rect.height / 2,
			);
			return top !== null && node.contains(top);
		};
		const buttonsOf = (place: string): HTMLButtonElement[] =>
			Array.from(
				document.querySelectorAll<HTMLButtonElement>(`${place} button`),
			).filter((node) => node.getBoundingClientRect().width > 0);

		it("is the list of the keys, whose button puts it away", () => {
			inspector.open();
			document
				.querySelector<HTMLElement>(
					'.mji-toolbar [aria-label="Keyboard shortcuts"]',
				)
				?.click();
			const sheet = document.querySelector(".mji-shortcuts") as HTMLElement;
			expect(reached(sheet)).toBe(true);
			const [close] = buttonsOf(".mji-shortcuts");
			expect(reached(close)).toBe(true);
			close.click();
			expect(document.querySelector(".mji-shortcuts")).toBeNull();
		});

		it("is the end of the status bar, however wide the docks are", async () => {
			inspector.open();
			for (const width of [1600, 1280, 1100, 1000, 800, 390, 360, 320]) {
				await resizePage(width, 800);
				for (const name of ["Events", "Profiler"]) {
					const button = buttonsOf(".mji-status").find((node) =>
						node.textContent.startsWith(name),
					);
					const rect = button?.getBoundingClientRect();
					const bar = document
						.querySelector(".mji-status")
						?.getBoundingClientRect();
					expect(
						rect?.right,
						`${name} at ${String(width)}`,
					).toBeLessThanOrEqual(bar?.right ?? 0);
				}
			}
			await resizePage(1280, 800);
		});

		it("is each button of the bars, the docks and the panels", () => {
			inspector.open();
			inspector.select(front);
			for (const show of [
				() => {
					inspector.toggleProfiler(true);
				},
				() => {
					inspector.toggleEvents(true);
				},
			]) {
				show();
				for (const place of [
					".mji-toolbar",
					".mji-viewbar",
					".mji-status",
					".mji-dock-head",
					".mji-tabs",
					".mji-profiler:not([hidden])",
				]) {
					const buttons = buttonsOf(place);
					expect(buttons.length, place).toBeGreaterThan(0);
					for (const button of buttons) {
						expect(reached(button), `${place} ${button.title}`).toBe(true);
					}
				}
			}
		});
	});

	describe("on a narrow screen", () => {
		beforeEach(async () => {
			await resizePage(390, 800);
			inspector.destroy();
			inspector = new InspectorPlugin({}, app);
		});
		afterEach(async () => {
			await resizePage(1280, 800);
		});

		const dock = (name: string): HTMLElement | null =>
			document.querySelector<HTMLElement>(`.mji-${name}`);
		const tab = (label: string): HTMLElement | undefined =>
			Array.from(document.querySelectorAll<HTMLElement>(".mji-sheet-tab")).find(
				(node) => node.textContent === label,
			);

		it("puts the docks in a sheet under the game, one at a time behind tabs", () => {
			inspector.open();
			expect(
				document.querySelector(".mji")?.classList.contains("mji-compact"),
			).toBe(true);
			// the Scene dock first, across the whole width; the other behind it
			expect(dock("scene")?.hidden).toBe(false);
			expect(dock("inspector")?.hidden).toBe(true);
			const sheet = dock("scene")?.getBoundingClientRect();
			expect(sheet?.width).toBeCloseTo(390, 0);
			expect(sheet?.bottom).toBeCloseTo(800, 0);
			// and the game is above it, whole
			const canvas = app.renderer.getCanvas().getBoundingClientRect();
			expect(canvas.left).toBeGreaterThanOrEqual(0);
			expect(canvas.right).toBeLessThanOrEqual(390);
			expect(canvas.bottom).toBeLessThanOrEqual(sheet?.top ?? 0);
			expect(canvas.width).toBeGreaterThan(200);
			tab("Inspector")?.click();
			expect(dock("scene")?.hidden).toBe(true);
			expect(dock("inspector")?.hidden).toBe(false);
			expect(tab("Inspector")?.getAttribute("aria-pressed")).toBe("true");
		});

		it("lowers the sheet on a tap of the tab in front, and gives the game the room", () => {
			inspector.open();
			// the status bar sits on whatever is under the game
			const statusTop = (): number =>
				document.querySelector(".mji-status")?.getBoundingClientRect().top ?? 0;
			const before = statusTop();
			tab("Scene")?.click();
			expect(dock("scene")?.hidden).toBe(true);
			expect(dock("inspector")?.hidden).toBe(true);
			// down to the row of tabs, at the foot of the screen
			expect(statusTop()).toBeGreaterThan(before + 100);
			expect(statusTop()).toBeCloseTo(800 - 36 - 24, 0);
			// and the tabs went down with the sheet: not left across the game
			const tabs = document
				.querySelector(".mji-sheet-tabs")
				?.getBoundingClientRect();
			expect(tabs?.bottom).toBeCloseTo(800, 0);
			expect(tabs?.top).toBeCloseTo(statusTop() + 24, 0);
			// nor is the game under any of it
			expect(
				app.renderer.getCanvas().getBoundingClientRect().bottom,
			).toBeLessThanOrEqual(statusTop());
			tab("Scene")?.click();
			expect(dock("scene")?.hidden).toBe(false);
		});

		it("brings the Inspector to the front on a tap of the game", () => {
			inspector.open();
			click(130, 120);
			expect(inspector.selection.target).toBe(front);
			expect(dock("inspector")?.hidden).toBe(false);
			expect(dock("scene")?.hidden).toBe(true);
		});

		describe("with a panel under the game", () => {
			const panel = (): HTMLElement | null =>
				document.querySelector<HTMLElement>(".mji-profiler:not(.mji-events)");
			const gameHeight = (): number =>
				app.renderer.getCanvas().getBoundingClientRect().height;

			it("lowers the sheet for it, and the game keeps its size", () => {
				inspector.open();
				const before = gameHeight();
				inspector.toggleProfiler(true);
				expect(dock("scene")?.hidden).toBe(true);
				expect(gameHeight()).toBeGreaterThanOrEqual(before);
				const tabs = document
					.querySelector(".mji-sheet-tabs")
					?.getBoundingClientRect();
				expect(tabs?.bottom).toBeCloseTo(800, 0);
				// what is in the panel stays in it
				const bottom = panel()?.getBoundingClientRect().bottom ?? 0;
				const parts = Array.from(
					panel()?.querySelectorAll(".mji-graph, .mji-graph-canvas") ?? [],
				);
				expect(parts).toHaveLength(5);
				for (const part of parts) {
					const rect = part.getBoundingClientRect();
					expect(rect.bottom).toBeLessThanOrEqual(bottom);
					expect(rect.height).toBeGreaterThan(20);
				}
			});

			it("puts it away when the sheet is raised", () => {
				inspector.open();
				inspector.toggleProfiler(true);
				tab("Inspector")?.click();
				expect(dock("inspector")?.hidden).toBe(false);
				expect(panel()?.hidden).toBe(true);
				// and a tap on the paused game raises it too
				inspector.toggleEvents(true);
				expect(dock("inspector")?.hidden).toBe(true);
				click(130, 120);
				expect(inspector.selection.target).not.toBeNull();
				expect(dock("inspector")?.hidden).toBe(false);
				expect(document.querySelector<HTMLElement>(".mji-events")?.hidden).toBe(
					true,
				);
			});

			it("keeps the panel when the window becomes narrow, or opens so", async () => {
				inspector.toggleProfiler(true);
				inspector.open();
				expect(panel()?.hidden).toBe(false);
				expect(dock("scene")?.hidden).toBe(true);
				await resizePage(1280, 800);
				// room for all of it
				expect(panel()?.hidden).toBe(false);
				expect(dock("scene")?.hidden).toBe(false);
				await resizePage(390, 800);
				expect(panel()?.hidden).toBe(false);
				expect(dock("scene")?.hidden).toBe(true);
			});
		});

		it("shows its version next to its name when there is room", async () => {
			inspector.open();
			const version = document.querySelector<HTMLElement>(".mji-version");
			expect(version?.getBoundingClientRect().width).toBe(0);
			await resizePage(1280, 800);
			expect(version?.getBoundingClientRect().width).toBeGreaterThan(0);
			expect(
				document.querySelector(".mji-toolbar .mji-title")?.textContent,
			).toBe(`melonJS Inspector ${packageJson.version}`);
		});

		it("keeps the top bar to the play control, the pointer's owner and the way out", () => {
			inspector.open();
			const showing = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-toolbar .mji-button"),
			)
				.filter((node) => node.getBoundingClientRect().width > 0)
				.map((node) => node.textContent.trim());
			expect(showing).toEqual(["▶  Play", "⌖ Pick", "✕"]);
			// all of it within the screen's width
			const bar = document
				.querySelector(".mji-toolbar")
				?.getBoundingClientRect();
			for (const node of document.querySelectorAll(
				".mji-toolbar .mji-button",
			)) {
				expect(node.getBoundingClientRect().right).toBeLessThanOrEqual(
					bar?.right ?? 0,
				);
			}
		});

		it("goes back to a dock on each side when there is room again", async () => {
			inspector.open();
			await resizePage(1280, 800);
			expect(
				document.querySelector(".mji")?.classList.contains("mji-compact"),
			).toBe(false);
			expect(dock("scene")?.hidden).toBe(false);
			expect(dock("inspector")?.hidden).toBe(false);
			expect(dock("scene")?.getBoundingClientRect().width).toBeCloseTo(260, 0);
		});
	});

	describe("with two fingers", () => {
		function finger(type: string, id: number, x: number, y: number): void {
			const canvas = app.renderer.getCanvas();
			const rect = canvas.getBoundingClientRect();
			canvas.dispatchEvent(
				new PointerEvent(type, {
					pointerId: id,
					pointerType: "touch",
					bubbles: true,
					cancelable: true,
					clientX: rect.left + (x * rect.width) / app.renderer.width,
					clientY: rect.top + (y * rect.height) / app.renderer.height,
				}),
			);
		}

		it("zooms on a pinch, around the middle of the fingers, and selects nothing", () => {
			inspector.open();
			inspector.select(back);
			const before = app.viewport.localToWorld(160, 100).clone();
			finger("pointerdown", 1, 120, 100);
			finger("pointerdown", 2, 200, 100);
			// spread to twice as far apart, about the same middle
			finger("pointermove", 1, 80, 100);
			finger("pointermove", 2, 240, 100);
			expect(app.viewport.zoom).toBeCloseTo(2, 1);
			const after = app.viewport.localToWorld(160, 100);
			// about: the fingers are heard of one after the other
			expect(Math.abs(after.x - before.x)).toBeLessThan(5);
			finger("pointerup", 1, 80, 100);
			finger("pointerup", 2, 240, 100);
			expect(inspector.selection.target).toBe(back);
		});

		it("slides the view when both fingers move together", () => {
			inspector.open();
			finger("pointerdown", 1, 120, 100);
			finger("pointerdown", 2, 200, 100);
			finger("pointermove", 1, 150, 110);
			finger("pointermove", 2, 230, 110);
			finger("pointerup", 1, 150, 110);
			finger("pointerup", 2, 230, 110);
			expect(app.viewport.zoom).toBeCloseTo(1, 2);
			expect(app.viewport.pos.x).toBeCloseTo(-30, 0);
			expect(app.viewport.pos.y).toBeCloseTo(-10, 0);
		});

		it("still takes one finger's tap as a click, and its drag as a drag", () => {
			inspector.open();
			finger("pointerdown", 1, 130, 120);
			finger("pointerup", 1, 130, 120);
			expect(inspector.selection.target).toBe(front);
			finger("pointerdown", 1, 200, 100);
			finger("pointermove", 1, 230, 100);
			finger("pointerup", 1, 230, 100);
			expect(app.viewport.pos.x).toBeCloseTo(-30, 0);
		});
	});

	describe("picking", () => {
		it("lists what is under a point, the one on top first and the unpainted last", () => {
			expect(inspector.pick(130, 120)).toEqual([front, back, zone]);
			expect(inspector.pick(105, 105)).toEqual([back, zone]);
			expect(inspector.pick(300, 20)).toEqual([]);
		});

		it("finds a renderable inside a container, and a floating one in screen space", () => {
			expect(inspector.pick(30, 160)).toEqual([inner]);
			expect(inspector.pick(10, 10)).toEqual([hud]);
			// the view moved: the HUD stays where it is on the screen
			app.viewport.pos.set(500, 500);
			expect(pickAll(app.world, app.viewport, 10, 10)).toEqual([hud]);
		});

		it("follows the camera's position and zoom", () => {
			app.viewport.pos.set(100, 100);
			// below the HUD, which stays in the corner of the screen
			expect(inspector.pick(5, 25)).toEqual([back, zone]);
			app.viewport.zoom = 2;
			// world (125, 115) is at screen (50, 30)
			expect(inspector.pick(50, 30)).toEqual([front, back, zone]);
		});

		it("selects on a click, goes one deeper on the next, and clears on nothing", () => {
			inspector.open();
			click(130, 120);
			expect(inspector.selection.target).toBe(front);
			click(130, 120);
			expect(inspector.selection.target).toBe(back);
			click(130, 120);
			expect(inspector.selection.target).toBe(zone);
			// the last one there: the next click lets go of it
			click(130, 120);
			expect(inspector.selection.target).toBeNull();
			click(130, 120);
			expect(inspector.selection.target).toBe(front);
			click(300, 20);
			expect(inspector.selection.target).toBeNull();
		});

		it("starts from the top again on another spot", () => {
			inspector.open();
			click(130, 120);
			click(135, 130);
			expect(inspector.selection.target).toBe(front);
		});

		it("keeps the pointer from the game while open, and gives it back", () => {
			let seen = 0;
			const count = (): void => {
				seen++;
			};
			const canvas = app.renderer.getCanvas();
			canvas.addEventListener("pointerdown", count);
			inspector.open();
			click(130, 120);
			expect(seen).toBe(0);
			inspector.close();
			click(130, 120);
			expect(seen).toBe(1);
			expect(inspector.selection.target).toBe(front);
			canvas.removeEventListener("pointerdown", count);
		});

		it("tells of each change of selection", () => {
			const seen: (Renderable | null)[] = [];
			inspector.destroy();
			inspector = new InspectorPlugin(
				{ onSelect: (target) => seen.push(target) },
				app,
			);
			inspector.select(back);
			inspector.select(back);
			inspector.select(null);
			expect(seen).toEqual([back, null]);
		});

		it("clears the selection on Escape", () => {
			inspector.open();
			inspector.select(back);
			key(input.KEY.ESC);
			expect(inspector.selection.target).toBeNull();
		});
	});

	describe("the view", () => {
		it("moves with a drag, which is not a click", () => {
			inspector.open();
			inspector.select(back);
			pointer("pointerdown", 200, 100);
			pointer("pointermove", 230, 110);
			pointer("pointerup", 230, 110);
			expect(app.viewport.pos.x).toBeCloseTo(-30, 0);
			expect(app.viewport.pos.y).toBeCloseTo(-10, 0);
			expect(inspector.selection.target).toBe(back);
		});

		it("zooms on the wheel, around the pointer", () => {
			inspector.open();
			const before = app.viewport.localToWorld(130, 120).clone();
			wheel(-400, 130, 120);
			expect(app.viewport.zoom).toBeGreaterThan(1);
			const after = app.viewport.localToWorld(130, 120);
			expect(after.x).toBeCloseTo(before.x, 0);
			expect(after.y).toBeCloseTo(before.y, 0);
			wheel(2000, 130, 120);
			expect(app.viewport.zoom).toBeLessThan(1);
		});

		it("goes past the camera's bounds, and leaves them as they were", () => {
			app.viewport.setBounds(0, 0, 320, 200);
			inspector.open();
			inspector.select(back);
			pointer("pointerdown", 200, 100);
			pointer("pointermove", 260, 100);
			pointer("pointerup", 260, 100);
			expect(app.viewport.pos.x).toBeLessThan(0);
			expect(app.viewport.bounds.width).toBe(320);
		});

		it("puts the camera back on closing: position, zoom and target", () => {
			app.viewport.follow(back, app.viewport.AXIS.BOTH);
			app.viewport.pos.set(12, 34);
			inspector.open();
			expect(app.viewport.target).toBeNull();
			wheel(-400, 130, 120);
			pointer("pointerdown", 200, 100);
			pointer("pointermove", 260, 150);
			pointer("pointerup", 260, 150);
			inspector.close();
			expect(app.viewport.pos.x).toBe(12);
			expect(app.viewport.pos.y).toBe(34);
			expect(app.viewport.zoom).toBe(1);
			expect(app.viewport.target).toBe(back.pos);
		});

		it("goes back to the game's view on reset, still open", () => {
			inspector.open();
			wheel(600, 130, 120);
			inspector.resetView();
			expect(app.viewport.zoom).toBe(1);
			expect(app.viewport.pos.x).toBe(0);
			expect(inspector.isOpen).toBe(true);
		});

		it("centres on the selection when asked, by the key too", () => {
			inspector.open();
			inspector.select(inner);
			key(input.KEY.F);
			const centre = app.viewport.localToWorld(160, 100);
			expect(centre.x).toBeCloseTo(35, 0);
			expect(centre.y).toBeCloseTo(165, 0);
		});

		describe.each([
			["turns with what it follows", 0],
			["turns with it, and leans back", 0.5],
		])("of a camera that %s", (_name, pitch) => {
			beforeEach(() => {
				const { viewport } = app;
				viewport.pitch = pitch;
				viewport.zoom = 0.8;
				viewport.offset.set(0, -30);
				viewport.followRotation = true;
				front.currentTransform.rotate(1.1);
				viewport.follow(front, viewport.AXIS.BOTH);
			});
			afterEach(() => {
				const { viewport } = app;
				viewport.followRotation = false;
				viewport.offset.set(0, 0);
				viewport.roll = 0;
				viewport.pitch = 0;
				front.currentTransform.identity();
			});
			const at = (x: number, y: number) => {
				const { x: worldX, y: worldY } = app.viewport.localToWorld(x, y);
				return { x: worldX, y: worldY };
			};

			it("shows what the game did on opening, and turns on once closed", () => {
				const seen = at(40, 170);
				inspector.open();
				expect(at(40, 170)).toEqual(seen);
				pointer("pointerdown", 200, 100);
				pointer("pointermove", 260, 150);
				pointer("pointerup", 260, 150);
				inspector.close();
				expect(at(40, 170)).toEqual(seen);

				front.currentTransform.rotate(0.4);
				app.viewport.update(16);
				expect(app.viewport.roll).toBeCloseTo(1.5, 5);
			});

			it("slides under the pointer", () => {
				inspector.open();
				inspector.select(back);
				// from the middle of the view
				const held = at(160, 100);
				pointer("pointerdown", 160, 100);
				pointer("pointermove", 190, 160);
				pointer("pointerup", 190, 160);
				const now = at(190, 160);
				expect(Math.abs(now.x - held.x)).toBeLessThan(1.5);
				expect(Math.abs(now.y - held.y)).toBeLessThan(1.5);
			});

			it("centres on the selection", () => {
				inspector.open();
				inspector.select(inner);
				key(input.KEY.F);
				const centre = at(160, 100);
				expect(Math.abs(centre.x - 35)).toBeLessThan(1.5);
				expect(Math.abs(centre.y - 165)).toBeLessThan(1.5);
			});

			it("outlines the game's view where it is", () => {
				inspector.open();
				const view = new PanZoomView(app.viewport, app.world);
				const outline = () => {
					const { x, y, width, height } = view.gameFrame() as ScreenRect;
					return [x, y, width, height].map((value) => {
						// (a -0 is a 0)
						return Math.round(value) + 0;
					});
				};
				expect(outline()).toEqual([0, 0, 320, 200]);
				if (pitch === 0) {
					view.drag(50, 20);
					expect(outline()).toEqual([50, 20, 320, 200]);
					view.zoomAt(0.5, 0, 0);
					expect(outline()).toEqual([25, 10, 160, 100]);
				} else {
					// nearer the bottom, it is nearer the eye: larger
					view.drag(0, 40);
					const [x, y, width] = outline();
					expect(y).toBeGreaterThan(20);
					expect(width).toBeGreaterThan(320);
					expect(x + width / 2).toBeCloseTo(160, -1);
				}
				view.release();
			});
		});

		it("zooms and resets from the camera bar", () => {
			inspector.open();
			const buttons = Array.from(
				document.querySelectorAll<HTMLElement>(
					".mji-viewbar-group:first-child .mji-button",
				),
			);
			const [further, readout, closer] = buttons;
			expect(buttons).toHaveLength(3);
			// a 2D view does not turn: no orientation gizmo
			expect(document.querySelector<HTMLElement>(".mji-gizmo")?.hidden).toBe(
				true,
			);
			expect(readout.textContent).toBe("100%");
			closer.click();
			expect(app.viewport.zoom).toBeCloseTo(1.25);
			expect(readout.textContent).toBe("125%");
			// about the middle of the view
			expect(app.viewport.localToWorld(160, 100).x).toBeCloseTo(160, 0);
			further.click();
			further.click();
			expect(app.viewport.zoom).toBeCloseTo(0.8);
			readout.click();
			expect(app.viewport.zoom).toBe(1);
			expect(app.viewport.pos.x).toBe(0);
		});

		it("moves on the arrow keys, zooms on plus and minus, resets on Home", () => {
			inspector.open();
			key(input.KEY.RIGHT);
			key(input.KEY.DOWN);
			expect(app.viewport.pos.x).toBe(40);
			expect(app.viewport.pos.y).toBe(40);
			// held, the key repeats, and the view keeps moving
			event.emit(event.KEYDOWN, undefined, input.KEY.LEFT, true);
			event.emit(event.KEYDOWN, undefined, input.KEY.LEFT, false);
			expect(app.viewport.pos.x).toBe(-40);
			key(input.KEY.PLUS);
			expect(app.viewport.zoom).toBeCloseTo(1.25);
			key(input.KEY.MINUS);
			key(input.KEY.MINUS);
			expect(app.viewport.zoom).toBeCloseTo(0.8);
			key(input.KEY.HOME);
			expect(app.viewport.zoom).toBe(1);
			expect(app.viewport.pos.x).toBe(0);
			expect(app.viewport.pos.y).toBe(0);
		});

		it("leaves the view alone on those keys while closed, and toggles once for a held key", () => {
			key(input.KEY.RIGHT);
			key(input.KEY.PLUS);
			expect(app.viewport.pos.x).toBe(0);
			expect(app.viewport.zoom).toBe(1);
			event.emit(event.KEYDOWN, undefined, input.KEY.I, true);
			event.emit(event.KEYDOWN, undefined, input.KEY.I, false);
			event.emit(event.KEYDOWN, undefined, input.KEY.I, false);
			expect(inspector.isOpen).toBe(true);
		});

		it("toggles once for a held key the engine reports as pressed again", () => {
			inspector.open();
			// the engine has no binding for the key: each repeat is an edge
			event.emit(event.KEYDOWN, undefined, input.KEY.P, true);
			event.emit(event.KEYDOWN, undefined, input.KEY.P, true);
			event.emit(event.KEYDOWN, undefined, input.KEY.P, true);
			const shown = (): boolean =>
				document.querySelector<HTMLElement>(".mji-profiler")?.hidden === false;
			expect(shown()).toBe(true);
			event.emit(event.KEYUP, undefined, input.KEY.P);
			event.emit(event.KEYDOWN, undefined, input.KEY.P, true);
			expect(shown()).toBe(false);
			event.emit(event.KEYUP, undefined, input.KEY.P);
		});

		it("frames what the game's camera shows, once the view has left it", () => {
			inspector.open();
			const frame = document.querySelector<HTMLElement>(".mji-gameframe");
			expect(frame?.hidden).toBe(true);
			wheel(700, 160, 100);
			expect(frame?.hidden).toBe(false);
			const canvas = app.renderer.getCanvas().getBoundingClientRect();
			const scale = canvas.width / app.renderer.width;
			const rect = frame?.getBoundingClientRect();
			// the game's 320 x 200 view, as small as the zoom makes it
			expect(rect?.width).toBeCloseTo(320 * app.viewport.zoom * scale, 0);
			expect(rect?.height).toBeCloseTo(200 * app.viewport.zoom * scale, 0);
			const origin = app.viewport.worldToLocal(0, 0);
			expect((rect?.left ?? 0) - canvas.left).toBeCloseTo(origin.x * scale, 0);
			inspector.resetView();
			expect(frame?.hidden).toBe(true);
		});

		it("gives the camera and the keys back to the game while it runs", () => {
			app.viewport.follow(back, app.viewport.AXIS.BOTH);
			app.viewport.pos.set(12, 34);
			inspector.open();
			wheel(-400, 130, 120);
			const run = document.querySelector<HTMLElement>(".mji-run");
			// the view's own controls, in the viewport's header
			const bar = document.querySelector<HTMLElement>(
				".mji-viewbar-group:first-child",
			);
			expect(bar?.hidden).toBe(false);
			run?.click();
			// running: the game's view, following what it followed
			expect(app.viewport.zoom).toBe(1);
			expect(app.viewport.pos.x).toBe(12);
			expect(app.viewport.target).toBe(back.pos);
			expect(bar?.hidden).toBe(true);
			// the keys are the game's, and so is the view
			key(input.KEY.RIGHT);
			key(input.KEY.PLUS);
			pointer("pointerdown", 200, 100);
			pointer("pointermove", 260, 150);
			pointer("pointerup", 260, 150);
			expect(app.viewport.zoom).toBe(1);
			expect(app.viewport.pos.x).toBe(12);
			// so is a click, at world (130, 120) as the camera stands, until
			// Pick is turned on for the running game
			click(118, 86);
			expect(inspector.selection.target).toBeNull();
			inspector.togglePick();
			click(118, 86);
			expect(inspector.selection.target).toBe(front);
			// paused again: the free view is back
			run?.click();
			expect(bar?.hidden).toBe(false);
			expect(app.viewport.target).toBeNull();
			key(input.KEY.PLUS);
			expect(app.viewport.zoom).toBeCloseTo(1.25);
		});

		// the number of lines one of the scene's overlays draws
		function drawn(layer: string): number {
			return Number(
				document.querySelector<HTMLElement>(`.mji-${layer}`)?.dataset.count ??
					0,
			);
		}

		// the checkbox of an overlay, in the viewport's Overlays menu
		function overlayBox(label: string): HTMLInputElement {
			const row = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-menu-item"),
			).find((node) => node.textContent.includes(label));
			const box = row?.querySelector("input");
			if (box === null || box === undefined) {
				throw new Error(`no ${label} overlay`);
			}
			return box;
		}

		it("draws every bounding box when asked, from the Overlays menu or the B key", () => {
			inspector.open();
			const path = (): string =>
				document.querySelector(".mji-bounds path")?.getAttribute("d") ?? "";
			expect(drawn("bounds")).toBe(0);
			// the menu opens from its button, and closes on a click elsewhere
			const menu = document.querySelector<HTMLElement>(
				".mji-viewbar .mji-menu",
			);
			const button = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-viewbar .mji-button"),
			).find((node) => node.textContent.includes("Overlays"));
			expect(menu?.hidden).toBe(true);
			button?.click();
			expect(menu?.hidden).toBe(false);
			overlayBox("Bounding boxes").click();
			// back, front, the zone, the box in the group and the HUD
			expect(drawn("bounds")).toBe(5);
			expect(path()).toContain("M100 100h40v40h-40z");
			expect(button?.textContent).toBe("Overlays (1) ▾");
			document.body.dispatchEvent(
				new PointerEvent("pointerdown", { bubbles: true }),
			);
			expect(menu?.hidden).toBe(true);
			// on a click on the game too, which goes no further than the window
			button?.click();
			expect(menu?.hidden).toBe(false);
			expect(button?.getAttribute("aria-expanded")).toBe("true");
			pointer("pointerdown", 300, 190);
			pointer("pointerup", 300, 190);
			expect(menu?.hidden).toBe(true);
			expect(button?.getAttribute("aria-expanded")).toBe("false");
			// they follow the view
			wheel(700, 0, 0);
			expect(path()).not.toContain("M100 100h40v40h-40z");
			key(input.KEY.B);
			expect(drawn("bounds")).toBe(0);
			expect(path()).toBe("");
			expect(overlayBox("Bounding boxes").checked).toBe(false);
		});

		it("starts with the overlays it is told to draw", () => {
			inspector.destroy();
			inspector = new InspectorPlugin({ overlays: { bounds: true } }, app);
			inspector.open();
			expect(drawn("bounds")).toBe(5);
			expect(overlayBox("Bounding boxes").checked).toBe(true);
			expect(overlayBox("Velocity").checked).toBe(false);
		});

		it("draws the collision shapes of every body, and an arrow on those that move", () => {
			const still = box("still", 200, 20, 40, 40);
			still.body = new Body(still, new Rect(0, 0, 40, 40));
			const moving = box("moving", 260, 20, 20, 20);
			const body = new Body(moving, new Ellipse(10, 10, 20, 20));
			body.vel.set(2, 0);
			moving.body = body;
			app.world.addChild(still, 6);
			app.world.addChild(moving, 7);
			inspector.open();
			expect(drawn("allshapes")).toBe(0);
			key(input.KEY.C);
			// one outline a shape
			expect(drawn("allshapes")).toBe(2);
			expect(
				document.querySelector(".mji-allshapes path")?.getAttribute("d"),
			).toContain("M200 20L240 20L240 60L200 60z");
			expect(overlayBox("Collision shapes").checked).toBe(true);
			key(input.KEY.V);
			// a shaft and a head, on the one that moves
			expect(drawn("velocity")).toBe(2);
			// from its middle, twice half its width to the right
			expect(
				document.querySelector(".mji-velocity path")?.getAttribute("d"),
			).toContain("M270 30L290 30");
			inspector.toggleOverlay("shapes", false);
			inspector.toggleOverlay("velocity");
			expect(drawn("allshapes")).toBe(0);
			expect(drawn("velocity")).toBe(0);
			app.world.removeChildNow(still);
			app.world.removeChildNow(moving);
		});

		it("draws an icon on each 2D light, and the radius of the selected one", () => {
			const torch = new Light2d(100, 120, 40, 30, "#ff0000");
			torch.name = "torch";
			app.world.addChild(torch, 8);
			inspector.open();
			// drawn by default
			expect(overlayBox("Lights").checked).toBe(true);
			expect(drawn("lights")).toBe(1);
			const disc = document.querySelector(".mji-lights .mji-light-disc");
			expect(Number(disc?.getAttribute("cx"))).toBeCloseTo(100, 0);
			expect(Number(disc?.getAttribute("cy"))).toBeCloseTo(120, 0);
			expect(disc?.getAttribute("fill")?.toLowerCase()).toBe("#ff0000");
			inspector.select(torch);
			// one ellipse, 40 across and 30 down from its middle
			expect(drawn("lightreach")).toBe(1);
			const d =
				document.querySelector(".mji-lightreach path")?.getAttribute("d") ?? "";
			expect(d.startsWith("M140 120")).toBe(true);
			expect(d).toContain("L100 150");
			app.world.removeChildNow(torch);
		});

		it("shows how fast the game runs and how much it holds, under the viewport", () => {
			inspector.open();
			const status = document.querySelector(".mji-status")?.textContent ?? "";
			expect(status).toMatch(/\d+ fps/);
			expect(status).toMatch(/[\d.]+ ms update/);
			expect(status).toMatch(/[\d.]+ ms draw/);
			// the five boxes of the scene, the group and what is in it
			expect(status).toContain("6 objects");
			expect(status).toMatch(/\d+ drawn/);
			// and the toolbar keeps to what it is for
			expect(document.querySelector(".mji-toolbar")?.textContent).not.toContain(
				"fps",
			);
		});

		it("averages the times of the last frames, for a clock of whole milliseconds", () => {
			// as in Safari, where a frame reads 0, 1 or 2 ms and nothing between
			const updated = app.lastUpdateDelta;
			for (let i = 0; i < 40; i++) {
				app.lastUpdateDelta = i % 4 === 0 ? 1 : 0;
				event.emit(event.GAME_BEFORE_DRAW, 1000 + i * 16);
				event.emit(event.GAME_AFTER_DRAW, 1000 + i * 16 + 1 + (i % 2));
			}
			app.lastUpdateDelta = updated;
			inspector.open();
			const status = document.querySelector(".mji-status")?.textContent ?? "";
			expect(status).toContain("0.25 ms update");
			expect(status).toContain("1.50 ms draw");
		});

		it("warns that the memory is an estimate where the browser does not report it", () => {
			// as in Safari or Firefox: no heap is ever given
			const data = new ProfilerData();
			const panel = mount(
				<ProfilerPanel
					data={data}
					showing={true}
					resized={new Signal()}
					actions={{
						onRecord: () => {},
						onDownload: () => {},
						onDiscard: () => {},
						onClass: () => {},
					}}
				/>,
			);
			data.setAssetBytes(2 * 1048576);
			data.addMemory(undefined, 3);
			const warning =
				panel.element.querySelector<HTMLElement>(".mji-graph-warning");
			expect(warning?.textContent).toContain("estimate");
			expect(warning?.textContent).toContain("does not report memory");
			expect(warning?.title).toContain("Chromium");
			expect(panel.element.textContent).toContain("assets about 2 MB");
			// once the heap is told, the graph is the heap's and the warning goes
			data.addMemory(8 * 1048576, 3);
			expect(panel.element.querySelector(".mji-graph-warning")).toBeNull();
			expect(panel.element.textContent).toContain("heap 8.0 MB");
			panel.unmount();
		});

		it("opens a profiler under the viewport, with what each frame took and the memory held", () => {
			inspector.open();
			const panel = document.querySelector<HTMLElement>(".mji-profiler");
			const button = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-status-button"),
			).find((node) => node.textContent.startsWith("Profiler"));
			expect(panel?.hidden).toBe(true);
			// frames are collected before it shows: it opens on what just happened
			for (let i = 0; i < 5; i++) {
				app.repaint();
				app.draw();
			}
			button?.click();
			expect(panel?.hidden).toBe(false);
			expect(button?.getAttribute("aria-pressed")).toBe("true");
			const [frames, memory] = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-graph-legend"),
			).map((node) => node.textContent);
			expect(frames).toMatch(/update [\d.]+ ms/);
			expect(frames).toMatch(/draw [\d.]+ ms/);
			expect(frames).toMatch(/peak [\d.]+ ms/);
			// Chromium tells the heap; the pools are the engine's to count
			expect(memory).toMatch(/heap [\d.]+ MB|does not report memory/);
			expect(memory).toMatch(/\d+ pooled/);
			// the graph is drawn into the room it has
			const canvas =
				document.querySelector<HTMLCanvasElement>(".mji-graph-canvas");
			expect(canvas?.width).toBeGreaterThan(0);
			key(input.KEY.P);
			expect(panel?.hidden).toBe(true);
		});

		it("starts with the profiler open when told to", () => {
			inspector.destroy();
			inspector = new InspectorPlugin({ profiler: true }, app);
			inspector.open();
			expect(document.querySelector<HTMLElement>(".mji-profiler")?.hidden).toBe(
				false,
			);
			inspector.toggleProfiler(false);
			expect(document.querySelector<HTMLElement>(".mji-profiler")?.hidden).toBe(
				true,
			);
		});

		it("outlines the selection where it is drawn", () => {
			inspector.open();
			inspector.select(back);
			const outline = document.querySelector<HTMLElement>(".mji-outline");
			const canvas = app.renderer.getCanvas().getBoundingClientRect();
			const scale = canvas.width / app.renderer.width;
			const rect = outline?.getBoundingClientRect();
			expect(outline?.hidden).toBe(false);
			expect((rect?.left ?? 0) - canvas.left).toBeCloseTo(100 * scale, 0);
			expect((rect?.top ?? 0) - canvas.top).toBeCloseTo(100 * scale, 0);
			expect(rect?.width).toBeCloseTo(40 * scale, 0);
			inspector.select(null);
			expect(outline?.hidden).toBe(true);
		});
	});

	describe("the docks", () => {
		it("lists the world as a tree, containers closed until opened", () => {
			inspector.open();
			expect(rows()).toEqual([
				"rootContainer",
				"hud",
				"zone",
				"group",
				"front",
				"back",
				// what looks at the world, after it
				"default",
			]);
			const twisty = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-row"),
			)
				.find((row) => row.textContent.includes("group"))
				?.querySelector<HTMLElement>(".mji-twisty");
			twisty?.click();
			expect(rows()).toContain("inner");
		});

		it("opens the tree down to what a click on the game selects", () => {
			inspector.open();
			click(30, 160);
			expect(rows()).toContain("inner");
			expect(
				document.querySelector(".mji-row.mji-selected .mji-name")?.textContent,
			).toBe("inner");
		});

		it("selects from a row, and filters by name or class", () => {
			inspector.open();
			const filter = document.querySelector<HTMLInputElement>(".mji-filter");
			if (filter === null) {
				throw new Error("no filter");
			}
			filter.value = "inn";
			filter.dispatchEvent(new Event("input"));
			expect(rows()).toEqual(["inner"]);
			document.querySelector<HTMLElement>(".mji-row")?.click();
			expect(inspector.selection.target).toBe(inner);
			filter.value = "container";
			filter.dispatchEvent(new Event("input"));
			expect(rows()).toEqual(["rootContainer", "group"]);
		});

		it("lets go of the selection at a click on its row, and keeps it at a double click", () => {
			inspector.open();
			inspector.select(back);
			const row = (): HTMLElement => {
				const found = Array.from(
					document.querySelectorAll<HTMLElement>(".mji-row"),
				).find((node) => {
					return node.querySelector(".mji-name")?.textContent === "back";
				});
				if (found === undefined) {
					throw new Error("no row");
				}
				return found;
			};
			row().click();
			expect(inspector.selection.target).toBeNull();
			expect(document.querySelector(".mji-row.mji-selected")).toBeNull();
			row().click();
			expect(inspector.selection.target).toBe(back);
			// a browser's double click: two clicks, then the event
			row().click();
			row().click();
			row().dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
			expect(inspector.selection.target).toBe(back);
		});

		it("shows the selection's properties, and a game's own fields", () => {
			Object.assign(back, { health: 3 });
			inspector.open();
			expect(shown("Position")).toBeUndefined();
			inspector.select(back);
			expect(shown("Class")).toBe("Renderable");
			expect(shown("Name")).toBe("back");
			expect(shown("Position")).toBe("100, 100, 1");
			expect(shown("Size")).toBe("40, 40");
			expect(shown("Bounds")).toBe("100, 100  40 × 40");
			expect(shown("Parent")).toBe("rootContainer");
			expect(shown("health")).toBe("3");
			// a renderable has no body, and is not a container
			expect(shown("Velocity")).toBeUndefined();
			expect(shown("Children")).toBeUndefined();
			inspector.select(group);
			expect(shown("Children")).toBe("1");
		});

		it("reads the values again while open", async () => {
			inspector.open();
			inspector.select(front);
			front.pos.x = 150;
			await new Promise((resolve) => setTimeout(resolve, 400));
			expect(shown("Position")).toBe("150, 110, 2");
			front.pos.x = 120;
		});

		it("shows the other sections when one of a game's cannot be read", () => {
			inspector.groups.push({
				title: "Broken",
				properties: () => {
					throw new Error("not written for this one");
				},
			});
			inspector.groups.push({
				title: "Game",
				properties: () => [
					{ label: "Lives", get: () => 7 },
					{
						label: "Target",
						get: () => {
							throw new Error("no target");
						},
					},
				],
			});
			inspector.open();
			inspector.select(back);
			expect(shown("Position")).toBeDefined();
			expect(shown("Lives")).toBe("7");
			// a value that cannot be read says so, in its row
			expect(shown("Target")).toBe("(could not be read)");
		});

		it("shows a section a game adds", () => {
			inspector.groups.push({
				title: "Game",
				properties: (target) =>
					target === back ? [{ label: "Lives", get: () => 7 }] : [],
			});
			inspector.open();
			inspector.select(back);
			expect(shown("Lives")).toBe("7");
			inspector.select(front);
			expect(shown("Lives")).toBeUndefined();
		});

		it("lists the stage's camera, and shows what it sees", () => {
			inspector.open();
			inspector.select(app.viewport);
			expect(shown("Class")).toBe("Camera2d");
			expect(shown("Zoom")).toBe("1");
			expect(shown("Following")).toBe("false");
			expect(shown("Sees")).toBe("0, 0  320 × 200");
			// a camera is the view: nothing to outline, and it stays selected
			expect(document.querySelector<HTMLElement>(".mji-outline")?.hidden).toBe(
				true,
			);
			inspector.select(null);
			inspector.select(app.viewport);
			expect(inspector.selection.target).toBe(app.viewport);
		});

		it("tells unnamed nodes apart by their Tiled class, body and id", () => {
			const shape = new Renderable(260, 20, 20, 20);
			Object.assign(shape, { class: "slope", id: 12 });
			shape.body = new Body(shape, new Rect(0, 0, 20, 20));
			shape.body.collisionType = collision.types.WORLD_SHAPE;
			app.world.addChild(shape, 6);
			inspector.open();
			const row = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-row"),
			).find((node) => node.textContent.includes("slope"));
			expect(row?.querySelector(".mji-name")?.textContent).toBe("Renderable");
			expect(row?.querySelector(".mji-class")?.textContent).toBe(
				"slope WORLD_SHAPE #12",
			);
			app.world.removeChildNow(shape);
		});

		it("shows a class under the name it was registered with", () => {
			class X extends Renderable {}
			const anonymous = new X(250, 150, 10, 10);
			app.world.addChild(anonymous, 7);
			inspector.open();
			inspector.select(anonymous);
			expect(shown("Class")).toBe("X");
			inspector.registerClassNames({ LaserTurret: X });
			expect(shown("Class")).toBe("LaserTurret");
			app.world.removeChildNow(anonymous);
		});

		it("names the tile under the click on a tile layer", () => {
			// a layer of 20-pixel cells, with a tile in each cell of its top row
			const layer = box("layer", 200, 0, 100, 40);
			Object.assign(layer, {
				getTile: (x: number, y: number) =>
					y < 20
						? {
								col: Math.floor((x - 200) / 20),
								row: 0,
								tileId: 42,
								tileset: { name: "ground" },
								flippedX: false,
							}
						: null,
			});
			app.world.addChild(layer, 8);
			app.world.sortNow(true);
			inspector.open();
			click(250, 10);
			expect(inspector.selection.target).toBe(layer);
			expect(shown("Cell")).toBe("2, 0");
			expect(shown("Tile id")).toBe("42");
			expect(shown("Tileset")).toBe("ground");
			// no tile there: the click goes through the layer
			click(250, 30);
			expect(inspector.selection.target).toBeNull();
			// selected from the tree, there is no click to read a tile from
			inspector.select(layer);
			expect(shown("Tile id")).toBeUndefined();
			app.world.removeChildNow(layer);
		});

		it("draws the collision shapes of the selection", () => {
			const solid = box("solid", 200, 100, 40, 40);
			solid.body = new Body(solid, [
				new Rect(0, 0, 40, 20),
				new Ellipse(20, 30, 20, 20),
			]);
			app.world.addChild(solid, 9);
			inspector.open();
			const shapes = (): number =>
				Number(
					document.querySelector<HTMLElement>(".mji-shapes")?.dataset.count ??
						0,
				);
			expect(shapes()).toBe(0);
			inspector.select(solid);
			expect(shapes()).toBe(2);
			// the rectangle, where the camera draws it
			expect(
				document.querySelector(".mji-shapes path")?.getAttribute("d"),
			).toContain("M200 100L240 100L240 120L200 120z");
			inspector.select(back);
			expect(shapes()).toBe(0);
			app.world.removeChildNow(solid);
		});

		it("hides and shows a dock from the toolbar, and gives the game its room", () => {
			inspector.open();
			const scene = document.querySelector<HTMLElement>(".mji-scene");
			const toggle = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-dock-toggle"),
			).find((node) => node.textContent.includes("Scene"));
			// the camera bar sits at the edge of the room left for the game
			const left = (): number =>
				document.querySelector(".mji-viewbar")?.getBoundingClientRect().left ??
				0;
			expect(scene?.hidden).toBe(false);
			expect(left()).toBeCloseTo(268, 0);
			toggle?.click();
			expect(scene?.hidden).toBe(true);
			expect(toggle?.getAttribute("aria-pressed")).toBe("false");
			expect(left()).toBeCloseTo(8, 0);
			toggle?.click();
			expect(scene?.hidden).toBe(false);
		});

		it("resizes a dock from its edge, and remembers the width", () => {
			inspector.open();
			const scene = document.querySelector<HTMLElement>(".mji-scene");
			const handle = document.querySelector<HTMLElement>(".mji-resize-scene");
			const at = (type: string, x: number): void => {
				handle?.dispatchEvent(
					new PointerEvent(type, { pointerId: 3, bubbles: true, clientX: x }),
				);
			};
			at("pointerdown", 260);
			at("pointermove", 200);
			at("pointerup", 200);
			// as dragged, up to under half of a narrow window
			expect(scene?.getBoundingClientRect().width).toBeCloseTo(
				Math.min(200, innerWidth * 0.45),
				0,
			);
			// no narrower than it can be read
			at("pointerdown", 200);
			at("pointermove", 20);
			at("pointerup", 20);
			expect(scene?.getBoundingClientRect().width).toBeCloseTo(180, 0);
			// the next inspector on the page opens as this one was left
			inspector.destroy();
			inspector = new InspectorPlugin({}, app);
			inspector.open();
			expect(
				document
					.querySelector<HTMLElement>(".mji-scene")
					?.getBoundingClientRect().width,
			).toBeCloseTo(180, 0);
		});

		// the eye at the end of a row of the Scene dock
		function eyeOf(name: string): HTMLElement {
			const row = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-row"),
			).find((node) => node.querySelector(".mji-name")?.textContent === name);
			const eye = row?.querySelector<HTMLElement>(".mji-eye");
			if (eye === null || eye === undefined) {
				throw new Error(`no eye on ${name}`);
			}
			return eye;
		}

		it("hides a node from its row's eye, and shows it again on the layers it was on", () => {
			back.visibilityLayer = 4;
			inspector.open();
			eyeOf("back").click();
			// on no layer: drawn by no camera, and its opacity left alone
			expect(back.visibilityLayer).toBe(0);
			expect(back.alpha).toBe(1);
			expect(inspector.isHidden(back)).toBe(true);
			expect(
				eyeOf("back")
					.closest(".mji-row")
					?.classList.contains("mji-hidden-node"),
			).toBe(true);
			// hiding is not selecting
			expect(inspector.selection.target).toBeNull();
			eyeOf("back").click();
			expect(back.visibilityLayer).toBe(4);
			expect(inspector.isHidden(back)).toBe(false);
			back.visibilityLayer = 1;
		});

		it("is not drawn while hidden, and is drawn again when shown", () => {
			let draws = 0;
			const probe = box("probe", 200, 20, 20, 20);
			probe.draw = () => {
				draws++;
			};
			app.world.addChild(probe, 6);
			app.world.update(16);
			inspector.open();
			const frame = (): number => {
				draws = 0;
				app.repaint();
				app.draw();
				return draws;
			};
			expect(frame()).toBeGreaterThan(0);
			inspector.hide(probe);
			expect(frame()).toBe(0);
			inspector.show(probe);
			expect(frame()).toBeGreaterThan(0);
			app.world.removeChildNow(probe);
		});

		it("hides everything in a container with it, leaving each as it is", () => {
			inspector.open();
			eyeOf("group").click();
			expect(group.visibilityLayer).toBe(0);
			expect(inner.visibilityLayer).toBe(1);
			expect(inner.alpha).toBe(1);
			inspector.show(group);
			expect(group.visibilityLayer).toBe(1);
		});

		it("offers no eye on what the game itself keeps off every camera, nor on a camera", () => {
			front.visibilityLayer = 0;
			inspector.open();
			expect(() => eyeOf("front")).toThrow();
			expect(() => eyeOf("default")).toThrow();
			// what is only transparent can still be hidden
			expect(eyeOf("zone")).toBeDefined();
			front.visibilityLayer = 1;
		});

		it("picks what is hidden after what shows", () => {
			inspector.open();
			inspector.hide(front);
			// what shows first, then what does not, each from the top down
			expect(inspector.pick(130, 120)).toEqual([back, zone, front]);
			inspector.show(front);
			expect(inspector.pick(130, 120)).toEqual([front, back, zone]);
		});

		it("shows everything again when the inspector closes", () => {
			inspector.open();
			inspector.hide(back);
			inspector.hide(front);
			expect(front.visibilityLayer).toBe(0);
			inspector.close();
			expect(back.visibilityLayer).toBe(1);
			expect(front.visibilityLayer).toBe(1);
			expect(inspector.isHidden(back)).toBe(false);
		});

		it("hides the selection on H, shows it on H again, and all on Shift and H", () => {
			inspector.open();
			inspector.select(back);
			key(input.KEY.H);
			expect(back.visibilityLayer).toBe(0);
			event.emit(event.KEYUP, undefined, input.KEY.H);
			key(input.KEY.H);
			expect(back.visibilityLayer).toBe(1);
			event.emit(event.KEYUP, undefined, input.KEY.H);
			inspector.hide(back);
			inspector.hide(front);
			key(input.KEY.SHIFT);
			key(input.KEY.H);
			event.emit(event.KEYUP, undefined, input.KEY.SHIFT);
			expect(back.visibilityLayer).toBe(1);
			expect(front.visibilityLayer).toBe(1);
			inspector.hide(front);
			inspector.showAll();
			expect(front.visibilityLayer).toBe(1);
		});

		// the pin at the end of a property's row in the Inspector dock
		function pinOf(label: string): HTMLElement {
			const row = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-scroll .mji-prop"),
			).find(
				(node) => node.querySelector(".mji-prop-label")?.textContent === label,
			);
			const pin = row?.querySelector<HTMLElement>(".mji-pin");
			if (pin === null || pin === undefined) {
				throw new Error(`no pin on ${label}`);
			}
			return pin;
		}

		// what the Watch panel shows: "owner property" and its value
		function watched(): [string, string][] {
			return Array.from(
				document.querySelectorAll<HTMLElement>(".mji-watch-row"),
			).map((row) => [
				row.querySelector(".mji-prop-label")?.textContent ?? "",
				row.querySelector(".mji-prop-value")?.textContent ?? "",
			]);
		}

		it("keeps a pinned value in view whatever is selected, and reads it again", async () => {
			inspector.open();
			const panel = document.querySelector<HTMLElement>(".mji-watch");
			expect(panel?.hidden).toBe(true);
			inspector.select(front);
			pinOf("Position").click();
			expect(panel?.hidden).toBe(false);
			expect(watched()).toEqual([["front Position", "120, 110, 2"]]);
			expect(pinOf("Position").classList.contains("mji-pinned")).toBe(true);
			// another selection, and a value of its own beside the first
			inspector.select(back);
			pinOf("Opacity").click();
			inspector.select(null);
			expect(watched()).toEqual([
				["front Position", "120, 110, 2"],
				["back Opacity", "1"],
			]);
			// they follow the game
			front.pos.x = 150;
			await new Promise((resolve) => setTimeout(resolve, 400));
			expect(watched()[0]).toEqual(["front Position", "150, 110, 2"]);
			front.pos.x = 120;
		});

		it("lets a value go from its pin, from its cross, or all at once", () => {
			inspector.open();
			inspector.select(front);
			pinOf("Position").click();
			pinOf("Size").click();
			pinOf("Opacity").click();
			expect(watched()).toHaveLength(3);
			// the pin again
			pinOf("Position").click();
			expect(watched().map(([label]) => label)).toEqual([
				"front Size",
				"front Opacity",
			]);
			expect(pinOf("Position").classList.contains("mji-pinned")).toBe(false);
			// the cross of its row in the panel
			document.querySelector<HTMLElement>(".mji-watch-row .mji-pin")?.click();
			expect(watched().map(([label]) => label)).toEqual(["front Opacity"]);
			// and Clear
			document.querySelector<HTMLElement>(".mji-watch-clear")?.click();
			expect(watched()).toEqual([]);
			expect(document.querySelector<HTMLElement>(".mji-watch")?.hidden).toBe(
				true,
			);
		});

		it("selects the owner of a watched value on a click", () => {
			inspector.open();
			inspector.select(front);
			pinOf("Position").click();
			inspector.select(back);
			document
				.querySelector<HTMLElement>(".mji-watch-row .mji-prop-label")
				?.click();
			expect(inspector.selection.target).toBe(front);
		});

		it("watches a field, or a worked-out value, from code", () => {
			Object.assign(back, { health: 3 });
			inspector.open();
			inspector.watch(back, "health");
			inspector.watch(back, {
				label: "twice",
				get: (target) => (target as unknown as { health: number }).health * 2,
			});
			// the same one twice is one
			inspector.watch(back, "health");
			expect(watched()).toEqual([
				["back health", "3"],
				["back twice", "6"],
			]);
			inspector.unwatch(back, "health");
			expect(watched()).toEqual([["back twice", "6"]]);
			expect(inspector.watches.entries).toHaveLength(1);
		});

		it("says so when the owner of a watched value has left the game", async () => {
			const gone = box("gone", 250, 150, 10, 10);
			app.world.addChild(gone, 5);
			inspector.open();
			inspector.watch(gone, "alpha");
			expect(watched()).toEqual([["gone alpha", "1"]]);
			app.world.removeChildNow(gone);
			await new Promise((resolve) => setTimeout(resolve, 400));
			expect(watched()).toEqual([["gone alpha", "(gone)"]]);
		});

		it("keeps the selection within reach of the console, as $me", () => {
			const page_ = globalThis as unknown as Record<string, unknown>;
			expect(page_.$me).toBeNull();
			inspector.open();
			inspector.select(back);
			expect(page_.$me).toBe(back);
			// and the dock says so
			expect(document.querySelector(".mji-handle")?.textContent).toBe("$me");
			click(130, 120);
			expect(page_.$me).toBe(front);
			inspector.select(null);
			expect(page_.$me).toBeNull();
			inspector.destroy();
			expect("$me" in globalThis).toBe(false);
		});

		it("goes by another name, by none, and leaves alone a name the page uses", () => {
			const page_ = globalThis as unknown as Record<string, unknown>;
			inspector.destroy();
			inspector = new InspectorPlugin({ consoleHandle: "picked" }, app);
			inspector.select(back);
			expect(page_.picked).toBe(back);
			expect("$me" in globalThis).toBe(false);
			inspector.destroy();
			expect("picked" in globalThis).toBe(false);

			inspector = new InspectorPlugin({ consoleHandle: false }, app);
			inspector.open();
			inspector.select(back);
			expect("$me" in globalThis).toBe(false);
			expect(document.querySelector(".mji-handle")).toBeNull();
			inspector.destroy();

			page_.$me = "the page's own";
			inspector = new InspectorPlugin({}, app);
			inspector.select(back);
			expect(page_.$me).toBe("the page's own");
			inspector.destroy();
			expect(page_.$me).toBe("the page's own");
			Reflect.deleteProperty(globalThis, "$me");
			inspector = new InspectorPlugin({}, app);
		});

		it("closes a section on a click on its title", () => {
			inspector.open();
			inspector.select(back);
			Array.from(document.querySelectorAll<HTMLElement>(".mji-group-title"))
				.find((title) => title.textContent.includes("Transform"))
				?.click();
			expect(shown("Position")).toBeUndefined();
			expect(shown("Name")).toBe("back");
		});

		it("drops a selection that left the world", async () => {
			const gone = box("gone", 250, 150, 10, 10);
			app.world.addChild(gone, 5);
			inspector.open();
			inspector.select(gone);
			app.world.removeChildNow(gone);
			await new Promise((resolve) => setTimeout(resolve, 400));
			expect(inspector.selection.target).toBeNull();
		});
	});
});
