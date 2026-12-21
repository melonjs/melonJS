/**
 * melonJS — a sky, and a sphere that reflects it.
 *
 * One chrome sphere in a meadow, on an island of blocks at sunset. The
 * panorama is made by `build_voxel_world.py`, beside this file: the island
 * built in Blender and rendered with an equirectangular camera. The sky shows
 * on the sphere's top, the grass on its bottom, and the reflection moves as
 * the camera orbits or the sky turns.
 *
 * - `camera.setSky({ panorama })` draws the panorama behind everything and
 *   hands it to the lit meshes to reflect; `rotation` turns it.
 * - `metallic: 1` makes the sphere a metal, reflecting fully, and
 *   `roughness` takes it from a mirror (0) to brushed metal, from the slider.
 * - The sun `Light3d` follows the sun in the panorama, so the highlight and
 *   the reflection agree. `camera.orbit` circles the sphere: drag to orbit,
 *   wheel to zoom. The sliders are the engine's own UI (`UISlider`).
 *
 * The inspector is in: press I (or the panel's button) to pause the scene
 * and look inside it. The sun, a directional light, stands nowhere: it shows
 * on the orientation gizmo, on the side its light comes from.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { DebugPanelPlugin } from "@melonjs/debug-plugin";
import { InspectorPlugin } from "@melonjs/inspector-plugin";
import {
	Application,
	Camera3d,
	event,
	input,
	Light3d,
	loader,
	Mesh,
	math,
	type Pointer,
	plugin,
	Stage,
	state,
	Text,
	UIPanel,
	UISlider,
	UITextButton,
	video,
} from "melonjs";
import { createExampleComponent } from "../utils";

const CANVAS_W = 1024;
const CANVAS_H = 768;
const BASE = import.meta.env.BASE_URL;
// the sphere's radius, in pixels
const RADIUS = 120;
// where the sun sits in the panorama: across (0 to 1) and how high (radians)
const SUN_ACROSS = 0.04;
const SUN_HEIGHT = 0.12;
// the sky starts turned half round: the sun sets behind the sphere, and the
// island it lights is behind the camera, in the sphere
const START_ROTATION = Math.PI;
const FONT = {
	font: "Arial",
	fontSize: 16,
	labelFillStyle: "#f2f2f2",
};

// ─── the scene ────────────────────────────────────────────────────

/** The scene's own stage: it builds the sphere and its sky. */
class SkyStage extends Stage {
	#scene: ReturnType<typeof buildScene> | null = null;

	override onResetEvent(app: Application) {
		this.#scene = buildScene(app);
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
		this.#scene?.teardown();
		this.#scene = null;
	}
}

/**
 * A smooth unit sphere as Mesh data (Y-up), its normals pointing straight
 * out: on a unit sphere the normal is the position. Its own rather than the
 * shared `mesh3d/sphere.obj`, because a mirror shows every facet: that one's
 * 24 sides show on its outline, and the normals the loader works out from
 * its faces part along its texture seam.
 */
function sphereGeometry(rings: number, segments: number) {
	const vertices: number[] = [];
	const uvs: number[] = [];
	const indices: number[] = [];
	for (let r = 0; r <= rings; r++) {
		const phi = (r / rings) * Math.PI;
		for (let k = 0; k <= segments; k++) {
			const theta = (k / segments) * Math.PI * 2;
			vertices.push(
				Math.sin(phi) * Math.sin(theta),
				Math.cos(phi),
				Math.sin(phi) * Math.cos(theta),
			);
			uvs.push(k / segments, r / rings);
		}
	}
	const row = segments + 1;
	for (let r = 0; r < rings; r++) {
		for (let k = 0; k < segments; k++) {
			const a = r * row + k;
			indices.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
		}
	}
	const positions = new Float32Array(vertices);
	return {
		vertices: positions,
		normals: positions,
		uvs: new Float32Array(uvs),
		indices: new Uint16Array(indices),
	};
}

function buildScene(app: Application) {
	const camera = app.viewport as Camera3d;
	camera.setSky({ panorama: "voxelSunset", rotation: START_ROTATION });

	// no texture: a mesh without one is plain white, so its colour is the
	// sky's
	const ball = new Mesh(0, 0, {
		...sphereGeometry(32, 64),
		// the geometry is a unit sphere: one unit is RADIUS pixels
		normalize: false,
		width: RADIUS,
		cullBackFaces: false,
		lit: true,
		metallic: 1,
		roughness: 0,
	});
	app.world.addChild(ball);

	// a dusk fill for the side away from the sun, and the setting sun itself
	app.world.addChild(
		new Light3d({ type: "ambient", color: "#9b88c0", intensity: 0.35 }),
	);
	const sun = new Light3d({
		type: "directional",
		color: "#ffa060",
		intensity: 1,
	});
	app.world.addChild(sun);
	const followSun = (rotation: number) => {
		// the direction the sun is seen in, turned with the sky (see setSky),
		// and the light travelling the other way. World y runs down.
		const turn = (SUN_ACROSS - 0.5) * Math.PI * 2 + rotation;
		const across = Math.cos(SUN_HEIGHT);
		sun.direction.set(
			-Math.sin(turn) * across,
			Math.sin(SUN_HEIGHT),
			-Math.cos(turn) * across,
		);
	};
	followSun(START_ROTATION);

	camera.setClipPlanes(10, RADIUS * 60);
	const rig = new OrbitRig(
		camera,
		{ x: ball.pos.x, y: ball.pos.y, z: 0 },
		RADIUS * 3.2,
	);
	const panel = addControls(app, camera, ball, followSun);
	const releaseControls = rig.bindControls(panel);
	return {
		tick: (dt: number) => {
			rig.update(dt);
		},
		teardown: releaseControls,
	};
}

