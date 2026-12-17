import type { Box3d } from "../../geometries/box3d.ts";
import type { Capsule3d } from "../../geometries/capsule3d.ts";
import { rayThroughMesh } from "../../geometries/meshtree.ts";
import { Point } from "../../geometries/point.ts";
import { rayBox, rayTrianglesHit } from "../../geometries/ray3d.ts";
import type { Rect } from "../../geometries/rectangle.ts";
import { Sphere } from "../../geometries/sphere.ts";
import type { TriangleMesh3d } from "../../geometries/trianglemesh3d.ts";
import { warnOnce } from "../../lang/console.js";
import type { ObservableVector3d } from "../../math/observableVector3d.ts";
import { Quaternion } from "../../math/quaternion.ts";
import { Vector2d } from "../../math/vector2d.ts";
import { Vector3d } from "../../math/vector3d.ts";
import type Renderable from "../../renderable/renderable.js";
import state from "../../state/state.ts";
import type { XYPoint } from "../../utils/types.ts";
import type {
	AdapterCapabilities,
	AdapterOptions,
	BodyDefinition,
	BodyShape,
	PhysicsAdapter,
	PhysicsAdapterClass,
	RaycastHit,
	RaycastHit3d,
	RaycastOptions,
} from "../adapter.ts";
import type { Bounds } from "../bounds.ts";
import { AABB3d } from "../broadphase/aabb3d.ts";
import type World from "../world.js";
import { raycastQuery } from "./2d/raycast.ts";
import { anchorOffsetX, anchorOffsetY } from "./2d/sat.ts";
import { boxOfMesh } from "./3d/sat3d.ts";
import Body from "./body.js";
import Detector from "./detector.js";

/**
 * The body of a renderable this adapter manages. `Renderable#body` is the
 * portable `PhysicsBody`, as another adapter puts a body of its own there:
 * here it is the built-in `Body`, and this is where that is checked.
 * @param renderable - a renderable with a body of this adapter
 * @returns its body
 */
function bodyOf(renderable: Renderable): Body {
	const body = renderable.body;
	if (body instanceof Body) {
		return body;
	}
	throw new TypeError("BuiltinAdapter: this renderable has no built-in body");
}

// the axis the built-in bodies turn about, and a scratch for setRotation
const _AXIS_Z = new Vector3d(0, 0, 1);

/** where the warnings about the built-in's 3D limits point to */
const FULL_3D = "For bodies that turn in 3D, use @melonjs/rapier3d-adapter.";
const _rotScratch = new Vector3d();

/** world-space AABB scratch for `raycast3d`; never escapes the call */
const _rayBox = new AABB3d();

/** scratch for one shape's bounds in `worldBox3d`; never escapes it */
const _shapeBounds = new AABB3d();

/** the face a ray enters a box through, for `raycast3d`; never escapes it */
const _rayNormal = { x: 0, y: 0, z: 0 };

/**
 * Fill `out` with the world-space AABB of a renderable's 3D shapes, unioned:
 * a {@link Box3d}, a {@link Sphere}, a {@link Capsule3d} and a
 * {@link TriangleMesh3d} (a `ConvexHull3d` is stored as a `Box3d`). Returns
 * `false` when the renderable has no body, or a body with no 3D shape in it —
 * those keep the bounding-sphere path, so no existing `raycast3d` result
 * changes.
 *
 * A sphere and a capsule contribute the AABB that contains them, and a mesh
 * the box around its triangles: a ray is answered by a level's bounding box,
 * not by its surface. A body that is nothing but ONE sphere is measured
 * exactly instead, by {@link worldSphere}, which the ray tries first; this
 * box is what a body mixing shapes, or carrying several spheres, degrades to.
 *
 * A shape's world position follows the same convention the SAT narrowphase
 * uses: the renderable's absolute position plus the shape's local offset.
 * @param renderable - the candidate to measure
 * @param cx - the renderable's absolute x
 * @param cy - the renderable's absolute y
 * @param cz - the renderable's absolute z
 * @param out - scratch AABB to fill; only written when this returns `true`
 * @param [meshes=true] - `false` to leave the meshes out: a ray is answered
 * by their triangles (see {@link rayMeshes})
 */
function worldBox3d(
	renderable: Renderable,
	cx: number,
	cy: number,
	cz: number,
	out: AABB3d,
	meshes = true,
): boolean {
	// `renderable.body` is the PORTABLE handle, and this is the builtin
	// adapter, so narrow to the concrete type rather than asserting it. The
	// cast this replaces only existed because `Renderable.body` was `any`;
	// `instanceof` is both safe and more correct, since a body belonging to
	// another adapter now reports no hit instead of being read as one.
	const body = renderable.body;
	if (!(body instanceof Body) || !body.hasDepth) {
		return false;
	}
	// the same frame the narrowphase measures in, so a ray hits a body where
	// it actually collides rather than where its raw `pos` is
	const anchor = anchorOffset(renderable);
	const ox = cx - anchor.x;
	const oy = cy - anchor.y;
	let found = false;
	const shapes = body.shapes as unknown as {
		type: string;
		isActive?: boolean;
	}[];
	for (let i = 0, len = shapes.length; i < len; i++) {
		const shape = shapes[i];
		// an inactive shape is out of collision, and raycast3d is a collision
		// query — skip it rather than let it contribute a depth extent (#1590)
		if (shape.isActive === false) continue;
		// each shape's own 3D bounds, in the body's space: a box's, the box
		// around a sphere or a capsule, and for a mesh the box that stands in
		// for it (kept by the narrowphase, where measuring it is not free)
		let bounds: AABB3d;
		switch (shape.type) {
			case "Box3d":
				bounds = (shape as unknown as Box3d).getBounds3d(_shapeBounds);
				break;
			case "Capsule3d":
				bounds = (shape as unknown as Capsule3d).getBounds3d(_shapeBounds);
				break;
			case "Sphere":
				// a copy: a sphere hands back its own bounds, and they are
				// moved below
				_shapeBounds.addAABB((shape as unknown as Sphere).getBounds(), true);
				bounds = _shapeBounds;
				break;
			case "TriangleMesh3d":
				if (!meshes) continue;
				bounds = boxOfMesh(shape as unknown as TriangleMesh3d).getBounds3d(
					_shapeBounds,
				);
				break;
			default:
				continue;
		}
		// to where the body is, then joined to the others: the first one is
		// copied
		out.addAABB(bounds.translate(ox, oy, cz), !found);
		found = true;
	}
	return found;
}

