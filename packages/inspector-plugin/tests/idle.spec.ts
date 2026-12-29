import {
	Application,
	Camera2d,
	Container,
	Light2d,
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
import type { SceneModel } from "../src/ui/docks/sceneModel.ts";
import { wait } from "./helpers/dom.ts";
import { cleanUp } from "./helpers/lifecycle.ts";

/**
 * What the inspector costs a game that is not being looked into: what it
 * keeps of a level once it is closed or gone, and what it does at a frame
 * where nothing it shows has changed.
 */
describe("what the inspector keeps, and does for nothing", () => {
	let app: Application;
	let inspector: InspectorPlugin;
	let level: Container;
	let hero: Renderable;

	const box = (name: string, x: number): Renderable => {
		const renderable = new Renderable(x, 50, 20, 20);
		renderable.name = name;
		return renderable;
	};
	// the tree of the Scene dock, which is the plugin's own
	const tree = (): SceneModel =>
		(inspector as unknown as { sceneDock: SceneModel }).sceneDock;
	const listed = (): number =>
		tree().rows.filter((row) => tree().targetOf(row.key) !== undefined).length;
	const frames = (count: number): void => {
		for (let i = 0; i < count; i++) {
			app.repaint();
			app.draw();
		}
	};
	// every write into the layer over the game while something is done
	const writes = (what: () => void): number => {
		const observer = new MutationObserver(() => {});
		observer.observe(document.querySelector(".mji-viewport") as Element, {
			subtree: true,
			attributes: true,
			childList: true,
			characterData: true,
		});
		what();
		const count = observer.takeRecords().length;
		observer.disconnect();
		return count;
	};

	beforeAll(async () => {
		await page.viewport(1280, 800);
		app = new Application(320, 200, {
			parent: document.body,
			renderer: video.CANVAS,
		});
		await app.init();
		state.set(state.USER + 40, new Stage({ cameraClass: Camera2d }));
		state.change(state.USER + 40, true);
		state.stop();
	});
	afterAll(() => {
		app.destroy();
	});
	beforeEach(() => {
		level = new Container(0, 0, 320, 200);
		level.name = "level";
		hero = box("hero", 40);
		level.addChild(hero);
		level.addChild(box("slime", 80));
		app.world.addChild(level);
		inspector = new InspectorPlugin({}, app);
	});
	afterEach(() => {
		cleanUp(inspector);
		if (level.ancestor !== undefined) {
			app.world.removeChildNow(level);
		}
	});

	describe("once it is closed", () => {
		it("lets go of the nodes it listed", () => {
			inspector.open();
			tree().expandAll();
			expect(listed()).toBe(5);
			// what the page keeps of a row is never the node itself
			for (const row of tree().rows) {
				expect(
					Object.values(row).some((value) => value instanceof Renderable),
				).toBe(false);
			}
			inspector.close();
			expect(listed()).toBe(0);
			expect(tree().rows).toEqual([]);
		});

		it("lists nothing for a selection made while it is closed", () => {
			inspector.select(hero);
			expect(tree().rows).toEqual([]);
			// and shows it once open, as if it had
			inspector.open();
			expect(tree().rows.map((row) => row.label)).toContain("hero");
			expect(
				document.querySelector(".mji-row.mji-selected .mji-name")?.textContent,
			).toBe("hero");
		});

		it("lists the same tree when it opens again", () => {
			inspector.open();
			tree().expandAll();
			const before = tree().rows.map((row) => row.label);
			inspector.close();
			inspector.open();
			expect(tree().rows.map((row) => row.label)).toEqual(before);
			expect(listed()).toBe(5);
		});

		it("keeps none of the lights it had found", () => {
			const torch = new Light2d(100, 120, 40, 30, "#ff0000");
			level.addChild(torch);
			inspector.open();
			const { painter } = inspector as unknown as {
				painter: { lights: unknown[] };
			};
			expect(painter.lights).toEqual([torch]);
			inspector.close();
			expect(painter.lights).toEqual([]);
		});
	});

	it("does not go back to what left the game, nor keep it", async () => {
		const { history } = inspector as unknown as {
			history: { entries: Renderable[] };
		};
		inspector.open();
		inspector.select(level);
		inspector.select(hero);
		expect(history.entries).toEqual([level, hero]);
		level.removeChildNow(hero);
		// the scene is read again
		await wait(300);
		expect(history.entries).toEqual([level]);
	});

	it("keeps no bookmark and no watch once destroyed, and leaves them stored", () => {
		inspector.open();
		inspector.bookmarks.add(hero);
		inspector.watches.add(hero, "Node", {
			label: "Name",
			get: () => hero.name,
		});
		const stored = JSON.stringify(localStorage);
		inspector.destroy();
		expect(inspector.bookmarks.entries).toEqual([]);
		expect(inspector.watches.entries).toEqual([]);
		expect(JSON.stringify(localStorage)).toBe(stored);
	});

	it("measures what was made since, when costs are recorded with it closed", () => {
		inspector.query.startMonitoring({ costs: true });
		const { costs } = inspector as unknown as {
			costs: { saved: Map<Renderable, unknown> };
		};
		expect(costs.saved.has(hero)).toBe(true);
		level.removeChildNow(hero);
		const coin = box("coin", 120);
		level.addChild(coin);
		frames(30);
		expect(costs.saved.has(hero)).toBe(false);
		expect(costs.saved.has(coin)).toBe(true);
		inspector.query.stopMonitoring();
	});

	describe("at a frame where nothing changed", () => {
		it("writes nothing over the game, with nothing selected", () => {
			inspector.open();
			frames(2);
			expect(
				writes(() => {
					frames(10);
				}),
			).toBe(0);
		});

		it("writes nothing either with a selection and lights that stay", () => {
			level.addChild(new Light2d(100, 120, 40, 30, "#ff0000"));
			inspector.open();
			inspector.select(hero);
			frames(2);
			expect(
				writes(() => {
					frames(10);
				}),
			).toBe(0);
			expect(document.querySelectorAll(".mji-light-disc").length).toBe(1);
		});

		it("follows a selection and a light that move, and lets go of them", () => {
			const torch = new Light2d(100, 120, 40, 30, "#ff0000");
			level.addChild(torch);
			inspector.open();
			inspector.select(hero);
			frames(1);
			const outline = document.querySelector<HTMLElement>(".mji-outline");
			const left = outline?.getBoundingClientRect().left ?? 0;
			const scale =
				app.renderer.getCanvas().getBoundingClientRect().width /
				app.renderer.width;
			hero.pos.x += 30;
			torch.pos.x += 30;
			frames(1);
			expect(outline?.getBoundingClientRect().left).toBeCloseTo(
				left + 30 * scale,
				0,
			);
			expect(
				Number(document.querySelector(".mji-light-disc")?.getAttribute("cx")),
			).toBeCloseTo(130, 0);
			// taken out: gone at the next frame, before the scene is read again
			level.removeChildNow(torch);
			frames(1);
			expect(document.querySelectorAll(".mji-light-disc").length).toBe(0);
			inspector.select(null);
			expect(outline?.hidden).toBe(true);
			inspector.select(hero);
			expect(outline?.hidden).toBe(false);
		});

		it("does not look through the whole scene for its lights", async () => {
			const asked = (what: () => void): number => {
				let count = 0;
				level.getChildren = function (this: Container) {
					count++;
					return Container.prototype.getChildren.call(this);
				};
				what();
				Reflect.deleteProperty(level, "getChildren");
				return count;
			};
			const alone = asked(() => {
				frames(10);
			});
			inspector.open();
			frames(1);
			expect(
				asked(() => {
					frames(10);
				}),
			).toBe(alone);
			// one added is found when the scene is read again
			level.addChild(new Light2d(100, 120, 40, 30, "#ff0000"));
			await wait(400);
			expect(document.querySelectorAll(".mji-light-disc").length).toBe(1);
		});
	});
});
