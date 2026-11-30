import type { Matrix3d } from "../math/matrix3d.ts";
import { Vector3d } from "../math/vector3d.ts";
import { Bounds } from "../physics/bounds.ts";
import { AABB3d } from "../physics/broadphase/aabb3d.ts";
import { Box3d } from "./box3d.ts";

/**
 * What {@link TriangleMesh3d.fromMesh} and {@link ConvexHull3d.fromMesh} read
 * from a {@link Mesh}: its geometry as loaded, and how it is placed. Pass the
 * mesh itself, a glTF part or a `Sprite3d` included.
 * @category Geometry
 */
export interface MeshGeometrySource {
	/** the vertices as loaded, `[x, y, z, ...]` */
	originalVertices: ArrayLike<number>;
	/** how many vertices there are */
	vertexCount: number;
	/** the triangles, three vertex indices each */
	indices?: ArrayLike<number>;
	/**
	 * the triangles as loaded, before any reordering for drawing
	 * @ignore
	 */
	_indicesOriginal?: ArrayLike<number>;
	/** the mesh's turn and stretch */
	currentTransform: Matrix3d;
	/** the uniform scale the mesh is drawn at */
	meshScale: number;
	/** whether the source is right-handed (glTF) */
	rightHanded?: boolean;
}

/**
 * A mesh's vertices in its own body's space: through its `currentTransform`,
 * its scale and the Y-up → Y-down bridge, exactly as the mesh draws them
 * relative to its `pos` (see `Mesh#_projectVerticesWorld`).
 * @param mesh - the mesh to read
 * @returns the vertices, `[x, y, z, ...]`
 * @ignore
 */
export function bakeMeshVertices(mesh: MeshGeometrySource): Float32Array {
	const src = mesh.originalVertices;
	const n = mesh.vertexCount;
	const m = mesh.currentTransform.val;
	const s = mesh.meshScale;
	const zSign = mesh.rightHanded === true ? -1 : 1;
	const out = new Float32Array(n * 3);
	for (let i = 0; i < n; i++) {
		const vx = src[i * 3];
		const vy = src[i * 3 + 1];
		const vz = src[i * 3 + 2];
		const rx = m[0] * vx + m[4] * vy + m[8] * vz + m[12];
		const ry = m[1] * vx + m[5] * vy + m[9] * vz + m[13];
		const rz = m[2] * vx + m[6] * vy + m[10] * vz + m[14];
		out[i * 3] = rx * s;
		out[i * 3 + 1] = -ry * s;
		out[i * 3 + 2] = zSign * rz * s;
	}
	return out;
}

/**
 * Whether {@link bakeMeshVertices} mirrors a mesh: its transform, then the
 * Y-up → Y-down bridge, which turns Y over and, for a right-handed source,
 * Z too.
 * @param mesh - the mesh to read
 * @returns true when the baked vertices are a mirror image of the source's
 * @ignore
 */
export function bakeMirrors(mesh: MeshGeometrySource): boolean {
	const m = mesh.currentTransform.val;
	const det =
		m[0] * (m[5] * m[10] - m[9] * m[6]) -
		m[4] * (m[1] * m[10] - m[9] * m[2]) +
		m[8] * (m[1] * m[6] - m[5] * m[2]);
	// the bridge alone: a mirror (Y) for a left-handed source, a half turn
	// (Y and Z) for a right-handed one
	const bridge = mesh.rightHanded === true ? 1 : -1;
	return det * bridge * mesh.meshScale < 0;
}

/**
 * The 3D bounds of a vertex list, moved by an offset. A vertex with a
 * component that is not a finite number is left out.
 * @param vertices - `[x, y, z, ...]`
 * @param offset - added to every vertex (a shape's `pos`)
 * @param out - the AABB3d to write into
 * @returns `out`, a point at `offset` for no vertices
 * @ignore
 */
export function boundsOfVertices(
	vertices: ArrayLike<number>,
	offset: Vector3d,
	out: AABB3d,
) {
	let minX = Infinity;
	let minY = Infinity;
	let minZ = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	let maxZ = -Infinity;
	for (let i = 0; i + 2 < vertices.length; i += 3) {
		const x = vertices[i];
		const y = vertices[i + 1];
		const z = vertices[i + 2];
		if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
			continue;
		}
		if (x < minX) minX = x;
		if (y < minY) minY = y;
		if (z < minZ) minZ = z;
		if (x > maxX) maxX = x;
		if (y > maxY) maxY = y;
		if (z > maxZ) maxZ = z;
	}
	if (minX === Infinity) {
		minX = minY = minZ = maxX = maxY = maxZ = 0;
	}
	out.setMinMax(
		minX + offset.x,
		minY + offset.y,
		minZ + offset.z,
		maxX + offset.x,
		maxY + offset.y,
		maxZ + offset.z,
	);
	return out;
}

