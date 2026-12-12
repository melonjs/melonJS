import { afterEach, describe, expect, it } from "vitest";
import {
	Camera3d,
	InstancedMesh,
	Matrix3d,
	Mesh,
	Sprite3d,
	Vector3d,
} from "../src/index.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { grabFrame, solidCanvas } from "./helpers/pixels.js";
import { diff } from "./helpers/tile-layer-compare.js";

/**
 * Overlays (`Mesh#overlay`, #1938): a mesh laid exactly on a surface, such as
 * a highlight on a floor tile, shows on it whatever the draw order, the
 * grouping of opaque meshes (#1890) or the angle it is seen at, and is still
 * hidden by what really stands in front of it.
 *
 * The reference for "shows" is the same overlay drawn with the depth test
 * off, over everything: where nothing stands in front of it, an overlay must
 * look exactly like that, pixel for pixel.
 *
 * WebGPU needs an adapter: a headless browser has none, and those skip.
 */

const SIZE = 128;

const GRASS = solidCanvas("#2e8b2e");
const MARK = solidCanvas("#ff00ff");
const WALL = solidCanvas("#3060ff");

/** what an overlay is compared with: drawn over everything */
const ON_TOP = { transparent: true, depthTest: false };

/** a mesh from flat geometry, placed at (x, y, z) in world space */
const place = (vertices, x, y, z, texture, extra) => {
	const mesh = new Mesh(0, 0, {
		vertices,
		uvs: [0, 0, 1, 0, 1, 1, 0, 1],
		indices: [0, 1, 2, 0, 2, 3],
		texture,
		normalize: false,
		scale: 1,
		cullBackFaces: false,
		castGroundShadow: false,
		...extra,
	});
	// the world-space (Camera3d) path, without a live stage
	mesh._useWorldSpace = true;
	mesh.pos.set(x, y, 0);
	mesh.depth = z;
	return mesh;
};

/** a square lying on the floor (y = 0), `half` across each way, at (x, z) */
const tile = (x, z, half, texture, extra = {}) => {
	const h = half;
	return place(
		[-h, 0, -h, h, 0, -h, h, 0, h, -h, 0, h],
		x,
		0,
		z,
		texture,
		extra,
	);
};

/** a square facing the camera, `half` across, at (x, y): for the ortho view */
const facing = (x, y, half, texture, extra = {}) => {
	const h = half;
	return place(
		[-h, -h, 0, h, -h, 0, h, h, 0, -h, h, 0],
		x,
		y,
		0,
		texture,
		extra,
	);
};

/**
 * A wall standing on the floor at depth `z`, `half` wide and `height` tall
 * (a mesh's vertices are Y-up: the mesh turns them into Y-down render space)
 */
const wall = (z, half, height) => {
	const h = half;
	return place([-h, height, 0, h, height, 0, h, 0, 0, -h, 0, 0], 0, 0, z, WALL);
};

/**
 * Look at the origin from `distance` away and `height` above the floor,
 * turned `yaw` radians around it, through a real `Camera3d`: its
 * perspective, and the view its draw would install. The default clip
 * planes are the camera's own.
 */
const look = (renderer, yaw, distance, height, near = 0.1, far = 1000) => {
	const camera = new Camera3d(0, 0, SIZE, SIZE);
	camera.setPosition(
		Math.sin(yaw) * distance,
		-height,
		-Math.cos(yaw) * distance,
	);
	camera.lookAt(new Vector3d(0, 0, 0));
	camera.setClipPlanes(near, far);
	camera.update(0);
	camera._refreshOrientation();
	renderer.setProjection(camera.projectionMatrix);
	renderer.currentTransform
		.copy(camera._viewRotation)
		.translate(-camera.pos.x, -camera.pos.y, -camera.depth);
};

/** an orthographic view of the whole canvas, as a 2.5D game draws */
const flat = (renderer) => {
	renderer.projectionMatrix.ortho(0, SIZE, SIZE, 0, -1000, 1000);
	renderer.setProjection(renderer.projectionMatrix);
	renderer.currentTransform.identity();
};

