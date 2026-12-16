import {
	Application,
	Camera2d,
	Container,
	event,
	loader,
	Renderable,
	ShaderEffect,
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
} from "vitest";
import { page } from "vitest/browser";
import { InspectorPlugin, type InspectorQuery } from "../src/index.ts";
import { colorStrip, wait } from "./helpers/dom.ts";
import { cleanUp } from "./helpers/lifecycle.ts";

/**
 * The inspector as data: what a program reads where a person would open the
 * inspector and look.
 */

// what a value is once it has been sent as JSON: the same, for plain data
const sent = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe("the query API", () => {
	let app: Application;
	let inspector: InspectorPlugin;
	let query: InspectorQuery;
	let hero: Sprite;
	let crate: Renderable;
	let group: Container;
	let inner: Renderable;

	beforeAll(async () => {
		await page.viewport(1280, 800);
		app = new Application(320, 200, {
			parent: document.body,
			renderer: video.WEBGL,
			antiAlias: false,
			failIfMajorPerformanceCaveat: false,
		});
		await app.init();
		const scene = state.USER + 61;
		state.set(scene, new Stage({ cameraClass: Camera2d }));
		state.change(scene, true);
		state.stop();
		await loader.preload(
			[
				{
					name: "query-sheet",
					type: "image",
					src: colorStrip(["#f00", "#0f0", "#00f", "#ff0"]),
				},
			],
			undefined,
			false,
		);
	});
	afterAll(() => {
		app.destroy();
	});
	beforeEach(() => {
		hero = new Sprite(40, 40, {
			image: "query-sheet",
			framewidth: 16,
			frameheight: 16,
		});
		hero.name = "hero";
		hero.addAnimation("walk", [0, 1, 2, 3], 100);
		hero.setCurrentAnimation("walk");
		const tint = new ShaderEffect(
			app.renderer,
			"uniform float uStrength;\nvec4 apply(vec4 color, vec2 uv) { return color * uStrength; }",
		);
		tint.setUniform("uStrength", 0.5);
		hero.addPostEffect(tint);
		crate = new Renderable(120, 100, 40, 40);
		crate.name = "crate";
		crate.anchorPoint.set(0, 0);
		group = new Container(0, 0, 320, 200);
		group.name = "props";
		inner = new Renderable(10, 150, 20, 20);
		inner.name = "barrel";
		group.addChild(inner);
		app.world.addChild(hero, 2);
		app.world.addChild(crate, 3);
		app.world.addChild(group, 4);
		app.world.sortNow(true);
		app.world.update(16);
		inspector = new InspectorPlugin({}, app);
		query = inspector.query;
	});
	afterEach(() => {
		cleanUp(inspector);
		for (const child of [hero, crate, group]) {
			app.world.removeChildNow(child);
		}
	});

	it("says what is running, without the inspector being open", () => {
		expect(inspector.isOpen).toBe(false);
		const overview = query.overview();
		expect(overview.renderer).toMatch(/WebGLRenderer$/);
		expect(overview.camera).toBe("2d");
		expect(overview.screen).toEqual({ width: 320, height: 200 });
		expect(overview.inspectorOpen).toBe(false);
		expect(overview.level).toBeNull();
		expect(overview.selection).toBeNull();
		expect(overview.cameras).toHaveLength(1);
		expect(overview.performance.objects).toBe(4);
		expect(typeof overview.engine).toBe("string");
		// plain data, whole: nothing is lost in sending it
		expect(sent(overview)).toEqual(overview);
	});

	it("gives the scene as a tree, as deep as asked", () => {
		const tree = query.tree();
		expect(tree?.children).toBe(3);
		// in the order the world keeps them: the one drawn on top first
		expect(tree?.nodes?.map((node) => node.name)).toEqual([
			"props",
			"crate",
			"hero",
		]);
		const props = tree?.nodes?.[0];
		expect(props?.kind).toBe("node");
		expect(props?.nodes?.map((node) => node.name)).toEqual(["barrel"]);
		// one level: the children are counted, not listed
		const shallow = query.tree({ depth: 1 });
		expect(shallow?.nodes?.[0].children).toBe(1);
		expect(shallow?.nodes?.[0].nodes).toBeUndefined();
		// from a node of it
		const from = query.tree({ from: props?.id ?? "" });
		expect(from?.name).toBe("props");
		expect(query.tree({ from: "no such id" })).toBeNull();
		expect(query.tree({ limit: 2 })?.nodes).toHaveLength(1);
		expect(sent(tree)).toEqual(tree);
	});

	it("finds nodes by name, class or any of what names them", () => {
		expect(query.find({ name: "BARREL" }).map((node) => node.name)).toEqual([
			"barrel",
		]);
		expect(query.find({ class: "sprite" }).map((node) => node.name)).toEqual([
			"hero",
		]);
		expect(query.find({ text: "r" }).map((node) => node.name)).toEqual([
			"props",
			"barrel",
			"crate",
			"hero",
		]);
		expect(query.find({ class: "renderable", name: "crate" })).toHaveLength(1);
		expect(query.find({ name: "nobody" })).toEqual([]);
		expect(query.find({ limit: 2 })).toHaveLength(2);
	});

	it("reports everything about a node, by its id", () => {
		const [found] = query.find({ name: "hero" });
		const report = query.inspect(found.id);
		expect(report?.node).toEqual(found);
		expect(report?.parent?.class).toBe("World");
		const titles = report?.sections.map((section) => section.title);
		expect(titles).toEqual(
			expect.arrayContaining(["Node", "Transform", "Display", "Effects"]),
		);
		const row = (section: string, label: string) =>
			report?.sections
				.find((entry) => entry.title === section)
				?.rows.find((entry) => entry.label === label);
		// a value as the dock writes it, and the value itself when it is simple
		expect(row("Node", "Name")).toEqual({
			label: "Name",
			value: "hero",
			raw: "hero",
		});
		expect(row("Display", "Opacity")?.raw).toBe(1);
		expect(row("Transform", "Position")?.value).toBe("40, 40, 2");
		expect(row("Transform", "Position")?.raw).toBeUndefined();
		// what the rows cannot hold
		expect(report?.animations).toEqual({
			playing: "walk",
			frame: 0,
			list: expect.arrayContaining([{ name: "walk", frames: 4 }]) as unknown,
		});
		expect(report?.effects).toHaveLength(1);
		expect(report?.effects?.[0].name).toBe("ShaderEffect");
		expect(report?.effects?.[0].status).toBe("on");
		expect(report?.effects?.[0].uniforms.uStrength).toBe("0.5");
		expect(report?.effects?.[0].sources.glsl).toContain("vec4 apply(");
		expect(sent(report)).toEqual(report);
		// a plain renderable has neither
		const plain = query.inspect(query.find({ name: "crate" })[0].id);
		expect(plain?.animations).toBeUndefined();
		expect(plain?.effects).toBeUndefined();
		expect(query.inspect("no such id")).toBeNull();
	});

	it("gives each node an id of its own, the world and a camera too", () => {
		const world = query.tree({ depth: 0 });
		expect(world?.class).toBe("World");
		expect(query.inspect(world?.id)?.node.class).toBe("World");
		// the same id each time, and no two alike
		expect(query.tree({ depth: 0 })?.id).toBe(world?.id);
		const ids = [
			world?.id,
			...query.find().map((node) => node.id),
			...query.overview().cameras.map((node) => node.id),
		];
		expect(new Set(ids).size).toBe(ids.length);
		// a camera is no part of what is drawn: still plain data
		expect(query.overview().cameras[0].drawn).toBe(false);
		const [camera] = query.overview().cameras;
		expect(query.inspect(camera.id)?.sections.map((s) => s.title)).toContain(
			"Camera",
		);
	});

	it("says what is under a point of the screen, and selects for the person looking", () => {
		expect(query.at(140, 120).map((node) => node.name)).toEqual(["crate"]);
		expect(query.at(300, 10)).toEqual([]);
		// nothing selected: the selection's report is none
		expect(query.inspect()).toBeNull();
		const [crateNode] = query.at(140, 120);
		expect(query.select(crateNode.id)).toBe(true);
		expect(inspector.selection.target).toBe(crate);
		expect(query.inspect()?.node.name).toBe("crate");
		expect(query.overview().selection?.name).toBe("crate");
		expect(query.select("no such id")).toBe(false);
		expect(inspector.selection.target).toBe(crate);
		expect(query.select(null)).toBe(true);
		expect(inspector.selection.target).toBeNull();
	});

	it("runs the game by whole frames: a paused one, or one it is told to pause", () => {
		let ticks = 0;
		crate.alwaysUpdate = true;
		crate.update = () => {
			ticks++;
			return true;
		};
		// a step is for a game whose loop runs: the stage here is stopped
		state.restart();
		try {
			// not a running game, unless asked to pause it
			expect(state.isPaused()).toBe(false);
			expect(query.step()).toBe(false);
			const before = ticks;
			expect(query.step(1, { pause: true })).toBe(true);
			expect(ticks).toBe(before + 1);
			expect(state.isPaused()).toBe(true);
			expect(query.overview().paused).toBe(true);
			expect(query.step(10)).toBe(true);
			expect(ticks).toBe(before + 11);
			expect(query.step(0)).toBe(false);
			// and running again after, when asked
			expect(query.step(2, { resume: true })).toBe(true);
			expect(ticks).toBeGreaterThanOrEqual(before + 13);
			expect(state.isPaused()).toBe(false);
		} finally {
			if (state.isPaused()) {
				state.resume();
			}
			state.stop();
		}
	});

	it("gives the engine's events, the latest last", () => {
		event.emit(event.LEVEL_LOADED, "cave");
		event.emit(event.LEVEL_LOADED, "lake");
		const events = query.events();
		expect(events.at(-1)).toMatchObject({
			name: "LEVEL_LOADED",
			detail: '"lake"',
			count: 1,
		});
		expect(query.events({ filter: "CAVE" })).toHaveLength(1);
		expect(query.events({ limit: 1 })).toHaveLength(1);
		// copies: changing one changes nothing in the log
		events[events.length - 1].detail = "changed";
		expect(inspector.events.entries.at(-1)?.detail).toBe('"lake"');
		expect(sent(query.events())).toEqual(query.events());
	});

	it("lists what is loaded, with what it takes", () => {
		const assets = query.assets();
		const sheet = assets.list.find((entry) => entry.name === "query-sheet");
		expect(sheet).toMatchObject({ type: "image", detail: "64 × 16" });
		expect(sheet?.bytes).toBe(64 * 16 * 4);
		expect(assets.bytes).toBeGreaterThanOrEqual(64 * 16 * 4);
		const images = assets.kinds.find((kind) => kind.type === "image");
		expect(images?.count).toBeGreaterThanOrEqual(1);
		expect(sent(assets)).toEqual(assets);
	});

	it("says how the game runs, and what each class costs while that is recorded", () => {
		const idle = query.performance();
		expect(idle.objects).toBe(4);
		expect(idle.recordingCosts).toBe(false);
		expect(idle.costs).toEqual([]);
		expect(idle.assetBytes).toBeGreaterThan(0);
		expect(typeof idle.fps).toBe("number");
		inspector.recordCosts(true);
		for (let frame = 0; frame < 4; frame++) {
			app.world.update(16);
			app.repaint();
			app.draw();
		}
		const measured = query.performance();
		expect(measured.recordingCosts).toBe(true);
		expect(measured.costs.map((row) => row.name)).toEqual(
			expect.arrayContaining(["Sprite", "Renderable"]),
		);
		// asked again at once, before another frame: the same reading, not none
		expect(query.performance().costs.length).toBeGreaterThan(0);
		expect(sent(measured)).toEqual(measured);
		inspector.recordCosts(false);
		expect(query.performance().costs).toEqual([]);
	});

	it("monitors a stretch of the game: frames, slow ones, memory", async () => {
		expect(query.isMonitoring).toBe(false);
		query.startMonitoring({ interval: 20 });
		expect(query.isMonitoring).toBe(true);
		for (let frame = 0; frame < 6; frame++) {
			event.emit(event.GAME_BEFORE_DRAW, performance.now());
			event.emit(event.GAME_AFTER_DRAW, performance.now() + 2);
		}
		await wait(80);
		const report = query.stopMonitoring();
		expect(query.isMonitoring).toBe(false);
		expect(report.frames).toBe(6);
		expect(report.duration).toBeGreaterThanOrEqual(80);
		expect(report.fps).toBeGreaterThan(0);
		expect(report.drawMs.average).toBeGreaterThan(0);
		expect(report.objects.max).toBe(4);
		expect(report.assets.end).toBeGreaterThan(0);
		// memory was read more than once along the way
		expect(report.samples.length).toBeGreaterThan(2);
		expect(report.costs).toEqual([]);
		expect(sent(report)).toEqual(report);
	});

	it("monitors for a given time, with what each class costs when asked", async () => {
		const running = query.monitor({ seconds: 0.2, costs: true });
		// recording is turned on for the time of the monitoring
		expect(query.performance().recordingCosts).toBe(true);
		for (let frame = 0; frame < 4; frame++) {
			app.world.update(16);
			app.repaint();
			app.draw();
		}
		const report = await running;
		expect(report.duration).toBeGreaterThanOrEqual(190);
		expect(report.costs.map((row) => row.name)).toEqual(
			expect.arrayContaining(["Sprite"]),
		);
		// and off again after it, with nothing left wrapped
		expect(query.performance().recordingCosts).toBe(false);
		expect(Object.hasOwn(hero, "update")).toBe(false);
	});

	it("leaves a recording of costs the game started as it was", () => {
		inspector.recordCosts(true);
		query.startMonitoring({ costs: true });
		query.stopMonitoring();
		expect(query.performance().recordingCosts).toBe(true);
		inspector.recordCosts(false);
	});

	it("stops a monitoring when the plugin goes", () => {
		query.startMonitoring({ costs: true });
		inspector.destroy();
		expect(query.isMonitoring).toBe(false);
		expect(Object.hasOwn(hero, "update")).toBe(false);
		inspector = new InspectorPlugin({}, app);
	});

	it("is at hand in the console as $inspector, unless the globals are refused", () => {
		expect(Reflect.get(globalThis, "$inspector")).toBe(query);
		inspector.destroy();
		expect("$inspector" in globalThis).toBe(false);
		inspector = new InspectorPlugin({ consoleHandle: false }, app);
		expect("$inspector" in globalThis).toBe(false);
		expect(inspector.query.overview().camera).toBe("2d");
	});
});