/**
 * A collision shape made of a mesh's own triangles, exact to the surface:
 * the shape for **static** level geometry, such as terrain, a ramp or a room
 * loaded from glTF, that a character walks on and objects land on.
 *
 * It is hollow, a skin of triangles with no inside, so it suits bodies that
 * do not move. A moving body is better given a {@link ConvexHull3d}, or a
 * few {@link Box3d}, {@link Sphere} and {@link Capsule3d} shapes.
 *
 * Its vertices are in the body's space, relative to the renderable's `pos`,
 * in the engine's 3D convention (Y-down, +Z forward).
 * {@link TriangleMesh3d.fromMesh} builds one from a {@link Mesh} as it is
 * drawn, a glTF part included.
 *
 * The built-in physics resolves it exactly against a {@link Sphere} and a
 * {@link Capsule3d}, the shapes of a character and a ball: they land on it,
 * walk up its slopes (one within 45° of level is ground, and a body stands
 * still on it) and stop against its walls. A triangle stops them from its
 * front; see {@link TriangleMesh3d#backfaceCollision}. Against any other
 * shape it is its bounding {@link Box3d} there. A 3D physics adapter
 * (`@melonjs/rapier3d-adapter`) builds it exactly against every shape, and
 * the 2D adapters refuse it.
 * @category Geometry
 * @example
 * // a loaded level's ground, which the player walks on
 * const ground = app.world.getChildByName("ground")[0];
 * ground.bodyDef = { type: "static", shapes: [TriangleMesh3d.fromMesh(ground)] };
 * @example
 * // a character on a level, with the built-in physics (no adapter): it lands
 * // on the platform, walks up the ramp, and stands still on it
 * platform.bodyDef = { type: "static", shapes: [TriangleMesh3d.fromMesh(platform)] };
 * // a piece tilted before its shape is made is a ramp: fromMesh bakes it in
 * ramp.rotate(Math.PI / 9, new Vector3d(0, 0, 1));
 * ramp.bodyDef = { type: "static", shapes: [TriangleMesh3d.fromMesh(ramp)] };
 * hero.bodyDef = { type: "dynamic", shapes: [new Capsule3d(0, -45, 0, 15, 90)] };
 *
 * // each frame: walk, and jump when there is ground under it
 * const v = app.world.adapter.getVelocity3d(hero);
 * v.x = speed;
 * if (app.world.adapter.isGrounded(hero) && input.isKeyPressed("jump")) {
 *     v.y = -jump;    // up is -Y
 * }
 * app.world.adapter.setVelocity(hero, v);
 * @example
 * // a floor written by hand: two triangles whose corners run round so that
 * // (v1 - v0) × (v2 - v0) points up, which is -Y
 * const floor = new TriangleMesh3d(
 *     [-200, 0, -200,   200, 0, -200,   200, 0, 200,   -200, 0, 200],
 *     [0, 1, 2,   0, 2, 3],
 * );
 */
export class TriangleMesh3d {
	/** an offset from the owning body's position, added to every vertex */
	pos: Vector3d;

	/**
	 * the vertices, `[x, y, z, ...]`, relative to `pos`.
	 *
	 * To change the shape, give it another array: the built-in physics sorts
	 * the triangles into a grid, and keeps the box around them, the first
	 * time a body comes near, and makes them again only when `vertices` or
	 * `indices` is a different array. Numbers written into the same array
	 * are not seen, and a body then meets the shape as it was. Moving the
	 * shape needs neither: `pos`, and the position of the renderable that
	 * carries the body, are read at every step.
	 * @example
	 * // lower a stretch of terrain by 20 (y grows downward)
	 * const next = Float32Array.from(terrain.vertices);
	 * for (let i = 1; i < next.length; i += 3) {
	 *     next[i] += 20;
	 * }
	 * terrain.vertices = next;
	 */
	vertices: Float32Array;

	/**
	 * three vertex indices per triangle. Replaced, not written into, for the
	 * built-in physics to see a change: see {@link TriangleMesh3d#vertices}.
	 */
	indices: Uint32Array;

