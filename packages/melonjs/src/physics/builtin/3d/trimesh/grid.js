import { boundsOfVertices } from "../../../../geometries/trianglemesh3d.ts";
import { clamp } from "../../../../math/math.ts";
import { Vector3d } from "../../../../math/vector3d.ts";
import { AABB3d } from "../../../broadphase/aabb3d.ts";

/**
 * @import {TriangleMesh3d} from "../../../../geometries/trianglemesh3d.ts";
 */

/**
 * The grid of a mesh's triangles. A level is one body, so the broadphase
 * says nothing about which part of it a character is near: a uniform grid,
 * built once per mesh, gives the few triangles a body can touch.
 */

/** the most cells along one axis of a mesh's grid */
const GRID_MAX = 64;

// scratch for the bounds a grid is made over, and no offset to add to them
const _gridBounds = new AABB3d();
const _origin = new Vector3d();

/** the grid of each mesh, built the first time a body comes near */
const _grids = new WeakMap();

/**
 * The grid of a mesh: for each cell, the triangles whose bounds reach it.
 * Built once, and again if the mesh is given other vertices or indices:
 * another array, that is. The check is of which array it is, not of what is
 * in it (comparing the numbers would cost what building costs), so numbers
 * written into the same array leave the grid as it was, with its normals
 * and its bounds: see {@link TriangleMesh3d#vertices}, which says so.
 * @param {TriangleMesh3d} mesh - the mesh
 * @returns {object} its grid
 * @ignore
 */
export function gridOf(mesh) {
	const cached = _grids.get(mesh);
	if (
		cached !== undefined &&
		cached.vertices === mesh.vertices &&
		cached.indices === mesh.indices &&
		cached.frontSign === mesh._frontSign
	) {
		return cached;
	}
	const frontSign = mesh._frontSign === -1 ? -1 : 1;
	const v = mesh.vertices;
	const idx = mesh.indices;
	const count = idx.length / 3;

	// each triangle's front normal; a triangle with no area has none and is
	// left out of the grid, in which the others are listed
	const normals = new Float64Array(count * 3);
	const triangles = new Uint32Array(count);
	let used = 0;
	for (let t = 0; t < count; t++) {
		const a = idx[t * 3] * 3;
		const b = idx[t * 3 + 1] * 3;
		const c = idx[t * 3 + 2] * 3;
		const e1x = v[b] - v[a];
		const e1y = v[b + 1] - v[a + 1];
		const e1z = v[b + 2] - v[a + 2];
		const e2x = v[c] - v[a];
		const e2y = v[c + 1] - v[a + 1];
		const e2z = v[c + 2] - v[a + 2];
		const nx = e1y * e2z - e1z * e2y;
		const ny = e1z * e2x - e1x * e2z;
		const nz = e1x * e2y - e1y * e2x;
		const len = Math.hypot(nx, ny, nz);
		// also false for a vertex that is not a number; and one that is
		// infinite has no place in the grid either
		if (!(len > 1e-12) || len === Infinity) {
			continue;
		}
		triangles[used++] = t;
		normals[t * 3] = (nx / len) * frontSign;
		normals[t * 3 + 1] = (ny / len) * frontSign;
		normals[t * 3 + 2] = (nz / len) * frontSign;
	}
	// the box around the mesh's vertices, which the grid divides: the one
	// its own bounds are, less the shape's offset
	const box = boundsOfVertices(v, _origin, _gridBounds);
	const minX = box.min.x;
	const minY = box.min.y;
	const minZ = box.min.z;
	const maxX = box.max.x;
	const maxY = box.max.y;
	const maxZ = box.max.z;

	// a level is a surface more than a volume: about as many cells along its
	// longest side as the square root of its triangles, so that a cell holds
	// a few of them
	const extent = Math.max(maxX - minX, maxY - minY, maxZ - minZ);
	const along = clamp(Math.ceil(Math.sqrt(used / 2)), 1, GRID_MAX);
	const cell = extent > 0 ? extent / along : 1;
	const nx = clamp(Math.ceil((maxX - minX) / cell), 1, GRID_MAX);
	const ny = clamp(Math.ceil((maxY - minY) / cell), 1, GRID_MAX);
	const nz = clamp(Math.ceil((maxZ - minZ) / cell), 1, GRID_MAX);
	const cells = new Map();
	const grid = {
		vertices: v,
		indices: idx,
		frontSign,
		normals,
		cells,
		cell,
		minX,
		minY,
		minZ,
		maxX,
		maxY,
		maxZ,
		nx,
		ny,
		nz,
		triangles: triangles.subarray(0, used),
		// which query last saw each triangle, so one that spans several
		// cells is tested once
		seen: new Uint32Array(count),
		stamp: 0,
	};
	for (let i = 0; i < used; i++) {
		const t = triangles[i];
		const a = idx[t * 3] * 3;
		const b = idx[t * 3 + 1] * 3;
		const c = idx[t * 3 + 2] * 3;
		const x0 = cellOf(Math.min(v[a], v[b], v[c]), minX, cell, nx);
		const x1 = cellOf(Math.max(v[a], v[b], v[c]), minX, cell, nx);
		const y0 = cellOf(Math.min(v[a + 1], v[b + 1], v[c + 1]), minY, cell, ny);
		const y1 = cellOf(Math.max(v[a + 1], v[b + 1], v[c + 1]), minY, cell, ny);
		const z0 = cellOf(Math.min(v[a + 2], v[b + 2], v[c + 2]), minZ, cell, nz);
		const z1 = cellOf(Math.max(v[a + 2], v[b + 2], v[c + 2]), minZ, cell, nz);
		for (let z = z0; z <= z1; z++) {
			for (let y = y0; y <= y1; y++) {
				for (let x = x0; x <= x1; x++) {
					const key = x + nx * (y + ny * z);
					const list = cells.get(key);
					if (list === undefined) {
						cells.set(key, [t]);
					} else {
						list.push(t);
					}
				}
			}
		}
	}
	_grids.set(mesh, grid);
	return grid;
}

/**
 * The cell a coordinate falls in along one axis, kept inside the grid.
 * @ignore
 */
export function cellOf(value, min, cell, count) {
	return clamp(Math.floor((value - min) / cell), 0, count - 1);
}
