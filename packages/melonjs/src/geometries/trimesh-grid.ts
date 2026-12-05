import { clamp } from "../math/math.ts";
import { Vector3d } from "../math/vector3d.ts";
import { AABB3d } from "../physics/broadphase/aabb3d.ts";
import { rayTriangleList, rayTriangles, rayTrianglesHit } from "./ray3d.ts";
import { boundsOfVertices, type TriangleMesh3d } from "./trianglemesh3d.ts";

/**
 * The grid of a mesh's triangles: which of them are where.
 *
 * A level is one shape, so nothing outside it says which part of it a body
 * or a ray is near. A uniform grid over the box around the triangles, built
 * once per mesh, answers the two questions asked of it:
 *
 * - {@link trianglesInBox}: the triangles a box can touch, for a body
 *   against the mesh (the built-in physics' narrowphase);
 * - {@link rayThroughGrid}: the first triangle a ray meets, looking only at
 *   the cells it goes through (`raycast3d`).
 */

/**
 * The grid of one mesh.
 * @ignore
 */
export interface MeshGrid {
	/** the arrays it was made from: another array is another grid */
	vertices: ArrayLike<number>;
	indices: ArrayLike<number>;
	/** which way the triangles' fronts face, relative to their winding */
	frontSign: number;
	/** each triangle's front normal, three numbers each */
	normals: Float64Array;
	/** for each cell that holds any, its triangles: `x + nx * (y + ny * z)` */
	cells: Map<number, number[]>;
	/** the side of a cell */
	cell: number;
	/** the box around the triangles, which the grid divides */
	minX: number;
	minY: number;
	minZ: number;
	maxX: number;
	maxY: number;
	maxZ: number;
	/** how many cells along each axis */
	nx: number;
	ny: number;
	nz: number;
	/** the triangles that have an area: the others are in no cell */
	triangles: Uint32Array;
	/** which query last saw each triangle, so that one in several cells is taken once */
	seen: Uint32Array;
	stamp: number;
	/** what {@link trianglesInBox} found, and a ray's walk in each cell */
	found: Uint32Array;
}

/** the most cells along one axis of a mesh's grid */
const GRID_MAX = 64;

/**
 * A mesh of this many triangles or fewer is not worth a grid for a ray,
 * which is tried against each of them: measured, the walk wins from about
 * here on.
 */
const RAY_WALK_MIN = 24;

/** how close to a cell's end a hit may be for the next cell to be looked at too */
const SLACK = 1e-9;

// scratch for the bounds a grid is made over, and no offset to add to them
const _gridBounds = new AABB3d();
const _origin = new Vector3d();

/** the grid of each mesh, built the first time a body or a ray comes near */
const _grids = new WeakMap<TriangleMesh3d, MeshGrid>();

/**
 * The grid of a mesh: for each cell, the triangles whose bounds reach it.
 * Built once, and again if the mesh is given other vertices or indices:
 * another array, that is. The check is of which array it is, not of what is
 * in it (comparing the numbers would cost what building costs), so numbers
 * written into the same array leave the grid as it was, with its normals
 * and its bounds: see {@link TriangleMesh3d#vertices}, which says so.
 * @param mesh - the mesh
 * @returns its grid
 * @ignore
 */
