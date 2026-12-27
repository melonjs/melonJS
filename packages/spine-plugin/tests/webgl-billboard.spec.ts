/**
 * A Spine object under a `Camera3d`, on WebGL: drawn in depth, and turned to
 * face the camera when it is a billboard.
 *
 * Bug pinned here: the batcher sent each vertex with an x and a y alone, so
 * under a `Camera3d`, whose view moves and turns the world in depth, every
 * vertex was left at z = 0 in the camera's space: on the camera's own plane,
 * where nothing is drawn. A Spine object was not drawn at all.
 *
 * Checked on the vertices that reach the GPU: those of the meshes it is drawn
 * with in depth, placed as the shader places them, and on a HUD those of the
 * Spine batcher, as `webgl-transform.spec.ts` does. They are in the camera's
 * space (before the projection): x along the camera's right, y down its
 * screen, z away from it.
 * `box.json` draws a 40x40 box, right of and above the object's position.
 */

import {
	Application,
	Camera3d,
	Container,
	Matrix3d,
	type Mesh,
	plugin,
	Quaternion,
	Sprite3d,
	Vector3d,
	video,
	type WebGLRenderer,
} from "melonjs";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import Spine, { SpinePlugin } from "../src/index.js";

type Point = [number, number, number];

// spine's two-color vertex, as the batcher sends it: x, y, z, light rgba,
// u, v, dark rgba
const STRIDE = 13;

// where the Spine object is, in the world
const X = 100;
const Y = 120;
const Z = 50;

let app: Application;
let camera: Camera3d;
let isWebGL = false;
// the position of every vertex drawn in the last frame, in the camera's space
let flushed: Point[] = [];

// the camera's axes in the world
const right = new Vector3d();
const down = new Vector3d();
const forward = new Vector3d();

/** draw one frame */
const frame = (): void => {
	flushed = [];
	app.world.update(16);
	app.isDirty = true;
	app.draw();
	camera.getBasis(right, down, forward);
};

/**
 * A point of the world, in the camera's space.
 * @param x - its x in the world
 * @param y - its y
 * @param z - its depth
 * @returns the point, along the camera's right, its down and its forward
 */
const toView = (x: number, y: number, z: number): Point => {
	const dx = x - camera.pos.x;
	const dy = y - camera.pos.y;
	const dz = z - camera.depth;
	return [
		dx * right.x + dy * right.y + dz * right.z,
		dx * down.x + dy * down.y + dz * down.z,
		dx * forward.x + dy * forward.y + dz * forward.z,
	];
};

/**
 * A point of the camera's space, in the world.
 * @param p - the point
 * @returns the point in the world
 */
const toWorld = (p: Point): Point => {
	return [
		camera.pos.x + p[0] * right.x + p[1] * down.x + p[2] * forward.x,
		camera.pos.y + p[0] * right.y + p[1] * down.y + p[2] * forward.y,
		camera.depth + p[0] * right.z + p[1] * down.z + p[2] * forward.z,
	];
};

/**
 * The least and the greatest of what the given points measure.
 * @param points - the points
 * @param measure - what to read of each
 * @returns [min, max]
 */
const range = (
	points: Point[],
	measure: (p: Point) => number,
): [number, number] => {
	const values = points.map(measure);
	return [Math.min(...values), Math.max(...values)];
};

const expectRange = (
	actual: [number, number],
	min: number,
	max: number,
): void => {
	expect(actual[0]).toBeCloseTo(min, 2);
	expect(actual[1]).toBeCloseTo(max, 2);
};

/**
 * Expect what was drawn to face the camera on all axes: a rectangle on the
 * plane of the screen that goes through the object's position.
 * @param minX - its left, from the object's position along the camera's right
 * @param minY - its top, down the screen
 * @param maxX - its right
 * @param maxY - its bottom
 */
const expectFacing = (
	minX: number,
	minY: number,
	maxX: number,
	maxY: number,
): void => {
	const origin = toView(X, Y, Z);
	expect(flushed.length).toBeGreaterThan(0);
	expectRange(
		range(flushed, (p) => p[0] - origin[0]),
		minX,
		maxX,
	);
	expectRange(
		range(flushed, (p) => p[1] - origin[1]),
		minY,
		maxY,
	);
	expectRange(
		range(flushed, (p) => p[2] - origin[2]),
		0,
		0,
	);
};