/**
 * Just past the end of a segment: a triangle is met up to its end, the end
 * included, and the walk over triangles stops short of the limit it is given.
 */
const RAY_END = 1 + 1e-12;

/** the normal of the triangle {@link rayMeshes} found; never escapes `raycast3d` */
const _meshNormal = { x: 0, y: 0, z: 0 };

/**
 * Where a segment first meets the triangles of a renderable's
 * {@link TriangleMesh3d} shapes, on the side a body collides with: a mesh
 * stops a sphere or a capsule that comes to its front, and one that comes
 * from behind only with {@link TriangleMesh3d#backFaceCollision}, and a ray
 * is answered the same way.
 *
 * A shape is placed as the narrowphase places it: the renderable's absolute
 * position, less its anchor, plus the shape's own offset.
 * @param renderable - the candidate
 * @param cx - the renderable's absolute x
 * @param cy - the renderable's absolute y
 * @param cz - the renderable's absolute z
 * @param fx - where the segment starts: its x
 * @param fy - its y
 * @param fz - its z
 * @param dx - from its start to its end: along x
 * @param dy - along y
 * @param dz - along z
 * @param limit - ignore a hit at or beyond this fraction of the segment
 * @returns the fraction of the segment at the hit, with its normal left in
 * `_meshNormal`; `-1` when the meshes are missed, `-2` when the renderable
 * has no active mesh shape at all
 */
function rayMeshes(
	renderable: Renderable,
	cx: number,
	cy: number,
	cz: number,
	fx: number,
	fy: number,
	fz: number,
	dx: number,
	dy: number,
	dz: number,
	limit: number,
): number {
	const body = renderable.body;
	if (!(body instanceof Body) || !body.hasDepth) {
		return -2;
	}
	const shapes = body.shapes as unknown as {
		type: string;
		isActive?: boolean;
	}[];
	let anchor: { x: number; y: number } | undefined;
	let best = limit;
	let found = -2;
	for (let i = 0, len = shapes.length; i < len; i++) {
		if (shapes[i].type !== "TriangleMesh3d" || shapes[i].isActive === false) {
			continue;
		}
		const mesh = shapes[i] as unknown as TriangleMesh3d;
		if (found === -2) {
			found = -1;
		}
		anchor ??= anchorOffset(renderable);
		// the segment, in the mesh's own space
		const ox = fx - (cx - anchor.x + mesh.pos.x);
		const oy = fy - (cy - anchor.y + mesh.pos.y);
		const oz = fz - (cz + mesh.pos.z);
		const twoSided = mesh.backFaceCollision;
		const front = mesh._frontSign === -1 ? -1 : 1;
		const v = mesh.vertices;
		const idx = mesh.indices;
		// through the mesh's tree: the triangles along the segment only
		const triangle = rayThroughMesh(
			mesh,
			ox,
			oy,
			oz,
			dx,
			dy,
			dz,
			best,
			twoSided ? 0 : front,
		);
		if (triangle < 0) {
			continue;
		}
		best = rayTrianglesHit[0];
		found = best;
		// the triangle's normal, turned to the side the ray came to
		const a = idx[triangle * 3] * 3;
		const b = idx[triangle * 3 + 1] * 3;
		const c = idx[triangle * 3 + 2] * 3;
		const e1x = v[b] - v[a];
		const e1y = v[b + 1] - v[a + 1];
		const e1z = v[b + 2] - v[a + 2];
		const e2x = v[c] - v[a];
		const e2y = v[c + 1] - v[a + 1];
		const e2z = v[c + 2] - v[a + 2];
		let nx = e1y * e2z - e1z * e2y;
		let ny = e1z * e2x - e1x * e2z;
		let nz = e1x * e2y - e1y * e2x;
		const length = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
		const toward = nx * dx + ny * dy + nz * dz > 0 ? -1 : 1;
		nx = (nx / length) * toward;
		ny = (ny / length) * toward;
		nz = (nz / length) * toward;
		_meshNormal.x = nx;
		_meshNormal.y = ny;
		_meshNormal.z = nz;
	}
	return found;
}

/** reusable world-space sphere for `raycast3d`; never escapes it */
const _raySphere = { x: 0, y: 0, z: 0, r: 0 };

/**
 * Fill `out` with the world-space centre and radius of a renderable's body
 * when that body is exactly ONE active {@link Sphere}, and return `true`.
 *
 * Worth its own path because the ray test for a sphere is exact and cheap —
 * the generic fallback below already solves ray-vs-sphere, it just solves it
 * against the renderable's 2D bounds half-diagonal, which for a sphere body
 * is the wrong radius about the wrong centre. A body carrying several shapes,
 * or mixing a sphere with a {@link Box3d}, returns `false` here and is
 * measured as the unioned AABB instead: one sphere cannot stand in for two.
 * @param renderable - the candidate to measure
 * @param cx - the renderable's absolute x
 * @param cy - the renderable's absolute y
 * @param cz - the renderable's absolute z
 * @param out - scratch sphere to fill; only written when this returns `true`
 */
function worldSphere(
	renderable: Renderable,
	cx: number,
	cy: number,
	cz: number,
	out: typeof _raySphere,
): boolean {
	// `renderable.body` is the PORTABLE handle, and this is the builtin
	// adapter, so narrow to the concrete type rather than asserting it. The
	// cast this replaces only existed because `Renderable.body` was `any`;
	// `instanceof` is both safe and more correct, since a body belonging to
	// another adapter now reports no hit instead of being read as one.
	const body = renderable.body;
	if (!(body instanceof Body) || !body.hasDepth) {
		return false;
	}
	const shapes = body.shapes as unknown as {
		type: string;
		isActive?: boolean;
		pos: { x: number; y: number; z: number };
		radius: number;
	}[];
	let only: (typeof shapes)[number] | undefined;
	for (let i = 0, len = shapes.length; i < len; i++) {
		const shape = shapes[i];
		if (shape.isActive === false) continue;
		if (shape.type !== "Sphere" || only !== undefined) {
			return false;
		}
		only = shape;
	}
	if (only === undefined) {
		return false;
	}
	// the same frame the narrowphase measures in; see `worldBox3d`
	const anchor = anchorOffset(renderable);
	out.x = cx - anchor.x + only.pos.x;
	out.y = cy - anchor.y + only.pos.y;
	out.z = cz + only.pos.z;
	out.r = Math.abs(only.radius);
	return true;
}

