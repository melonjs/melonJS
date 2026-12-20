/**
 * melonJS — a flooded sewer, as a game level: walkways either side of a
 * channel of glowing radioactive water, a bridge across it, caged lamps that
 * flicker like torches, daylight through the street grates, and a round
 * tunnel the water drains into.
 *
 * The whole level is one glTF file, made in Blender: the hall, its props, and
 * its lights as `KHR_lights_punctual` lights, each with its reach (`range`):
 * the lamps and the water's green glow (point lights), the daylight (spot
 * lights). `level.load` brings all of it in; this file sets the reflections
 * and the fog, and brings the level to life.
 *
 * - `camera.setSky({ panorama, background: false })`: the panorama is a 360°
 *   render of the level (Blender, Cycles, an equirectangular camera). It is
 *   not drawn behind the scene: the water and the wet stone reflect it, as
 *   their glTF metallic and roughness say.
 * - The water glows (its glTF `emissive`), and so do the veins of light in it:
 *   a mesh laid on the water (`overlay`), unlit and added on top of it
 *   (`blendMode: "additive"`). Both scroll: a repeating `Tween` on each one's
 *   `uvOffset`, at two speeds.
 * - "Global" glow: green point lights just over the water throw its light on
 *   the walls, the piers and the bridge. A `Tween` sways each one, as light
 *   through water sways; others dim the daylight as clouds pass, and float
 *   the rubbish into the tunnel.
 * - The lamps flicker like torches, each with a halo: a `Sprite3d` facing the
 *   camera, additive, its glow baked once into a `CanvasRenderTarget`. One
 *   lamp is failing.
 * - Bubbles rise from the water and pop: a `ParticleEmitter` spread over the
 *   channel's length (`depth`).
 * - The shafts of daylight, the mist and the haze down the tunnel are
 *   see-through meshes (`transparent`), unlit.
 * - The controls are the engine's own UI: a `UIPanel` with a `UISlider`, a
 *   `UICheckbox` and a `UITextButton`.
 *
 * The inspector is in: press I (or the panel's button) to pause the level
 * and look inside it. Its lights overlay shows every light as it stands, in
 * its colour, the daylight spots with the way they point, and the reach of
 * the selected one: a sphere for a lamp, a cone for a spot. Click a light's
 * icon to select it.
 *
 * Drag to look around; the wheel or the slider walks along the walkway.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { DebugPanelPlugin } from "@melonjs/debug-plugin";
import { InspectorPlugin } from "@melonjs/inspector-plugin";
import {
	Application,
	Camera3d,
	CanvasRenderTarget,
	event,
	input,
	Light3d,
	level,
	loader,
	type Mesh,
	math,
	ParticleEmitter,
	type Pointer,
	plugin,
	Sprite3d,
	Stage,
	state,
	Text,
	Tween,
	UICheckbox,
	UIPanel,
	UISlider,
	UITextButton,
	video,
} from "melonjs";
import { createExampleComponent } from "../utils";

const CANVAS_W = 1024;
const CANVAS_H = 768;
const BASE = `${import.meta.env.BASE_URL}assets/floodedSewer/`;
// pixels per metre
const SCALE = 50;
// the glTF lights are in candela (a lamp is about 6,500): this brings them
// to about 3 and keeps the others in proportion
const LIGHT_SCALE = 0.0005;
// the eye: on the right walkway, at a person's height, walking from the
// near end toward the hideout (in metres; y is down)
const EYE_X = 4.6;
const EYE_Y = -1.65;
const WALK_FROM = -14;
const WALK_TO = 8.5;
// the water's surface (in metres, y down), where along the channel the
// current picks rubbish up (at the near end) and loses it (in the tunnel),
// and how fast it carries it (in metres a second)
const WATER_Y = 0.5;
const DRIFT_FROM = -15.5;
const DRIFT_TO = 30;
const CURRENT = 0.25;
// the lamp that is failing
const FAILING = "LampLm6";
const REFLECTION = {
	panorama: "sewerReflection",
	background: false,
	intensity: 1.2,
} as const;
const FONT = {
	font: "Arial",
	fontSize: 16,
	labelFillStyle: "#f2f2f2",
};

/**
 * A soft round glow, white in the middle, baked once into a canvas and kept:
 * each one is a texture on the GPU for as long as the page lives.
 * @param rgb - its colour, as "r, g, b"
 * @param size - its size, in pixels
 * @returns the glow's canvas
 */
