import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	Box3d,
	Camera3d,
	Capsule3d,
	ConvexHull3d,
	Mesh,
	Sphere,
	Stage,
	state,
	Vector3d,
	video,
} from "../src/index.js";

/** Each triangle's own normal, and those its corners are shaded with. */
const facing = ({ originalVertices, originalNormals, indices }) => {
	const at = (array, i) => {
		return new Vector3d(array[i * 3], array[i * 3 + 1], array[i * 3 + 2]);
	};
	const worst = { dot: 1, triangles: 0 };
	for (let i = 0; i < indices.length; i += 3) {
		const [a, b, c] = [0, 1, 2].map((k) => {
			return at(originalVertices, indices[i + k]);
		});
		const normal = b.sub(a).cross(c.sub(a));
		// at a pole, two corners are the same point
		if (normal.length() > 1e-6) {
			normal.normalize();
			worst.triangles++;
			for (let k = 0; k < 3; k++) {
				const shade = at(originalNormals, indices[i + k]);
				expect(shade.length()).toBeCloseTo(1, 5);
				worst.dot = Math.min(worst.dot, normal.dot(shade));
			}
		}
	}
	return worst;
};

describe("Mesh from a shape", () => {
	let app;

	beforeAll(async () => {
		app = new Application(64, 64, {
			parent: "screen",
			renderer: video.WEBGL,
			cameraClass: Camera3d,
		});
		await app.init();
		state.set(state.PLAY, new Stage());
		state.change(state.PLAY, true);
	});

	afterAll(() => {
		app.destroy();
	});

	it("a box has six faces, all turned outward", () => {
		const mesh = new Mesh(0, 0, { shape: new Box3d(0, 0, 0, 40, 20, 60) });
		expect(mesh.indices).toHaveLength(36);
		const { dot, triangles } = facing(mesh);
		expect(triangles).toBe(12);
		expect(dot).toBeCloseTo(1, 6);
		expect(mesh.width).toBe(40);
		expect(mesh.height).toBe(20);
	});

	it("a sphere and a capsule are round, and turned outward", () => {
		for (const shape of [
			new Sphere(0, 0, 0, 30),
			new Capsule3d(0, 0, 0, 30, 140),
		]) {
			const mesh = new Mesh(0, 0, { shape });
			const { dot, triangles } = facing(mesh);
			expect(triangles).toBeGreaterThan(900);
			expect(dot).toBeGreaterThan(0.97);
			expect(mesh.width).toBeCloseTo(60, 4);
			expect(mesh.height).toBeCloseTo(shape.height ?? 60, 4);
		}
	});

	it("covers what the shape covers, off center too", () => {
		for (const shape of [
			new Box3d(5, -30, 12, 40, 20, 60),
			new Sphere(5, -30, 12, 30),
			new Capsule3d(5, -30, 12, 10, 70),
		]) {
			const mesh = new Mesh(100, 200, { shape });
			mesh.pos.z = 300;
			const { min, max } = mesh.getBounds3d();
			const half = shape.halfExtents ?? {
				x: shape.radius,
				y: (shape.height ?? 2 * shape.radius) / 2,
				z: shape.radius,
			};
			// where the body of the mesh would have it
			const center = { x: 105, y: 170, z: 312 };
			for (const axis of ["x", "y", "z"]) {
				expect(min[axis]).toBeCloseTo(center[axis] - half[axis], 3);
				expect(max[axis]).toBeCloseTo(center[axis] + half[axis], 3);
			}
		}
	});

	it("shows the whole texture on each face of a box", () => {
		const { uvs } = new Mesh(0, 0, { shape: new Box3d(0, 0, 0, 1, 1, 1) });
		for (let face = 0; face < 6; face++) {
			expect(Array.from(uvs.slice(face * 8, face * 8 + 8))).toEqual([
				0, 0, 1, 0, 0, 1, 1, 1,
			]);
		}
	});

	it("takes the other settings, and leaves the caller's alone", () => {
		const settings = Object.freeze({
			shape: new Box3d(0, 0, 0, 10, 10, 10),
			lit: true,
			scale: 3,
		});
		const mesh = new Mesh(0, 0, settings);
		expect(mesh.lit).toBe(true);
		expect(mesh.meshScale).toBe(3);
		expect(mesh.width).toBe(30);
	});

	it("refuses a shape and a model together", () => {
		expect(() => {
			return new Mesh(0, 0, {
				shape: new Box3d(0, 0, 0, 1, 1, 1),
				model: "crate",
			});
		}).toThrow(/not both/);
	});

	it("refuses what it cannot draw", () => {
		expect(() => {
			return new Mesh(0, 0, {
				shape: new ConvexHull3d([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]),
			});
		}).toThrow("Box3d");
	});

	describe("drawn", () => {
		/** The middle pixel, seen from `eye` looking at the origin. */
		const middle = (shape, eye) => {
			const mesh = new Mesh(0, 0, { shape });
			mesh.tint.setColor(255, 0, 0);
			app.world.addChild(mesh, 0);
			const camera = app.viewport;
			camera.setPosition(...eye);
			camera.lookAt(0, 0, 0, new Vector3d(0, 0, 1));
			app.update(performance.now());
			app.draw();
			const { gl } = app.renderer;
			const pixel = new Uint8Array(4);
			gl.readPixels(32, 32, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
			app.world.removeChildNow(mesh);
			return pixel[0];
		};

		it("a box with no height is a floor, from above and from below", () => {
			const floor = new Box3d(0, 0, 0, 400, 0, 400);
			expect(middle(floor, [0, -300, 0])).toBe(255);
			expect(middle(floor, [0, 300, 0])).toBe(255);
		});

		it("a ball is seen from every side", () => {
			const ball = new Sphere(0, 0, 0, 80);
			for (const eye of [
				[0, -300, 0],
				[0, 300, 0],
				[300, 0, 0],
				[0, 10, -300],
			]) {
				expect(middle(ball, eye)).toBe(255);
			}
		});
	});
});