/** scratch for `anchorOffset`; never escapes its callers */
const _anchor = { x: 0, y: 0 };

/**
 * How far a renderable's drawn frame sits from its `pos`, per axis.
 *
 * The narrowphase measures collision shapes from the frame the renderable
 * DRAWS in, which `anchorPoint` shifts by `-size * anchorPoint`, so anything
 * reporting or querying that geometry has to use the same frame or it reads a
 * body half its own size away from where it collides.
 *
 * `applyAnchorTransform === false` is the renderable saying it draws at `pos`
 * with no anchor shift at all, which is what `preDraw` itself reads: a
 * `GLTFModel` sets it outright, and a `Mesh` clears it on the `Camera3d`
 * world-space path, both because they place themselves by their own transform
 * and pivot about their model origin rather than a bounds box. `Number.isFinite`
 * guards a `Container`'s default size of `Infinity`, where `Infinity * 0` would
 * yield `NaN` and poison every position derived from it.
 * @param renderable - the renderable to measure
 * @returns the x and y offsets to subtract, both zero for a corner anchor
 */
function anchorOffset(renderable: Renderable): { x: number; y: number } {
	_anchor.x = anchorOffsetX(renderable);
	_anchor.y = anchorOffsetY(renderable);
	return _anchor;
}

/**
 * Whether one of a renderable's body shapes meets a box in the world, each by
 * the box round it, placed where the collision detector places it. The shapes
 * may reach beyond the renderable, as a level kept in a small one does. A
 * shape with `isActive === false` is out of collision, and left out.
 * @param renderable - the candidate
 * @param bounds - the box, in the world
 * @returns `false` as well for a renderable with no shape to measure
 */
function bodyOverlaps(renderable: Renderable, bounds: Bounds): boolean {
	const body = renderable.body;
	if (!(body instanceof Body) || body.shapes.length === 0) {
		return false;
	}
	let x = renderable.pos.x - anchorOffsetX(renderable);
	let y = renderable.pos.y - anchorOffsetY(renderable);
	// (one taken out of its container mid-step has none, as in the detector)
	const ancestor = renderable.ancestor as
		| { getAbsolutePosition(): XYPoint }
		| undefined;
	if (ancestor) {
		const abs = ancestor.getAbsolutePosition();
		x += abs.x;
		y += abs.y;
	}
	// the box, in the body's space
	const left = bounds.left - x;
	const top = bounds.top - y;
	const right = bounds.right - x;
	const bottom = bounds.bottom - y;
	for (const shape of body.shapes) {
		if ((shape as { isActive?: boolean }).isActive === false) {
			continue;
		}
		if (shape instanceof Point) {
			if (
				shape.x >= left &&
				shape.x <= right &&
				shape.y >= top &&
				shape.y <= bottom
			) {
				return true;
			}
			continue;
		}
		// every other shape has one, in 2D or 3D (a Sphere's), read the same
		const b = shape.getBounds();
		if (
			b.right >= left &&
			b.left <= right &&
			b.bottom >= top &&
			b.top <= bottom
		) {
			return true;
		}
	}
	return false;
}

/**
 * Default {@link PhysicsAdapter} that wraps melonJS's native SAT-based
 * physics. Owns the active body set, the {@link Detector}, gravity, and
 * the simulation step. Returns the legacy {@link Body} class as its body
 * handle so existing property-based game code (`body.vel.x = 5`,
 * `body.isStatic = true`) keeps working unchanged.
 *
 * Instantiated by default during `Application` construction; user code
 * only touches this directly when explicitly wiring it, for example with
 * another gravity:
 * `new Application(w, h, { physic: await BuiltinAdapter.create({ gravity }) })`.
 * @category Physics
 */
export default class BuiltinAdapter implements PhysicsAdapter {
	/**
	 * Short adapter identifier exposed as `world.physic`. Lets user code
	 * branch on the active physics implementation without importing the
	 * concrete adapter class.
	 */
	readonly physicLabel = "builtin";

	/**
	 * Advertised capabilities; user code may branch on these.
	 */
	readonly capabilities: AdapterCapabilities = {
		constraints: false,
		continuousCollisionDetection: false,
		sleepingBodies: false,
		raycasts: true,
		raycasts3d: true,
		// bodies move along Z (velZ, forceZ); they turn about Z only
		bodies3d: true,
		velocityLimit: true,
		isGrounded: true,
	};

	/**
	 * World gravity. Mutate to change at runtime. A {@link Vector3d} given
	 * here (or as the `gravity` option) also pulls along the depth axis, its
	 * `z` added to each body's `forceZ` as `x` and `y` are to its `force`.
	 * @default <0, 0.98>
	 */
	gravity: Vector2d;

	/**
	 * Active physics bodies in this simulation.
	 */
	readonly bodies: Set<Body> = new Set();

	/**
	 * Collision detector instance, created in {@link init}.
	 */
	detector!: Detector;

	/**
	 * Back-reference to the owning world, set in {@link init}.
	 */
	private world!: World;

	/**
	 * Resolves once the adapter can be constructed. The built-in solver is plain JavaScript, loaded with melonJS, so this resolves
	 * at once; it is here so every adapter has the same
	 * {@link PhysicsAdapterClass} API, and code written as
	 * `await BuiltinAdapter.create()` reads the same as for one that loads
	 * WebAssembly first.
	 * @returns a resolved promise
	 */
	static load(): Promise<void> {
		return Promise.resolve();
	}

	/**
	 * Create an adapter, the same way for every adapter: wait for
	 * {@link BuiltinAdapter.load}, then construct it. Here that is the same as
	 * `new BuiltinAdapter(options)`, which stays supported.
	 * @param options - the constructor's options
	 * @returns the new adapter, an instance of the class `create` is called on
	 * @example
	 * const app = new Application(800, 600, {
	 *     physic: await BuiltinAdapter.create(),
	 * });
	 */
	static async create<T extends PhysicsAdapter>(
		this: PhysicsAdapterClass<T, AdapterOptions>,
		options?: AdapterOptions,
	): Promise<T> {
		await this.load();
		return new this(options);
	}

	constructor(options: AdapterOptions = {}) {
		// kept as given: a Vector3d's z pulls along the depth axis (see step)
		this.gravity = (options.gravity ?? new Vector2d(0, 0.98)) as Vector2d;
	}

	init(world: World): void {
		this.world = world;
		this.detector = new Detector(world);
	}

	destroy(): void {
		this.bodies.clear();
	}

