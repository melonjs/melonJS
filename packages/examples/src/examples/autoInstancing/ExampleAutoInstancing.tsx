/**
 * melonJS — automatic instancing: a meadow full of Cube Pets.
 *
 * Thousands of pets roam the meadow, and every one of them is an ordinary
 * `Mesh`: it has its own position, heading, hop and tint, sorts on its own,
 * and is added and removed like any other renderable. Nothing in this file
 * asks for instancing. The renderer sees opaque meshes that share a model and
 * a material, and draws each species as one instanced draw: 24 draws for the
 * whole herd, however many pets there are (WebGL 2 and WebGPU).
 *
 * - The checkbox turns the `autoInstancing` setting off and on while the game
 *   runs: the picture stays the same, the draw time does not.
 * - The slider sets the size of the herd.
 * - A click on the meadow scares the pets around it: they jump, run and
 *   blush. The blush is each pet's own `tint`, which travels with it inside
 *   its species' draw.
 *
 * The pets cast no ground shadow: a shadow is blended, and blended draws are
 * drawn one by one, so ten thousand shadows would be ten thousand draws.
 *
 * The pets are Kenney's Cube Pets (CC0, see `packages/examples/LICENSE.md`).
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { DebugPanelPlugin } from "@melonjs/debug-plugin";
import {
	Application,
	Camera3d,
	Color,
	event,
	input,
	Light3d,
	loader,
	Mesh,
	math,
	plugin,
	Stage,
	state,
	Text,
	UICheckbox,
	UIPanel,
	UISlider,
	Vector3d,
	video,
} from "melonjs";
import { addKenneyCredit, KENNEY_LOGO } from "../kenneyCredit";
import { createExampleComponent } from "../utils";

const PETS_BASE = `${import.meta.env.BASE_URL}assets/mesh3d/kenney/`;
const SPECIES = [
	"animal-beaver",
	"animal-bee",
	"animal-bunny",
	"animal-cat",
	"animal-caterpillar",
	"animal-chick",
	"animal-cow",
	"animal-crab",
	"animal-deer",
	"animal-dog",
	"animal-elephant",
	"animal-fish",
	"animal-fox",
	"animal-giraffe",
	"animal-hog",
	"animal-koala",
	"animal-lion",
	"animal-monkey",
	"animal-panda",
	"animal-parrot",
	"animal-penguin",
	"animal-pig",
	"animal-polar",
	"animal-tiger",
];

// render space is Y-DOWN: the meadow is at y = 0, and up is negative
const GROUND_Y = 0;
// pixels per model unit. Every pet is drawn at its authored size (`normalize:
// false`), so an elephant stays bigger than a chick, and a pet uses the
// loaded model's arrays instead of a resized copy of its own
const PET_SCALE = 60;
// the herd roams a disc this wide around the middle of the meadow: room
// enough for ten thousand pets to stand apart, its far edge lost in the fog
const MEADOW = 6000;
const START_COUNT = 10000;
// each pet is a whole mesh, with its own arrays: about 20 kB apiece
const MAX_COUNT = 20000;
// how far a click on the meadow scares the pets, and for how long
const SCARE_RADIUS = 420;
const SCARE_TIME = 1600;

const AXIS_Y = new Vector3d(0, 1, 0);
// the point the camera turns around
const CENTRE = new Vector3d(0, GROUND_Y, 0);
const WHITE = new Color(255, 255, 255);
const BLUSH = new Color(255, 140, 150);

/**
 * One pet: an ordinary mesh that wanders, hops, and runs from a fright.
 */
class Pet extends Mesh {
	heading = math.randomFloat(0, Math.PI * 2);
	turn = 0;
	speed = math.randomFloat(25, 60);
	phase = math.randomFloat(0, Math.PI);
	hopRate = math.randomFloat(6, 10);
	hopHeight = math.randomFloat(4, 10);
	/** ms of fright left */
	fright = 0;

	constructor(species: string, x: number, z: number) {
		super(x, GROUND_Y, {
			model: species,
			material: species,
			normalize: false,
			scale: PET_SCALE,
			lit: true,
			castGroundShadow: false,
		});
		this.depth = z;
	}

	/** run away from (x, z), blushing */
	scare(x: number, z: number) {
		this.heading = Math.atan2(this.pos.x - x, this.depth - z);
		this.fright = SCARE_TIME;
		this.tint.copy(BLUSH);
	}

