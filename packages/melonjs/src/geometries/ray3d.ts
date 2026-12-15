import { Vector3d } from "../math/vector3d.ts";
import type { AABB3d } from "../physics/broadphase/aabb3d.ts";
import type Renderable from "../renderable/renderable.js";
import type { Sphere } from "./sphere.ts";

/**
 * Where a {@link Ray3d} hit a mesh: what {@link Mesh#intersectRay},
 * {@link Camera3d#pick} and {@link Camera3d#pickAll} return, and what a
 * pointer event on a mesh under a {@link Camera3d} carries as
 * `pointer.hit3d`.
 * @category Geometry
 */
export interface MeshHit {
	/** the mesh that was hit (for a {@link GLTFModel}, the part) */
	renderable: Renderable;
	/** the world-space point where the ray met its surface */
	point: Vector3d;
	/** the surface's world-space normal there, of unit length, facing the ray */
	normal: Vector3d;
	/** how far along the ray, i.e. from the camera for a camera ray */
	distance: number;
	/** which triangle was hit: its first index is `indices[triangle * 3]` */
	triangle: number;
	/** which instance of an {@link InstancedMesh} was hit, `-1` for any other mesh */
	instance: number;
}

/**
 * A blank {@link MeshHit} to write into.
 * @returns the new record
 * @ignore
 * @internal
 */
export function createMeshHit(): MeshHit {
	return {
		renderable: undefined as unknown as Renderable,
		point: new Vector3d(),
		normal: new Vector3d(),
		distance: Number.POSITIVE_INFINITY,
		triangle: -1,
		instance: -1,
	};
}

// the per-candidate scratch `forEachHit` tests into
const _candidateHit = createMeshHit();

/**
 * Copy one hit record into another.
 * @ignore
 * @internal
 */
export function copyMeshHit(out: MeshHit, from: MeshHit): MeshHit {
	out.renderable = from.renderable;
	out.point.copy(from.point);
	out.normal.copy(from.normal);
	out.distance = from.distance;
	out.triangle = from.triangle;
	out.instance = from.instance;
	return out;
}

/**
 * Anything with children to walk: a {@link Container}, duck-typed.
 * @ignore
 * @internal
 */
interface Walkable {
	getChildren(): Renderable[];
}

/**
 * What a walk asks a renderable that answers rays to test: a
 * {@link GLTFModel} passes over its parts set not to be picked unless told.
 * @ignore
 * @internal
 */
interface RayOptions {
	includeUnpickable: boolean;
}

// the two ways a walk asks, made once rather than for every renderable
const SKIP_UNPICKABLE: RayOptions = Object.freeze({ includeUnpickable: false });
const INCLUDE_UNPICKABLE: RayOptions = Object.freeze({
	includeUnpickable: true,
});

/**
 * Anything that can be hit by a ray: a {@link Mesh} and its subclasses, or a
 * {@link GLTFModel}. Duck-typed so the walk below needs no class imports.
 * @ignore
 * @internal
 */
interface RayTarget {
	intersectRay(ray: Ray3d, out?: MeshHit, options?: RayOptions): MeshHit | null;
}

/**
 * Every {@link MeshHit} of `ray` among everything under `container`, handed
 * to `found` one at a time: the walk {@link pickInContainer} and
 * {@link pickAllInContainer} share.
 *
 * A renderable that answers rays (`intersectRay`) is asked, and not walked
 * into: a {@link GLTFModel} answers for its own parts, with the nearest. Any
 * other container is walked. Screen-space (`floating`) and invisible
 * renderables are skipped, and those set not to be picked unless
 * `includeUnpickable` is set, which a model is told too, for its parts.
 *
 * The hit handed to `found` is a scratch record, overwritten by the next
 * one: copy it to keep it.
 * @param ray - the world-space ray
 * @param container - where to look
 * @param includeUnpickable - test what is set not to be picked too
 * @param found - called with each hit
 * @ignore
 * @internal
 */