export function gridOf(mesh: TriangleMesh3d): MeshGrid {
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
	const cells = new Map<number, number[]>();
	const grid: MeshGrid = {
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
		seen: new Uint32Array(count),
		stamp: 0,
		found: new Uint32Array(used),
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
function cellOf(value: number, min: number, cell: number, count: number) {
	return clamp(Math.floor((value - min) / cell), 0, count - 1);
}

/**
 * A mark for one query: a triangle that carries it has been taken already.
 * Back to 1 before it wraps, forgetting every mark.
 * @ignore
 */
function nextStamp(grid: MeshGrid) {
	if (grid.stamp === 0xffffffff) {
		grid.seen.fill(0);
		grid.stamp = 0;
	}
	return ++grid.stamp;
}

/**
 * The triangles a box can touch: those in the cells it reaches, each once,
 * left in {@link MeshGrid#found} in the order of the cells.
 *
 * A box that reaches over as many cells as the mesh has triangles (one much
 * larger than the mesh, or drawn out a long way) gets every triangle
 * instead: the cells are mostly empty, and there can be 64³ of them to walk.
 * @param grid - the mesh's grid
 * @param minX - the box, in the mesh's own space: its least x
 * @param minY - its least y
 * @param minZ - its least z
 * @param maxX - its greatest x
 * @param maxY - its greatest y
 * @param maxZ - its greatest z
 * @returns how many there are
 * @ignore
 */
export function trianglesInBox(
	grid: MeshGrid,
	minX: number,
	minY: number,
	minZ: number,
	maxX: number,
	maxY: number,
	maxZ: number,
): number {
	const x0 = cellOf(minX, grid.minX, grid.cell, grid.nx);
	const x1 = cellOf(maxX, grid.minX, grid.cell, grid.nx);
	const y0 = cellOf(minY, grid.minY, grid.cell, grid.ny);
	const y1 = cellOf(maxY, grid.minY, grid.cell, grid.ny);
	const z0 = cellOf(minZ, grid.minZ, grid.cell, grid.nz);
	const z1 = cellOf(maxZ, grid.minZ, grid.cell, grid.nz);
	const triangles = grid.triangles;
	const found = grid.found;
	if ((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) >= triangles.length) {
		found.set(triangles);
		return triangles.length;
	}
	const stamp = nextStamp(grid);
	const seen = grid.seen;
	let count = 0;
	for (let z = z0; z <= z1; z++) {
		for (let y = y0; y <= y1; y++) {
			for (let x = x0; x <= x1; x++) {
				const list = grid.cells.get(x + grid.nx * (y + grid.ny * z));
				if (list === undefined) {
					continue;
				}
				for (let i = 0; i < list.length; i++) {
					const t = list[i];
					if (seen[t] !== stamp) {
						seen[t] = stamp;
						found[count++] = t;
					}
				}
			}
		}
	}
	return count;
}

/**
 * When a ray leaves the cell it is in along one axis: its parameter at the
 * cell's far side, or never for a ray that does not move along that axis.
 * @ignore
 */
function leaves(
	index: number,
	step: number,
	min: number,
	cell: number,
	origin: number,
	direction: number,
) {
	return step === 0
		? Number.POSITIVE_INFINITY
		: (min + (index + (step > 0 ? 1 : 0)) * cell - origin) / direction;
}

// the ray of the walk under way, and what it has met so far: kept here
// rather than handed to `lookIn` at each cell
const _ray = new Float64Array(6);
let _side = 0;
let _stamp = 0;
let _best = 0;
let _nearest = -1;

/**
 * Try the ray of the walk under way against the triangles of one cell that
 * it has not tried yet.
 * @ignore
 */
function lookIn(grid: MeshGrid, ix: number, iy: number, iz: number) {
	const list = grid.cells.get(ix + grid.nx * (iy + grid.ny * iz));
	if (list === undefined) {
		return;
	}
	const seen = grid.seen;
	const found = grid.found;
	let count = 0;
	for (let i = 0; i < list.length; i++) {
		const t = list[i];
		if (seen[t] !== _stamp) {
			seen[t] = _stamp;
			found[count++] = t;
		}
	}
	if (count > 0) {
		_nearest = rayTriangleList(
			_ray[0],
			_ray[1],
			_ray[2],
			_ray[3],
			_ray[4],
			_ray[5],
			grid.vertices,
			grid.indices,
			found,
			count,
			_best,
			_side,
			_nearest,
		);
		_best = rayTrianglesHit[0];
	}
}

/**
 * The first triangle a ray meets, looking only at the triangles of the cells
 * the ray goes through, from where it enters the box around the mesh: the
 * answer of {@link rayTriangles}, without trying every triangle.
 *
 * The cells are taken in the order the ray crosses them, and the walk stops
 * at the first cell the ray leaves after its nearest hit: no cell further
 * along holds a nearer one.
 * @param grid - the mesh's grid
 * @param ox - the ray's origin, in the mesh's own space: its x
 * @param oy - its y
 * @param oz - its z
 * @param dx - the ray's direction, of any length: its x
 * @param dy - its y
 * @param dz - its z
 * @param maxT - ignore a hit at or beyond this ray parameter
 * @param [side=0] - which side of a triangle the ray may come to, as for
 * {@link rayTriangles}
 * @returns which triangle (its place in the mesh's indices, over three), or
 * -1 on a miss; its ray parameter is left in {@link rayTrianglesHit}
 * @ignore
 */
export function rayThroughGrid(
	grid: MeshGrid,
	ox: number,
	oy: number,
	oz: number,
	dx: number,
	dy: number,
	dz: number,
	maxT: number,
	side = 0,
): number {
	// the part of the ray that is inside the box around the triangles: every
	// hit there is to find is in it
	let enter = 0;
	let exit = maxT;
	let outside = false;
	if (dx !== 0) {
		const a = (grid.minX - ox) / dx;
		const b = (grid.maxX - ox) / dx;
		enter = Math.max(enter, Math.min(a, b));
		exit = Math.min(exit, Math.max(a, b));
	} else {
		outside = ox < grid.minX || ox > grid.maxX;
	}
	if (dy !== 0) {
		const a = (grid.minY - oy) / dy;
		const b = (grid.maxY - oy) / dy;
		enter = Math.max(enter, Math.min(a, b));
		exit = Math.min(exit, Math.max(a, b));
	} else {
		outside = outside || oy < grid.minY || oy > grid.maxY;
	}
	if (dz !== 0) {
		const a = (grid.minZ - oz) / dz;
		const b = (grid.maxZ - oz) / dz;
		enter = Math.max(enter, Math.min(a, b));
		exit = Math.min(exit, Math.max(a, b));
	} else {
		outside = outside || oz < grid.minZ || oz > grid.maxZ;
	}
	// (written so that a number that is not one is a miss too)
	if (outside || !(enter <= exit + SLACK * Math.max(1, Math.abs(enter)))) {
		rayTrianglesHit[0] = maxT;
		return -1;
	}

	const cell = grid.cell;
	const nx = grid.nx;
	const ny = grid.ny;
	const nz = grid.nz;
	let ix = cellOf(ox + dx * enter, grid.minX, cell, nx);
	let iy = cellOf(oy + dy * enter, grid.minY, cell, ny);
	let iz = cellOf(oz + dz * enter, grid.minZ, cell, nz);
	const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
	const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
	const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;

	_ray[0] = ox;
	_ray[1] = oy;
	_ray[2] = oz;
	_ray[3] = dx;
	_ray[4] = dy;
	_ray[5] = dz;
	_side = side;
	_stamp = nextStamp(grid);
	_best = maxT;
	_nearest = -1;
	// (a ray crosses each axis of the grid once at most: no more turns than this)
	for (let turns = nx + ny + nz; turns > 0; turns--) {
		lookIn(grid, ix, iy, iz);
		// when the ray leaves this cell, and through which side
		const leaveX = leaves(ix, stepX, grid.minX, cell, ox, dx);
		const leaveY = leaves(iy, stepY, grid.minY, cell, oy, dy);
		const leaveZ = leaves(iz, stepZ, grid.minZ, cell, oz, dz);
		const leave = Math.min(leaveX, leaveY, leaveZ);
		// A hit before that is the nearest there is, and so is the end of
		// the ray. One on the cell's very side, to within a rounding, may be
		// of a triangle that is listed in the next cell only: that cell is
		// looked at too.
		const slack = SLACK * Math.max(1, Math.abs(leave));
		const limit = Math.min(_best, exit);
		if (leave === Number.POSITIVE_INFINITY || !(leave <= limit + slack)) {
			break;
		}
		// the sides it leaves by: one, or several at once when it goes
		// through an edge or a corner of the cell
		const byX = leaveX <= leave + slack ? stepX : 0;
		const byY = leaveY <= leave + slack ? stepY : 0;
		const byZ = leaveZ <= leave + slack ? stepZ : 0;
		if ((byX !== 0 ? 1 : 0) + (byY !== 0 ? 1 : 0) + (byZ !== 0 ? 1 : 0) > 1) {
			// Through an edge or a corner: a triangle met right there is
			// listed in one or another of the cells around it, so all of
			// them are looked at, not only the one across.
			for (let mz = 0; mz <= (byZ !== 0 ? 1 : 0); mz++) {
				const z = iz + mz * byZ;
				if (z < 0 || z >= nz) {
					continue;
				}
				for (let my = 0; my <= (byY !== 0 ? 1 : 0); my++) {
					const y = iy + my * byY;
					if (y < 0 || y >= ny) {
						continue;
					}
					for (let mx = 0; mx <= (byX !== 0 ? 1 : 0); mx++) {
						const x = ix + mx * byX;
						if (x >= 0 && x < nx) {
							lookIn(grid, x, y, z);
						}
					}
				}
			}
		}
		// on to the next cell, or out of the grid
		ix += byX;
		iy += byY;
		iz += byZ;
		if (ix < 0 || ix >= nx || iy < 0 || iy >= ny || iz < 0 || iz >= nz) {
			break;
		}
	}
	rayTrianglesHit[0] = _best;
	return _nearest;
}

/**
 * The first triangle of a mesh a ray meets, found the cheaper way: through
 * the mesh's grid ({@link rayThroughGrid}), or one triangle after another
 * for a mesh of a few, which is then given no grid for it.
 * @param mesh - the mesh
 * @param ox - the ray's origin, in the mesh's own space: its x
 * @param oy - its y
 * @param oz - its z
 * @param dx - the ray's direction, of any length: its x
 * @param dy - its y
 * @param dz - its z
 * @param maxT - ignore a hit at or beyond this ray parameter
 * @param [side=0] - which side of a triangle the ray may come to, as for
 * {@link rayTriangles}
 * @returns which triangle (its place in the mesh's indices, over three), or
 * -1 on a miss; its ray parameter is left in {@link rayTrianglesHit}
 * @ignore
 */
export function rayThroughMesh(
	mesh: TriangleMesh3d,
	ox: number,
	oy: number,
	oz: number,
	dx: number,
	dy: number,
	dz: number,
	maxT: number,
	side = 0,
): number {
	const indices = mesh.indices;
	if (indices.length <= RAY_WALK_MIN * 3) {
		return rayTriangles(
			ox,
			oy,
			oz,
			dx,
			dy,
			dz,
			mesh.vertices,
			indices,
			maxT,
			side,
		);
	}
	return rayThroughGrid(gridOf(mesh), ox, oy, oz, dx, dy, dz, maxT, side);
}