	override update(dt: number) {
		const s = dt / 1000;
		const scared = this.fright > 0;
		// a wander: the turn drifts, the heading follows it
		this.turn = math.clamp(this.turn + math.randomFloat(-3, 3) * s, -1.2, 1.2);
		this.heading += this.turn * s;
		// past the edge of the meadow, head back toward the middle
		const x = this.pos.x;
		const z = this.depth;
		if (x * x + z * z > MEADOW * MEADOW) {
			this.heading = Math.atan2(-x, -z) + this.turn;
		}
		const pace = this.speed * (scared ? 5 : 1) * s;
		// a hop, higher when running (up is -y)
		this.phase += this.hopRate * (scared ? 1.6 : 1) * s;
		// moved in ONE write: each write to `pos` refreshes the bounds, so
		// setting x, y and depth one by one would cost three
		this.setPosition(
			x + Math.sin(this.heading) * pace,
			GROUND_Y -
				Math.abs(Math.sin(this.phase)) * this.hopHeight * (scared ? 4 : 1),
			z + Math.cos(this.heading) * pace,
		);
		// facing the way it goes: a turn, not new geometry
		this.currentTransform.identity().rotate(this.heading, AXIS_Y);
		if (scared) {
			this.fright -= dt;
			// the blush fades with the fright, back to white
			this.tint.copy(WHITE).lerp(BLUSH, Math.max(0, this.fright) / SCARE_TIME);
		}
		super.update(dt);
		return true;
	}
}

/** the meadow: two greens, tiled across the floor with `uvScale` */
const createMeadow = (half: number) => {
	const c = document.createElement("canvas");
	c.width = 64;
	c.height = 64;
	const ctx = c.getContext("2d");
	if (ctx) {
		ctx.fillStyle = "#7cb35b";
		ctx.fillRect(0, 0, 64, 64);
		ctx.fillStyle = "#73a953";
		ctx.fillRect(0, 0, 32, 32);
		ctx.fillRect(32, 32, 32, 32);
	}
	return new Mesh(0, GROUND_Y, {
		vertices: [-half, 0, -half, half, 0, -half, half, 0, half, -half, 0, half],
		uvs: [0, 0, 1, 0, 1, 1, 0, 1],
		normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
		indices: [0, 1, 2, 0, 2, 3],
		texture: c,
		textureRepeat: "repeat",
		// one checker every 240 pixels
		uvScale: (half * 2) / 240,
		normalize: false,
		scale: 1,
		cullBackFaces: false,
		lit: true,
		castGroundShadow: false,
	});
};

const FONT = {
	font: "Arial",
	fontSize: 16,
	labelFillStyle: "#f2f2f2",
};

class MeadowStage extends Stage {
	pets: Pet[] = [];
	camera: Camera3d | null = null;
	// the camera turns slowly around the meadow
	yaw = 0.7;
	stats: Text | null = null;
	// draw time, averaged over a few frames
	drawStart = 0;
	drawTotal = 0;
	drawFrames = 0;
	onBeforeDraw = (time: number) => {
		this.drawStart = time;
	};
	onAfterDraw = (time: number) => {
		this.drawTotal += time - this.drawStart;
		this.drawFrames++;
		if (this.drawFrames === 30) {
			this.showStats();
		}
	};

	override onResetEvent(app: Application) {
		const world = app.world;
		this.camera = app.viewport as Camera3d;
		world.backgroundColor.setColor(170, 205, 235);

		world.addChild(
			new Light3d({
				type: "directional",
				direction: [-0.4, 0.8, 0.45],
				color: "#fff4e6",
				intensity: 1.05,
			}),
		);
		world.addChild(
			new Light3d({ type: "ambient", color: "#8a96b0", intensity: 0.75 }),
		);

		// far wider than the herd: its edge is lost in the fog
		const meadow = createMeadow(10000);
		// listen to the pointer
		meadow.isKinematic = false;
		world.addChild(meadow, 0);

		// a click on the meadow scares the pets around the point it hit
		input.registerPointerEvent("pointerdown", meadow, (pointer) => {
			const hit = pointer.hit3d;
			if (hit === null) {
				return;
			}
			const x = hit.point.x;
			const z = hit.point.z;
			for (const pet of this.pets) {
				if (Math.hypot(pet.pos.x - x, pet.depth - z) < SCARE_RADIUS) {
					pet.scare(x, z);
				}
			}
		});

		this.setCount(app, START_COUNT);

		// the HUD: a card in the corner, in front of the whole scene
		const card = new UIPanel(16, 16, {
			width: 300,
			height: 100,
			fillColor: "rgba(20, 28, 40, 0.8)",
			borderColor: null,
			radius: 10,
			layout: "column",
			padding: 14,
			gap: 10,
			align: "start",
			autoSize: true,
		});
		this.stats = new Text(0, 0, {
			font: "monospace",
			size: 15,
			fillStyle: "#f2f2f2",
			text: ["", ""],
		});
		card.addChild(this.stats);
		card.addChild(
			new UICheckbox(0, 0, {
				...FONT,
				label: "automatic instancing",
				checked: app.settings.autoInstancing,
				// read by the renderer on every draw: no restart needed
				onChange: (on: boolean) => {
					app.settings.autoInstancing = on;
				},
			}),
		);
		card.addChild(
			new UISlider(0, 0, {
				...FONT,
				label: "pets",
				showValue: true,
				valueFormat: (v: number) => {
					return v.toLocaleString("en-US");
				},
				min: 1000,
				max: MAX_COUNT,
				step: 1000,
				value: START_COUNT,
				length: 180,
				onChangeEnd: (v: number) => {
					this.setCount(app, v);
				},
			}),
		);
		card.addChild(
			new Text(0, 0, {
				font: "Arial",
				size: 14,
				fillStyle: "#c8d0dc",
				text: "click the meadow to scare them",
			}),
		);
		world.addChild(card, -150);

		// the time each frame spends drawing, from the engine's own events
		event.on(event.GAME_BEFORE_DRAW, this.onBeforeDraw);
		event.on(event.GAME_AFTER_DRAW, this.onAfterDraw);

		this.camera.setClipPlanes(10, 10000);
		// the far pets fade into the sky rather than stop at an edge. The sky
		// here is the world's background, so the fog is handed that colour
		// (by reference); left out, it would follow the renderer's own
		this.camera.setFog({ near: 2200, far: 7500, color: world.backgroundColor });

		// at the HUD's depth: in front of the herd, and drawn after it, so it
		// does not split a species' draw in two
		addKenneyCredit(app, "#2e3440", -150);
	}