	step(dt: number): void {
		const isPaused = state.isPaused();
		// open the per-frame collision diff so the detector can synthesize
		// start/end events on top of SAT's frame-by-frame overlap reports
		this.detector.beginFrame();
		// iterate through all bodies
		// Clear every body's record of which directions it was pushed out of
		// immovable geometry in, BEFORE any of them is stepped.
		//
		// A separate pass rather than the head of the loop below, because that
		// interleaves clearing with resolution: a body's pass reads the record
		// of each body it collides with, and for those it has not reached yet
		// that would still hold the previous step's value. The same scene then
		// settles differently depending on the order bodies were added in.
		//
		// Cleared here rather than in `body.update()` so that bodies the loop
		// skips (static, paused, off-screen) are cleared too: those are still
		// reachable as the *other* side of a contact resolved from a simulated
		// body's pass.
		for (const body of this.bodies) {
			body.immovableBlock = 0;
		}
		for (const body of this.bodies) {
			const ancestor = body.ancestor;
			if (!body.isStatic && ancestor) {
				// if the game is not paused, and ancestor can be updated
				if (
					!(isPaused && !ancestor.updateWhenPaused) &&
					(ancestor.inViewport || ancestor.alwaysUpdate)
				) {
					this.applyGravity(body);
					// `Body.update` is documented `@protected` in body.js
					// JSDoc, but the adapter is its sole legitimate caller
					// (the adapter step IS what advances the body). The
					// JSDoc also documents a `dt` param the runtime ignores
					// (it uses `timer.tick` instead); we pass it through
					// anyway for future compatibility / legibility.
					// @ts-expect-error -- @protected method called from the adapter that owns the body lifecycle
					if (body.update(dt)) {
						ancestor.isDirty = true;
					}
					this.detector.collisions(ancestor);
				}
			}
			// Always clear the force accumulator each step — even for static
			// bodies, out-of-viewport bodies, and paused bodies. Otherwise a
			// stray applyForce call would leak indefinitely and fire as a
			// surprise impulse when the body becomes simulatable again.
			//
			// `forceZ` is part of that accumulator and MUST be cleared with it:
			// left out, a single frame of input keeps accelerating the body
			// along z forever, because callers set the force per-frame while a
			// key is held and rely on this reset to stop.
			//
			// Guarded because `detector.collisions()` above dispatches user
			// collision handlers, and one of those may have destroyed this very
			// body (`Renderable.destroy()` releases `force` to the pool and
			// leaves it undefined). A body torn down mid-step has no
			// accumulator left to clear.
			if (body.force !== undefined) {
				body.force.set(0, 0);
				body.forceZ = 0;
			}
		}
		// fire onCollisionEnd for pairs that separated this step
		this.detector.endFrame();
	}

	syncFromPhysics(): void {
		// No-op: BuiltinAdapter mutates `renderable.pos` directly during
		// `step` via `body.update(dt)`, so there is nothing to copy back
		// after the step.
	}

	addBody(renderable: Renderable, def: BodyDefinition): Body {
		// Returns the legacy `Body` class as the body handle; the field
		// is also written to `renderable.body` so property-based code
		// keeps working.
		//
		// Two entry points converge here:
		// 1. Explicit (preferred): `world.adapter.addBody(this, { type: "dynamic", shapes: [...] })`
		// 2. Legacy migration: `this.body = new Body(this, shapes)` already
		//    created a body but it wasn't registered with the adapter yet;
		//    we register the existing instance and map any supplied def
		//    fields onto it.
		//
		// Pick ONE registration path per body. Calling `addBody` twice on
		// the same renderable after it's already adapter-managed throws —
		// the second call is a programming error.
		let body = renderable.body as Body | undefined;
		const isAlreadyAdapterManaged =
			body instanceof Body && this.bodies.has(body);
		if (isAlreadyAdapterManaged) {
			throw new Error(
				"BuiltinAdapter.addBody: renderable is already adapter-managed. " +
					"Use adapter.updateShape() / property mutation / adapter.removeBody() " +
					"first if you need to change the body.",
			);
		}
		if (!(body instanceof Body)) {
			body = new Body(renderable, def.shapes);
			renderable.body = body;
		} else if (def.shapes.length > 0) {
			// legacy-bridge path: replace existing shapes if the def
			// provides them (otherwise keep what the user already built).
			// `body.shapes` is typed in body.js as a union that includes a
			// scalar `Point` variant — never used at runtime, but TS sees
			// it so `.length` doesn't narrow. Cast to the array form.
			(body.shapes as BodyShape[]).length = 0;
			body.getBounds().clear();
			// `addShape` only ever raises `hasDepth`, so it is cleared with the
			// shapes or a body that drops its last Box3d / Sphere would keep
			// resolving along z. Read-only to users; cast as for `shapes`.
			(body as { hasDepth: boolean }).hasDepth = false;
			for (const s of def.shapes) {
				body.addShape(s);
			}
		}
		// map portable BodyDefinition fields onto Body properties
		body.setStatic(def.type === "static");
		if (typeof def.collisionType === "number") {
			body.collisionType = def.collisionType;
		}
		if (typeof def.collisionMask === "number") {
			body.collisionMask = def.collisionMask;
		}
		if (def.frictionAir !== undefined) {
			if (typeof def.frictionAir === "number") {
				body.setFriction(def.frictionAir, def.frictionAir);
			} else {
				body.setFriction(def.frictionAir.x, def.frictionAir.y);
			}
		}
		if (typeof def.restitution === "number") {
			body.bounce = def.restitution;
		}
		if (typeof def.density === "number") {
			body.mass = def.density;
		}
		if (typeof def.gravityScale === "number") {
			body.gravityScale = def.gravityScale;
		}
		if (def.maxVelocity !== undefined) {
			body.setMaxVelocity(def.maxVelocity.x, def.maxVelocity.y);
		}
		if (def.isSensor === true) {
			body.isSensor = true;
		}
		this.bodies.add(body);
		return body;
	}

	removeBody(renderable: Renderable): void {
		const body = renderable.body;
		if (body instanceof Body) {
			this.bodies.delete(body);
		}
	}

	/**
	 * The built-in physics has no joints (`capabilities.constraints` is
	 * `false`): always returns `null`, which makes {@link World#addJoint}
	 * throw.
	 * @returns `null`
	 */
	addJoint(): null {
		return null;
	}

	/**
	 * Does nothing: the built-in physics has no joints to remove.
	 */
	removeJoint(): void {}

