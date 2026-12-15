import {
	Application,
	Camera2d,
	Camera3d,
	Entity,
	GLTFModel,
	Light3d,
	level,
	loader,
	Mesh,
	Renderable,
	registerObjectClass,
	Stage,
	state,
	TileLayer,
	video,
} from "melonjs";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { InspectorPlugin } from "../src/index.ts";

/**
 * What the inspector says of the content of a level, by the editor it was
 * made with: a Tiled map, an LDtk level, a glTF model.
 */

// the value the Inspector dock shows beside a label
function shown(label: string): string | undefined {
	for (const row of document.querySelectorAll(".mji-prop")) {
		if (row.querySelector(".mji-prop-label")?.textContent === label) {
			return row.querySelector(".mji-prop-value")?.textContent ?? "";
		}
	}
	return undefined;
}

// the titles of the sections the Inspector dock shows
function sections(): string[] {
	return Array.from(
		document.querySelectorAll(".mji-inspector .mji-group-title"),
	).map((node) => node.textContent.replace("▾", "").trim());
}

// where this file is served from
const here = import.meta.url;

// a file that comes with the examples
const asset = (file: string): string =>
	`/@fs${new URL(`../../examples/public/assets/${file}`, here).pathname}`;

// a click on the game, at a point of its level
function clickCanvas(app: Application, worldX: number, worldY: number): void {
	// a level smaller than the screen is centred in it
	const x = app.world.pos.x + worldX - app.viewport.pos.x;
	const y = app.world.pos.y + worldY - app.viewport.pos.y;
	const canvas = app.renderer.getCanvas();
	const rect = canvas.getBoundingClientRect();
	for (const type of ["pointerdown", "pointerup"]) {
		canvas.dispatchEvent(
			new PointerEvent(type, {
				pointerId: 1,
				pointerType: "mouse",
				button: 0,
				bubbles: true,
				cancelable: true,
				clientX: rect.left + (x * rect.width) / app.renderer.width,
				clientY: rect.top + (y * rect.height) / app.renderer.height,
			}),
		);
	}
}

function cleanUp(inspector: InspectorPlugin): void {
	inspector.destroy();
	localStorage.removeItem("melonjs-inspector-layout");
	sessionStorage.removeItem("melonjs-inspector-session");
	if (state.isPaused()) {
		state.resume();
	}
}

// a picture of four 16-pixel tiles side by side
function tilesPicture(): string {
	const canvas = document.createElement("canvas");
	canvas.width = 64;
	canvas.height = 16;
	const context = canvas.getContext("2d") as CanvasRenderingContext2D;
	["#c33", "#3c3", "#33c", "#cc3"].forEach((color, i) => {
		context.fillStyle = color;
		context.fillRect(i * 16, 0, 16, 16);
	});
	return canvas.toDataURL();
}

// a class of the game's that keeps nothing of what the map says
class Chest extends Renderable {
	constructor(
		x: number,
		y: number,
		settings: { width: number; height: number },
	) {
		super(x, y, settings.width, settings.height);
		this.anchorPoint.set(0, 0);
	}
}

/** a map of 10 x 4 tiles as Tiled saves it, with what an author adds to one */
const tiledMap = () => {
	const ground = new Array<number>(40).fill(0);
	// the bottom row is ground, with lava in its third cell
	for (let col = 0; col < 10; col++) {
		ground[30 + col] = col === 2 ? 2 : 1;
	}
	return {
		type: "map",
		version: "1.10",
		tiledversion: "1.11.2",
		orientation: "orthogonal",
		renderorder: "right-down",
		infinite: false,
		width: 10,
		height: 4,
		tilewidth: 16,
		tileheight: 16,
		nextobjectid: 40,
		class: "Dungeon",
		backgroundcolor: "#102030",
		properties: [{ name: "music", type: "string", value: "cave-theme" }],
		tilesets: [
			{
				firstgid: 1,
				name: "level-tiles",
				image: "level-tiles.png",
				imagewidth: 64,
				imageheight: 16,
				tilewidth: 16,
				tileheight: 16,
				tilecount: 4,
				columns: 4,
				margin: 0,
				spacing: 0,
				tiles: [
					{
						id: 1,
						type: "Lava",
						properties: [{ name: "damage", type: "int", value: 3 }],
					},
				],
			},
		],
		layers: [
			{
				id: 1,
				name: "ground",
				type: "tilelayer",
				visible: true,
				opacity: 1,
				x: 0,
				y: 0,
				width: 10,
				height: 4,
				data: ground,
				properties: [{ name: "slippery", type: "bool", value: true }],
			},
			{
				id: 2,
				type: "objectgroup",
				name: "things",
				visible: true,
				opacity: 1,
				x: 0,
				y: 0,
				objects: [
					{
						id: 11,
						name: "treasure",
						type: "InspectedChest",
						x: 96,
						y: 16,
						width: 16,
						height: 16,
						rotation: 0,
						visible: true,
						properties: [
							{ name: "gold", type: "int", value: 250 },
							{ name: "locked", type: "bool", value: true },
						],
					},
					{
						id: 12,
						name: "guard",
						type: "InspectedGuard",
						x: 128,
						y: 16,
						width: 16,
						height: 16,
						rotation: 0,
						visible: true,
					},
				],
			},
		],
	};
};