/**
 * Eases the camera toward where the player drags it, round the sphere with
 * `camera.orbit` (the orbit sample of the 3D skill).
 */
class OrbitRig {
	camera: Camera3d;
	target: { x: number; y: number; z: number };
	view: { yaw: number; pitch: number; distance: number };
	want: { yaw: number; pitch: number; distance: number };

	constructor(
		camera: Camera3d,
		target: { x: number; y: number; z: number },
		distance: number,
	) {
		this.camera = camera;
		this.target = target;
		// from a little above, so the sphere shows both sky and meadow
		this.view = { yaw: 0, pitch: -0.15, distance };
		this.want = { ...this.view };
		camera.orbit(target, this.view.yaw, this.view.pitch, distance);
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
			want.yaw += (ev.gameScreenX - lastX) * 0.005;
			want.pitch = math.clamp(
				want.pitch - (ev.gameScreenY - lastY) * 0.005,
				-1.4,
				1.4,
			);
			lastX = ev.gameScreenX;
			lastY = ev.gameScreenY;
		});
		input.registerPointerEvent("wheel", camera, (ev: Pointer) => {
			want.distance = math.clamp(
				want.distance * (1 + ev.deltaY * 0.001),
				RADIUS * 1.6,
				RADIUS * 10,
			);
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
		view.distance = math.damp(view.distance, this.want.distance, 8, k);
		this.camera.orbit(this.target, view.yaw, view.pitch, view.distance);
	}
}

/**
 * The controls, in the engine's own UI: the sky's turn and the sphere's
 * roughness.
 * @returns the panel
 */
function addControls(
	app: Application,
	camera: Camera3d,
	ball: Mesh,
	followSun: (rotation: number) => void,
) {
	const card = new UIPanel(16, 60, {
		width: 240,
		height: 100,
		fillColor: "rgba(20, 20, 28, 0.78)",
		borderColor: null,
		radius: 10,
		layout: "column",
		padding: 14,
		gap: 10,
		align: "start",
		autoSize: true,
	});
	const slider = (
		label: string,
		max: number,
		value: number,
		format: (v: number) => string,
		onChange: (v: number) => void,
	) => {
		return new UISlider(0, 0, {
			...FONT,
			label,
			showValue: true,
			valueFormat: format,
			min: 0,
			max,
			step: 0.01,
			value,
			length: 160,
			// light on the dark card: its default track is a dark tint
			trackColor: "#ffffff40",
			onChange,
		});
	};
	card.addChild(
		slider(
			"sky",
			Math.PI * 2,
			START_ROTATION,
			(v) => {
				return `${Math.round((v * 180) / Math.PI)}°`;
			},
			(rotation) => {
				const sky = camera.sky;
				if (sky) {
					camera.setSky({ ...sky, rotation });
					followSun(rotation);
				}
			},
		),
	);
	card.addChild(
		slider(
			"roughness",
			1,
			0,
			(v) => {
				return v.toFixed(2);
			},
			(roughness) => {
				ball.roughness = roughness;
			},
		),
	);
	card.addChild(
		new UITextButton(0, 0, {
			...FONT,
			text: "inspect the scene (I)",
			// the inspector: the scene paused, its lights shown as they stand
			onClick: () => {
				(plugin.cache.inspector as InspectorPlugin | undefined)?.open();
			},
		}),
	);
	card.addChild(
		new Text(0, 0, {
			font: "Arial",
			size: 14,
			fillStyle: "#c8ccd8",
			text: "drag to orbit, wheel to zoom",
		}),
	);
	// at the HUD's depth: in front of the scene
	app.world.addChild(card, -150);
	return card;
}

// ─── entry point ──────────────────────────────────────────────────

const createGame = async () => {
	// lit meshes and the sky need a GPU backend and a Camera3d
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
				"A sky and its reflections need a WebGPU- or WebGL-capable " +
				"browser/GPU. Try enabling hardware acceleration in your browser " +
				"settings, or open this example in a different browser.\n\n" +
				`Details: ${reason}`,
		);
		throw err;
	}

	plugin.register(DebugPanelPlugin, "debugPanel");
	// before the preload: it learns where each asset came from by seeing it
	// load
	// its own button, in the panel, opens it: none in the corner
	plugin.register(InspectorPlugin, "inspector", { button: false });

	loader.preload(
		[
			{
				name: "voxelSunset",
				type: "image",
				src: `${BASE}assets/skyReflections/voxel_sunset.jpg`,
			},
		],
		() => {
			state.set(state.PLAY, new SkyStage());
			state.change(state.PLAY);
		},
	);
};

export const ExampleSkyReflections = createExampleComponent(createGame);