	updateShape(renderable: Renderable, shapes: BodyShape[]): void {
		const body = renderable.body;
		if (!(body instanceof Body)) {
			return;
		}
		// clear existing shapes, then add new ones. `body.shapes` is
		// typed too widely (see `addBody`); cast to the array form.
		(body.shapes as BodyShape[]).length = 0;
		body.getBounds().clear();
		// see `addBody`: cleared with the shapes, raised again by `addShape`
		(body as { hasDepth: boolean }).hasDepth = false;
		for (const s of shapes) {
			body.addShape(s);
		}
	}

	getVelocity(renderable: Renderable, out?: Vector2d): Vector2d {
		const body = renderable.body as Body | undefined;
		const target = out ?? new Vector2d();
		// after removeBody the body reference may still dangle on the
		// renderable — return zero so the behaviour matches adapters that
		// fully forget the body (e.g. MatterAdapter clears its bodyMap).
		if (!body || !this.bodies.has(body)) {
			return target.set(0, 0);
		}
		return target.set(body.vel.x, body.vel.y);
	}

	setVelocity(renderable: Renderable, v: Vector2d | Vector3d): void {
		// a Vector3d also sets the velocity along the depth axis; a Vector2d
		// has no `z`, which leaves it as it was
		bodyOf(renderable).setVelocity(v.x, v.y, (v as Vector3d).z);
	}
	getVelocity3d(renderable: Renderable, out?: Vector3d): Vector3d {
		const body = renderable.body as Body | undefined;
		const target = out ?? new Vector3d();
		// see getVelocity: a removed body reads as still
		if (!body || !this.bodies.has(body)) {
			return target.set(0, 0, 0);
		}
		return target.set(body.vel.x, body.vel.y, body.velZ);
	}

	applyForce(
		renderable: Renderable,
		force: Vector2d | Vector3d,
		point?: Vector2d | Vector3d,
	): void {
		// When `point` is provided and differs from the body's centroid,
		// `Body.applyForce`'s 4-arg form generates a torque from the lever
		// arm (`τ = r × F`). The 2-arg call (no point) preserves the
		// pre-angular behavior exactly: just accumulate into the linear
		// force vector.
		const body = bodyOf(renderable);
		if (point) {
			body.applyForce(force.x, force.y, point.x, point.y);
		} else {
			body.applyForce(force.x, force.y);
		}
		// a Vector3d also pushes along the depth axis; the built-in bodies
		// turn about Z only, so a point adds no turn from it
		const fz = (force as Vector3d).z;
		if (typeof fz === "number") {
			body.forceZ += fz;
		}
	}

	applyImpulse(renderable: Renderable, impulse: Vector2d | Vector3d): void {
		// impulse = mass * dv  →  dv = impulse / mass. A Vector3d also kicks
		// along the depth axis; a Vector2d has no `z`, which leaves it alone
		bodyOf(renderable).applyImpulse(
			impulse.x,
			impulse.y,
			(impulse as Vector3d).z,
		);
	}

	/**
	 * Move a renderable and its body. A {@link Vector3d} also sets the depth
	 * of a body that lives in 3D, one with a {@link Box3d}, {@link Sphere} or
	 * other 3D shape; a flat body keeps its depth, which in a 2D game is its
	 * draw order, whatever it is given. So `setPosition(bullet, gun.pos)`
	 * (a renderable's `pos` is a 3D vector at run time) moves a flat bullet
	 * without moving it in front of or behind anything.
	 * @param renderable - the body's renderable
	 * @param p - the new position, in `renderable.pos` space
	 */
	setPosition(renderable: Renderable, p: Vector2d | Vector3d): void {
		const z = (p as Vector3d).z;
		const body = renderable.body as Body | undefined;
		// ONE write: every write to `pos` recomputes the renderable's bounds,
		// so x, y and depth one by one would cost three, on a call a game may
		// make for every kinematic body every frame. Straight to `pos` rather
		// than through `renderable.setPosition`, which a game may override to
		// call this. `pos` is declared `Vector2d` up the shape chain but is
		// really an `ObservableVector3d` (melonjs/melonJS#817).
		(renderable.pos as unknown as ObservableVector3d).set(
			p.x,
			p.y,
			typeof z === "number" && body?.hasDepth === true ? z : renderable.depth,
		);
	}

	setAngle(renderable: Renderable, angle: number): void {
		// Under BuiltinAdapter the rotation is *visual only* — SAT
		// collisions remain axis-aligned against the original shapes —
		// but the renderable's `currentTransform` is updated so the
		// sprite rotates correctly.
		bodyOf(renderable).setAngle(angle);
	}

	getAngle(renderable: Renderable): number {
		return bodyOf(renderable).angle;
	}
	/**
	 * The body's orientation: its turn about Z, the only one the built-in
	 * bodies have.
	 * @param renderable - the body's renderable
	 * @param [out] - the quaternion to write into
	 * @returns the turn about Z, as a quaternion
	 */
	getRotation(renderable: Renderable, out?: Quaternion): Quaternion {
		const angle = (renderable.body as Body | undefined)?.angle ?? 0;
		return (out ?? new Quaternion()).identity().rotate(angle, _AXIS_Z);
	}
	/**
	 * Turn the body to an orientation. The built-in bodies turn about Z
	 * only, so the part of `q` about Z is applied (the turn that takes +X
	 * to where `q` takes it, seen down Z) and the rest is left out.
	 * @param renderable - the body's renderable
	 * @param q - the orientation
	 */
	setRotation(renderable: Renderable, q: Quaternion): void {
		// a turn with a part about X or Y: say once what is left out
		if (Math.abs(q.x) > 1e-6 || Math.abs(q.y) > 1e-6) {
			warnOnce(
				`melonJS: the built-in physics turns bodies about Z only, so setRotation() keeps the part of a turn about Z. ${FULL_3D}`,
			);
		}
		q.apply(_rotScratch.set(1, 0, 0));
		const planar =
			_rotScratch.x * _rotScratch.x + _rotScratch.y * _rotScratch.y;
		// a turn that takes +X (all but float noise) along Z has no part
		// about Z, and neither has one that is not a number: the angle stays
		if (!(planar >= 1e-12) || !Number.isFinite(planar)) {
			return;
		}
		bodyOf(renderable).setAngle(Math.atan2(_rotScratch.y, _rotScratch.x));
	}
	/**
	 * The body's angular velocity about each axis: about Z only, as the
	 * built-in bodies turn.
	 * @param renderable - the body's renderable
	 * @param [out] - the vector to write into
	 * @returns `(0, 0, ω)`
	 */
	getAngularVelocity3d(renderable: Renderable, out?: Vector3d): Vector3d {
		const omega = (renderable.body as Body | undefined)?.angularVelocity ?? 0;
		return (out ?? new Vector3d()).set(0, 0, omega);
	}