/** draw `meshes` in that order, then the transparent pass, and read it */
const frame = async (renderer, meshes) => {
	renderer.backgroundColor.parseCSS("#000000");
	renderer.clear();
	for (const mesh of meshes) {
		renderer.save();
		mesh.preDraw(renderer);
		mesh.draw(renderer);
		mesh.postDraw(renderer);
		renderer.restore();
	}
	renderer.flushTransparent();
	return grabFrame(renderer);
};

/** how many pixels of two frames differ at all */
const differing = (a, b) => {
	return diff(a, b).different;
};

/** how many pixels show the overlay's colour */
const marked = (image) => {
	let count = 0;
	for (let i = 0; i < image.data.length; i += 4) {
		if (
			image.data[i] > 200 &&
			image.data[i + 1] < 60 &&
			image.data[i + 2] > 200
		) {
			count++;
		}
	}
	return count;
};

for (const [name, backend] of GPU_BACKENDS) {
	describe(`mesh overlays on ${name}`, () => {
		const getRenderer = useGPUBackend(backend, SIZE, {
			failIfMajorPerformanceCaveat: false,
		});
		let current;
		const use = (ctx) => {
			current = getRenderer(ctx);
			return current;
		};

		afterEach(() => {
			if (current !== undefined) {
				current.settings.autoInstancing = true;
				flat(current);
			}
		});

		/**
		 * Floor tiles, each with an overlay on the identical quad, drawn
		 * BEFORE the tile it lies on: the order in which an opaque mark at the
		 * same depth is lost.
		 */
		const marks = (extra) => {
			const meshes = [];
			for (let i = 0; i < 16; i++) {
				const x = 16 + (i % 4) * 32;
				const y = 16 + Math.floor(i / 4) * 32;
				if (i % 3 === 0) {
					meshes.push(facing(x, y, 12, MARK, extra));
				}
				meshes.push(facing(x, y, 12, GRASS));
			}
			return meshes;
		};

		it("shows an overlay on the identical quad under it, whatever the draw order, grouped or not", async (ctx) => {
			const renderer = use(ctx);
			flat(renderer);
			for (const autoInstancing of [false, true]) {
				renderer.settings.autoInstancing = autoInstancing;
				const expected = await frame(renderer, marks(ON_TOP));
				const shown = await frame(renderer, marks({ overlay: true }));
				// six overlays of 24 × 24 pixels
				expect(marked(expected)).toBe(6 * 24 * 24);
				expect(differing(shown, expected)).toBe(0);
			}
		});

		it("draws an overlay in the transparent pass whatever `transparent` says", async (ctx) => {
			const renderer = use(ctx);
			flat(renderer);
			const expected = await frame(renderer, marks(ON_TOP));
			const shown = await frame(
				renderer,
				marks({ overlay: true, transparent: false }),
			);
			expect(differing(shown, expected)).toBe(0);
		});

		it("shows an overlay on a larger surface without flicker, under a turning camera", async (ctx) => {
			const renderer = use(ctx);
			// the two do not share their vertices: rounding gives the floor
			// and the mark slightly different depths. Drawn after the floor
			// with no bias, the mark loses up to all of its pixels in most of
			// these views, near and far, grazing and steep.
			const scene = (extra) => {
				return [tile(0, 0, 1500, GRASS), tile(40, 30, 120, MARK, extra)];
			};
			for (const [distance, height, near, far] of [
				[600, 50, 0.1, 1000],
				[300, 30, 0.1, 1000],
				[500, 350, 0.1, 1000],
				// far away, with the depth precision a long view leaves
				[1400, 80, 0.1, 10000],
			]) {
				for (let step = 0; step < 8; step++) {
					const yaw = (step * Math.PI) / 4 + 0.1;
					const view = `at ${distance} away, ${height} up, turned ${yaw.toFixed(2)}`;
					look(renderer, yaw, distance, height, near, far);
					const expected = await frame(renderer, scene(ON_TOP));
					look(renderer, yaw, distance, height, near, far);
					const shown = await frame(renderer, scene({ overlay: true }));
					expect(marked(expected), view).toBeGreaterThan(0);
					expect(differing(shown, expected), view).toBe(0);
				}
			}
		});

		it("biases an InstancedMesh overlay like a single one", async (ctx) => {
			const renderer = use(ctx);
			const scene = (extra) => {
				const h = 120;
				const marks = new InstancedMesh(0, 0, {
					vertices: [-h, 0, -h, h, 0, -h, h, 0, h, -h, 0, h],
					uvs: [0, 0, 1, 0, 1, 1, 0, 1],
					indices: [0, 1, 2, 0, 2, 3],
					texture: MARK,
					normalize: false,
					scale: 1,
					cullBackFaces: false,
					castGroundShadow: false,
					instanceCount: 2,
					...extra,
				});
				marks._useWorldSpace = true;
				marks.setInstance(0, new Matrix3d().translate(40, 0, 30));
				marks.setInstance(1, new Matrix3d().translate(-320, 0, -260));
				return [tile(0, 0, 1500, GRASS), marks];
			};
			// views in which an unbiased mark loses most of its pixels
			for (const [distance, height] of [
				[500, 350],
				[600, 50],
			]) {
				for (const yaw of [0.1, 2.5]) {
					const view = `at ${distance} away, ${height} up, turned ${yaw}`;
					look(renderer, yaw, distance, height);
					const expected = await frame(renderer, scene(ON_TOP));
					look(renderer, yaw, distance, height);
					const shown = await frame(renderer, scene({ overlay: true }));
					expect(marked(expected), view).toBeGreaterThan(0);
					expect(differing(shown, expected), view).toBe(0);
				}
			}
		});

		it("hides an overlay behind a wall standing in front of it", async (ctx) => {
			const renderer = use(ctx);
			const scene = (withOverlay, gap) => {
				const meshes = [tile(0, 0, 400, GRASS), wall(-50 - gap, 200, 60)];
				if (withOverlay) {
					meshes.push(tile(0, 0, 50, MARK, { overlay: true }));
				}
				return meshes;
			};
			for (const [distance, height, gap] of [
				[300, 100, 10],
				[150, 60, 2],
			]) {
				const view = `${gap} in front, from ${distance} away, ${height} up`;
				// the wall hides the whole mark from here
				look(renderer, 0, distance, height);
				const behind = await frame(renderer, scene(true, gap));
				look(renderer, 0, distance, height);
				const without = await frame(renderer, scene(false, gap));
				expect(marked(behind), view).toBe(0);
				expect(differing(behind, without), view).toBe(0);
				// and is all that hides it: from the other side, the mark shows
				look(renderer, Math.PI, distance, height);
				expect(
					marked(await frame(renderer, scene(true, gap))),
					view,
				).toBeGreaterThan(0);
			}
		});

		if (name === "WebGL 2") {
			it("leaves no depth offset behind after the pass", async (ctx) => {
				const renderer = use(ctx);
				flat(renderer);
				const gl = renderer.gl;
				const enabled = [];
				const enable = gl.enable;
				gl.enable = (cap) => {
					enabled.push(cap);
					return enable.call(gl, cap);
				};
				try {
					await frame(renderer, marks({ overlay: true }));
				} finally {
					gl.enable = enable;
				}
				// switched on for the overlays, and off again after each
				expect(enabled).toContain(gl.POLYGON_OFFSET_FILL);
				expect(gl.isEnabled(gl.POLYGON_OFFSET_FILL)).toBe(false);
			});

			it("leaves no depth offset behind when an overlay's draw throws", async (ctx) => {
				const renderer = use(ctx);
				flat(renderer);
				const gl = renderer.gl;
				const batcher = renderer.batchers.get("mesh");
				const marksOf = {
					"a mesh": () => {
						return facing(16, 16, 12, MARK, { overlay: true });
					},
					"an InstancedMesh": () => {
						const h = 12;
						const set = new InstancedMesh(0, 0, {
							vertices: [-h, -h, 0, h, -h, 0, h, h, 0, -h, h, 0],
							uvs: [0, 0, 1, 0, 1, 1, 0, 1],
							indices: [0, 1, 2, 0, 2, 3],
							texture: MARK,
							normalize: false,
							scale: 1,
							cullBackFaces: false,
							castGroundShadow: false,
							instanceCount: 1,
							overlay: true,
						});
						set._useWorldSpace = true;
						set.setInstance(0, new Matrix3d().translate(16, 16, 0));
						return set;
					},
				};
				for (const [kind, make] of Object.entries(marksOf)) {
					renderer.clear();
					const mark = make();
					mark.preDraw(renderer);
					mark.draw(renderer);
					mark.postDraw(renderer);
					// the overlay's material fails while it is replayed
					batcher.applyMeshMaterial = () => {
						throw new Error("no material");
					};
					try {
						expect(() => {
							renderer.flushTransparent();
						}, kind).toThrow("no material");
					} finally {
						delete batcher.applyMeshMaterial;
					}
					// the next mesh draws without the overlay's offset, and
					// writes depth again
					expect(gl.isEnabled(gl.POLYGON_OFFSET_FILL), kind).toBe(false);
					expect(gl.getParameter(gl.DEPTH_WRITEMASK), kind).toBe(true);
				}
				// and the frame after it draws as before
				await frame(renderer, marks({ overlay: true }));
			});
		}
	});
}