	/**
	 * Whether a triangle stops a body from behind as well as from its front.
	 *
	 * The built-in physics stops a body from a triangle's **front** only:
	 * the side its three vertices `v0`, `v1`, `v2` run round
	 * `(v1 - v0) × (v2 - v0)` towards. {@link TriangleMesh3d.fromMesh} takes
	 * every triangle's front from the model as it is drawn, so a level stops
	 * a character from where it is seen, and lets back in one that got
	 * behind a wall. Set it for a mesh written by hand whose triangles do not all
	 * face the same way, or for a thin sheet reached from both sides.
	 *
	 * `@melonjs/rapier3d-adapter` stops a body from both sides whatever this
	 * says.
	 * @default false
	 * @example
	 * // a sheet of cloth, a sign, a fence: walked up to from either side
	 * const fence = TriangleMesh3d.fromMesh(fenceModel);
	 * fence.backfaceCollision = true;
	 * fenceModel.bodyDef = { type: "static", shapes: [fence] };
	 */
	backfaceCollision = false;

	/**
	 * `-1` when the fronts are the other way round: a shape baked from a
	 * mirrored model (see {@link TriangleMesh3d.fromMesh}).
	 * @ignore
	 * @internal
	 */
	_frontSign = 1;

	/**
	 * the shape type (used internally)
	 * @default "TriangleMesh3d"
	 */
	type = "TriangleMesh3d";

	/** Optional per-shape collision settings (see {@link Body#addShape}). */
	declare collisionType?: number;
	declare collisionMask?: number;
	/** `false` takes this shape out of collision without removing it */
	declare isActive?: boolean;
	/** `true` reports contacts but skips the position correction */
	declare isTrigger?: boolean;

	/**
	 * @ignore
	 * @internal
	 */
	_bounds: Bounds;
	/**
	 * @ignore
	 * @internal
	 */
	_bounds3d: AABB3d;

	/**
	 * @param vertices - the vertices, `[x, y, z, ...]`
	 * @param indices - three vertex indices per triangle; consecutive
	 * triples of vertices when omitted
	 * @throws {Error} when there is not a whole number of vertices, or an
	 * index names a vertex that is not there
	 */
	constructor(vertices: ArrayLike<number>, indices?: ArrayLike<number>) {
		if (vertices.length % 3 !== 0) {
			throw new Error(
				`TriangleMesh3d: vertices must be x, y, z triples (got ${vertices.length} numbers)`,
			);
		}
		const count = vertices.length / 3;
		const idx =
			indices ??
			Array.from({ length: count - (count % 3) }, (_v, i) => {
				return i;
			});
		if (idx.length % 3 !== 0) {
			throw new Error(
				`TriangleMesh3d: indices must come in threes, one per triangle (got ${idx.length})`,
			);
		}
		for (let i = 0; i < idx.length; i++) {
			const k = idx[i];
			if (!Number.isInteger(k) || k < 0 || k >= count) {
				throw new Error(
					`TriangleMesh3d: index ${k} names no vertex (there are ${count})`,
				);
			}
		}
		this.pos = new Vector3d();
		this.vertices = Float32Array.from(vertices);
		this.indices = Uint32Array.from(idx);
		this._bounds = new Bounds();
		this._bounds3d = new AABB3d();
	}

	/**
	 * A triangle mesh of a {@link Mesh} as it is drawn, relative to its `pos`:
	 * through its transform, scale and handedness, so a body given it collides
	 * with what is seen. A physics engine that turns the body turns it from
	 * there.
	 * @param mesh - the mesh, a glTF part included
	 * @returns a new TriangleMesh3d
	 * @example
	 * // every part of a loaded glTF level, as a static body of its own
	 * for (const part of level.getChildByType(Mesh)) {
	 *     part.bodyDef = { type: "static", shapes: [TriangleMesh3d.fromMesh(part)] };
	 * }
	 */
	static fromMesh(mesh: MeshGeometrySource): TriangleMesh3d {
		const indices = mesh._indicesOriginal ?? mesh.indices;
		const shape = new TriangleMesh3d(bakeMeshVertices(mesh), indices);
		// A model's triangles face out of it by `(v1 - v0) × (v2 - v0)` in
		// its own space. Baking mirrors that space when the whole map from
		// it has a negative determinant, and in a mirror that product points
		// into the model: note it, so that the shape's fronts are the
		// model's, with its triangles left in the order they were loaded in.
		shape._frontSign = bakeMirrors(mesh) ? -1 : 1;
		return shape;
	}

