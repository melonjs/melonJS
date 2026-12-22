import { describe, expect, it } from "vitest";
import { InstancedMesh, Matrix3d, Mesh, Vector3d } from "../src/index.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { grabFrame, solidCanvas } from "./helpers/pixels.js";

/**
 * Instanced ground shadows on both GPU backends (#1933): each blob is built in
 * the vertex stage from its own instance, in GLSL on WebGL and in WGSL on
 * WebGPU, so each backend's shader is checked by what it draws. A blob turns
 * with its instance, follows one tipped over, sits under the middle of the
 * model and fades as its instance rises.
 *
 * Seen straight down, orthographic over world x and z in [-100, 100], onto a
 * grey floor. The casters are thin upright panels, edge on from above, so
 * they hide none of the floor their blobs fall on.
 *
 * WebGPU needs an adapter: a headless browser has none, and those skip.
 */

const SIZE = 128;
const FLOOR_Y = 60;
const FLOOR_GREY = 200;
const FLOOR = solidCanvas("#c8c8c8");

/** straight down at the ground, world x and z in [-100, 100] */
const lookDown = (renderer) => {
	const projection = new Matrix3d();
	projection.ortho(-100, 100, 100, -100, -1000, 1000);
	projection.rotate(-Math.PI / 2, new Vector3d(1, 0, 0));
	renderer.setProjection(projection);
	renderer.currentTransform.identity();
};

const floor = () => {
	const F = 95;
	const mesh = new Mesh(0, 0, {
		vertices: [-F, 0, -F, F, 0, -F, F, 0, F, -F, 0, F],
		uvs: [0, 0, 1, 0, 1, 1, 0, 1],
		indices: [0, 1, 2, 0, 2, 3],
		texture: FLOOR,
		normalize: false,
		scale: 1,
		cullBackFaces: false,
		castGroundShadow: false,
	});
	mesh._useWorldSpace = true;
	mesh.pos.set(0, FLOOR_Y, 0);
	return mesh;
};

/** a box from two opposite corners */
const box = (min, max) => {
	const [x0, y0, z0] = min;
	const [x1, y1, z1] = max;
	return {
		vertices: [
			x0,
			y0,
			z0,
			x1,
			y0,
			z0,
			x1,
			y1,
			z0,
			x0,
			y1,
			z0,
			x0,
			y0,
			z1,
			x1,
			y0,
			z1,
			x1,
			y1,
			z1,
			x0,
			y1,
			z1,
		],
		uvs: new Array(16).fill(0),
		indices: [
			0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 3, 2, 6, 3, 6, 7, 0,
			3, 7, 0, 7, 4, 1, 5, 6, 1, 6, 2,
		],
	};
};

/** a set of `placements`, its blobs on the floor when `grounded` */
const scatter = (min, max, placements, settings = {}) => {
	const set = new InstancedMesh(0, 0, {
		...box(min, max),
		texture: FLOOR,
		normalize: false,
		scale: 1,
		cullBackFaces: false,
		instanceCount: placements.length,
		castGroundShadow: true,
		...settings,
	});
	set._useWorldSpace = true;
	placements.forEach((placement, i) => {
		set.setInstance(i, placement);
	});
	return set;
};

/**
 * Draw the caster, then the floor after it, then the blobs, and read it: the
 * floor's red at a world x and z, or with `raw` every pixel's RGBA
 */
const frame = async (renderer, set, raw = false) => {
	renderer.backgroundColor.parseCSS("#000000");
	renderer.clear();
	lookDown(renderer);
	const ground = floor();
	for (const mesh of [set, ground]) {
		renderer.save();
		mesh.preDraw(renderer);
		mesh.draw(renderer);
		mesh.postDraw(renderer);
		renderer.restore();
	}
	renderer.flushTransparent();
	const image = await grabFrame(renderer);
	ground.destroy();
	if (raw) {
		return image.data;
	}
	// the floor's red at a world x and z: a blob is symmetric about its
	// middle, so which way the rows run does not matter here
	return (x, z) => {
		const px = Math.round((x + 100) * (SIZE / 200));
		const py = Math.round((z + 100) * (SIZE / 200));
		return image.data[(py * SIZE + px) * 4];
	};
};

// a panel 60 long along x, 20 tall, with no depth
const PANEL = [
	[-30, -10, 0],
	[30, 10, 0],
];

