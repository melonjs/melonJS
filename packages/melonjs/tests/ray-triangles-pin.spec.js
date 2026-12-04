import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as ray3d from "../src/geometries/ray3d.ts";
import {
	Application,
	boot,
	Camera3d,
	InstancedMesh,
	Matrix3d,
	Mesh,
	Ray3d,
	video,
} from "../src/index.js";

/**
 * A ray against triangles, pinned: thousands of rays, drawn from a seed, give
 * the answers they gave before a mesh's triangles were walked in one loop,
 * to the last bit. The numbers below were recorded from the version that
 * asked `rayTriangle` for each triangle in turn.
 */

function random(seed) {
	let state = seed >>> 0;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 4294967296;
	};
}

// every number given to it, folded bit for bit into one 32-bit value
function folder() {
	const one = new Float64Array(1);
	const bytes = new Uint8Array(one.buffer);
	let hash = 0x811c9dc5;
	return {
		add(value) {
			// (a zero is a zero, whichever sign it carries)
			one[0] = value === 0 ? 0 : value;
			for (let i = 0; i < 8; i++) {
				hash = Math.imul(hash ^ bytes[i], 0x01000193) >>> 0;
			}
		},
		get value() {
			return hash;
		},
	};
}

// a ray and a triangle near one another, at one of three sizes; one triangle
// in ten has no area, and one ray in ten runs along the triangle's plane
function pair(next) {
	const size = [1e-4, 1, 1e4][Math.floor(next() * 3)];
	const at = () => {
		return (next() * 2 - 1) * size;
	};
	const t = [at(), at(), at(), at(), at(), at(), at(), at(), at()];
	const kind = next();
	if (kind < 0.1) {
		// the third corner on the line through the first two
		const k = next() * 2;
		t[6] = t[0] + (t[3] - t[0]) * k;
		t[7] = t[1] + (t[4] - t[1]) * k;
		t[8] = t[2] + (t[5] - t[2]) * k;
	}
	const origin = [at() * 2, at() * 2, at() * 2];
	// aimed at a point of the triangle's plane, mostly inside it
	const u = next() * 1.4 - 0.2;
	const v = next() * 1.4 - 0.2;
	const target = [
		t[0] + (t[3] - t[0]) * u + (t[6] - t[0]) * v,
		t[1] + (t[4] - t[1]) * u + (t[7] - t[1]) * v,
		t[2] + (t[5] - t[2]) * u + (t[8] - t[2]) * v,
	];
	let d = [target[0] - origin[0], target[1] - origin[1], target[2] - origin[2]];
	if (kind > 0.9) {
		// along one edge: in the plane
		d = [t[3] - t[0], t[4] - t[1], t[5] - t[2]];
	}
	return { t, origin, d };
}

// a bumpy sheet of `cells` x `cells` squares, two triangles each
function sheet(cells, size, next) {
	const side = cells + 1;
	const vertices = new Float32Array(side * side * 3);
	for (let row = 0; row < side; row++) {
		for (let col = 0; col < side; col++) {
			const at = (row * side + col) * 3;
			vertices[at] = (col / cells - 0.5) * size;
			vertices[at + 1] = (next() - 0.5) * size * 0.2;
			vertices[at + 2] = (row / cells - 0.5) * size;
		}
	}
	const indices = new Uint16Array(cells * cells * 6);
	let n = 0;
	for (let row = 0; row < cells; row++) {
		for (let col = 0; col < cells; col++) {
			const a = row * side + col;
			indices[n++] = a;
			indices[n++] = a + 1;
			indices[n++] = a + side;
			indices[n++] = a + 1;
			indices[n++] = a + side + 1;
			indices[n++] = a + side;
		}
	}
	return {
		vertices,
		uvs: new Float32Array(side * side * 2),
		indices,
		width: size,
		height: size,
		scale: 1,
		normalize: false,
		castGroundShadow: false,
	};
}

function triangles(seed, count) {
	const next = random(seed);
	const fold = folder();
	let hits = 0;
	for (let i = 0; i < count; i++) {
		const { t, origin, d } = pair(next);
		const at = ray3d.rayTriangle(...origin, ...d, ...t);
		if (at !== null) {
			hits++;
		}
		fold.add(at === null ? -1 : at);
	}
	return { hits, pin: fold.value };
}

function meshes(seed, rays) {
	const next = random(seed);
	const fold = folder();
	let hits = 0;
	const ray = new Ray3d(0, 0, 0, 0, 1, 0);
	for (let m = 0; m < 6; m++) {
		const mesh = new Mesh(
			next() * 400 - 200,
			next() * 400 - 200,
			sheet(4 + m * 3, 200 + next() * 200, next),
		);
		mesh.depth = next() * 400 - 200;
		if (m % 2 === 1) {
			mesh.rotate(next() * 2, { x: next(), y: 1, z: next() });
			mesh.scale(0.5 + next(), 0.5 + next());
		}
		for (let r = 0; r < rays; r++) {
			// from above or below the sheet, aimed at or near it
			const up = next() < 0.5 ? -1 : 1;
			ray.set(
				mesh.pos.x + (next() - 0.5) * 500,
				mesh.pos.y + up * (150 + next() * 300),
				mesh.depth + (next() - 0.5) * 500,
				(next() - 0.5) * 0.8,
				-up,
				(next() - 0.5) * 0.8,
			);
			const hit = mesh.intersectRay(ray);
			if (hit === null) {
				fold.add(-1);
				continue;
			}
			hits++;
			fold.add(hit.distance);
			fold.add(hit.triangle);
			fold.add(hit.point.x);
			fold.add(hit.point.y);
			fold.add(hit.point.z);
			fold.add(hit.normal.x);
			fold.add(hit.normal.y);
			fold.add(hit.normal.z);
		}
	}
	return { hits, pin: fold.value };
}