	setAngularVelocity(renderable: Renderable, omega: number | Vector3d): void {
		if (
			typeof omega !== "number" &&
			((omega.x !== 0 && Number.isFinite(omega.x)) ||
				(omega.y !== 0 && Number.isFinite(omega.y)))
		) {
			warnOnce(
				`melonJS: the built-in physics turns bodies about Z only, so setAngularVelocity() keeps the spin about Z. ${FULL_3D}`,
			);
		}
		// a Vector3d's turn about Z, the only one the built-in bodies have
		bodyOf(renderable).setAngularVelocity(
			typeof omega === "number" ? omega : omega.z,
		);
	}

	getAngularVelocity(renderable: Renderable): number {
		return bodyOf(renderable).angularVelocity;
	}

	applyTorque(renderable: Renderable, torque: number): void {
		bodyOf(renderable).applyTorque(torque);
	}

	setStatic(renderable: Renderable, isStatic: boolean): void {
		bodyOf(renderable).setStatic(isStatic);
	}

	setGravityScale(renderable: Renderable, scale: number): void {
		bodyOf(renderable).gravityScale = scale;
	}

	setFrictionAir(
		renderable: Renderable,
		friction: number | { x: number; y: number },
	): void {
		const body = bodyOf(renderable);
		if (typeof friction === "number") {
			body.setFriction(friction, friction);
		} else {
			body.setFriction(friction.x, friction.y);
		}
	}

	setMaxVelocity(
		renderable: Renderable,
		limit: { x: number; y: number },
	): void {
		bodyOf(renderable).setMaxVelocity(limit.x, limit.y);
	}

	getMaxVelocity(renderable: Renderable): { x: number; y: number } {
		const v = bodyOf(renderable).maxVel;
		return { x: v.x, y: v.y };
	}

	setCollisionType(renderable: Renderable, type: number): void {
		bodyOf(renderable).collisionType = type;
	}

	setCollisionMask(renderable: Renderable, mask: number): void {
		bodyOf(renderable).setCollisionMask(mask);
	}

	setSensor(renderable: Renderable, isSensor: boolean): void {
		// A sensor body still fires collision events (`onCollisionStart` /
		// `onCollisionActive` / `onCollisionEnd`) — the SAT detector skips
		// only the positional push-out (`respondToCollision`). Same
		// semantics as Matter's `isSensor`, so adapter-agnostic trigger /
		// one-way-platform code behaves identically on both adapters.
		bodyOf(renderable).isSensor = isSensor;
	}

	getBodyAABB(renderable: Renderable, out: Bounds): Bounds | undefined {
		// Adapter-side debug surface: the body's AABB in renderable-local
		// coordinates. Builtin Body already stores its bounds in local
		// space, so we just copy into the caller's `out`. Gated on
		// `this.bodies.has(body)` (same predicate as `getVelocity`) so a
		// dangling Body reference left on `renderable.body` after
		// `removeBody` matches the adapter contract — returns
		// `undefined` for an unregistered body.
		const body = renderable.body as Body | undefined;
		if (!body || !this.bodies.has(body)) {
			return undefined;
		}
		const b = body.bounds;
		// same frame as `getBodyShapes`: where the body collides, which is
		// the renderable's drawn frame rather than raw `pos`
		const { x: ax, y: ay } = anchorOffset(renderable);
		out.setMinMax(b.min.x - ax, b.min.y - ay, b.max.x - ax, b.max.y - ay);
		return out;
	}

	getBodyShapes(renderable: Renderable): readonly BodyShape[] {
		// Adapter-side debug surface: live `shapes` list in renderable-
		// local coordinates. Read-only — callers must not mutate.
		// Gated on `this.bodies.has(body)` to match the adapter contract:
		// an unregistered body (or no body) returns an empty array.
		// `body.shapes` is typed in body.js as a union that includes a
		// scalar `Point` variant (legacy, never produced at runtime).
		const body = renderable.body as Body | undefined;
		if (!body || !this.bodies.has(body)) {
			return [];
		}
		const src = body.shapes as BodyShape[];
		// Reported in the frame the body actually collides in. The stored
		// shapes stay exactly as authored — the anchor offset is applied by
		// the narrowphase, not baked into them, so that the rotation pivot,
		// `applyForce`'s lever arm and the shape pools all keep reading the
		// coordinates the caller wrote. Reporting those raw would put the
		// debug overlay half a body away from where the collision happens.
		const { x: ax, y: ay } = anchorOffset(renderable);
		if (ax === 0 && ay === 0) {
			// the overwhelmingly common case, and the one `Entity` and Tiled
			// objects always take: hand back the live list, allocating nothing
			return src;
		}
		// Anything else needs shifted copies, since the live shapes must not
		// be mutated. Only debug consumers read this, and only for a body
		// whose renderable is not corner-anchored.
		const shifted = src.map((shape) => {
			const copy = shape.clone();
			// Written component-wise, not through `pos.set(x, y)`. A `Box3d`
			// and a `Sphere` carry a `Vector3d` here and `Vector3d.set(x, y)`
			// defaults z to 0, so the two-argument call silently flattened
			// every 3D shape's depth offset onto the renderable's own depth,
			// which put the debug overlay's wireframe at the wrong altitude.
			// `clone()` has already carried z across.
			copy.pos.x = shape.pos.x - ax;
			copy.pos.y = shape.pos.y - ay;
			return copy;
		});
		return shifted;
	}

	isGrounded(renderable: Renderable): boolean {
		// The interface's rule: a surface under the body, one this step's
		// collisions pushed it up out of. The `falling` / `jumping` flags
		// keep their say (a body rising past a ledge it grazes is still
		// airborne), but alone they called a body grounded whenever it was
		// not moving down: one never stepped, or held still in the air with
		// no gravity.
		const body = bodyOf(renderable);
		// eslint-disable-next-line @typescript-eslint/no-deprecated -- for a game that still sets `jumping`: the body is then in the air by that flag and not by `falling`
		return body.onSurface && !body.falling && !body.jumping;
	}

