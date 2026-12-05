import { describe, expect, it } from "vitest";
import {
	rayTriangleList,
	rayTriangles,
	rayTrianglesHit,
} from "../src/geometries/ray3d.ts";
import {
	gridOf,
	rayThroughGrid,
	rayThroughMesh,
	trianglesInBox,
} from "../src/geometries/trimesh-grid.ts";
import { TriangleMesh3d } from "../src/index.js";

/**
 * The grid of a mesh's triangles answers two questions: which triangles a
 * box can touch (a body, in the narrowphase) and which triangle a ray meets
 * first (`raycast3d`). Both are checked here against the plain way of
 * finding out, every triangle in turn.
 */

// a seeded generator, so that a failure can be run again
let seed = 1;
const reseed = (value) => {
	seed = value;
};
const rnd = () => {
	seed = (seed * 1664525 + 1013904223) >>> 0;
	return seed / 4294967296;
};
const range = (a, b) => {
	return a + (b - a) * rnd();
};

/**
 * A terrain of `n` × `n` squares of 40, cut in two: flat with `bump` 0 (its
 * vertices are then on a regular lattice), with `walls` upright quads and
 * `loose` triangles anywhere added; `backwards` lists its triangles from the
 * last to the first.
 */
const terrain = (n, bump, walls = 0, loose = 0, backwards = false) => {
	const v = [];
	const idx = [];
	const half = n * 20;
	for (let j = 0; j <= n; j++) {
		for (let i = 0; i <= n; i++) {
			v.push(i * 40 - half, bump === 0 ? 0 : range(-bump, bump), j * 40 - half);
		}
	}
	for (let j = 0; j < n; j++) {
		for (let i = 0; i < n; i++) {
			const a = j * (n + 1) + i;
			idx.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1);
		}
	}
	for (let w = 0; w < walls; w++) {
		const base = v.length / 3;
		const x = range(-half, half);
		const z = range(-half, half);
		const lean = range(-60, 60);
		const top = -range(40, 200);
		v.push(x, 10, z, x + lean, top, z, x + lean, top, z + 120, x, 10, z + 120);
		idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
	}
	for (let t = 0; t < loose; t++) {
		const base = v.length / 3;
		for (let k = 0; k < 3; k++) {
			v.push(range(-half, half), range(-150, 30), range(-half, half));
		}
		idx.push(base, base + 1, base + 2);
	}
	if (backwards) {
		// the same triangles, listed from the last to the first
		const turned = [];
		for (let t = idx.length - 3; t >= 0; t -= 3) {
			turned.push(idx[t], idx[t + 1], idx[t + 2]);
		}
		return new TriangleMesh3d(v, turned);
	}
	return new TriangleMesh3d(v, idx);
};

/** the answer of every triangle in turn, as `[triangle, parameter]` */
const plain = (mesh, o, d, maxT, side) => {
	const tri = rayTriangles(
		o[0],
		o[1],
		o[2],
		d[0],
		d[1],
		d[2],
		mesh.vertices,
		mesh.indices,
		maxT,
		side,
	);
	return [tri, rayTrianglesHit[0]];
};

/** the answer of the walk through the grid */
const walked = (mesh, o, d, maxT, side) => {
	const tri = rayThroughGrid(
		gridOf(mesh),
		o[0],
		o[1],
		o[2],
		d[0],
		d[1],
		d[2],
		maxT,
		side,
	);
	return [tri, rayTrianglesHit[0]];
};

/** how many triangles the last query of a grid looked at */
const lookedAt = (grid) => {
	let count = 0;
	for (let t = 0; t < grid.seen.length; t++) {
		if (grid.seen[t] === grid.stamp) {
			count++;
		}
	}
	return count;
};