function bakeGlow(rgb: string, size: number) {
	const target = new CanvasRenderTarget(size, size, { context: "2d" });
	const ctx = target.context as CanvasRenderingContext2D;
	const h = size / 2;
	const g = ctx.createRadialGradient(h, h, 0, h, h, h);
	g.addColorStop(0, "rgba(255, 245, 220, 1)");
	g.addColorStop(0.12, `rgba(${rgb}, 0.9)`);
	g.addColorStop(0.35, `rgba(${rgb}, 0.38)`);
	g.addColorStop(0.7, `rgba(${rgb}, 0.1)`);
	g.addColorStop(1, `rgba(${rgb}, 0)`);
	ctx.fillStyle = g;
	ctx.fillRect(0, 0, size, size);
	return target.canvas;
}
// a lamp's halo, and a bubble
const HALO = bakeGlow("255, 170, 90", 128);
const BUBBLE = bakeGlow("140, 255, 110", 32);

// ─── the level ────────────────────────────────────────────────────

/** The level's own stage: it loads the sewer, then brings it to life. */
class SewerStage extends Stage {
	#scene: ReturnType<typeof buildScene> | null = null;
	#gone = false;

	override onResetEvent(app: Application) {
		this.#gone = false;
		void (async () => {
			// the whole level, its lights included. No blob shadows: they are
			// on by default, and a level's walls and vault would each lay a
			// dark blob the size of the hall across its floor
			await level.load("sewer", {
				container: app.world,
				scale: SCALE,
				lightIntensityScale: LIGHT_SCALE,
				castGroundShadow: false,
				async: true,
			});
			if (!this.#gone) {
				this.#scene = buildScene(app);
			}
		})();
	}

	override update(dt: number) {
		// a stage's own update runs through a pause (a lost focus, or the
		// inspector, whose view would snap back to this camera every frame):
		// only the world's children stop by themselves
		if (!state.isPaused()) {
			this.#scene?.tick(dt);
		}
		return super.update(dt);
	}

	override onDestroyEvent() {
		this.#gone = true;
		this.#scene?.teardown();
		this.#scene = null;
	}
}

