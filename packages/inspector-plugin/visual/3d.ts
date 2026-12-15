/**
 * The inspector plugin's visual test page for a 3D game: a few boxes on a
 * floor under a `Camera3d`, one of them turning, and a HUD. Press I to open
 * the inspector, or load the page with `#open`: a drag orbits, a drag with
 * the right button (or Shift) slides the view, the wheel goes closer.
 */
import {
	Application,
	Camera3d,
	Container,
	Mesh,
	plugin,
	Stage,
	state,
	Text,
	Vector3d,
	video,
} from "melonjs";
import { InspectorPlugin } from "../src/index.ts";

const app = new Application(960, 540, {
	parent: "screen",
	scaleMethod: "flex",
	// a 3D camera needs a depth buffer: no Canvas fallback
	renderer: video.WEBGL,
	// a test harness has no graphics card: take the software one
	failIfMajorPerformanceCaveat: false,
});
await app.init();

// a texture drawn here, so the page downloads nothing
function swatch(color: string): HTMLCanvasElement {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = 32;
	const context = canvas.getContext("2d");
	if (context === null) {
		throw new Error("no 2D canvas");
	}
	context.fillStyle = color;
	context.fillRect(0, 0, 32, 32);
	context.strokeStyle = "rgba(0, 0, 0, 0.4)";
	context.lineWidth = 3;
	context.strokeRect(1.5, 1.5, 29, 29);
	return canvas;
}

// a box around its origin, of the given half sizes
function boxGeometry(hx: number, hy: number, hz: number) {
	return {
		vertices: new Float32Array([
			-hx,
			-hy,
			-hz,
			hx,
			-hy,
			-hz,
			hx,
			hy,
			-hz,
			-hx,
			hy,
			-hz,
			-hx,
			-hy,
			hz,
			hx,
			-hy,
			hz,
			hx,
			hy,
			hz,
			-hx,
			hy,
			hz,
		]),
		uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1, 1, 0, 0, 0, 0, 1, 1, 1]),
		indices: new Uint16Array([
			0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 3, 2, 6, 3, 6, 7, 0,
			3, 7, 0, 7, 4, 1, 5, 6, 1, 6, 2,
		]),
		width: hx * 2,
		height: hy * 2,
		scale: 1,
		normalize: false,
		cullBackFaces: false,
		castGroundShadow: false,
	};
}

function box(
	name: string,
	color: string,
	x: number,
	y: number,
	z: number,
	half: [number, number, number],
): Mesh {
	const mesh = new Mesh(x, y, {
		...boxGeometry(...half),
		texture: swatch(color),
	});
	mesh.depth = z;
	mesh.name = name;
	return mesh;
}

/** a box that turns, and has a value of its own to read */
class Spinner extends Mesh {
	turnsPerSecond = 0.25;
	private readonly axis = new Vector3d(0, 1, 0);

	constructor(x: number, y: number, z: number) {
		super(x, y, { ...boxGeometry(45, 45, 45), texture: swatch("#f2c14e") });
		this.depth = z;
		this.name = "spinner";
		this.alwaysUpdate = true;
	}

	override update(dt: number): boolean {
		this.rotate((dt / 1000) * this.turnsPerSecond * Math.PI * 2, this.axis);
		super.update(dt);
		return true;
	}
}

class PlayStage extends Stage {
	readonly camera: Camera3d;

	constructor() {
		const camera = new Camera3d(0, 0, app.renderer.width, app.renderer.height);
		super({ cameras: [camera] });
		this.camera = camera;
	}

	override onResetEvent(): void {
		const world = app.world;
		world.backgroundColor.parseCSS("#1d2b3a");

		// y is down: the floor is at y = 0, things stand on it at negative y
		const floor = box("floor", "#2f4858", 0, 10, 0, [500, 10, 500]);
		// a floor is under everything: clicks go to what stands on it
		floor.pickable = false;
		world.addChild(floor, 0);

		const crates = new Container(0, 0, Infinity, Infinity);
		crates.name = "crates";
		// each crate keeps the depth it is given: no numbering by the container
		crates.autoDepth = false;
		const colors = ["#86bbd8", "#e4572e", "#76b041", "#a06cd5"];
		for (let i = 0; i < 6; i++) {
			const size = 30 + (i % 3) * 12;
			crates.addChild(
				box(
					`crate ${String(i + 1)}`,
					colors[i % colors.length],
					-320 + i * 130,
					-size,
					((i * 211) % 500) - 250,
					[size, size, size],
				),
			);
		}
		world.addChild(crates, 0);

		world.addChild(new Spinner(0, -140, 0), 0);

		const hud = new Container(0, 0, 960, 40);
		hud.name = "hud";
		hud.floating = true;
		const label = new Text(16, 12, {
			font: "sans-serif",
			size: 18,
			fillStyle: "#ffffff",
			text: "I opens the inspector",
		});
		label.name = "hint";
		hud.addChild(label);
		world.addChild(hud, 0);

		this.camera.setClipPlanes(1, 6000);
		this.camera.setPosition(0, -420, -900);
		this.camera.lookAt({ x: 0, y: -60, z: 0 });
	}
}

state.set(state.PLAY, new PlayStage());
state.change(state.PLAY);

plugin.register(InspectorPlugin, "inspector", {
	open: location.hash === "#open",
});

// for the harness, and the console
Object.assign(globalThis, { app, inspector: plugin.cache.inspector });