	/**
	 * Always `false`: the builtin simulation steps every body each frame and
	 * has no sleeping (`capabilities.sleepingBodies` is `false`).
	 * @param _renderable - the renderable whose body to read
	 * @returns `false`
	 */
	isSleeping(_renderable: Renderable): boolean {
		return false;
	}

	raycast(from: Vector2d, to: Vector2d): RaycastHit | null {
		// Goes through the same SAT-based broadphase walk as the legacy
		// `Detector.rayCast` (both share `raycastQuery` in `./2d/raycast.ts`),
		// and returns the portable `RaycastHit` shape (`renderable`,
		// `point`, `normal`, `fraction`) for parity with the matter /
		// planck adapters. `point` is the precise parametric entry point
		// on the shape surface (line-segment vs polygon edges, quadratic
		// ray vs ellipse); `normal` is the outward-facing surface normal
		// at that entry; `fraction` is `0..1` along the ray.
		const hits = raycastQuery(this.world, from.x, from.y, to.x, to.y);
		return hits[0] ?? null;
	}

	raycast3d(
		from: Vector3d,
		to: Vector3d,
		options?: RaycastOptions,
	): RaycastHit3d | null {
		// Available only when the world is drawn in depth (the active
		// camera's sortOn is "depth"): only then do the broadphase's boxes
		// span the objects' depth, so we return null under a 2D sortOn.
		// User code can guard via `world.adapter.capabilities.raycasts3d`
		// AND `world.sortOn === "depth"` to skip a no-op call.
		// (and a broadphase that cannot walk a ray, as a test may put in)
		if (
			this.world.sortOn !== "depth" ||
			typeof this.world.broadphase.queryRay !== "function"
		) {
			return null;
		}

		const dx = to.x - from.x;
		const dy = to.y - from.y;
		const dz = to.z - from.z;

		// Broadphase walk: only the boxes the ray segment (`from` → `to`,
		// `t ∈ [0, 1]`) actually crosses, by slab tests at each node.
		// Strictly tighter candidate set than enclosing the segment in a
		// single AABB — saves the per-candidate narrow-phase cost on long
		// rays whose segment-AABB would cover most of the scene.
		const candidates: Renderable[] = [];
		this.world.broadphase.queryRay(
			from.x,
			from.y,
			from.z,
			dx,
			dy,
			dz,
			1,
			candidates,
		);

		let bestFraction = Number.POSITIVE_INFINITY;
		let bestRenderable: Renderable | null = null;
		let bestEntryT = 0;

		let bestNx = 0;
		let bestNy = 0;
		let bestNz = 0;

		// what the ray may meet (see `RaycastOptions`)
		const mask = options?.collisionMask;
		const exclude = options?.exclude;

		for (let i = 0, len = candidates.length; i < len; i++) {
			const r = candidates[i];
			if (typeof r.getAbsolutePosition !== "function") continue;
			if (exclude !== undefined) {
				if (Array.isArray(exclude) ? exclude.includes(r) : exclude === r) {
					continue;
				}
			}
			if (mask !== undefined) {
				// (what has no body has no type to be of)
				const body = r.body;
				if (!(body instanceof Body) || (body.collisionType & mask) === 0) {
					continue;
				}
			}
			const center = r.getAbsolutePosition();
			const cx = center.x;
			const cy = center.y;
			// `getAbsolutePosition()` returns Vector3d; the engine's
			// stale .js typings expose Vector2d as the union member,
			// so `.z` may not be visible to TS even though it's
			// always present at runtime.
			const cz = (center as { z?: number }).z ?? 0;

			// Exact ray-vs-AABB when this renderable carries a 3D body,
			// which is the case that matters: probing floor height under a
			// character. Everything else keeps the bounding-sphere path
			// below, so no existing raycast3d result changes.
			//
			// A body that is one sphere skips this and goes through the path
			// below with its OWN centre and radius, which is exact for a
			// sphere where an AABB is not.
			const isSphereBody = worldSphere(r, cx, cy, cz, _raySphere);
			if (!isSphereBody) {
				// A mesh is answered by its triangles, where a body collides
				// with it; the other shapes of the body by the box round them.
				let t = Number.POSITIVE_INFINITY;
				let nx = 0;
				let ny = 0;
				let nz = 0;
				const boxed = worldBox3d(r, cx, cy, cz, _rayBox, false);
				if (boxed) {
					// the slab test mesh picking uses; `t` is along the segment,
					// 0 at `from` and 1 at `to`
					const entry = rayBox(
						from.x,
						from.y,
						from.z,
						dx,
						dy,
						dz,
						_rayBox.min.x,
						_rayBox.min.y,
						_rayBox.min.z,
						_rayBox.max.x,
						_rayBox.max.y,
						_rayBox.max.z,
						_rayNormal,
					);
					// (a miss, or a box past the end of the segment, is neither)
					if (entry !== null && entry <= 1) {
						t = entry;
						nx = _rayNormal.x;
						ny = _rayNormal.y;
						nz = _rayNormal.z;
					}
				}
				const onMesh = rayMeshes(
					r,
					cx,
					cy,
					cz,
					from.x,
					from.y,
					from.z,
					dx,
					dy,
					dz,
					// up to the end of the segment, the end included
					t < RAY_END ? t : RAY_END,
				);
				if (onMesh >= 0) {
					t = onMesh;
					nx = _meshNormal.x;
					ny = _meshNormal.y;
					nz = _meshNormal.z;
				}
				if (boxed || onMesh !== -2) {
					if (t < bestFraction) {
						bestFraction = t;
						bestRenderable = r;
						bestEntryT = t;
						bestNx = nx;
						bestNy = ny;
						bestNz = nz;
					}
					continue;
				}
			}

			// A sphere body is measured as itself. Everything else falls back
			// to a bounding sphere of radius = bounds half-diagonal (matching
			// `Camera3d.isVisible`'s circumradius convention), centred on the
			// renderable.
			let sx = cx;
			let sy = cy;
			let sz = cz;
			let radius: number;
			if (isSphereBody) {
				sx = _raySphere.x;
				sy = _raySphere.y;
				sz = _raySphere.z;
				radius = _raySphere.r;
			} else {
				const bounds = r.getBounds();
				const w = bounds.width;
				const h = bounds.height;
				radius = Math.sqrt(w * w + h * h) * 0.5;
			}
			// Ray–sphere intersection in parametric form: solve
			//   |from + t·(to − from) − center|² = r²
			// for t ∈ [0, 1]. Take the smaller root (entry).
			const ox = from.x - sx;
			const oy = from.y - sy;
			const oz = from.z - sz;
			const a = dx * dx + dy * dy + dz * dz;
			if (a === 0) continue;
			const b = 2 * (ox * dx + oy * dy + oz * dz);
			const c = ox * ox + oy * oy + oz * oz - radius * radius;
			const disc = b * b - 4 * a * c;
			if (disc < 0) continue;
			const sqrtDisc = Math.sqrt(disc);
			const t0 = (-b - sqrtDisc) / (2 * a);
			const t1 = (-b + sqrtDisc) / (2 * a);
			// Hit table (t0 < t1 always when the ray crosses the
			// sphere):
			//   t0 ∈ [0, 1]            — segment enters in-range; t=t0
			//   t0 < 0 ≤ t1            — `from` is inside the sphere; t=0
			//   t0 < 0 and t1 < 0      — sphere behind `from`; miss
			//   t0 > 1                 — sphere past `to`; miss
			// The `t1 ≥ 0` guard on the inside-sphere branch is
			// independent of whether `t1` is ≤ 1, because a sphere
			// that fully encloses the segment (t0 < 0, t1 > 1)
			// still counts as a t=0 hit at the ray origin.
			let t: number;
			if (t0 >= 0 && t0 <= 1) {
				t = t0;
			} else if (t0 < 0 && t1 >= 0) {
				t = 0;
			} else {
				continue;
			}
			if (t < bestFraction) {
				bestFraction = t;
				bestRenderable = r;
				bestEntryT = t;
				// sphere normal, resolved at the entry point
				const px = from.x + dx * t;
				const py = from.y + dy * t;
				const pz = from.z + dz * t;
				const ux = px - sx;
				const uy = py - sy;
				const uz = pz - sz;
				const uLen = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1;
				bestNx = ux / uLen;
				bestNy = uy / uLen;
				bestNz = uz / uLen;
			}
		}

		if (bestRenderable === null) {
			return null;
		}

		return {
			renderable: bestRenderable,
			point: new Vector3d(
				from.x + dx * bestEntryT,
				from.y + dy * bestEntryT,
				from.z + dz * bestEntryT,
			),
			normal: new Vector3d(bestNx, bestNy, bestNz),
			fraction: bestFraction,
		};
	}