function buildScene(app: Application) {
	const world = app.world;
	const camera = app.viewport as Camera3d;
	// reflected, not drawn: the sewer's own walls are the background
	camera.setSky(REFLECTION);
	camera.setClipPlanes(5, 60 * SCALE);
	// the far end and the tunnel fade into a purple dark
	camera.setFog({ color: "#0d0a14", near: 10 * SCALE, far: 46 * SCALE });

	const lights = world.getChildByType(Light3d) as Light3d[];
	// glTF has no ambient light: the scene adds a soft white fill, tinted
	// here to a dusky purple, so the lamps and the water do the colouring
	for (const light of lights) {
		if (light.type === "ambient") {
			light.color.parseCSS("#6a5a8a");
			light.intensity = 0.42;
		}
	}
	const named = (prefix: string) => {
		return lights.filter((light) => light.name.startsWith(prefix));
	};
	const find = <T,>(name: string) => {
		return world.getChildByName(name)[0] as T;
	};

	const water = find<Mesh>("Water");
	// glTF's metallic and roughness only imply a faint highlight: a stronger
	// one makes the lamps glint on the ripples
	water.specular = new Float32Array([1, 0.9, 0.7]);
	water.shininess = 90;
	// the veins of light in the water: laid on it, unlit, added on top
	const veins = find<Mesh>("Veins");
	veins.overlay = true;
	veins.lit = false;
	veins.blendMode = "additive";
	// foam where the sludge falls in, laid on the water; the sludge, glowing
	const churn = find<Mesh>("Churn");
	churn.overlay = true;
	const falls = find<Mesh>("Falls");
	falls.transparent = true;
	falls.lit = false;
	// light in the air, mist, haze: see-through and unlit
	const beams = [find<Mesh>("Beam0"), find<Mesh>("Beam1")];
	for (const beam of beams) {
		beam.lit = false;
		beam.transparent = true;
		beam.blendMode = "additive";
	}
	const mist = find<Mesh>("Mist");
	for (const mesh of [mist, find<Mesh>("Haze0"), find<Mesh>("Haze1")]) {
		mesh.lit = false;
		mesh.transparent = true;
	}

	// the lamps, each with its halo
	const torches = named("Lamp").map((light, i) => {
		const halo = new Sprite3d(light.position.x, light.position.y, {
			image: HALO,
			width: 2.2 * SCALE,
			height: 2.2 * SCALE,
			billboard: "spherical",
			lit: false,
			transparent: true,
			// brighter than its texture: a glow over a lamp-lit wall has to
			// outshine the light it casts there (weighted by the texture's
			// alpha, so its edge stays soft)
			emissive: [1, 0.55, 0.25],
			// a glow has no surface to be hidden on: the wall behind the
			// lamp must not slice it
			depthTest: false,
			castGroundShadow: false,
		});
		// a property, not a setting
		halo.blendMode = "additive";
		// named after its lamp, as the scene tree shows it
		halo.name = `Halo${light.name}`;
		world.addChild(halo, light.position.z);
		return new Torch(
			light,
			find<Mesh>(`Bulb${light.name}`),
			halo,
			i * 1.7,
			light.name === FAILING,
		);
	});

	// bubbles rising from the water and popping, all along the channel
	const bubbles = new ParticleEmitter(0, WATER_Y * SCALE - 2, {
		image: BUBBLE,
		width: 5.6 * SCALE,
		height: 1,
		depth: 30 * SCALE,
		tint: "#e4ffd2",
		blendMode: "additive",
		angle: Math.PI / 2,
		angleVariation: 0.25,
		speed: 0.35,
		speedVariation: 0.15,
		gravity: 0,
		minLife: 500,
		maxLife: 1300,
		minStartScale: 0.25,
		maxStartScale: 0.5,
		minEndScale: 0.7,
		maxEndScale: 1,
		frequency: 40,
		maxParticles: 3,
		totalParticles: 160,
	});
	world.addChild(bubbles, 0);
	bubbles.streamParticles();

	// what sways, dims, drifts and flows: tweens, which stop with the stage
	// and pause with the game
	const swing = Tween.Easing.Sinusoidal.InOut;
	// a texture scrolled once across every `period` seconds, round and round:
	// 1 is its whole width, so the jump back to 0 does not show
	const scroll = (mesh: Mesh, axis: "x" | "y", period: number) => {
		new Tween(mesh.uvOffset)
			.to({ [axis]: 1 }, { duration: period * 1000 })
			.repeat(Number.POSITIVE_INFINITY)
			.start();
	};
	// a texture rocked side to side by `reach`, there and back in `period`
	const rock = (mesh: Mesh, reach: number, period: number) => {
		mesh.uvOffset.x = -reach;
		new Tween(mesh.uvOffset)
			.to({ x: reach }, { duration: (period * 1000) / 2 })
			.easing(swing)
			.yoyo(true)
			.repeat(Number.POSITIVE_INFINITY)
			.start();
	};
	// the current, toward the tunnel: the ripples (3 m to a texture) and the
	// veins (4 m) at two speeds, so they slide past each other
	scroll(water, "y", 33);
	rock(water, 0.02, 21);
	scroll(veins, "y", 20);
	rock(veins, 0.03, 31);
	scroll(churn, "x", 17);
	scroll(falls, "y", 0.7);
	scroll(mist, "x", 83);
	scroll(mist, "y", 50);
	// the water's glow sways, as light through water does, and pulses
	named("Glow").forEach((light, i) => {
		const { x, z } = light.position;
		light.position.x = x - 1.2 * SCALE;
		light.position.z = z - 1.5 * SCALE;
		new Tween(light.position)
			.to({ x: x + 1.2 * SCALE }, { duration: 5000 + i * 700 })
			.easing(swing)
			.yoyo(true)
			.repeat(Number.POSITIVE_INFINITY)
			.start();
		new Tween(light.position)
			.to({ z: z + 1.5 * SCALE }, { duration: 7000 + i * 900 })
			.easing(swing)
			.yoyo(true)
			.repeat(Number.POSITIVE_INFINITY)
			.start();
		const bright = light.intensity;
		light.intensity = bright * 0.7;
		new Tween(light)
			.to({ intensity: bright }, { duration: 1300 + i * 200 })
			.easing(swing)
			.yoyo(true)
			.repeat(Number.POSITIVE_INFINITY)
			.start();
	});
	// clouds pass over the street: the daylight dims and comes back, its
	// shaft of light with it
	named("Daylight").forEach((light, i) => {
		const bright = light.intensity;
		const sky = { clear: 0.6 };
		new Tween(sky)
			.to({ clear: 1 }, { duration: 9000 + i * 4000 })
			.easing(swing)
			.yoyo(true)
			.repeat(Number.POSITIVE_INFINITY)
			.onUpdate(() => {
				light.intensity = bright * sky.clear;
				beams[i].setOpacity(sky.clear);
			})
			.start();
	});
	// rubbish floats toward the tunnel, bobbing, and comes back in at the
	// near end once the haze has swallowed it
	const lap = ((DRIFT_TO - DRIFT_FROM) * 1000) / CURRENT;
	["Crate", "PizzaBox", "Can", "Bottle"].forEach((name, i) => {
		const mesh = find<Mesh>(name);
		const along = new Tween(mesh)
			.to({ depth: DRIFT_TO * SCALE }, { duration: lap })
			.repeat(Number.POSITIVE_INFINITY);
		// the first lap starts where the rubbish lies, part way along
		new Tween(mesh)
			.to(
				{ depth: DRIFT_TO * SCALE },
				{
					duration:
						(lap * (DRIFT_TO - mesh.depth / SCALE)) / (DRIFT_TO - DRIFT_FROM),
				},
			)
			.onComplete(() => {
				mesh.depth = DRIFT_FROM * SCALE;
				along.start();
			})
			.start();
		const y = mesh.pos.y;
		mesh.pos.y = y - 0.02 * SCALE;
		new Tween(mesh.pos)
			.to({ y: y + 0.02 * SCALE }, { duration: 1200 + i * 300 })
			.easing(swing)
			.yoyo(true)
			.repeat(Number.POSITIVE_INFINITY)
			.start();
	});

	const rig = new LookRig(camera);
	const { panel, slider } = addControls(world, camera, rig);
	const releaseControls = rig.bindControls(panel);

	let time = 0;
	return {
		tick(dt: number) {
			time += dt / 1000;
			for (const torch of torches) {
				torch.update(time, dt);
			}
			rig.update(dt);
			// the slider follows the eye, wherever the wheel took it
			slider.value = rig.want.z;
		},
		teardown: releaseControls,
	};
}