function forEachHit(
	ray: Ray3d,
	container: Walkable,
	includeUnpickable: boolean,
	found: (hit: MeshHit) => void,
): void {
	const options = includeUnpickable ? INCLUDE_UNPICKABLE : SKIP_UNPICKABLE;
	const visit = (node: Walkable) => {
		for (const child of node.getChildren()) {
			if (
				child.isFloating ||
				!child.isRenderable ||
				child.alpha <= 0 ||
				// opted out (`Mesh#pickable`, `GLTFModel#pickable`)
				(!includeUnpickable &&
					(child as { pickable?: boolean }).pickable === false)
			) {
				continue;
			}
			const target = child as unknown as Partial<RayTarget>;
			if (typeof target.intersectRay === "function") {
				const hit = target.intersectRay(ray, _candidateHit, options);
				if (hit !== null) {
					found(hit);
				}
				continue;
			}
			const group = child as unknown as {
				getChildren?: () => Renderable[];
			};
			if (typeof group.getChildren === "function") {
				visit(group as Walkable);
			}
		}
	};
	visit(container);
}

/**
 * The nearest {@link MeshHit} of `ray` among everything under `container`
 * (see {@link forEachHit} for what is tested).
 * @param ray - the world-space ray
 * @param container - where to look
 * @param [out] - hit record to write into
 * @returns the nearest hit, or `null`
 * @ignore
 * @internal
 */
export function pickInContainer(
	ray: Ray3d,
	container: Walkable,
	out?: MeshHit,
): MeshHit | null {
	let best: MeshHit | null = null;
	forEachHit(ray, container, false, (hit) => {
		if (best === null || hit.distance < best.distance) {
			best = copyMeshHit(best ?? out ?? createMeshHit(), hit);
		}
	});
	return best;
}

/**
 * Every {@link MeshHit} of `ray` among everything under `container`, nearest
 * first (see {@link forEachHit} for what is tested).
 * @param ray - the world-space ray
 * @param container - where to look
 * @param includeUnpickable - test what is set not to be picked too
 * @returns the hits, nearest first; empty when there are none
 * @ignore
 * @internal
 */
export function pickAllInContainer(
	ray: Ray3d,
	container: Walkable,
	includeUnpickable: boolean,
): MeshHit[] {
	const hits: MeshHit[] = [];
	forEachHit(ray, container, includeUnpickable, (hit) => {
		hits.push(copyMeshHit(createMeshHit(), hit));
	});
	return hits.sort((a, b) => {
		return a.distance - b.distance;
	});
}

/**
 * A 3D ray — an `origin` and a unit `direction` — in the engine's 3D space
 * (Y-down, +Z forward, the {@link Camera3d} convention).
 *
 * What a pointer is under a perspective camera: one screen pixel covers a
 * whole line of world points, from the camera out through that pixel.
 * {@link Camera3d#screenToRay} builds one, and {@link Mesh#intersectRay},
 * {@link Camera3d#pick} and the pointer events of a mesh under a `Camera3d`
 * all test against one.
 *
 * Every `intersect*` method returns the **distance** along the ray to the
 * first point where it enters the shape, or `null` when it misses; the shape
 * behind the ray's origin does not count. {@link Ray3d#at} turns a distance
 * into the point.
 * @category Geometry
 * @example
 * import { Ray3d, Vector3d } from "melonjs";
 *
 * // where a click meets the floor at y = 0 (Y-down: up is (0, -1, 0))
 * const ray = camera.screenToRay(pointer.gameScreenX, pointer.gameScreenY);
 * const t = ray.intersectPlane(new Vector3d(0, 0, 0), new Vector3d(0, -1, 0));
 * if (t !== null) {
 *     const onFloor = ray.at(t);
 * }
 */
export class Ray3d {
	/** where the ray starts */
	origin: Vector3d;

	/** which way it points, always of unit length */
	direction: Vector3d;

	/**
	 * @param [ox=0] - x of the origin
	 * @param [oy=0] - y of the origin
	 * @param [oz=0] - z of the origin
	 * @param [dx=0] - x of the direction
	 * @param [dy=0] - y of the direction
	 * @param [dz=1] - z of the direction (the default points down +Z, into the screen)
	 */
	constructor(ox = 0, oy = 0, oz = 0, dx = 0, dy = 0, dz = 1) {
		this.origin = new Vector3d(ox, oy, oz);
		this.direction = new Vector3d();
		this.set(ox, oy, oz, dx, dy, dz);
	}