describe("what the inspector says of a Tiled map", () => {
	let app: Application;
	let inspector: InspectorPlugin;
	let ground: TileLayer;

	beforeAll(async () => {
		await page.viewport(1280, 800);
		app = new Application(320, 240, {
			parent: document.body,
			renderer: video.CANVAS,
			antiAlias: false,
		});
		await app.init();
		const scene = state.USER + 31;
		state.set(scene, new Stage({ cameraClass: Camera2d }));
		state.change(scene, true);
		state.stop();
		registerObjectClass("InspectedChest", Chest);
		registerObjectClass("InspectedGuard", Entity);
		await loader.preload(
			[
				{ name: "level-tiles", type: "image", src: tilesPicture() },
				{ name: "inspected-map", type: "tmx", data: tiledMap() },
			],
			undefined,
			false,
		);
		await level.load("inspected-map", { container: app.world, async: true });
		state.stop();
		app.world.sortNow(true);
		app.world.update(16);
		ground = app.world.getChildByName("ground")[0] as TileLayer;
		inspector = new InspectorPlugin({}, app);
	});
	afterAll(() => {
		cleanUp(inspector);
		app.destroy();
	});
	afterEach(() => {
		inspector.close();
	});

	it("describes a tile layer, with what its author set on it", () => {
		inspector.open();
		inspector.select(ground);
		expect(sections()).toContain("Tile layer");
		expect(shown("Grid")).toBe("10 × 4 tiles");
		expect(shown("Tile size")).toBe("16 × 16");
		expect(shown("Tiles")).toBe("10 of 40 cells");
		expect(shown("Tilesets")).toBe("level-tiles");
		expect(shown("Orientation")).toBe("orthogonal");
		expect(sections()).toContain("Layer properties");
		expect(shown("slippery")).toBe("true");
		// the count follows the layer as the game changes it
		ground.setTile(ground.getTileById(1, 0, 0), 0, 0);
		inspector.select(null);
		inspector.select(ground);
		expect(shown("Tiles")).toBe("11 of 40 cells");
		ground.clearTile(0, 0);
	});

	it("names the tile under a click, with its class and its properties", () => {
		inspector.open();
		// the lava, in the third cell of the bottom row
		clickCanvas(app, 40, 56);
		expect(inspector.selection.target).toBe(ground);
		expect(shown("Cell")).toBe("2, 3");
		expect(shown("Tile id")).toBe("2");
		expect(shown("Id in its tileset")).toBe("1");
		expect(shown("Tileset")).toBe("level-tiles");
		expect(shown("Tile class")).toBe("Lava");
		expect(shown("damage")).toBe("3");
		// plain ground beside it: a tile, with no class and nothing set
		clickCanvas(app, 72, 56);
		expect(shown("Tile id")).toBe("1");
		expect(shown("Tile class")).toBeUndefined();
		expect(shown("damage")).toBeUndefined();
	});

	it("says what the map is, on the world and on its layers", () => {
		inspector.open();
		inspector.select(app.world);
		expect(sections()).toContain("Level");
		expect(shown("Level")).toBe("inspected-map");
		expect(shown("Made with")).toBe("Tiled 1.11.2");
		expect(shown("In pixels")).toBe("160 × 64");
		expect(shown("Map render order")).toBe("right-down");
		expect(shown("Background")).toBe("#102030");
		expect(shown("Objects")).toBe("2 in 1 object layers");
		expect(shown("music")).toBe("cave-theme");
		inspector.select(ground);
		expect(shown("Made with")).toBe("Tiled 1.11.2");
	});

	it("reads back what the map says of an object a game class built", () => {
		const [chest] = app.world.getChildByProp("id", 11);
		expect(chest).toBeInstanceOf(Chest);
		inspector.open();
		inspector.select(chest);
		expect(sections()).toContain("Tiled object");
		expect(shown("Object id")).toBe("11");
		expect(shown("Object layer")).toBe("things");
		expect(shown("Shape")).toBe("rectangle");
		// the class kept neither: they come from the map
		expect(shown("gold")).toBe("250");
		expect(shown("locked")).toBe("true");
		// one with nothing set has the section, without rows of its own
		const [guard] = app.world.getChildByProp("id", 12);
		inspector.select(guard);
		expect(shown("Object id")).toBe("12");
		expect(shown("gold")).toBeUndefined();
		// a renderable the game added itself is no object of the map
		const own = new Renderable(0, 0, 8, 8);
		app.world.addChild(own, 50);
		inspector.select(own);
		expect(sections()).not.toContain("Tiled object");
		expect(sections()).not.toContain("Level");
		app.world.removeChildNow(own);
	});
});