/**
 * A caged lamp that flickers like a torch: its light, its bulb's glow and its
 * halo together. A failing one goes out in short blinks.
 */
class Torch {
	light: Light3d;
	bulb: Mesh;
	halo: Sprite3d;
	phase: number;
	failing: boolean;
	intensity: number;
	glow: Float32Array | undefined;
	dark = new Float32Array([0.05, 0.04, 0.03]);
	on = true;
	wait = 0;

	constructor(
		light: Light3d,
		bulb: Mesh,
		halo: Sprite3d,
		phase: number,
		failing: boolean,
	) {
		this.light = light;
		this.bulb = bulb;
		this.halo = halo;
		this.phase = phase;
		this.failing = failing;
		this.intensity = light.intensity;
		this.glow = bulb.emissive;
	}

	update(t: number, dt: number) {
		if (this.failing) {
			this.wait -= dt;
			if (this.wait <= 0) {
				this.on = !this.on;
				this.wait = this.on
					? math.randomFloat(80, 900)
					: math.randomFloat(40, 300);
				this.bulb.emissive = this.on ? this.glow : this.dark;
			}
		}
		// a flame's flicker: two quick waves out of step
		const flicker = this.on
			? 0.85 +
				Math.sin(t * 19 + this.phase) * 0.08 +
				Math.sin(t * 7.6 + this.phase * 3) * 0.07
			: 0;
		this.light.intensity = this.intensity * flicker;
		this.halo.setOpacity(Math.min(flicker, 1));
	}
}

/**
 * The eye: drag to look around, the wheel walks along the walkway. Eases
 * toward where the player sends it, and turns the camera by its own angles.
 */
class LookRig {
	camera: Camera3d;
	view = { yaw: -0.22, pitch: -0.06, z: WALK_FROM };
	want = { yaw: -0.22, pitch: -0.06, z: WALK_FROM };

	constructor(camera: Camera3d) {
		this.camera = camera;
		this.update(0);
	}

	walkTo(z: number) {
		this.want.z = math.clamp(z, WALK_FROM, WALK_TO);
	}