	/** the number of triangles */
	get triangleCount(): number {
		return this.indices.length / 3;
	}

	/**
	 * translate this shape by the given offset
	 * @param x - x offset, or a vector carrying the whole offset
	 * @param [y] - y offset
	 * @param [z] - z offset
	 * @returns this shape, for chaining
	 */
	shift(x: number | Vector3d, y = 0, z = 0) {
		if (typeof x === "object") {
			this.pos.add(x);
		} else {
			this.pos.set(this.pos.x + x, this.pos.y + y, this.pos.z + z);
		}
		return this;
	}

	/**
	 * the 3D bounds of this shape, in the body's local space
	 * @param [out] - an existing AABB3d to write into, to avoid allocating
	 * @returns the 3D bounds
	 */
	getBounds3d(out?: AABB3d): AABB3d {
		return boundsOfVertices(this.vertices, this.pos, out ?? new AABB3d());
	}

	/**
	 * the 2D XY footprint of this shape (see {@link Box3d#getBounds})
	 * @returns the XY footprint
	 */
	getBounds(): Bounds {
		const b = this.getBounds3d(this._bounds3d);
		this._bounds.setMinMax(b.min.x, b.min.y, b.max.x, b.max.y);
		return this._bounds;
	}

	/**
	 * true if the box around this shape contains the given point: the same
	 * question a {@link Box3d} answers, asked of this shape's 3D bounds. A
	 * mesh is a skin of triangles with no inside to be in, so its bounds are
	 * what a point is tested against; it is what {@link Body#contains} asks
	 * of each of a body's shapes, with `z` left at `0`.
	 *
	 * The bounds are measured from the vertices at each call.
	 * @param x - point x, or a vector carrying the whole point
	 * @param [y] - point y
	 * @param [z] - point z
	 * @returns true when the point is within the bounds, edges included
	 * @example
	 * // is the marker anywhere over, in or under the terrain's extent?
	 * const terrain = TriangleMesh3d.fromMesh(ground);
	 * if (terrain.contains(marker.pos.x - ground.pos.x, marker.pos.y - ground.pos.y, 0)) {
	 *     // ...
	 * }
	 */
	contains(x: number | Vector3d, y = 0, z = 0): boolean {
		const isVector = typeof x === "object";
		const px = isVector ? x.x : x;
		const py = isVector ? x.y : y;
		const pz = isVector ? x.z : z;
		const b = this.getBounds3d(this._bounds3d);
		return (
			px >= b.min.x &&
			px <= b.max.x &&
			py >= b.min.y &&
			py <= b.max.y &&
			pz >= b.min.z &&
			pz <= b.max.z
		);
	}

	/**
	 * The axis-aligned box around this shape: what the built-in physics
	 * tests in its place against anything but a {@link Sphere} or a
	 * {@link Capsule3d}, which meet its triangles.
	 * @param [out] - an existing Box3d to write into, to avoid allocating
	 * @returns the box: `out`, or a new Box3d
	 */
	toBox3d(out?: Box3d): Box3d {
		return boxOf(this.getBounds3d(this._bounds3d), out);
	}

	/**
	 * clone this shape
	 * @returns a new TriangleMesh3d
	 */
	clone(): TriangleMesh3d {
		const copy = new TriangleMesh3d(this.vertices, this.indices);
		copy.pos.set(this.pos.x, this.pos.y, this.pos.z);
		copy.backfaceCollision = this.backfaceCollision;
		copy._frontSign = this._frontSign;
		return copy;
	}
}

/**
 * The Box3d spanning a 3D bounds.
 * @param b - the bounds
 * @param [out] - an existing Box3d to write into, to avoid allocating
 * @returns the box: `out`, or a new Box3d
 * @ignore
 */
export function boxOf(b: AABB3d, out?: Box3d): Box3d {
	const x = (b.min.x + b.max.x) / 2;
	const y = (b.min.y + b.max.y) / 2;
	const z = (b.min.z + b.max.z) / 2;
	const width = b.max.x - b.min.x;
	const height = b.max.y - b.min.y;
	const depth = b.max.z - b.min.z;
	return out !== undefined
		? out.setShape(x, y, z, width, height, depth)
		: new Box3d(x, y, z, width, height, depth);
}