for (const [name, backend] of GPU_BACKENDS) {
	describe(`instanced ground shadows on ${name} (#1933)`, () => {
		const getRenderer = useGPUBackend(backend, SIZE, {
			failIfMajorPerformanceCaveat: false,
		});

		it("turns each blob with its own instance", async (ctx) => {
			const renderer = getRenderer(ctx);
			const straight = scatter(...PANEL, [new Matrix3d()]);
			const a = await frame(renderer, straight);
			straight.destroy();
			const turned = scatter(...PANEL, [
				new Matrix3d().rotate(Math.PI / 2, new Vector3d(0, 1, 0)),
			]);
			const b = await frame(renderer, turned);
			turned.destroy();
			// along x, then along z
			expect(a(20, 6)).toBeLessThan(FLOOR_GREY - 15);
			expect(a(6, 20)).toBe(FLOOR_GREY);
			expect(b(20, 6)).toBe(FLOOR_GREY);
			expect(b(6, 20)).toBeLessThan(FLOOR_GREY - 15);
		});

		it("lays a tipped instance's height along the ground", async (ctx) => {
			const renderer = getRenderer(ctx);
			const tall = [
				[-6, -30, 0],
				[6, 30, 0],
			];
			const upright = scatter(...tall, [new Matrix3d()]);
			const a = await frame(renderer, upright);
			upright.destroy();
			const lying = scatter(...tall, [
				new Matrix3d().rotate(Math.PI / 2, new Vector3d(0, 0, 1)),
			]);
			const b = await frame(renderer, lying);
			lying.destroy();
			expect(a(22, 3)).toBe(FLOOR_GREY);
			expect(b(22, 3)).toBeLessThan(FLOOR_GREY - 15);
		});

		it("puts the blob under the middle of the model, wherever its origin is", async (ctx) => {
			const renderer = getRenderer(ctx);
			// from x = 0 to 40: its middle is at 20
			const set = scatter([0, -10, 0], [40, 10, 0], [new Matrix3d()]);
			const at = await frame(renderer, set);
			set.destroy();
			expect(at(25, 3)).toBeLessThan(FLOOR_GREY - 15);
			expect(at(-25, 3)).toBe(FLOOR_GREY);
		});

		it("draws a set's blob where the same object alone draws its own", async (ctx) => {
			const renderer = getRenderer(ctx);
			// both tiers build one blob, from one rule: an object turned,
			// tipped and its shadow stretched along a light has to darken the
			// same floor drawn on its own as an instance of a set
			const settings = {
				...box([-30, -10, -8], [30, 10, 8]),
				texture: FLOOR,
				normalize: false,
				scale: 1,
				cullBackFaces: false,
				castGroundShadow: true,
				shadowStretch: 1.8,
				shadowDirectionX: 1,
				shadowDirectionZ: 0.4,
			};
			const turned = new Matrix3d()
				.rotate(0.6, new Vector3d(0, 1, 0))
				.rotate(0.8, new Vector3d(0, 0, 1));
			const alone = new Mesh(0, 0, settings);
			alone._useWorldSpace = true;
			alone.currentTransform.copy(turned);
			const a = await frame(renderer, alone, true);
			alone.destroy();
			const set = new InstancedMesh(0, 0, { ...settings, instanceCount: 1 });
			set._useWorldSpace = true;
			set.setInstance(0, turned);
			const b = await frame(renderer, set, true);
			set.destroy();
			let shaded = 0;
			let differing = 0;
			for (let i = 0; i < a.length; i += 4) {
				if (a[i] < FLOOR_GREY - 8) {
					shaded++;
				}
				if (Math.abs(a[i] - b[i]) > 8) {
					differing++;
				}
			}
			// a blob worth comparing, and the same one, to an edge pixel or so
			expect(shaded).toBeGreaterThan(500);
			expect(differing).toBeLessThan(shaded * 0.02);
		});

		it("fades a blob as its instance rises above the named floor", async (ctx) => {
			const renderer = getRenderer(ctx);
			const set = scatter(...PANEL, [new Matrix3d(), new Matrix3d()], {
				shadowGroundY: FLOOR_Y,
			});
			// the world y of a local point, read off the set's own matrix
			await frame(renderer, set);
			const g = set._modelMatrix.val;
			const localY = (worldY, x) => {
				return (worldY - g[13] - g[1] * x) / g[5];
			};
			// one just above the floor, one past six blob radii above it
			set.setInstance(
				0,
				new Matrix3d().translate(-50, localY(FLOOR_Y - 5, -50), 0),
			);
			set.setInstance(
				1,
				new Matrix3d().translate(50, localY(FLOOR_Y - 160, 50), 0),
			);
			const at = await frame(renderer, set);
			set.destroy();
			expect(at(-40, 4)).toBeLessThan(FLOOR_GREY - 15);
			expect(at(60, 4)).toBe(FLOOR_GREY);
		});

		it("drops the blob of an instance wholly under the named floor", async (ctx) => {
			const renderer = getRenderer(ctx);
			const set = scatter(...PANEL, [new Matrix3d(), new Matrix3d()], {
				shadowGroundY: FLOOR_Y,
			});
			await frame(renderer, set);
			const g = set._modelMatrix.val;
			const localY = (worldY, x) => {
				return (worldY - g[13] - g[1] * x) / g[5];
			};
			// one sunk halfway into the floor, one all the way through it
			set.setInstance(
				0,
				new Matrix3d().translate(-50, localY(FLOOR_Y, -50), 0),
			);
			set.setInstance(
				1,
				new Matrix3d().translate(50, localY(FLOOR_Y + 100, 50), 0),
			);
			const at = await frame(renderer, set);
			set.destroy();
			expect(at(-40, 4)).toBeLessThan(FLOOR_GREY - 15);
			expect(at(60, 4)).toBe(FLOOR_GREY);
		});

		it("drops it by the turn and scale of each instance", async (ctx) => {
			const renderer = getRenderer(ctx);
			const set = scatter(...PANEL, [new Matrix3d(), new Matrix3d()], {
				shadowGroundY: FLOOR_Y,
			});
			await frame(renderer, set);
			const g = set._modelMatrix.val;
			const localY = (worldY, x) => {
				return (worldY - g[13] - g[1] * x) / g[5];
			};
			// half a panel's height
			const hy = 10;
			// both their origins three quarters of a panel under the floor: twice
			// as tall, one still stands out of it; half as tall, one does not
			const under = localY(FLOOR_Y + hy * 1.5, 0);
			set.setInstance(
				0,
				new Matrix3d().translate(-50, under, 0).scale(1, 2, 1),
			);
			set.setInstance(
				1,
				new Matrix3d().translate(50, under, 0).scale(1, 0.5, 1),
			);
			const at = await frame(renderer, set);
			set.destroy();
			expect(at(-40, 4)).toBeLessThan(FLOOR_GREY - 15);
			expect(at(60, 4)).toBe(FLOOR_GREY);
		});
	});
}