	/**
	 * Listen to the pointer, on the camera: it is asked before anything
	 * drawn, the panel's widgets included, so a press on the panel is left to
	 * them rather than also turning the view.
	 * @param panel - the controls
	 * @returns a function that stops listening
	 */
	bindControls(panel: UIPanel) {
		const camera = this.camera;
		const want = this.want;
		let dragging = false;
		let lastX = 0;
		let lastY = 0;
		input.registerPointerEvent("pointerdown", camera, (ev: Pointer) => {
			if (panel.getBounds().contains(ev.gameScreenX, ev.gameScreenY)) {
				return;
			}
			dragging = true;
			lastX = ev.gameScreenX;
			lastY = ev.gameScreenY;
		});
		// let go anywhere, on the canvas or off it
		const release = () => {
			dragging = false;
		};
		event.on(event.POINTERUP, release);
		input.registerPointerEvent("pointermove", camera, (ev: Pointer) => {
			if (!dragging) {
				return;
			}
			want.yaw -= (ev.gameScreenX - lastX) * 0.004;
			want.pitch = math.clamp(
				want.pitch + (ev.gameScreenY - lastY) * 0.004,
				-0.9,
				0.9,
			);
			lastX = ev.gameScreenX;
			lastY = ev.gameScreenY;
		});
		input.registerPointerEvent("wheel", camera, (ev: Pointer) => {
			this.walkTo(want.z - ev.deltaY * 0.004);
		});
		return () => {
			input.releasePointerEvent("pointerdown", camera);
			input.releasePointerEvent("pointermove", camera);
			input.releasePointerEvent("wheel", camera);
			event.off(event.POINTERUP, release);
		};
	}

	update(dt: number) {
		const view = this.view;
		const k = dt / 1000;
		view.yaw = math.damp(view.yaw, this.want.yaw, 8, k);
		view.pitch = math.damp(view.pitch, this.want.pitch, 8, k);
		view.z = math.damp(view.z, this.want.z, 4, k);
		this.camera.setPosition(EYE_X * SCALE, EYE_Y * SCALE, view.z * SCALE);
		this.camera.yaw = view.yaw;
		this.camera.pitch = view.pitch;
	}
}

/**
 * The controls, in the engine's own UI: the walk, the reflections, and a
 * button that opens the inspector.
 * @returns the panel, and its walk slider, which follows the eye
 */
function addControls(
	world: Application["world"],
	camera: Camera3d,
	rig: LookRig,
) {
	const card = new UIPanel(16, 60, {
		width: 240,
		height: 100,
		fillColor: "rgba(14, 10, 22, 0.78)",
		borderColor: null,
		radius: 10,
		layout: "column",
		padding: 14,
		gap: 10,
		align: "start",
		autoSize: true,
	});
	const slider = new UISlider(0, 0, {
		...FONT,
		label: "walk",
		showValue: true,
		valueFormat: (v: number) => {
			return `${v.toFixed(1)} m`;
		},
		min: WALK_FROM,
		max: WALK_TO,
		step: 0.1,
		value: WALK_FROM,
		length: 150,
		// light on the dark card: its default track is a dark tint
		trackColor: "#ffffff40",
		fillColor: "#7ddc4a",
		onChange: (v: number) => {
			rig.walkTo(v);
		},
	});
	card.addChild(slider);
	card.addChild(
		new UICheckbox(0, 0, {
			...FONT,
			label: "reflections",
			checked: true,
			onChange: (on: boolean) => {
				camera.setSky(on ? REFLECTION : null);
			},
		}),
	);
	card.addChild(
		new UITextButton(0, 0, {
			...FONT,
			text: "inspect the level (I)",
			// the inspector: the level paused, its lights shown as they stand
			onClick: () => {
				(plugin.cache.inspector as InspectorPlugin | undefined)?.open();
			},
		}),
	);
	card.addChild(
		new Text(0, 0, {
			font: "Arial",
			size: 14,
			fillStyle: "#c8c0d8",
			text: "drag to look, wheel to walk",
		}),
	);
	// at the HUD's depth: in front of the level
	world.addChild(card, -150);
	return { panel: card, slider };
}

// ─── entry point ──────────────────────────────────────────────────

const createGame = async () => {
	// lit meshes and reflections need a GPU backend and a Camera3d
	let app: Application;
	try {
		app = new Application(CANVAS_W, CANVAS_H, {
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
			"This example couldn't start: no GPU rendering is available in this browser.\n\n" +
				"A lit 3D scene needs a WebGPU- or WebGL-capable browser/GPU. " +
				"Try enabling hardware acceleration in your browser settings, " +
				"or open this example in a different browser.\n\n" +
				`Details: ${reason}`,
		);
		throw err;
	}

	plugin.register(DebugPanelPlugin, "debugPanel");
	// before the preload: it learns where each asset came from by seeing it
	// load
	plugin.register(InspectorPlugin, "inspector");

	loader.preload(
		[
			{ name: "sewer", type: "glb", src: `${BASE}sewer.glb` },
			{
				name: "sewerReflection",
				type: "image",
				src: `${BASE}sewer_reflection.jpg`,
			},
		],
		() => {
			state.set(state.PLAY, new SewerStage());
			state.change(state.PLAY);
		},
	);
};

export const ExampleFloodedSewer = createExampleComponent(createGame);