	/**
	 * Set the origin and direction. The direction is normalized; a zero
	 * direction leaves the ray pointing down +Z.
	 * @param ox - x of the origin
	 * @param oy - y of the origin
	 * @param oz - z of the origin
	 * @param dx - x of the direction
	 * @param dy - y of the direction
	 * @param dz - z of the direction
	 * @returns this ray, for chaining
	 */
	set(
		ox: number,
		oy: number,
		oz: number,
		dx: number,
		dy: number,
		dz: number,
	): this {
		this.origin.set(ox, oy, oz);
		const len = Math.hypot(dx, dy, dz);
		if (len > 0 && Number.isFinite(len)) {
			this.direction.set(dx / len, dy / len, dz / len);
		} else {
			this.direction.set(0, 0, 1);
		}
		return this;
	}

	/**
	 * The point at a distance along the ray.
	 * @param distance - how far along the ray
	 * @param [out] - vector to write into; a new one is allocated when omitted
	 * @returns `origin + direction × distance`
	 */
	at(distance: number, out: Vector3d = new Vector3d()): Vector3d {
		return out.set(
			this.origin.x + this.direction.x * distance,
			this.origin.y + this.direction.y * distance,
			this.origin.z + this.direction.z * distance,
		);
	}

	/**
	 * Distance along the ray to a plane, given a point on it and its normal
	 * (either side: the normal need not face the ray).
	 * @param point - any point on the plane
	 * @param normal - the plane's normal (need not be unit length)
	 * @returns the distance, or `null` when the ray runs parallel to the plane or points away from it
	 */
	intersectPlane(point: Vector3d, normal: Vector3d): number | null {
		const denom =
			normal.x * this.direction.x +
			normal.y * this.direction.y +
			normal.z * this.direction.z;
		// relative to the lengths of the normal and the direction, so a small
		// normal (the cross product of a tiny triangle's edges) is not taken
		// for a parallel ray
		const scale =
			Math.sqrt(
				normal.x * normal.x + normal.y * normal.y + normal.z * normal.z,
			) *
			Math.sqrt(
				this.direction.x * this.direction.x +
					this.direction.y * this.direction.y +
					this.direction.z * this.direction.z,
			);
		if (!(Math.abs(denom) > scale * 1e-12)) {
			return null;
		}
		const t =
			(normal.x * (point.x - this.origin.x) +
				normal.y * (point.y - this.origin.y) +
				normal.z * (point.z - this.origin.z)) /
			denom;
		return t >= 0 ? t : null;
	}

	/**
	 * Distance along the ray to where it enters a sphere; 0 when the origin
	 * is already inside it.
	 * @param sphere - the sphere
	 * @returns the distance, or `null` on a miss
	 */
	intersectSphere(sphere: Sphere): number | null {
		const r = Math.abs(sphere.radius);
		const ox = this.origin.x - sphere.pos.x;
		const oy = this.origin.y - sphere.pos.y;
		const oz = this.origin.z - sphere.pos.z;
		const b =
			ox * this.direction.x + oy * this.direction.y + oz * this.direction.z;
		const c = ox * ox + oy * oy + oz * oz - r * r;
		if (c <= 0) {
			return 0;
		}
		if (b > 0) {
			return null;
		}
		const disc = b * b - c;
		if (disc < 0) {
			return null;
		}
		return -b - Math.sqrt(disc);
	}

	/**
	 * Distance along the ray to where it enters an axis-aligned box; 0 when
	 * the origin is already inside it.
	 * @param box - the box
	 * @returns the distance, or `null` on a miss
	 */
	intersectAABB(box: AABB3d): number | null {
		return rayBox(
			this.origin.x,
			this.origin.y,
			this.origin.z,
			this.direction.x,
			this.direction.y,
			this.direction.z,
			box.min.x,
			box.min.y,
			box.min.z,
			box.max.x,
			box.max.y,
			box.max.z,
		);
	}

	/**
	 * Distance along the ray to a triangle (Möller–Trumbore), from either side.
	 * @param a - first corner
	 * @param b - second corner
	 * @param c - third corner
	 * @returns the distance, or `null` on a miss
	 */
	intersectTriangle(a: Vector3d, b: Vector3d, c: Vector3d): number | null {
		return rayTriangle(
			this.origin.x,
			this.origin.y,
			this.origin.z,
			this.direction.x,
			this.direction.y,
			this.direction.z,
			a.x,
			a.y,
			a.z,
			b.x,
			b.y,
			b.z,
			c.x,
			c.y,
			c.z,
		);
	}

