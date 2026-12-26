import {
	Application,
	Body,
	Camera2d,
	Container,
	collision,
	event,
	Light2d,
	loader,
	Rect,
	Renderable,
	ShaderEffect,
	Sprite,
	Stage,
	state,
	Text,
	Trail,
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
		// Chromium plays sounds through Web Audio
		expect(overview.audio).toBe("webaudio");
		expect(overview.camera).toBe("2d");
		expect(overview.screen).toEqual({ width: 320, height: 200 });
		expect(overview.inspectorOpen).toBe(false);
		expect(overview.loading).toBe(false);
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

	it("tells unnamed texts apart by the words they show", () => {
		const score = new Text(10, 10, { font: "Arial", size: 12, text: "0 / 20" });
		const hint = new Text(10, 30, {
			font: "Arial",
			size: 12,
			text: "arrows / WASD move, SPACE jump, twice",
		});
		app.world.addChild(score);
		app.world.addChild(hint);
		try {
			const details = query.find({ class: "Text" }).map((node) => node.detail);
			expect(details).toEqual(['"0 / 20"', '"arrows / WASD move, SPA…"']);
			// and a search finds one by them
			expect(query.find({ text: "wasd" }).map((node) => node.detail)).toEqual([
				'"arrows / WASD move, SPA…"',
			]);
			score.setText("3 / 20");
			expect(query.find({ class: "Text" })[0].detail).toBe('"3 / 20"');
		} finally {
			app.world.removeChildNow(score);
			app.world.removeChildNow(hint);
		}
	});

	it("lists a 2D light's intensity, and a game's own intensity or range", () => {
		const glow = new Light2d(60, 60, 40, 40, "#ffcc88", 0.8);
		glow.name = "glow";
		const beacon = new Renderable(0, 0, 8, 8);
		beacon.name = "beacon";
		Object.assign(beacon, { intensity: 3, range: 120 });
		app.world.addChild(glow);
		app.world.addChild(beacon);
		try {
			const own = (name: string) =>
				query
					.inspect(query.find({ name })[0].id)
					?.sections.find((section) => section.title === "Own fields")
					?.rows.map((row) => [row.label, row.raw]);
			expect(own("glow")).toContainEqual(["intensity", 0.8]);
			expect(own("beacon")).toEqual(
				expect.arrayContaining([
					["intensity", 3],
					["range", 120],
				]),
			);
		} finally {
			app.world.removeChildNow(glow);
			app.world.removeChildNow(beacon);
		}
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

	it("puts each node on the screen, in the units a point of it is given in", () => {
		const where = (name: string) => query.find({ name })[0].screen;
		// a 40 × 40 box anchored at its top left corner
		expect(where("crate")).toEqual({ x: 120, y: 100, width: 40, height: 40 });
		// a 16 × 16 sprite anchored at its middle
		expect(where("hero")).toEqual({ x: 32, y: 32, width: 16, height: 16 });
		// the middle of a rectangle is what `at` finds there
		const crateRect = where("crate");
		expect(
			query
				.at(
					(crateRect?.x ?? 0) + (crateRect?.width ?? 0) / 2,
					(crateRect?.y ?? 0) + (crateRect?.height ?? 0) / 2,
				)
				.map((node) => node.name),
		).toEqual(["crate"]);
		// off the screen it keeps its place and its size, not cut to it
		crate.pos.x = 400;
		crate.updateBounds();
		expect(where("crate")).toEqual({ x: 400, y: 100, width: 40, height: 40 });
		// a camera is what the screen is seen through: no place on it
		expect(query.overview().cameras[0].screen).toBeNull();
		// the same in a tree, and plain data
		const inTree = query.tree()?.nodes?.find((node) => node.name === "hero");
		expect(inTree?.screen).toEqual(where("hero"));
		expect(sent(inTree)).toEqual(inTree);
	});

	it("says why a node is not drawn", () => {
		const reason = (name: string) => query.find({ name })[0].notDrawn;
		expect(query.find({ name: "crate" })[0].drawn).toBe(true);
		expect(reason("crate")).toBeNull();
		crate.alpha = 0;
		expect(reason("crate")).toBe("transparent");
		expect(query.find({ name: "crate" })[0].drawn).toBe(false);
		crate.alpha = 1;
		crate.visibilityLayer = 0;
		expect(reason("crate")).toBe("layer");
		crate.visibilityLayer = 1;
		// out of the camera's sight, once the world has culled it
		crate.pos.x = 1000;
		crate.updateBounds();
		app.world.update(16);
		expect(reason("crate")).toBe("off camera");
		// what is in a container that is not drawn, whatever its own flags
		group.alpha = 0;
		expect(reason("barrel")).toBe("parent");
		expect(reason("props")).toBe("transparent");
		group.alpha = 1;
		// a camera is not drawn, and needs no reason
		expect(query.overview().cameras[0].notDrawn).toBeNull();
		expect(query.overview().cameras[0].drawn).toBe(false);
	});

	it("follows values frame by frame, the game paused first", () => {
		crate.alwaysUpdate = true;
		crate.update = () => {
			crate.pos.x += 2;
			return true;
		};
		// a trace runs frames: the stage here is stopped
		state.restart();
		try {
			const [crateNode] = query.find({ name: "crate" });
			const trace = query.trace(
				crateNode.id,
				["pos.x", "anchorPoint", "no.such.thing"],
				3,
			);
			expect(state.isPaused()).toBe(true);
			expect(trace?.ran).toBe(3);
			expect(trace?.paths).toEqual(["pos.x", "anchorPoint", "no.such.thing"]);
			expect(trace?.frames.map((frame) => frame.values[0])).toEqual([
				120, 122, 124, 126,
			]);
			// an object as the dock writes it; nothing there is null
			expect(trace?.frames[0].values[1]).toBe("0, 0");
			expect(trace?.frames[0].values[2]).toBeNull();
			expect(sent(trace)).toEqual(trace);
			expect(query.trace("no such id", ["pos.x"])).toBeNull();
		} finally {
			if (state.isPaused()) {
				state.resume();
			}
			state.stop();
		}
	});

	it("says what a body touches, why two bodies collide or not, and what stands between", () => {
		const solid = (name: string, x: number, y: number, size: number) => {
			const box = new Renderable(x, y, size, size);
			box.name = name;
			box.anchorPoint.set(0, 0);
			box.body = new Body(box, new Rect(0, 0, size, size));
			app.world.addChild(box);
			return box;
		};
		const wall = solid("wall", 140, 20, 40);
		wall.body.collisionType = collision.types.WORLD_SHAPE;
		const ghost = solid("ghost", 150, 30, 20);
		ghost.body.collisionType = collision.types.ENEMY_OBJECT;
		// it goes through walls: its mask leaves them out
		ghost.body.collisionMask = collision.types.PLAYER_OBJECT;
		const player = solid("player", 20, 20, 20);
		player.body.collisionType = collision.types.PLAYER_OBJECT;
		const goal = solid("goal", 280, 20, 20);
		goal.body.collisionType = collision.types.COLLECTABLE_OBJECT;
		app.world.update(16);
		const id = (name: string) => query.find({ name })[0].id;
		try {
			const touching = query.collisions(id("ghost"));
			expect(touching?.body).toEqual({
				collisionType: collision.types.ENEMY_OBJECT,
				collisionMask: collision.types.PLAYER_OBJECT,
				type: ["ENEMY_OBJECT"],
				mask: ["PLAYER_OBJECT"],
			});
			expect(
				touching?.touching.map((entry) => [entry.node.name, entry.canCollide]),
			).toEqual([["wall", false]]);
			const pair = query.collides(id("ghost"), id("wall"));
			expect(pair?.canCollide).toBe(false);
			expect(pair?.overlapping).toBe(true);
			expect(pair?.why).toContain("first one's collisionMask");
			expect(pair?.why).toContain("WORLD_SHAPE");
			ghost.body.collisionMask = collision.types.ALL_OBJECT;
			expect(query.collides(id("ghost"), id("wall"))).toMatchObject({
				canCollide: true,
				why: null,
			});
			expect(query.collides(id("player"), id("goal"))?.overlapping).toBe(false);
			// no body, no answer
			expect(query.collisions(id("hero"))).toBeNull();
			expect(query.collides(id("hero"), id("wall"))).toBeNull();
			// the wall stands between the player and the goal...
			const blocked = query.ray(id("player"), id("goal"));
			expect(blocked?.hit?.name).toBe("wall");
			expect(blocked?.reaches).toBe(false);
			expect(blocked?.point?.x).toBeCloseTo(140, 0);
			// ...and once it is gone, the ray reaches it
			app.world.removeChildNow(wall);
			app.world.removeChildNow(ghost);
			app.world.update(16);
			const clear = query.ray(id("player"), id("goal"));
			expect(clear?.hit?.name).toBe("goal");
			expect(clear?.reaches).toBe(true);
			expect(sent(clear)).toEqual(clear);
		} finally {
			for (const box of [wall, ghost, player, goal]) {
				// one the test did not get to add is not in the world
				if (app.world.getChildren().includes(box)) {
					app.world.removeChildNow(box);
				}
			}
		}
	});

	it("opens and moves the inspector's view, shows overlays, and closes it", () => {
		// a running game, which the view pauses
		state.restart();
		try {
			const [crateNode] = query.find({ name: "crate" });
			const view = query.view({ node: crateNode.id, closer: 2 });
			expect(view?.readout).toEqual(expect.any(String));
			expect(inspector.isOpen).toBe(true);
			expect(state.isPaused()).toBe(true);
			expect(query.overview().inspectorOpen).toBe(true);
			// framed: the crate is in the middle of the screen now
			const screen = query.find({ name: "crate" })[0].screen;
			expect((screen?.x ?? 0) + (screen?.width ?? 0) / 2).toBeCloseTo(160, -1);
			// and the view stands over its middle, in world units, looking
			// the one way a 2D view looks
			const middle = crate.getBounds();
			expect(view?.at.x).toBeCloseTo(middle.centerX, -1);
			expect(view?.at.y).toBeCloseTo(middle.centerY, -1);
			expect(view?.at.z).toBeUndefined();
			expect(view?.looking).toBeNull();
			expect(query.overlays({ bounds: true })).toMatchObject({ bounds: true });
			expect(query.overlays({ bounds: false })).toMatchObject({
				bounds: false,
			});
			expect(query.view({ node: "no such id" })).toBeNull();
			expect(query.closeInspector()).toBe(true);
			expect(inspector.isOpen).toBe(false);
			// running again: it was running when the view opened
			expect(state.isPaused()).toBe(false);
			expect(query.closeInspector()).toBe(false);
		} finally {
			if (state.isPaused()) {
				state.resume();
			}
			state.stop();
		}
	});

	it("changes one plain value, and says why when it does not", () => {
		const [crateNode] = query.find({ name: "crate" });
		expect(query.set(crateNode.id, "alpha", 0.5)).toEqual({
			set: true,
			before: 1,
			after: 0.5,
			error: null,
		});
		expect(crate.alpha).toBe(0.5);
		expect(query.set(crateNode.id, "pos.x", 30)).toMatchObject({
			set: true,
			after: 30,
		});
		expect(crate.pos.x).toBe(30);
		// the kind it holds, a property it has, a plain value, a node there
		expect(query.set(crateNode.id, "alpha", "high").error).toContain(
			"give a number",
		);
		expect(query.set(crateNode.id, "nothing", 1).error).toContain("no nothing");
		expect(query.set(crateNode.id, "pos", 1).error).toContain(
			"only a number, a string or a boolean",
		);
		expect(query.set(crateNode.id, "alpha", Number.NaN).error).toContain(
			"finite",
		);
		expect(query.set("no such id", "alpha", 1).set).toBe(false);
		expect(crate.alpha).toBe(0.5);
		crate.alpha = 1;
	});

	it("says how tall a sprite stands, changes it, and how far the view leans", () => {
		const rowsOf = (id: string, title: string) =>
			query
				.inspect(id)
				?.sections.find((section) => section.title === title)
				?.rows.map((row) => [row.label, row.value]);
		const [heroNode] = query.find({ name: "hero" });
		expect(rowsOf(heroNode.id, "Extrusion")).toBeUndefined();
		hero.extrusion = { height: 40, taper: 0.8 };
		expect(rowsOf(heroNode.id, "Extrusion")).toEqual([
			["Height", "40"],
			["Elevation", "0"],
			["Taper", "0.8"],
			["Shade", "0.45"],
			["Shadow opacity", "0.25"],
			["Shadow offset", "0.5, 0.5"],
		]);
		expect(query.set(heroNode.id, "extrusion.height", 60).set).toBe(true);
		expect(hero.extrusion?.height).toBe(60);

		const [cameraNode] = query.overview().cameras;
		app.viewport.pitch = Math.PI / 6;
		app.viewport.roll = Math.PI / 2;
		const camera = rowsOf(cameraNode.id, "Camera");
		app.viewport.pitch = app.viewport.roll = 0;
		expect(camera).toEqual(
			expect.arrayContaining([
				["Pitch", "30°"],
				["Roll", "90°"],
			]),
		);
	});

	it("sees a trail: what it is drawn with, and where its ribbon is", () => {
		const trail = new Trail({
			width: 10,
			length: 30,
			lifetime: 1e6,
			gradient: ["#ff0000", "#0000ff"],
			texture: "query-sheet",
			textureMode: "tile",
		});
		trail.name = "rope";
		app.world.addChild(trail);
		// round three sides of a square, whose middle is empty
		for (const [x, y] of [
			[180, 20],
			[280, 20],
			[280, 100],
			[180, 100],
		]) {
			trail.addPoint(x, y);
		}
		app.world.update(16);

		const [node] = query.find({ name: "rope" });
		expect(node.class).toBe("Trail");
		expect(node.screen).toEqual({ x: 175, y: 15, width: 110, height: 90 });
		const rows = () =>
			query
				.inspect(node.id)
				?.sections.find((section) => section.title === "Trail")
				?.rows.map((row) => [row.label, row.value]);
		expect(rows()).toEqual([
			["Points", "4 of 30"],
			["Thickness", "10"],
			["Colors", "#ff0000, #0000ff"],
			["Texture", "64 × 16"],
			["Texture mode", "tile"],
		]);
		trail.setTexture(null);
		expect(rows()?.slice(3)).toEqual([["Texture", "none"]]);

		const at = (x: number, y: number) =>
			query.at(x, y).map((found) => found.name);
		expect(at(230, 22)).toEqual(["rope"]);
		expect(at(282, 60)).toEqual(["rope"]);
		expect(at(230, 60)).toEqual([]);
		// turned, it is found by its box
		trail.rotate(0.01);
		expect(at(230, 60)).toEqual(["rope"]);
		app.world.removeChildNow(trail);
	});

	it("CONTROL: only a trail has a Trail section", () => {
		const [heroNode] = query.find({ name: "hero" });
		expect(
			query.inspect(heroNode.id)?.sections.map((section) => section.title),
		).not.toContain("Trail");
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

	it("counts the draw calls while it monitors, the inspector closed, and stops after", async () => {
		expect(inspector.isOpen).toBe(false);
		const { gl } = app.renderer as unknown as { gl: WebGL2RenderingContext };
		const running = query.monitor({ seconds: 0.15 });
		expect(Object.hasOwn(gl, "drawElements")).toBe(true);
		for (let frame = 0; frame < 4; frame++) {
			app.world.update(16);
			app.repaint();
			app.draw();
		}
		const report = await running;
		expect(report.drawCalls?.max).toBeGreaterThan(0);
		// not counted after it, the inspector being closed
		expect(Object.hasOwn(gl, "drawElements")).toBe(false);
		// while the inspector is open, it counts before, during and after
		inspector.open();
		await query.monitor({ seconds: 0.05 });
		expect(Object.hasOwn(gl, "drawElements")).toBe(true);
		inspector.close();
		expect(Object.hasOwn(gl, "drawElements")).toBe(false);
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