describe("a ray against triangles, pinned", () => {
	let app;

	beforeAll(async () => {
		await boot();
		app = new Application(200, 200, {
			parent: "screen",
			scale: "auto",
			renderer: video.WEBGL,
			cameraClass: Camera3d,
		});
		await app.init();
	});

	afterAll(() => {
		app?.destroy();
	});

	it("a ray against one triangle answers as it did", () => {
		expect(triangles(11, 30000)).toEqual(PINS.triangles);
	});

	it("a ray against a mesh answers as it did", () => {
		expect(meshes(22, 400)).toEqual(PINS.meshes);
	});

	it("the walk over a mesh names the triangle `rayTriangle` finds nearest", () => {
		const next = random(33);
		for (let round = 0; round < 300; round++) {
			// a heap of triangles round the origin, some of them without area
			const count = 1 + Math.floor(next() * 40);
			const vertices = new Float32Array(count * 9);
			const indices = new Uint16Array(count * 3);
			for (let i = 0; i < count; i++) {
				vertices.set(pair(next).t, i * 9);
				indices.set([i * 3, i * 3 + 1, i * 3 + 2], i * 3);
			}
			const origin = [next() * 4 - 2, next() * 4 - 2, next() * 4 - 2];
			const d = [next() * 2 - 1, next() * 2 - 1, next() * 2 - 1];
			const limit = next() < 0.3 ? next() * 2 : Number.POSITIVE_INFINITY;

			let best = limit;
			let nearest = -1;
			for (let i = 0; i < count; i++) {
				const t = ray3d.rayTriangle(
					...origin,
					...d,
					...vertices.subarray(i * 9, i * 9 + 9),
				);
				if (t !== null && t < best) {
					best = t;
					nearest = i;
				}
			}
			const found = ray3d.rayTriangles(
				...origin,
				...d,
				vertices,
				indices,
				limit,
			);
			expect(found).toBe(nearest);
			expect(ray3d.rayTrianglesHit[0]).toBe(best);
		}
	});

	it("the walk leaves out a triangle met at the limit, and keeps one just inside it", () => {
		// one triangle across the ray, five units along it
		const vertices = new Float32Array([-1, -1, 5, 3, -1, 5, -1, 3, 5]);
		const indices = new Uint16Array([0, 1, 2]);
		const walk = (limit) => {
			return ray3d.rayTriangles(0, 0, 0, 0, 0, 1, vertices, indices, limit);
		};
		expect(walk(5)).toBe(-1);
		expect(ray3d.rayTrianglesHit[0]).toBe(5);
		expect(walk(5.0001)).toBe(0);
		expect(ray3d.rayTrianglesHit[0]).toBe(5);
	});

	it("of two instances whose boxes the ray enters, the one it meets first is named", () => {
		// a ramp across a cube of side 100: the further along x, the deeper
		const ramp = {
			vertices: new Float32Array([
				-50, -50, -50, -50, 50, -50, 50, 50, 50, 50, -50, 50,
			]),
			uvs: new Float32Array(8),
			indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
			width: 100,
			height: 100,
			scale: 1,
			normalize: false,
			castGroundShadow: false,
		};
		const set = new InstancedMesh(0, 0, { ...ramp, instanceCount: 2 });
		const at = new Matrix3d();
		// met in its middle, 500 along the ray
		set.setInstance(0, at.identity().translate(0, 0, 500));
		// its box is entered sooner (at 430), its ramp met later (at 520)
		set.setInstance(1, at.identity().translate(-40, 0, 480));
		const hit = set.intersectRay(new Ray3d(0, 0, 0, 0, 0, 1));
		expect(hit).not.toBeNull();
		expect(hit.instance).toBe(0);
		expect(hit.distance).toBeCloseTo(500, 3);

		// and the other way round, the later instance being the nearer one
		set.setInstance(0, at.identity().translate(-40, 0, 480));
		set.setInstance(1, at.identity().translate(0, 0, 500));
		expect(set.intersectRay(new Ray3d(0, 0, 0, 0, 0, 1)).instance).toBe(1);
	});

	it("the walk can be told which side of a triangle a ray may come to", () => {
		// one triangle across the ray, five units along it; its normal
		// `(b - a) x (c - a)` points back toward the ray's start
		const vertices = new Float32Array([-1, -1, 5, -1, 3, 5, 3, -1, 5]);
		const indices = new Uint16Array([0, 1, 2]);
		const walk = (dz, side) => {
			return ray3d.rayTriangles(
				0,
				0,
				dz > 0 ? 0 : 10,
				0,
				0,
				dz,
				vertices,
				indices,
				99,
				side,
			);
		};
		// toward the side the normal points to
		expect(walk(1, 0)).toBe(0);
		expect(walk(1, 1)).toBe(0);
		expect(walk(1, -1)).toBe(-1);
		// from the other side
		expect(walk(-1, 0)).toBe(0);
		expect(walk(-1, 1)).toBe(-1);
		expect(walk(-1, -1)).toBe(0);
		// and left out, either side
		expect(ray3d.rayTriangles(0, 0, 10, 0, 0, -1, vertices, indices, 99)).toBe(
			0,
		);
	});

	it("the walk over no triangle at all is a miss", () => {
		const none = ray3d.rayTriangles(
			0,
			0,
			0,
			0,
			1,
			0,
			new Float32Array(0),
			new Uint16Array(0),
			50,
		);
		expect(none).toBe(-1);
		expect(ray3d.rayTrianglesHit[0]).toBe(50);
	});
});

const PINS = {
	triangles: { hits: 6108, pin: 1675422204 },
	meshes: { hits: 690, pin: 2963562289 },
};