describe("Mesh#overlay", () => {
	const square = (extra = {}) => {
		return tile(0, 0, 10, MARK, extra);
	};

	it("is off unless asked for, and only `true` turns it on", () => {
		expect(square().overlay).toBe(false);
		expect(square({ overlay: true }).overlay).toBe(true);
		expect(square({ overlay: 1 }).overlay).toBe(false);
	});

	it("is not picked, unless `pickable` says so", () => {
		expect(square().pickable).toBe(true);
		expect(square({ overlay: true }).pickable).toBe(false);
		expect(square({ overlay: true, pickable: true }).pickable).toBe(true);
		expect(square({ pickable: false }).pickable).toBe(false);

		// set at run time, it follows the overlay until set itself
		const mark = square();
		mark.overlay = true;
		expect(mark.pickable).toBe(false);
		mark.overlay = false;
		expect(mark.pickable).toBe(true);
		mark.overlay = true;
		mark.pickable = true;
		expect(mark.pickable).toBe(true);
		// and `undefined`, or anything but a boolean, puts the default back
		mark.pickable = undefined;
		expect(mark.pickable).toBe(false);
		mark.pickable = true;
		mark.pickable = 1;
		expect(mark.pickable).toBe(false);
	});

	it("is forwarded by Sprite3d, which then keeps its soft edges", () => {
		const sprite = (extra) => {
			return new Sprite3d(0, 0, { image: MARK, width: 8, height: 8, ...extra });
		};
		expect(sprite().overlay).toBe(false);
		expect(sprite().alphaCutoff).toBe(0.5);
		const mark = sprite({ overlay: true });
		expect(mark.overlay).toBe(true);
		expect(mark.pickable).toBe(false);
		// it blends, so only the invisible texels are cut, as `transparent`
		expect(mark.alphaCutoff).toBe(1 / 255);
		// unless the game names its own
		expect(sprite({ overlay: true, alphaCutoff: 0.3 }).alphaCutoff).toBe(0.3);
	});

	it("casts no ground shadow, unless `castGroundShadow` says so", () => {
		const renderer = { settings: { castGroundShadow: true } };
		// a box, which has the height a shadow needs
		const box = (extra) => {
			const h = 10;
			const mesh = new Mesh(0, 0, {
				vertices: [-h, -h, -h, h, -h, -h, h, h, h, -h, h, h],
				uvs: [0, 0, 1, 0, 1, 1, 0, 1],
				indices: [0, 1, 2, 0, 2, 3],
				texture: MARK,
				normalize: false,
				scale: 1,
				...extra,
			});
			return mesh;
		};
		expect(box()._castsGroundShadow(renderer)).toBe(true);
		expect(box({ overlay: true })._castsGroundShadow(renderer)).toBe(false);
		expect(
			box({ overlay: true, castGroundShadow: true })._castsGroundShadow(
				renderer,
			),
		).toBe(true);
	});
});