	/**
	 * Copy another ray into this one.
	 * @param ray - the ray to copy
	 * @returns this ray, for chaining
	 */
	copy(ray: Ray3d): this {
		this.origin.copy(ray.origin);
		this.direction.copy(ray.direction);
		return this;
	}

	/**
	 * A new ray equal to this one.
	 * @returns the copy
	 */
	clone(): Ray3d {
		return new Ray3d().copy(this);
	}
}

// the [tmin, tmax] interval `rayBox` narrows, one axis at a time
const _slab = new Float64Array(2);
// the face the ray comes in through: the latest entry of the three axes
// (before `tmin` is held at the origin), its axis, and the side of the box
const _face = new Float64Array(3);

/**
 * Narrow `_slab` by one axis of a box; false once the interval is empty.
 * @ignore
 * @internal
 */
function slab(
	o: number,
	d: number,
	lo: number,
	hi: number,
	axis: number,
	parallel: number,
): boolean {
	if (Math.abs(d) <= parallel) {
		return o >= lo && o <= hi;
	}
	const inv = 1 / d;
	let t1 = (lo - o) * inv;
	let t2 = (hi - o) * inv;
	// in through the low face, whose normal points down the axis
	let side = -1;
	if (t1 > t2) {
		const t = t1;
		t1 = t2;
		t2 = t;
		side = 1;
	}
	if (t1 > _face[0]) {
		_face[0] = t1;
		_face[1] = axis;
		_face[2] = side;
	}
	if (t1 > _slab[0]) {
		_slab[0] = t1;
	}
	if (t2 < _slab[1]) {
		_slab[1] = t2;
	}
	return _slab[0] <= _slab[1];
}

/**
 * Slab test of a ray against an axis-aligned box, in any units: the
 * direction need not be normalized, and the result is the ray PARAMETER,
 * which an affine change of space preserves. 0 when the origin is inside.
 *
 * Given `normal`, it is set to the outward normal of the face the ray came
 * in through. With the origin inside, that is the face nearest behind it,
 * which keeps the value well-defined rather than zero.
 * @returns the entry parameter, or `null` on a miss
 * @ignore
 * @internal
 */
export function rayBox(
	ox: number,
	oy: number,
	oz: number,
	dx: number,
	dy: number,
	dz: number,
	minX: number,
	minY: number,
	minZ: number,
	maxX: number,
	maxY: number,
	maxZ: number,
	normal?: { x: number; y: number; z: number },
): number | null {
	// one slab per axis, narrowing [tmin, tmax]; NaN propagates as a miss
	_slab[0] = 0;
	_slab[1] = Number.POSITIVE_INFINITY;
	_face[0] = Number.NEGATIVE_INFINITY;
	_face[1] = 0;
	_face[2] = -1;
	// an axis counts as parallel relative to the longest component, so the
	// result does not depend on the length of the direction
	const parallel = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) * 1e-15;
	if (
		!slab(ox, dx, minX, maxX, 0, parallel) ||
		!slab(oy, dy, minY, maxY, 1, parallel) ||
		!slab(oz, dz, minZ, maxZ, 2, parallel)
	) {
		return null;
	}
	if (normal !== undefined) {
		normal.x = _face[1] === 0 ? _face[2] : 0;
		normal.y = _face[1] === 1 ? _face[2] : 0;
		normal.z = _face[1] === 2 ? _face[2] : 0;
	}
	const tmin = _slab[0];
	return tmin;
}

/**
 * Möller–Trumbore ray / triangle test, from either side. Like
 * {@link rayBox}, the result is the ray parameter, so the direction need not
 * be normalized.
 * @returns the hit parameter, or `null` on a miss (or a hit behind the origin)
 * @ignore
 * @internal
 */