describe("a ray through the grid of a mesh", () => {
	it("meets the triangle that every triangle in turn gives, at the same place", () => {
		reseed(2024);
		let rays = 0;
		let hits = 0;
		for (let m = 0; m < 30; m++) {
			const n = 3 + Math.floor(rnd() * 28);
			const mesh = terrain(n, m % 3 === 0 ? 0 : range(1, 40), 6, 10);
			const half = n * 20;
			for (let r = 0; r < 700; r++) {
				const kind = rnd();
				let o;
				let d;
				if (kind < 0.5) {
					// anywhere to anywhere, some from well outside
					const far = rnd() < 0.3 ? 3 : 1.1;
					o = [
						range(-half, half) * far,
						range(-260, 120),
						range(-half, half) * far,
					];
					d = [
						range(-half, half) - o[0],
						range(-200, 120) - o[1],
						range(-half, half) - o[2],
					];
				} else if (kind < 0.8) {
					// straight down, or nearly
					o = [range(-half, half), -range(20, 300), range(-half, half)];
					d = [
						rnd() < 0.5 ? 0 : range(-5, 5),
						range(50, 600),
						rnd() < 0.5 ? 0 : range(-5, 5),
					];
				} else {
					// level, skimming the terrain
					o = [
						range(-half, half) * 1.5,
						range(-30, 30),
						range(-half, half) * 1.5,
					];
					d = [range(-1, 1) * half * 3, range(-4, 4), range(-1, 1) * half * 3];
				}
				const maxT = rnd() < 0.2 ? range(0.1, 0.9) : 1 + 1e-12;
				const side = rnd() < 0.5 ? 0 : rnd() < 0.5 ? 1 : -1;
				const a = plain(mesh, o, d, maxT, side);
				const b = walked(mesh, o, d, maxT, side);
				if (a[0] !== b[0] || !Object.is(a[1], b[1])) {
					throw new Error(
						`mesh ${m} (n ${n}) ray ${r}: every triangle gives ${a}, the grid ${b}; from ${o} along ${d}, to ${maxT}, side ${side}`,
					);
				}
				rays++;
				hits += a[0] >= 0 ? 1 : 0;
			}
		}
		expect(rays).toBe(21000);
		// the rays are not all misses, nor all hits
		expect(hits).toBeGreaterThan(5000);
		expect(hits).toBeLessThan(17000);
	});

	it("does on the lines of the grid: along its edges, through its corners, onto its vertices", () => {
		// a flat lattice: every vertex of the terrain is on a line of the grid
		// or between two, and so are these rays
		let rays = 0;
		for (const n of [8, 16, 31, 40]) {
			reseed(n);
			const mesh = terrain(n, 0, 4, 0);
			const half = n * 20;
			const grid = gridOf(mesh);
			const lines = [];
			for (let i = 0; i <= grid.nx; i++) {
				lines.push(grid.minX + i * grid.cell);
			}
			const spots = [...lines, -half, half, 0, 20, 40];
			for (const x of spots) {
				for (const z of spots) {
					const shots = [
						// straight down onto the spot, and up from under it
						[
							[x, -100, z],
							[0, 200, 0],
						],
						[
							[x, 100, z],
							[0, -200, 0],
						],
						// ending on the surface, and starting on it
						[
							[x, -100, z],
							[0, 100, 0],
						],
						[
							[x, 0, z],
							[0, 50, 0],
						],
						// along the surface, along a line of the grid
						[
							[x, 0, -half - 40],
							[0, 0, 2 * half + 80],
						],
						[
							[-half - 40, 0, z],
							[2 * half + 80, 0, 0],
						],
						// down a diagonal, through the corners of the cells
						[
							[x - 100, -100, z - 100],
							[200, 200, 200],
						],
						[
							[x + 100, -100, z - 100],
							[-200, 200, 200],
						],
						[
							[x - 100, 100, z + 100],
							[200, -200, -200],
						],
					];
					for (const [o, d] of shots) {
						for (const side of [0, 1, -1]) {
							const a = plain(mesh, o, d, 1 + 1e-12, side);
							const b = walked(mesh, o, d, 1 + 1e-12, side);
							if (a[0] !== b[0] || !Object.is(a[1], b[1])) {
								throw new Error(
									`n ${n}: every triangle gives ${a}, the grid ${b}; from ${o} along ${d}, side ${side}`,
								);
							}
							rays++;
						}
					}
				}
			}
		}
		expect(rays).toBeGreaterThan(20000);
	});

	it("does when the hit is on the side of a cell, and the answer listed in the next one", () => {
		// A flat floor of squares, with one square left out and a wall of two
		// triangles in its place: as many triangles as a plain floor, so the
		// cells are the squares, and the wall gives the box around the mesh
		// its height, so a ray walks some cells before it reaches the floor.
		// An edge between two squares is then the side of a cell: a ray
		// that comes down on it meets two triangles at one place, and the
		// one in the cell further along is the answer when it is the first
		// of the two in the mesh.
		reseed(4242);
		let rays = 0;
		let shared = 0;
		for (const n of [6, 10, 17, 32]) {
			for (const backwards of [false, true]) {
				const v = [];
				let idx = [];
				const half = n * 20;
				for (let j = 0; j <= n; j++) {
					for (let i = 0; i <= n; i++) {
						v.push(i * 40 - half, 0, j * 40 - half);
					}
				}
				for (let j = 0; j < n; j++) {
					for (let i = 0; i < n; i++) {
						if (i === 0 && j === 0) {
							continue;
						}
						const a = j * (n + 1) + i;
						idx.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1);
					}
				}
				const base = v.length / 3;
				v.push(-half, 0, -half, -half, -200, -half);
				v.push(-half, -200, 40 - half, -half, 0, 40 - half);
				idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
				if (backwards) {
					const turned = [];
					for (let t = idx.length - 3; t >= 0; t -= 3) {
						turned.push(idx[t], idx[t + 1], idx[t + 2]);
					}
					idx = turned;
				}
				const mesh = new TriangleMesh3d(v, idx);
				const grid = gridOf(mesh);
				// the cells are the squares, and there are several above the floor
				expect(grid.cell).toBe(40);
				expect(grid.ny).toBe(5);
				for (let r = 0; r < 3000; r++) {
					// a point of the floor on a line between two rows of squares,
					// along x, along z, or where two lines cross
					const onX = rnd() < 0.7;
					const onZ = !onX || rnd() < 0.3;
					const px = onX
						? -half + (1 + Math.floor(rnd() * (n - 1))) * 40
						: range(-half, half);
					const pz = onZ
						? -half + (1 + Math.floor(rnd() * (n - 1))) * 40
						: range(-half, half);
					// from above, from any side; through the point and on by as
					// much again, so the hit is half way
					const o = [
						px + range(-300, 300),
						-range(10, 190),
						pz + range(-300, 300),
					];
					const d = [(px - o[0]) * 2, -o[1] * 2, (pz - o[2]) * 2];
					const a = plain(mesh, o, d, 1 + 1e-12, 0);
					const b = walked(mesh, o, d, 1 + 1e-12, 0);
					if (a[0] !== b[0] || !Object.is(a[1], b[1])) {
						throw new Error(
							`n ${n}${backwards ? " backwards" : ""} ray ${r}: every triangle gives ${a}, the grid ${b}; from ${o} along ${d}`,
						);
					}
					rays++;
					// how many of the rays did come down on an edge two triangles share
					let met = 0;
					for (let t = 0; t < idx.length / 3 && met < 2; t++) {
						if (
							rayTriangleList(
								o[0],
								o[1],
								o[2],
								d[0],
								d[1],
								d[2],
								v,
								idx,
								[t],
								1,
								2,
							) >= 0
						) {
							met++;
						}
					}
					shared += met === 2 ? 1 : 0;
				}
			}
		}
		expect(rays).toBe(24000);
		expect(shared).toBeGreaterThan(8000);
	});

	it("looks at the triangles along the ray, not at the whole mesh", () => {
		reseed(7);
		// 100 × 100 squares: 20,000 triangles
		const mesh = terrain(100, 12);
		const grid = gridOf(mesh);
		expect(grid.triangles.length).toBe(20000);
		// straight down, in the middle
		const down = walked(mesh, [13, -200, -27], [0, 400, 0], 1 + 1e-12, 0);
		expect(down[0]).toBeGreaterThanOrEqual(0);
		expect(lookedAt(grid)).toBeGreaterThan(0);
		expect(lookedAt(grid)).toBeLessThan(60);
		// from far outside, coming down in the middle: the walk starts where
		// the ray comes into the box around the mesh, not at the mesh's edge
		const fromFar = walked(
			mesh,
			[-9000, -4000, 13],
			[9010, 4000.5, 0],
			1 + 1e-12,
			0,
		);
		expect(fromFar[0]).toBeGreaterThanOrEqual(0);
		expect(lookedAt(grid)).toBeLessThan(60);
		// across the whole terrain, a little above it: every cell on the way
		const across = walked(
			mesh,
			[-2100, -40, -1900],
			[4200, 0, 3800],
			1 + 1e-12,
			0,
		);
		expect(across[0]).toBe(-1);
		expect(lookedAt(grid)).toBeLessThan(2000);
	});

	it("misses a mesh it does not come to, and a segment that stops short", () => {
		reseed(11);
		const mesh = terrain(20, 0);
		// beside it, above it, and pointing away
		expect(walked(mesh, [900, -100, 0], [0, 200, 0], 2, 0)[0]).toBe(-1);
		expect(walked(mesh, [0, -100, 0], [50, 0, 50], 2, 0)[0]).toBe(-1);
		expect(walked(mesh, [0, -100, 0], [0, -200, 0], 2, 0)[0]).toBe(-1);
		// short of the floor, then just reaching it
		expect(walked(mesh, [10, -100, 10], [0, 200, 0], 0.49, 0)[0]).toBe(-1);
		const reached = walked(mesh, [10, -100, 10], [0, 200, 0], 0.51, 0);
		expect(reached[0]).toBeGreaterThanOrEqual(0);
		expect(reached[1]).toBeCloseTo(0.5, 12);
		// the parameter of a miss is the limit it was given
		expect(walked(mesh, [900, -100, 0], [0, 200, 0], 0.75, 0)[1]).toBe(0.75);
	});

	it("answers a ray with no direction, or one that is not a number, with a miss", () => {
		reseed(13);
		const mesh = terrain(20, 5);
		expect(walked(mesh, [0, -10, 0], [0, 0, 0], 2, 0)[0]).toBe(-1);
		expect(walked(mesh, [0, -10, 0], [Number.NaN, 1, 0], 2, 0)[0]).toBe(-1);
		expect(walked(mesh, [Number.NaN, -10, 0], [0, 100, 0], 2, 0)[0]).toBe(-1);
		expect(
			walked(mesh, [0, -10, 0], [0, Number.POSITIVE_INFINITY, 0], 2, 0)[0],
		).toBe(-1);
	});
});