/**
 * Expect what was drawn to be the box as the skeleton lays it out, flat in
 * the world's XY plane at the object's depth.
 */
const expectFlat = (): void => {
	const world = flushed.map(toWorld);
	expect(world.length).toBeGreaterThan(0);
	expectRange(
		range(world, (p) => p[0]),
		X,
		X + 40,
	);
	expectRange(
		range(world, (p) => p[1]),
		Y - 40,
		Y,
	);
	expectRange(
		range(world, (p) => p[2]),
		Z,
		Z,
	);
};

/**
 * Expect what was drawn to be the box upright and turned to the camera: as
 * tall as it is in the world, on the upright plane that faces the camera.
 */
const expectUpright = (): void => {
	const world = flushed.map(toWorld);
	const level = Math.hypot(forward.x, forward.z);
	expect(world.length).toBeGreaterThan(0);
	// upright: its height is the world's
	expectRange(
		range(world, (p) => p[1]),
		Y - 40,
		Y,
	);
	// facing: on the plane across the way the camera looks, level
	expectRange(
		range(world, (p) => {
			return ((p[0] - X) * forward.x + (p[2] - Z) * forward.z) / level;
		}),
		0,
		0,
	);
	// its width along that plane, to the camera's right and not mirrored
	expectRange(
		range(world, (p) => {
			return ((p[0] - X) * forward.z - (p[2] - Z) * forward.x) / level;
		}),
		0,
		40,
	);
};

