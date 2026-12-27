/**
 * A Spine object in a 3D scene, on WebGL: drawn as meshes, it takes its place
 * among the others.
 *
 * Drawn by the Spine batcher as in 2D, it had no depth test: it covered what
 * stood in front of it, or was covered by whatever was drawn after it, the
 * ground first of all.
 *
 * `two-color.json` is a 120x40 box, right of and above its position, with a
 * 20x20 one in it, 90 to 110 to the right, which has a dark color. Their page
 * is one color, `COLOR`.
 */

import {
	Application,
	Box3d,
	Camera3d,
	loader,
	Mesh,
	plugin,
	Rect,
	Sprite3d,
	Vector3d,
	video,
} from "melonjs";
import {
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import Spine, { SpinePlugin } from "../src/index.js";

const X = 100;
const Y = 120;
const Z = 50;

const BLACK = [0, 0, 0];
const RED = [255, 0, 0];
const COLOR = [64, 128, 192];
/** half of what COLOR lacks of white is added to its red */
const MARKED = [160, 128, 192];

// on the screen, from its middle, where the object's position is
const IN_BASE = [40, -20] as const;
const IN_MARK = [100, -20] as const;

describe("Spine on WebGL: in a 3D scene", () => {
	let app: Application;
	let camera: Camera3d;
	let isWebGL = false;
	let red: HTMLCanvasElement;

	beforeAll(async () => {
		try {
			app = new Application(320, 240, {
				parent: "screen",
				renderer: video.WEBGL,
				cameraClass: Camera3d,
				failIfMajorPerformanceCaveat: false,
			});
			await app.init();
		} catch {
			// a Camera3d needs a GPU renderer
			return;
		}
		isWebGL = app.renderer.type === "WebGL2";
		if (!isWebGL) {
			return;
		}
		camera = app.viewport as Camera3d;
		app.world.backgroundColor.setColor(0, 0, 0);
		plugin.register(SpinePlugin, "SpinePlugin");
		await loader.preload(
			["color.atlas", "two-color.json"].map((name) => {
				return { name, type: "spine", src: `/tests/fixtures/${name}` };
			}),
			undefined,
			false,
		);
		red = document.createElement("canvas");
		red.width = red.height = 8;
		const context = red.getContext("2d") as CanvasRenderingContext2D;
		context.fillStyle = "#ff0000";
		context.fillRect(0, 0, 8, 8);
	});

	beforeEach((ctx) => {
		if (!isWebGL) {
			ctx.skip();
		}
	});

	afterEach(() => {
		if (isWebGL) {
			app.world.reset();
			camera.setFog(null);
		}
	});

	const addSpine = (x = X, y = Y, z = Z): Spine => {
		const spine = new Spine(x, y, {
			atlasFile: "color.atlas",
			jsonFile: "two-color.json",
		});
		app.world.addChild(spine, z);
		return spine;
	};

	// a red square over the first 60 pixels of the box, at a depth of its own
	const addRed = (z: number): Sprite3d => {
		const square = new Sprite3d(X + 30, Y - 20, {
			image: red,
			width: 60,
			height: 60,
		});
		app.world.addChild(square, z);
		return square;
	};

	// the camera 320 away, where a unit is close to a pixel
	const frame = (): void => {
		camera.orbit(
			{ x: X, y: Y, z: Z },
			0,
			0,
			240 / 2 / Math.tan(camera.fov / 2),
		);
		app.world.update(16);
		app.isDirty = true;
		app.draw();
	};

	const pixel = ([x, y]: readonly [number, number]): number[] => {
		const gl = (app.renderer as unknown as { gl: WebGL2RenderingContext }).gl;
		const rgba = new Uint8Array(4);
		// rows run from the bottom up
		gl.readPixels(160 + x, 119 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
		return [rgba[0], rgba[1], rgba[2]];
	};

	const expectColor = (actual: number[], expected: number[]): void => {
		for (let i = 0; i < 3; i++) {
			// (the two-color tint is packed in bytes, and rounded down)
			expect(Math.abs(actual[i] - expected[i])).toBeLessThanOrEqual(2);
		}
	};

	it("compiles nothing as it is first drawn", () => {
		const gl = (app.renderer as unknown as { gl: WebGL2RenderingContext }).gl;
		const linked = vi.spyOn(gl, "linkProgram");
		try {
			addSpine();
			frame();
			expectColor(pixel(IN_MARK), MARKED);
			expect(linked).not.toHaveBeenCalled();
		} finally {
			linked.mockRestore();
		}
	});

	it("is hidden by a mesh in front of it, and hides one behind", () => {
		addSpine();
		const square = addRed(Z - 20);
		frame();
		expectColor(pixel(IN_BASE), RED);
		square.pos.z = Z + 20;
		frame();
		expectColor(pixel(IN_BASE), COLOR);
	});

	it("is not covered by a ground drawn after it", () => {
		addSpine();
		// its middle is nearer than the object, which it goes under and behind
		const ground = new Mesh(X, Y + 1, {
			shape: new Box3d(0, 5, 0, 4000, 10, 4000),
			castGroundShadow: false,
		});
		ground.tint.setColor(255, 0, 0);
		app.world.addChild(ground, Z - 100);
		camera.orbit({ x: X, y: Y, z: Z }, 0, -0.5, 300);
		app.world.update(16);
		app.isDirty = true;
		app.draw();
		expectColor(pixel([40, 40]), RED);
		expectColor(pixel([40, -12]), COLOR);
	});

	it("has its dark color, and its parts in their order", () => {
		// the middle of the second box is farther than that of the first
		addSpine();
		frame();
		expectColor(pixel(IN_BASE), COLOR);
		expectColor(pixel(IN_MARK), MARKED);
	});

	it("has its own dark color, whatever that of the next", () => {
		const one = addSpine();
		const two = addSpine(X, Y + 60);
		one.findSlot("mark")?.pose.darkColor?.set(0, 1, 0, 1);
		two.findSlot("mark")?.pose.darkColor?.set(1, 1, 1, 1);
		frame();
		expectColor(pixel(IN_MARK), [64, 255, 192]);
		expectColor(pixel([IN_MARK[0], IN_MARK[1] + 60]), [255, 255, 255]);
	});

	it("is tinted and faded, dark color included", () => {
		const spine = addSpine();
		spine.tint.setColor(255, 0, 255);
		spine.setOpacity(0.5);
		frame();
		expectColor(pixel(IN_BASE), [32, 0, 96]);
		// blended over the box behind it, which shows by half
		expectColor(pixel(IN_MARK), [80 + 16, 0, 96 + 48]);
		// (an alpha of the skeleton's own is multiplied in, and kept)
		spine.skeleton.color.a = 0.5;
		frame();
		expectColor(pixel(IN_BASE), [16, 0, 48]);
		expect(spine.skeleton.color.a).toEqual(0.5);
	});

	it("is in the fog", () => {
		camera.setFog({ near: 1, far: 2, color: "#ff0000" });
		addSpine();
		frame();
		expectColor(pixel(IN_BASE), RED);
		expectColor(pixel(IN_MARK), RED);
	});

	it("shows more, then less of itself", () => {
		const spine = addSpine();
		const mark = spine.findSlot("mark");
		const attachment = mark?.pose.attachment ?? null;
		mark?.pose.setAttachment(null);
		frame();
		expectColor(pixel(IN_MARK), COLOR);
		mark?.pose.setAttachment(attachment);
		frame();
		expectColor(pixel(IN_MARK), MARKED);
		spine.findSlot("base")?.pose.setAttachment(null);
		frame();
		expectColor(pixel(IN_BASE), BLACK);
		expectColor(pixel(IN_MARK), MARKED);
	});

	it("leaves nothing of a part that is gone", () => {
		const spine = addSpine();
		spine.castGroundShadow = false;
		const mark = spine.findSlot("mark");
		// one color: the two boxes are in one mesh
		mark?.pose.darkColor?.set(0, 0, 0, 1);
		const drawn = vi.spyOn(app.renderer, "drawMesh");
		try {
			frame();
			const mesh = drawn.mock.lastCall?.[0] as Mesh;
			expect(mesh.vertexCount).toEqual(8);
			mark?.pose.setAttachment(null);
			frame();
			expect(drawn.mock.lastCall?.[0]).toBe(mesh);
			expect(mesh.vertexCount).toEqual(4);
			// an index past the last vertex would draw what is not there
			expect(Math.max(...mesh.indices)).toEqual(3);
		} finally {
			drawn.mockRestore();
		}
	});

	it("keeps its mask", () => {
		const spine = addSpine();
		spine.mask = new Rect(0, -40, 20, 40);
		frame();
		expectColor(pixel([10, -20]), COLOR);
		expectColor(pixel(IN_BASE), BLACK);
	});

	it("has its outlines over it with debugRendering", () => {
		const spine = addSpine();
		frame();
		// along a line that crosses both sides of the second box
		const outlined = (): boolean => {
			for (let x = 85; x < 115; x++) {
				const [r, g] = pixel([x, -20]);
				// (the sides are blended: between one red and the other)
				if (r < 62 || r > 162 || Math.abs(g - COLOR[1]) > 2) {
					return true;
				}
			}
			return false;
		};
		expect(outlined()).toEqual(false);
		spine.debugRendering = true;
		frame();
		expect(outlined()).toEqual(true);
	});

	it("keeps its dark color once the loader has freed everything", () => {
		loader.unload({
			name: "@melonjs/spine-plugin/dark-tint",
			type: "shader",
		});
		addSpine();
		frame();
		expectColor(pixel(IN_MARK), MARKED);
	});

	describe("ground shadow", () => {
		// a white floor, seen from above, 20 under the object's feet
		const FLOOR = Y + 20;

		const lookDown = (): void => {
			camera.orbit({ x: X, y: FLOOR, z: Z }, 0, -0.9, 300);
			app.world.update(16);
			app.isDirty = true;
			app.draw();
		};

		/**
		 * How bright the floor is in front of the object.
		 * @param dx - how far right of its position
		 * @returns from 0 to 255
		 */
		const shade = (dx = 60): number => {
			const at = camera.worldToScreen(new Vector3d(X + dx, FLOOR, Z - 12));
			return pixel([
				Math.round((at?.x ?? 0) - 160),
				Math.round((at?.y ?? 0) - 120),
			])[0];
		};

		beforeEach(() => {
			const floor = new Mesh(X, FLOOR, {
				shape: new Box3d(0, 5, 0, 2000, 10, 2000),
				castGroundShadow: false,
			});
			app.world.addChild(floor, Z);
		});

		it("lies on the floor it is given", () => {
			const spine = addSpine();
			spine.castGroundShadow = false;
			lookDown();
			const bare = shade();
			spine.castGroundShadow = true;
			spine.shadowGroundY = FLOOR;
			lookDown();
			expect(shade()).toBeLessThan(bare - 40);
			// under the skeleton, which is right of its position
			expect(shade(-60)).toEqual(bare);
		});

		it("is the application's by default, as on a mesh", () => {
			const spine = addSpine();
			spine.shadowGroundY = FLOOR;
			lookDown();
			const cast = shade();
			spine.castGroundShadow = false;
			lookDown();
			expect(cast).toBeLessThan(shade() - 40);
		});

		it("stays on the floor, and fades, as the object rises", () => {
			const spine = addSpine();
			spine.shadowGroundY = FLOOR;
			lookDown();
			const low = shade();
			spine.pos.y -= 120;
			lookDown();
			const high = shade();
			spine.castGroundShadow = false;
			lookDown();
			expect(high).toBeGreaterThan(low + 5);
			expect(high).toBeLessThan(shade() - 5);
		});

		it("stays flat on the floor under a turned or scaled skeleton", () => {
			const spine = addSpine();
			spine.shadowGroundY = FLOOR;
			lookDown();
			const upright = shade();
			spine.billboard = "spherical";
			lookDown();
			expect(Math.abs(shade() - upright)).toBeLessThanOrEqual(2);
			spine.billboard = false;
			spine.scale(1, 0.5);
			lookDown();
			expect(Math.abs(shade() - upright)).toBeLessThanOrEqual(2);
		});
	});

	it("frees its geometry when it is removed", () => {
		const spine = addSpine();
		frame();
		const batcher = app.renderer.batchers.get("mesh") as unknown as {
			retained: Map<unknown, unknown>;
		};
		const held = batcher.retained.size;
		app.world.removeChildNow(spine);
		expect(batcher.retained.size).toBeLessThan(held);
	});
});