	/** grow or shrink the herd to `count` pets */
	setCount(app: Application, count: number) {
		while (this.pets.length < count) {
			const species = SPECIES[this.pets.length % SPECIES.length];
			// spread evenly over the disc
			const r = MEADOW * Math.sqrt(Math.random());
			const a = Math.random() * Math.PI * 2;
			const z = Math.sin(a) * r;
			const pet = new Pet(species, Math.cos(a) * r, z);
			app.world.addChild(pet, z);
			this.pets.push(pet);
		}
		// the slider calls this from a pointer event, between two frames, so
		// the pets can go at once instead of each on its own deferred removal
		while (this.pets.length > count) {
			const pet = this.pets.pop();
			if (pet !== undefined) {
				app.world.removeChildNow(pet);
			}
		}
	}

	showStats() {
		const ms = this.drawTotal / this.drawFrames;
		this.drawTotal = 0;
		this.drawFrames = 0;
		this.stats?.setText([
			`${this.pets.length.toLocaleString("en-US")} pets, ${SPECIES.length} species`,
			`draw ${ms.toFixed(1)} ms`,
		]);
	}

	override update(dt: number) {
		// a stage's own update runs through a pause (a lost focus, or the
		// inspector, whose view would snap back to this camera every frame):
		// only the world's children stop by themselves
		if (!state.isPaused()) {
			this.yaw += dt * 0.00003;
			this.camera?.orbit(CENTRE, this.yaw, -0.3, 2600);
		}
		return super.update(dt);
	}

	override onDestroyEvent() {
		event.off(event.GAME_BEFORE_DRAW, this.onBeforeDraw);
		event.off(event.GAME_AFTER_DRAW, this.onAfterDraw);
		this.pets.length = 0;
		this.camera = null;
		this.stats = null;
	}
}

const createGame = async () => {
	let app: Application;
	try {
		app = new Application(1024, 768, {
			parent: "screen",
			renderer: video.AUTO,
			scale: "auto",
			cameraClass: Camera3d,
			antiAlias: true,
		});
		await app.init();
		if (!app.renderer.supportsDepthBuffer) {
			throw new Error("no GPU backend available (Canvas fallback)");
		}
	} catch (err) {
		const reason = err instanceof Error ? err.message : String(err);
		globalThis.alert(
			"This example couldn't start: it needs WebGL 2 or WebGPU.\n\n" +
				`Details: ${reason}`,
		);
		throw err;
	}

	plugin.register(DebugPanelPlugin, "debugPanel");

	await loader.preload([
		{
			name: "colormap",
			type: "image",
			src: `${PETS_BASE}Textures/colormap.png`,
		},
		...SPECIES.flatMap((name) => {
			return [
				{ name, type: "obj", src: `${PETS_BASE}${name}.obj` },
				{ name, type: "mtl", src: `${PETS_BASE}${name}.mtl` },
			];
		}),
		KENNEY_LOGO,
	]);
	state.set(state.PLAY, new MeadowStage());
	state.change(state.PLAY);
};

export const ExampleAutoInstancing = createExampleComponent(createGame);