describe("Spine on WebGL: a Camera3d and billboards", () => {
	let spine: Spine;

	const add = (settings: object = {}): void => {
		spine = new Spine(X, Y, {
			atlasFile: "box.atlas",
			jsonFile: "box.json",
			...settings,
		});
		const batcher = spine.spineBatcher;
		const flush = batcher.flush;
		batcher.flush = function (mode?: number) {
			const data = this.vertexData.bufferF32;
			for (let v = 0; v < this.vertexData.vertexCount; v++) {
				const i = v * STRIDE;
				flushed.push([data[i], data[i + 1], data[i + 2]]);
			}
			flush.call(this, mode);
		};
		// (the meshes are drawn once the others are, at the end)
		const renderer = app.renderer as WebGLRenderer;
		const drawMesh = renderer.drawMesh;
		renderer.drawMesh = function (mesh: Mesh, model: Matrix3d) {
			if (this._transparentFlushing) {
				const placed = new Matrix3d()
					.copy(this.currentTransform)
					.multiply(model);
				for (let v = 0; v < mesh.vertexCount; v++) {
					const p = new Vector3d(
						...mesh.originalVertices.subarray(v * 3, v * 3 + 3),
					);
					placed.apply(p);
					flushed.push([p.x, p.y, p.z]);
				}
			}
			drawMesh.call(this, mesh, model);
		};
		// (the depth is given as the object is added: a container sets it)
		app.world.addChild(spine, Z);
	};

	// the camera turned around the Spine object, looking at it
	const orbit = (yaw: number, pitch: number): void => {
		camera.orbit({ x: X, y: Y, z: Z }, yaw, pitch, 300);
	};

	beforeAll(async () => {
		try {
			app = new Application(320, 240, {
				parent: "screen",
				renderer: video.WEBGL,
				cameraClass: Camera3d,
				// the vertices recorded are those of the skeleton
				castGroundShadow: false,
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
		const assets = (plugin.get(SpinePlugin) as SpinePlugin).assetManager;
		assets.setPrefix("/tests/fixtures/");
		assets.loadAsset("box.atlas", "box.json");
		assets.loadAsset("box.atlas", "clip-mesh.json");
		await assets.loadAll();
	});

	beforeEach((ctx) => {
		if (!isWebGL) {
			ctx.skip();
		}
	});

	afterEach(() => {
		if (!isWebGL) {
			return;
		}
		// restore what the shared batcher and the renderer draw with
		delete (spine.spineBatcher as { flush?: unknown }).flush;
		delete (app.renderer as { drawMesh?: unknown }).drawMesh;
		app.world.removeChildNow(spine);
	});

	/**
	 * The color drawn at a pixel of the last frame.
	 * @param x - from the left
	 * @param y - from the top
	 * @returns [r, g, b]
	 */
	const pixel = (x: number, y: number): number[] => {
		const gl = (app.renderer as unknown as { gl: WebGL2RenderingContext }).gl;
		const rgba = new Uint8Array(4);
		// rows run from the bottom up
		gl.readPixels(x, 239 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
		return [rgba[0], rgba[1], rgba[2]];
	};

	// the camera looks at the object's position, which is then the middle of
	// the screen: the white box is right of it and above it
	for (const [name, settings, yaw, pitch] of [
		["flat, seen straight on", {}, 0, 0],
		["a billboard, seen from the side", { billboard: "spherical" }, 0.6, -0.4],
	] as const) {
		it(`reaches the screen (${name})`, () => {
			add(settings);
			orbit(yaw, pitch);
			frame();
			expect(pixel(168, 112)).toEqual([255, 255, 255]);
			expect(pixel(152, 128)).toEqual([0, 0, 0]);
			expect(pixel(152, 112)).toEqual([0, 0, 0]);
			expect(pixel(168, 128)).toEqual([0, 0, 0]);
		});
	}

	it("is not culled while part of it is in view", () => {
		add();
		frame();
		const bounds = spine.getBounds();
		const radius = Math.hypot(bounds.width, bounds.height) / 2;
		// the camera moves away along the box's diagonal, until the sphere a
		// Camera3d culls with, as large as the bounds but round the position
		// (a corner of the box), is out of view: the box is not yet
		let away = 0;
		do {
			away++;
			camera.orbit({ x: X + away, y: Y - away, z: Z }, 0, 0, 300);
			camera.isVisible(spine);
		} while (camera.frustum.intersectsSphere(X, Y, Z, radius));
		expect(camera.isVisible(spine)).toEqual(true);
		frame();
		expect(flushed.length).toBeGreaterThan(0);
	});

	it("is not culled while part of it is in view, turned in depth", () => {
		add();
		// a quarter turn about the vertical, away from the camera: its bounds,
		// which are flat, are a line as tall as the box
		spine.rotate(-Math.PI / 2, new Vector3d(0, 1, 0));
		frame();
		// the camera moves up until a sphere as large as those bounds, round
		// the position, is below what it sees: the far top of the box,
		// higher and further away, is not yet
		let away = 0;
		do {
			away++;
			camera.orbit({ x: X, y: Y - away, z: Z }, 0, 0, 300);
			camera.isVisible(spine);
		} while (camera.frustum.intersectsSphere(X, Y, Z, 40));
		expect(camera.frustum.intersectsSphere(X, Y - 40, Z + 40, 0)).toEqual(true);
		expect(camera.isVisible(spine)).toEqual(true);
	});

	describe("flat, the default", () => {
		it("is drawn in depth, where it is in the world", () => {
			add();
			orbit(0, 0);
			frame();
			expectFlat();
		});

		it("stays in its plane as the camera orbits and pitches", () => {
			add();
			orbit(0.6, -0.4);
			frame();
			expectFlat();
		});

		it('billboard: "none" is flat too', () => {
			add({ billboard: "none" });
			orbit(0.6, -0.4);
			frame();
			expectFlat();
		});

		it("rotate() around an axis turns it in depth, about its position", () => {
			add();
			// a quarter turn about the vertical: what was 40 to the right of
			// the position is 40 nearer than it
			spine.rotate(Math.PI / 2, new Vector3d(0, 1, 0));
			orbit(0.6, -0.4);
			frame();
			const world = flushed.map(toWorld);
			expect(world.length).toBeGreaterThan(0);
			expectRange(
				range(world, (p) => p[0]),
				X,
				X,
			);
			expectRange(
				range(world, (p) => p[1]),
				Y - 40,
				Y,
			);
			expectRange(
				range(world, (p) => p[2]),
				Z - 40,
				Z,
			);
		});
	});

	describe('billboard: "cylindrical"', () => {
		it("is the flat skeleton when the camera looks straight at it", () => {
			add({ billboard: "cylindrical" });
			orbit(0, 0);
			frame();
			expectFlat();
		});

		for (const [yaw, pitch] of [
			[0.6, 0],
			[0, -0.4],
			[0.6, -0.4],
			[-2.2, 0.5],
		]) {
			it(`faces the camera and stays upright (yaw ${yaw}, pitch ${pitch})`, () => {
				add({ billboard: "cylindrical" });
				orbit(yaw, pitch);
				frame();
				expectUpright();
			});
		}

		it("billboard: true is cylindrical", () => {
			add({ billboard: true });
			orbit(0.6, -0.4);
			frame();
			expectUpright();
		});

		it("keeps the camera's right when it looks straight down", () => {
			add({ billboard: "cylindrical" });
			orbit(0.6, -Math.PI / 2);
			frame();
			const world = flushed.map(toWorld);
			// still upright, and as wide as it is
			expectRange(
				range(world, (p) => p[1]),
				Y - 40,
				Y,
			);
			expectRange(
				range(world, (p) => {
					return (p[0] - X) * right.x + (p[2] - Z) * right.z;
				}),
				0,
				40,
			);
		});

		it("can be set after the object is made", () => {
			add();
			spine.billboard = "cylindrical";
			orbit(0.6, -0.4);
			frame();
			expectUpright();
		});
	});

	describe('billboard: "spherical"', () => {
		it("is the flat skeleton when the camera looks straight at it", () => {
			add({ billboard: "spherical" });
			orbit(0, 0);
			frame();
			expectFlat();
		});

		for (const [yaw, pitch] of [
			[0.6, 0],
			[0, -0.4],
			[0.6, -0.4],
			[-2.2, 0.5],
		]) {
			it(`follows the camera's right and up (yaw ${yaw}, pitch ${pitch})`, () => {
				add({ billboard: "spherical" });
				orbit(yaw, pitch);
				frame();
				// right of the position and above it, as the skeleton is
				expectFacing(0, -40, 40, 0);
			});
		}

		it("scale() sizes it in the plane that faces the camera", () => {
			add({ billboard: "spherical" });
			spine.scale(2);
			orbit(0.6, -0.4);
			frame();
			expectFacing(0, -80, 80, 0);
		});

		it("a scale on one axis stretches it along its own", () => {
			add({ billboard: "spherical" });
			spine.scale(2, 1);
			orbit(0.6, -0.4);
			frame();
			expectFacing(0, -40, 80, 0);
		});

		it("rotate() rolls it in the plane that faces the camera", () => {
			add({ billboard: "spherical" });
			// a quarter turn clockwise: right of the position and below it
			spine.rotate(Math.PI / 2);
			orbit(0.6, -0.4);
			frame();
			expectFacing(0, 0, 40, 40);
		});

		for (const [name, turn] of [
			[
				"around another axis",
				() => spine.rotate(Math.PI / 2, new Vector3d(0, 1, 0)),
			],
			[
				"by a quaternion",
				() => {
					return spine.rotate(
						new Quaternion().rotate(Math.PI / 2, new Vector3d(0, 1, 0)),
					);
				},
			],
		] as const) {
			for (const [yaw, pitch] of [
				[0.6, -0.4],
				[-2.2, 0.5],
			]) {
				it(`rotate() ${name} leans it out of that plane, the same from every side (yaw ${yaw}, pitch ${pitch})`, () => {
					add({ billboard: "spherical" });
					// a quarter turn about its vertical: edge-on to the camera,
					// what was 40 to the right of the position 40 nearer
					turn();
					orbit(yaw, pitch);
					frame();
					const origin = toView(X, Y, Z);
					expect(flushed.length).toBeGreaterThan(0);
					expectRange(
						range(flushed, (p) => p[0] - origin[0]),
						0,
						0,
					);
					expectRange(
						range(flushed, (p) => p[1] - origin[1]),
						-40,
						0,
					);
					expectRange(
						range(flushed, (p) => p[2] - origin[2]),
						-40,
						0,
					);
				});
			}
		}

		it("flipX() mirrors it in the plane that faces the camera", () => {
			add({ billboard: "spherical" });
			spine.flipX(true);
			orbit(0.6, -0.4);
			frame();
			expectFacing(-40, -40, 0, 0);
		});

		it("turns mesh and clipped attachments with the rest", () => {
			// two meshes, 50 and 100 right of the position; a clipping
			// attachment keeps the left half of the first
			add({ billboard: "spherical", jsonFile: "clip-mesh.json" });
			orbit(0.6, -0.4);
			frame();
			expectFacing(50, -40, 140, 0);
		});
	});

	// the same words mean the same thing on both, whatever the camera does
	describe("matches a Sprite3d", () => {
		/** the corners drawn, each once, in an order of their own */
		const corners = (): Point[] => {
			// compared to a tenth, or the last digits of two that are level
			// would decide which comes first
			const order = (p: Point) => p.map((v) => Math.round(v * 10));
			const seen = new Map<string, Point>();
			for (const p of flushed) {
				seen.set(order(p).join(), p);
			}
			return [...seen.values()].sort((p, q) => {
				const [a, b] = [order(p), order(q)];
				return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
			});
		};

		for (const billboard of [
			undefined,
			false,
			"none",
			true,
			"cylindrical",
			"spherical",
			// neither knows this one
			"upright",
		]) {
			it(`billboard: ${JSON.stringify(billboard)}`, () => {
				add({ billboard });
				// the box of the skeleton: right of the position, and above it
				const sprite = new Sprite3d(X, Y, {
					image: document.createElement("canvas"),
					width: 40,
					height: 40,
					anchorPoint: { x: 0, y: 1 },
					transparent: true,
					billboard,
				});
				app.world.addChild(sprite, Z);
				try {
					for (const [yaw, pitch] of [
						[0, 0],
						[0.6, 0],
						[0, -0.4],
						[0.6, -0.4],
						[-2.2, 0.5],
						[0.6, -Math.PI / 2],
					]) {
						for (const scale of [1, 1.5]) {
							spine.currentTransform.identity();
							sprite.currentTransform.identity();
							spine.scale(scale);
							sprite.scale(scale);
							orbit(yaw, pitch);
							sprite.setOpacity(0);
							spine.setOpacity(1);
							frame();
							const ofSpine = corners();
							sprite.setOpacity(1);
							spine.setOpacity(0);
							frame();
							const ofSprite = corners();
							expect(ofSpine).toHaveLength(4);
							expect(ofSprite).toHaveLength(4);
							ofSpine.forEach((corner, i) => {
								corner.forEach((value, axis) => {
									expect(value).toBeCloseTo(ofSprite[i][axis], 2);
								});
							});
						}
					}
				} finally {
					app.world.removeChildNow(sprite);
				}
			});
		}
	});

	it("a floating billboard is drawn flat, on the screen", () => {
		add({ billboard: "spherical" });
		spine.floating = true;
		orbit(0.6, -0.4);
		frame();
		const billboard = flushed;
		spine.billboard = false;
		frame();
		expect(billboard.length).toBeGreaterThan(0);
		expect(billboard).toEqual(flushed);
	});

	it("a billboard in a floating container is drawn flat, on the screen", () => {
		add({ billboard: "spherical" });
		// (`floating` is the container's: it clears its children's)
		const hud = new Container(0, 0, 320, 240);
		hud.floating = true;
		app.world.removeChildNow(spine, true);
		hud.addChild(spine, Z);
		app.world.addChild(hud);
		try {
			orbit(0.6, -0.4);
			frame();
			const billboard = flushed;
			spine.billboard = false;
			frame();
			expect(billboard.length).toBeGreaterThan(0);
			expect(billboard).toEqual(flushed);
		} finally {
			// back in the world, where the cleanup takes it from
			hud.removeChildNow(spine, true);
			app.world.removeChildNow(hud);
			app.world.addChild(spine, Z);
		}
	});
});