describe("what the inspector says of an LDtk level", () => {
	let app: Application;
	let inspector: InspectorPlugin;

	// a class of the game's: it keeps nothing of the entity's fields
	class Door extends Renderable {
		constructor(
			x: number,
			y: number,
			settings: { width: number; height: number },
		) {
			super(x, y, settings.width, settings.height);
			this.anchorPoint.set(0, 0);
		}
	}

	beforeAll(async () => {
		await page.viewport(1280, 800);
		app = new Application(320, 240, {
			parent: document.body,
			renderer: video.CANVAS,
			antiAlias: false,
		});
		await app.init();
		const scene = state.USER + 32;
		state.set(scene, new Stage({ cameraClass: Camera2d }));
		state.change(scene, true);
		state.stop();
		registerObjectClass("Door", Door);
		await loader.preload(
			[{ name: "Entities", type: "ldtk", src: asset("ldtk/Entities.ldtk") }],
			undefined,
			false,
		);
		await level.load("Entities:Entities_demo", {
			container: app.world,
			async: true,
		});
		state.stop();
		app.world.sortNow(true);
		app.world.update(16);
		inspector = new InspectorPlugin({}, app);
	});
	afterAll(() => {
		cleanUp(inspector);
		app.destroy();
	});
	afterEach(() => {
		inspector.close();
	});

	it("shows an entity with its layer, its tags and its fields", () => {
		// no class is registered for a chest: the engine's own object
		const [chest] = app.world.getChildByProp(
			"id",
			"f80e99e1-66b0-11ec-b121-273dce4c0a94",
		);
		inspector.open();
		inspector.select(chest);
		expect(sections()).toContain("LDtk entity");
		expect(shown("Entity")).toBe("Chest");
		expect(shown("Iid")).toBe("f80e99e1-66b0-11ec-b121-273dce4c0a94");
		expect(shown("In layer")).toBe("GameEntities");
		expect(shown("In level")).toBe("Entities_demo");
		expect(shown("Tags")).toBe("container");
		expect(shown("requireKey")).toBe("true");
		expect(shown("content")).toContain("Heavy sword");
	});

	it("reads the fields back from the project for a game's own class", () => {
		const [door] = app.world.getChildByProp(
			"id",
			"f80ee800-66b0-11ec-b121-9b6ebb5b8d6e",
		);
		expect(door).toBeInstanceOf(Door);
		inspector.open();
		inspector.select(door);
		expect(shown("Entity")).toBe("Door");
		expect(shown("In layer")).toBe("Triggerables");
		expect(shown("Tags")).toBe("triggerable");
		expect(shown("locked")).toBe("true");
		// a reference to another entity is named, a path is written out
		const [button] = app.world.getChildByProp(
			"id",
			"f80ee802-66b0-11ec-b121-7703f3b4b3e4",
		);
		inspector.select(button);
		expect(shown("targets")).toContain("→ Door in Triggerables");
		const [enemy] = app.world.getChildByProp(
			"id",
			"f80ec0f2-66b0-11ec-b121-d96e502df2fb",
		);
		inspector.select(enemy);
		expect(shown("patrol")).toContain("(18, 15), (18, 17)");
		expect(shown("loots")).toBe("Gold, Healing_potion");
	});

	it("says what the level is, and which layers it has", () => {
		inspector.open();
		inspector.select(app.world);
		expect(shown("Level")).toBe("Entities_demo");
		expect(shown("Made with")).toBe("LDtk 1.5.3");
		expect(shown("Project")).toBe("Entities");
		expect(shown("IntGrid layers")).toBe("Collisions");
		const layer = app.world
			.getChildren()
			.find((child) => child instanceof TileLayer);
		expect(layer).toBeDefined();
		inspector.select(layer as Renderable);
		expect(sections()).toContain("Tile layer");
		expect(shown("Layer class")).toMatch(/AutoLayer|IntGrid|Tiles/);
		expect(shown("Made with")).toBe("LDtk 1.5.3");
	});
});