	querySphere(center: Vector3d, radius: number): Renderable[];
	querySphere(sphere: Sphere): Renderable[];
	querySphere(
		centerOrSphere: Vector3d | Sphere,
		radius?: number,
	): Renderable[] {
		// Active only under a 3D broadphase. Return [] for the 2D case
		// so user code can call this unconditionally without a
		// `sortOn === "depth"` guard sprinkled at every call site.
		const result: Renderable[] = [];
		if (
			this.world.sortOn !== "depth" ||
			typeof this.world.broadphase.querySphere !== "function"
		) {
			return result;
		}
		// Unpack the two call shapes. We resolve to the loose (cx,
		// cy, cz, r) form once, then run the single shared narrow
		// phase below — no duplication between the Vector3d and
		// Sphere paths.
		const isSphere = centerOrSphere instanceof Sphere;
		const cx = isSphere ? centerOrSphere.pos.x : centerOrSphere.x;
		const cy = isSphere ? centerOrSphere.pos.y : centerOrSphere.y;
		const cz = isSphere ? centerOrSphere.pos.z : centerOrSphere.z;
		const r = isSphere ? centerOrSphere.radius : radius!;
		// Broadphase walk: the candidates whose box the sphere reaches.
		// Then narrow-phase by actual centre distance so callers don't
		// have to repeat the test (matches how `queryAABB` does the
		// bounds-overlap filter at this level).
		this.world.broadphase.querySphere(cx, cy, cz, r, result);
		const r2 = r * r;
		let writeIdx = 0;
		for (let i = 0, len = result.length; i < len; i++) {
			const item = result[i];
			if (typeof item.getAbsolutePosition !== "function") continue;
			const p = item.getAbsolutePosition();
			const dx = p.x - cx;
			const dy = p.y - cy;
			// `getAbsolutePosition()` returns Vector3d; legacy .js
			// typings expose `Vector2d | Vector3d` — `.z` is always
			// present at runtime under Camera3d.
			const dz = ((p as { z?: number }).z ?? 0) - cz;
			if (dx * dx + dy * dy + dz * dz <= r2) {
				result[writeIdx++] = item;
			}
		}
		result.length = writeIdx;
		return result;
	}

	queryAABB(rect: Rect): Renderable[] {
		// Walks the broadphase to get a candidate set then
		// filters by actual AABB overlap, so output is the precise
		// intersection — not just same-partition neighbours. Useful for
		// AoE damage queries, mouse picking, trigger-zone sweeps.
		const queryBounds = rect.getBounds();
		// Pass our own array to `retrieve` so we never touch the
		// broadphase's shared scratch — user code may call this from
		// inside an `onCollisionStart` handler firing mid-iteration of
		// the SAT detector's scratch walk; sharing would clobber the
		// outer iteration. Then filter in place so the call costs a
		// single allocation, not two.
		const result: Renderable[] = [];
		this.world.broadphase.retrieve(rect, undefined, result);
		let writeIdx = 0;
		for (let i = 0, len = result.length; i < len; i++) {
			const r = result[i];
			// its own bounds, or its body's shapes, which may reach beyond them
			if (r.getBounds().overlaps(queryBounds) || bodyOverlaps(r, queryBounds)) {
				result[writeIdx++] = r;
			}
		}
		result.length = writeIdx;
		return result;
	}

	applyGravity(body: Body): void {
		// Backward-compat shim for the legacy `World.bodyApplyGravity`.
		// `ignoreGravity` is deprecated in favor of `gravityScale = 0`
		// (see Body#ignoreGravity JSDoc). Keep both checks until the
		// legacy field is removed — `gravityScale = 0` is the portable
		// path that also works under matter; `ignoreGravity = true` is
		// the legacy path that only this adapter reads.
		// eslint-disable-next-line @typescript-eslint/no-deprecated -- legacy field is read intentionally for backward compatibility
		if (body.gravityScale !== 0 && !body.ignoreGravity) {
			body.force.x += body.mass * this.gravity.x * body.gravityScale;
			body.force.y += body.mass * this.gravity.y * body.gravityScale;
			// a Vector3d gravity pulls along the depth axis too
			const gz = (this.gravity as { z?: number }).z;
			if (typeof gz === "number" && gz !== 0) {
				body.forceZ += body.mass * gz * body.gravityScale;
			}
		}
	}
}