export function rayTriangle(
	ox: number,
	oy: number,
	oz: number,
	dx: number,
	dy: number,
	dz: number,
	ax: number,
	ay: number,
	az: number,
	bx: number,
	by: number,
	bz: number,
	cx: number,
	cy: number,
	cz: number,
): number | null {
	const e1x = bx - ax;
	const e1y = by - ay;
	const e1z = bz - az;
	const e2x = cx - ax;
	const e2y = cy - ay;
	const e2z = cz - az;
	// p = d × e2
	const px = dy * e2z - dz * e2y;
	const py = dz * e2x - dx * e2z;
	const pz = dx * e2y - dy * e2x;
	const det = e1x * px + e1y * py + e1z * pz;
	// relative to the triangle's own size, so a tiny model is not rejected
	const scale =
		Math.sqrt(e1x * e1x + e1y * e1y + e1z * e1z) *
		Math.sqrt(e2x * e2x + e2y * e2y + e2z * e2z) *
		Math.sqrt(dx * dx + dy * dy + dz * dz);
	if (Math.abs(det) <= scale * 1e-12) {
		return null;
	}
	const inv = 1 / det;
	const sx = ox - ax;
	const sy = oy - ay;
	const sz = oz - az;
	const u = (sx * px + sy * py + sz * pz) * inv;
	if (u < 0 || u > 1) {
		return null;
	}
	// q = s × e1
	const qx = sy * e1z - sz * e1y;
	const qy = sz * e1x - sx * e1z;
	const qz = sx * e1y - sy * e1x;
	const v = (dx * qx + dy * qy + dz * qz) * inv;
	if (v < 0 || u + v > 1) {
		return null;
	}
	const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
	return t >= 0 ? t : null;
}

/**
 * Where {@link rayTriangles} leaves the ray parameter of the triangle it
 * returns: a number handed back from a function is one more thing for the
 * garbage collector, and this is asked for every triangle of a mesh.
 * @ignore
 * @internal
 */
export const rayTrianglesHit = new Float64Array(1);

/**
 * The nearest triangle of an indexed mesh that a ray meets, from either
 * side: {@link rayTriangle} for each of them, worked out in one loop.
 * @param ox - the ray's origin: its x
 * @param oy - its y
 * @param oz - its z
 * @param dx - the ray's direction, of any length: its x
 * @param dy - its y
 * @param dz - its z
 * @param vertices - the positions, three numbers each
 * @param indices - the triangles, three vertex indices each
 * @param maxT - ignore a hit at or beyond this ray parameter
 * @param [side=0] - which side of a triangle the ray may come to: `0`
 * either, `1` the side its normal `(b - a) × (c - a)` points to, `-1` the
 * other
 * @returns which triangle (its place in `indices`, over three), or -1 on a
 * miss; its ray parameter is left in {@link rayTrianglesHit}
 * @ignore
 * @internal
 */
export function rayTriangles(
	ox: number,
	oy: number,
	oz: number,
	dx: number,
	dy: number,
	dz: number,
	vertices: ArrayLike<number>,
	indices: ArrayLike<number>,
	maxT: number,
	side = 0,
): number {
	const dLength = Math.sqrt(dx * dx + dy * dy + dz * dz);
	let best = maxT;
	let nearest = -1;
	for (let i = 0, tri = 0; i + 2 < indices.length; i += 3, tri++) {
		const a = indices[i] * 3;
		const b = indices[i + 1] * 3;
		const c = indices[i + 2] * 3;
		const ax = vertices[a];
		const ay = vertices[a + 1];
		const az = vertices[a + 2];
		const e1x = vertices[b] - ax;
		const e1y = vertices[b + 1] - ay;
		const e1z = vertices[b + 2] - az;
		const e2x = vertices[c] - ax;
		const e2y = vertices[c + 1] - ay;
		const e2z = vertices[c + 2] - az;
		// p = d × e2
		const px = dy * e2z - dz * e2y;
		const py = dz * e2x - dx * e2z;
		const pz = dx * e2y - dy * e2x;
		const det = e1x * px + e1y * py + e1z * pz;
		// relative to the triangle's own size, so a tiny model is not rejected
		const scale =
			Math.sqrt(e1x * e1x + e1y * e1y + e1z * e1z) *
			Math.sqrt(e2x * e2x + e2y * e2y + e2z * e2z) *
			dLength;
		if (Math.abs(det) <= scale * 1e-12) {
			continue;
		}
		// (`det` is how much the ray goes against the triangle's normal)
		if (side !== 0 && det * side < 0) {
			continue;
		}
		const inv = 1 / det;
		const sx = ox - ax;
		const sy = oy - ay;
		const sz = oz - az;
		const u = (sx * px + sy * py + sz * pz) * inv;
		if (u < 0 || u > 1) {
			continue;
		}
		// q = s × e1
		const qx = sy * e1z - sz * e1y;
		const qy = sz * e1x - sx * e1z;
		const qz = sx * e1y - sy * e1x;
		const v = (dx * qx + dy * qy + dz * qz) * inv;
		if (v < 0 || u + v > 1) {
			continue;
		}
		const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
		if (t >= 0 && t < best) {
			best = t;
			nearest = tri;
		}
	}
	rayTrianglesHit[0] = best;
	return nearest;
}