describe("what the inspector says of a glTF model", () => {
	let app: Application;
	let inspector: InspectorPlugin;
	let fox: GLTFModel;
	let sun: Light3d;

	beforeAll(async () => {
		await page.viewport(1280, 800);
		app = new Application(320, 240, {
			parent: document.body,
			renderer: video.WEBGL,
			antiAlias: false,
			failIfMajorPerformanceCaveat: false,
		});
		await app.init();
		const scene = state.USER + 33;
		state.set(scene, new Stage({ cameras: [new Camera3d(0, 0, 320, 240)] }));
		state.change(scene, true);
		state.stop();
		await loader.preload(
			[{ name: "fox", type: "glb", src: asset("skinnedCharacter/fox.glb") }],
			undefined,
			false,
		);
		const data = loader.getGLTF("fox");
		if (!data) {
			throw new Error("the fox did not load");
		}
		fox = new GLTFModel(data, { scale: 1, lit: true });
		fox.name = "fox";
		sun = new Light3d({
			type: "directional",
			direction: [-0.5, 0.75, 0.45],
			color: [1, 0.9, 0.8],
			intensity: 0.75,
		});
		app.world.addChild(fox, 0);
		app.world.addChild(sun);
		app.world.sortNow(true);
		app.world.update(16);
		inspector = new InspectorPlugin({}, app);
	});
	afterAll(() => {
		cleanUp(inspector);
		app.destroy();
	});
	afterEach(() => {
		inspector.close();
	});

	it("sums a model up: its parts, its weight, its animations", () => {
		inspector.open();
		inspector.select(fox);
		expect(sections()).toContain("Model");
		const parts = fox.getChildren().filter((child) => child instanceof Mesh);
		expect(shown("Parts")).toBe(`${String(parts.length)} meshes`);
		expect(Number(shown("Triangles in all"))).toBeGreaterThan(100);
		expect(Number(shown("Vertices in all"))).toBeGreaterThan(100);
		const names = fox.getAnimationNames();
		expect(names.length).toBeGreaterThan(0);
		// each clip with how long it lasts
		expect(shown("Animations")).toMatch(
			new RegExp(`${names[0]} \\([\\d.]+ s\\)`),
		);
		expect(shown("Skinned parts")).toBeDefined();
	});

	it("follows the animation a model plays", () => {
		const [first] = fox.getAnimationNames();
		fox.setCurrentAnimation(first);
		inspector.open();
		inspector.select(fox);
		expect(shown("Playing")).toBe(first);
		expect(shown("At")).toMatch(/^[\d.]+ s of [\d.]+ s$/);
		fox.stop();
		inspector.select(null);
		inspector.select(fox);
		expect(shown("Playing")).toBe("nothing");
		expect(shown("At")).toBeUndefined();
	});

	it("describes a mesh: what it weighs and what it is drawn with", () => {
		const part = fox
			.getChildren()
			.find((child) => child instanceof Mesh) as Mesh;
		inspector.open();
		inspector.select(part);
		expect(sections()).toContain("Mesh");
		expect(shown("Vertices")).toBe(String(part.vertexCount));
		expect(shown("Triangles")).toBe(String(part.indices.length / 3));
		expect(shown("Part of")).toBe("fox");
		expect(shown("Skinned by")).toMatch(/^\d+ joints$/);
		expect(shown("Texture")).toMatch(/^\d+ × \d+$/);
		expect(shown("Lit")).toBe("true");
	});

	it("describes a light by its type", () => {
		inspector.open();
		inspector.select(sun);
		expect(sections()).toContain("Light");
		expect(shown("Type")).toBe("directional");
		expect(shown("Intensity")).toBe("0.75");
		expect(shown("Direction")).toBeDefined();
		// a sun has no place and no range
		expect(shown("Range")).toBeUndefined();
		expect(shown("Cone")).toBeUndefined();
	});
});