describe("a ray at a mesh, small or large", () => {
	it("is answered as every triangle in turn answers, whichever way it is found", () => {
		reseed(77);
		// from 2 triangles, tried one by one, to 800, walked through the grid
		for (const n of [1, 2, 3, 4, 5, 20]) {
			const mesh = terrain(n, 6);
			const half = n * 20;
			for (let r = 0; r < 300; r++) {
				const o = [
					range(-half, half) * 1.5,
					-range(20, 100),
					range(-half, half) * 1.5,
				];
				const d = [
					range(-half, half) - o[0],
					range(60, 200),
					range(-half, half) - o[2],
				];
				const side = rnd() < 0.5 ? 0 : 1;
				const a = plain(mesh, o, d, 1 + 1e-12, side);
				const tri = rayThroughMesh(
					mesh,
					o[0],
					o[1],
					o[2],
					d[0],
					d[1],
					d[2],
					1 + 1e-12,
					side,
				);
				expect([tri, rayTrianglesHit[0]]).toEqual(a);
			}
		}
	});

	it("a mesh of a few triangles is given no grid for it", () => {
		const few = terrain(2, 0);
		const many = terrain(20, 0);
		// (a grid that is made is kept: asking again gives the same one)
		rayThroughMesh(few, 0, -50, 0, 0, 100, 0, 2, 0);
		rayThroughMesh(many, 0, -50, 0, 0, 100, 0, 2, 0);
		const manyGrid = gridOf(many);
		expect(manyGrid.stamp).toBeGreaterThan(0);
		// the small one's is made here, for the first time: no query yet
		expect(gridOf(few).stamp).toBe(0);
	});
});