/**
 * {@link rayTriangles} for some of the triangles of a mesh: those listed, in
 * place of all of them. The same arithmetic, so the same triangle and the
 * same ray parameter as trying them all gives, where the answer is among
 * those listed. A copy of that loop rather than a parameter of it: the loop
 * over every triangle is what a ray on a visual mesh costs, and it is left
 * as it was.
 * @param ox - the ray's origin: its x
 * @param oy - its y
 * @param oz - its z
 * @param dx - the ray's direction, of any length: its x
 * @param dy - its y
 * @param dz - its z
 * @param vertices - the positions, three numbers each
 * @param indices - the triangles, three vertex indices each
 * @param list - the triangles to try: their places in `indices`, over three
 * @param count - how many of `list`
 * @param maxT - ignore a hit at or beyond this ray parameter
 * @param [side=0] - which side of a triangle the ray may come to, as for
 * {@link rayTriangles}
 * @param [from=-1] - the triangle already met at `maxT`, for a search that
 * goes on from an earlier one: it is the answer unless a nearer one is
 * found, or one as near that comes before it in the mesh
 * @returns which triangle, or `from` when none of those listed is nearer;
 * its ray parameter is left in {@link rayTrianglesHit}
 * @ignore
 * @internal
 */
export function rayTriangleList(
	ox: number,
	oy: number,
	oz: number,
	dx: number,
	dy: number,
	dz: number,
	vertices: ArrayLike<number>,
	indices: ArrayLike<number>,
	list: ArrayLike<number>,
	count: number,
	maxT: number,
	side = 0,
	from = -1,
): number {
	const dLength = Math.sqrt(dx * dx + dy * dy + dz * dz);
	let best = maxT;
	let nearest = from;
	for (let k = 0; k < count; k++) {
		const tri = list[k];
		const i = tri * 3;
		const a = indices[i] * 3;
		const b = indices[i + 1] * 3;
		const c = indices[i + 2] * 3;
		const ax = vertices[a];
		const ay = vertices[a + 1];
		const az = vertices[a + 2];
		const e1x = vertices[b] - ax;
		const e1y = vertices[b + 1] - ay;
		const e1z = vertices[b + 2] - az;
		const e2x = vertices[c] - ax;
		const e2y = vertices[c + 1] - ay;
		const e2z = vertices[c + 2] - az;
		// p = d × e2
		const px = dy * e2z - dz * e2y;
		const py = dz * e2x - dx * e2z;
		const pz = dx * e2y - dy * e2x;
		const det = e1x * px + e1y * py + e1z * pz;
		// relative to the triangle's own size, so a tiny model is not rejected
		const scale =
			Math.sqrt(e1x * e1x + e1y * e1y + e1z * e1z) *
			Math.sqrt(e2x * e2x + e2y * e2y + e2z * e2z) *
			dLength;
		if (Math.abs(det) <= scale * 1e-12) {
			continue;
		}
		// (`det` is how much the ray goes against the triangle's normal)
		if (side !== 0 && det * side < 0) {
			continue;
		}
		const inv = 1 / det;
		const sx = ox - ax;
		const sy = oy - ay;
		const sz = oz - az;
		const u = (sx * px + sy * py + sz * pz) * inv;
		if (u < 0 || u > 1) {
			continue;
		}
		// q = s × e1
		const qx = sy * e1z - sz * e1y;
		const qy = sz * e1x - sx * e1z;
		const qz = sx * e1y - sy * e1x;
		const v = (dx * qx + dy * qy + dz * qz) * inv;
		if (v < 0 || u + v > 1) {
			continue;
		}
		const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
		// (of two met at the very same place, the first in the mesh: what
		// trying them all in order gives, in whatever order they come here)
		if (t >= 0 && (t < best || (t === best && tri < nearest))) {
			best = t;
			nearest = tri;
		}
	}
	rayTrianglesHit[0] = best;
	return nearest;
}