describe("the triangles of a mesh a box can touch", () => {
	it("are all of those whose own box reaches it, each once", () => {
		reseed(99);
		let boxes = 0;
		for (let m = 0; m < 12; m++) {
			const n = 3 + Math.floor(rnd() * 28);
			const mesh = terrain(n, m % 3 === 0 ? 0 : range(1, 40), 6, 10);
			const grid = gridOf(mesh);
			const v = mesh.vertices;
			const idx = mesh.indices;
			const half = n * 20;
			for (let q = 0; q < 300; q++) {
				const size = rnd() < 0.1 ? half * 3 : range(1, 90);
				const x = range(-half, half) * 1.2;
				const y = range(-200, 60);
				const z = range(-half, half) * 1.2;
				const box = [x, y, z, x + size, y + range(1, 120), z + size];
				const count = trianglesInBox(grid, ...box);
				const found = new Set(grid.found.subarray(0, count));
				expect(found.size).toBe(count);
				for (let i = 0; i < grid.triangles.length; i++) {
					const t = grid.triangles[i];
					let reaches = true;
					for (let axis = 0; axis < 3; axis++) {
						const a = v[idx[t * 3] * 3 + axis];
						const b = v[idx[t * 3 + 1] * 3 + axis];
						const c = v[idx[t * 3 + 2] * 3 + axis];
						if (
							Math.max(a, b, c) < box[axis] ||
							Math.min(a, b, c) > box[axis + 3]
						) {
							reaches = false;
						}
					}
					if (reaches && !found.has(t)) {
						throw new Error(`mesh ${m} box ${box}: triangle ${t} is left out`);
					}
				}
				boxes++;
			}
		}
		expect(boxes).toBe(3600);
	});

	it("are few for a small box in a large mesh", () => {
		reseed(5);
		const mesh = terrain(100, 12);
		const grid = gridOf(mesh);
		expect(trianglesInBox(grid, 0, -40, 0, 20, 40, 20)).toBeLessThan(60);
	});
});
