import { warnOnce } from "../../lang/console.js";
import { EPSILON } from "../../math/math.ts";
import { Vector2d } from "../../math/vector2d.ts";
import ResponseObject, { pushContactNormal } from "../response.js";
import { raycastQuery } from "./2d/raycast.ts";
import {
	anchorOffsetX,
	anchorOffsetY,
	testEllipseEllipse,
	testEllipsePolygon,
	testPolygonEllipse,
	testPolygonPolygon,
} from "./2d/sat.ts";
import { floorWithin, standOn } from "./3d/resolve.ts";
import {
	boxOfMesh,
	testBox3dBox3d,
	testBox3dCapsule3d,
	testBox3dEllipse,
	testBox3dPolygon,
	testBox3dSphere,
	testBox3dTriangleMesh3d,
	testCapsule3dBox3d,
	testCapsule3dCapsule3d,
	testCapsule3dEllipse,
	testCapsule3dPolygon,
	testCapsule3dSphere,
	testCapsule3dTriangleMesh3d,
	testEllipseBox3d,
	testEllipseCapsule3d,
	testEllipseSphere,
	testEllipseTriangleMesh3d,
	testPolygonBox3d,
	testPolygonCapsule3d,
	testPolygonSphere,
	testPolygonTriangleMesh3d,
	testSphereBox3d,
	testSphereCapsule3d,
	testSphereEllipse,
	testSpherePolygon,
	testSphereSphere,
	testSphereTriangleMesh3d,
	testTriangleMesh3dBox3d,
	testTriangleMesh3dCapsule3d,
	testTriangleMesh3dEllipse,
	testTriangleMesh3dPolygon,
	testTriangleMesh3dSphere,
	testTriangleMesh3dTriangleMesh3d,
} from "./3d/sat3d.ts";

// pre-built lookup table for SAT collision tests to avoid string concatenation
// Rect and RoundRect extend Polygon, so they reuse the Polygon SAT tests
const SAT_LOOKUP = {
	PolygonPolygon: testPolygonPolygon,
	PolygonEllipse: testPolygonEllipse,
	EllipsePolygon: testEllipsePolygon,
	EllipseEllipse: testEllipseEllipse,
	RoundRectRoundRect: testPolygonPolygon,
	RoundRectPolygon: testPolygonPolygon,
	PolygonRoundRect: testPolygonPolygon,
	RoundRectEllipse: testPolygonEllipse,
	EllipseRoundRect: testEllipsePolygon,
	RectangleRectangle: testPolygonPolygon,
	RectanglePolygon: testPolygonPolygon,
	PolygonRectangle: testPolygonPolygon,
	RectangleEllipse: testPolygonEllipse,
	EllipseRectangle: testEllipsePolygon,
	RectangleRoundRect: testPolygonPolygon,
	RoundRectRectangle: testPolygonPolygon,
	// Box3d is the only shape with a depth extent, so Box3d-vs-Box3d is the
	// only pair resolved by the 3D narrowphase. Every mixed pair degrades to
	// the 2D test against the box's XY footprint, treating the planar shape
	// as unbounded along Z — see `sat3d.ts` / `Box3d` for why. EVERY mixed
	// combination has to be listed: this table is looked up by string concat
	// and a missing entry is a hard crash, not a missed collision.
	Box3dBox3d: testBox3dBox3d,
	Box3dPolygon: testBox3dPolygon,
	PolygonBox3d: testPolygonBox3d,
	Box3dRectangle: testBox3dPolygon,
	RectangleBox3d: testPolygonBox3d,
	Box3dRoundRect: testBox3dPolygon,
	RoundRectBox3d: testPolygonBox3d,
	Box3dEllipse: testBox3dEllipse,
	EllipseBox3d: testEllipseBox3d,
	// Sphere is the orientation-free 3D shape: nothing about it changes
	// when it turns, which is what a Box3d cannot say and what anything
	// tumbling or laid out over a curved surface needs. Its mixed pairs
	// degrade exactly as the box's do, against a footprint that for a sphere
	// is EXACT rather than a bounding approximation: the XY silhouette of a
	// sphere is a circle of its own radius.
	SphereSphere: testSphereSphere,
	SphereBox3d: testSphereBox3d,
	Box3dSphere: testBox3dSphere,
	SpherePolygon: testSpherePolygon,
	PolygonSphere: testPolygonSphere,
	SphereRectangle: testSpherePolygon,
	RectangleSphere: testPolygonSphere,
	SphereRoundRect: testSpherePolygon,
	RoundRectSphere: testPolygonSphere,
	SphereEllipse: testSphereEllipse,
	EllipseSphere: testEllipseSphere,
	// Capsule3d is the character shape: upright, so its axis is a vertical
	// segment and it is exact against the other two shapes that do not turn
	// and against itself. Its mixed pairs degrade as the box's do, against
	// its bounding rectangle.
	Capsule3dCapsule3d: testCapsule3dCapsule3d,
	Capsule3dSphere: testCapsule3dSphere,
	SphereCapsule3d: testSphereCapsule3d,
	Capsule3dBox3d: testCapsule3dBox3d,
	Box3dCapsule3d: testBox3dCapsule3d,
	Capsule3dPolygon: testCapsule3dPolygon,
	PolygonCapsule3d: testPolygonCapsule3d,
	Capsule3dRectangle: testCapsule3dPolygon,
	RectangleCapsule3d: testPolygonCapsule3d,
	Capsule3dRoundRect: testCapsule3dPolygon,
	RoundRectCapsule3d: testPolygonCapsule3d,
	Capsule3dEllipse: testCapsule3dEllipse,
	EllipseCapsule3d: testEllipseCapsule3d,
	// TriangleMesh3d is the level: exact, triangle by triangle, against the
	// two shapes a character is made of, and its bounding box against the
	// rest (which is said once in the console).
	SphereTriangleMesh3d: testSphereTriangleMesh3d,
	TriangleMesh3dSphere: testTriangleMesh3dSphere,
	Capsule3dTriangleMesh3d: testCapsule3dTriangleMesh3d,
	TriangleMesh3dCapsule3d: testTriangleMesh3dCapsule3d,
	Box3dTriangleMesh3d: testBox3dTriangleMesh3d,
	TriangleMesh3dBox3d: testTriangleMesh3dBox3d,
	TriangleMesh3dTriangleMesh3d: testTriangleMesh3dTriangleMesh3d,
	TriangleMesh3dPolygon: testTriangleMesh3dPolygon,
	PolygonTriangleMesh3d: testPolygonTriangleMesh3d,
	TriangleMesh3dRectangle: testTriangleMesh3dPolygon,
	RectangleTriangleMesh3d: testPolygonTriangleMesh3d,
	TriangleMesh3dRoundRect: testTriangleMesh3dPolygon,
	RoundRectTriangleMesh3d: testPolygonTriangleMesh3d,
	TriangleMesh3dEllipse: testTriangleMesh3dEllipse,
	EllipseTriangleMesh3d: testEllipseTriangleMesh3d,
};

/**
 * How many separation sweeps a pair of bodies gets when at least one of them
 * carries several collision shapes.
 *
 * One sweep already resolves EVERY overlapping shape pair once, so a second is
 * only needed where correcting one contact reveals another — a body wedged
 * into the junction between two shapes. The loop stops as soon as a sweep
 * finds nothing left to push out of, so this is a ceiling, not a cost.
 * @ignore
 * @internal
 */
const COMPOUND_SEPARATION_PASSES = 3;

/**
 * @import Entity from "../../renderable/entity/entity.js";
 * @import Container from "../../renderable/container.js";
 * @import Renderable from "../../renderable/renderable.js";
 * @import Sprite from "../../renderable/sprite.js";
 * @import NineSliceSprite from "../../renderable/nineslicesprite.js";
 * @import {Line} from "../../geometries/line.ts";
 */

// The box of the body being stepped, for the quick test before the exact
// one: `[minX, minY, maxX, maxY, minZ, maxZ]`, the last two being how far it
// reaches along depth (see `depthRange`). Numbers in a typed array, here and in the
// box kept on each body (`candidateBox`): a number written into a field of
// an object costs an allocation of its own each time it is not a whole
// number, and this is written once for every pair the broadphase offers.
const boxA = new Float64Array(6);
// where each number of a kept box is (see `candidateBox`)
const KEPT_FRAME = 0;
const KEPT_X = 1;
const KEPT_Y = 2;
const KEPT_PARENT_X = 3;
const KEPT_PARENT_Y = 4;
const KEPT_LOCAL = 5;
const KEPT_BOX = 9;
// (a body with depth is kept by these as well: its box follows them)
const KEPT_Z = 15;
const KEPT_PARENT_Z = 16;
const KEPT_VEL = 17;
const KEPT_LENGTH = 20;

// a floating body's corner, in the world (see `Detector#collisions`)
const _corner = new Vector2d();

/**
 * Write the box an object and its body can be touched in, in the world.
 *
 * The quick test before the exact one: two objects whose boxes do not meet
 * are not measured shape by shape. So the box has to hold everything the
 * exact tests read, where they read it. A body's own bounds are around its
 * shapes as they were given, in the body's space, and the narrowphase places
 * those at `pos + ancestor.getAbsolutePosition() - anchor` (see `sat.ts`):
 * the bounds are moved there before they are joined to the renderable's.
 * Joined as they stand, in the body's space, they are a box near the world's
 * origin, and the two together one that reaches from the object back to the
 * origin, which every other such box then meets.
 *
 * A body with depth is measured where it came from as well: the mesh
 * narrowphase puts back a body that went through a triangle this step, and
 * the detector sets a walker down on a floor within its stride under it
 * (see {@link Detector#keepOnFloor}). Its box is drawn back along its
 * velocity, and down by that stride.
 *
 * Along depth the box is the body's alone, when it has an end there (see
 * {@link depthRange}).
 * @param {Float64Array} out - where the box is written, as `minX, minY, maxX, maxY, minZ, maxZ`
 * @param {number} at - the index of `minX` in `out`
 * @param {Renderable} obj - the object, with a body
 * @param {number} stride - how far under it a floor is looked for, or 0
 * @ignore
 */
export function worldBounds(out, at, obj, stride) {
	const body = obj.body;
	const local = body.getBounds();
	const ancestor = obj.ancestor;
	const ox = anchorOffsetX(obj);
	const oy = anchorOffsetY(obj);
	let x = obj.pos.x - ox;
	let y = obj.pos.y - oy;
	let z = obj.pos.z;
	if (ancestor) {
		// (an object taken out of its container mid-step has none, and is
		// measured by its own position)
		const abs = ancestor.getAbsolutePosition();
		x += abs.x;
		y += abs.y;
		z += abs.z;
	}
	// what the sums below can be out by: the narrowphase adds the same
	// numbers in another order, and a pair it finds touching to the last
	// digit must not be turned away here
	const pad = (Math.abs(x) + Math.abs(y)) * 1e-9 + 1e-6;
	let minX = local.min.x + x - pad;
	let minY = local.min.y + y - pad;
	let maxX = local.max.x + x + pad;
	let maxY = local.max.y + y + pad;
	if (body.hasDepth === true && body.isStatic !== true) {
		const vx = body.vel.x;
		const vy = body.vel.y;
		if (vx > 0) {
			minX -= vx;
		} else if (vx < 0) {
			maxX -= vx;
		}
		if (vy > 0) {
			minY -= vy;
		} else if (vy < 0) {
			maxY -= vy;
		}
		maxY += stride;
	}
	// joined to the renderable's own bounds
	const own = obj.getBounds();
	out[at] = minX < own.min.x ? minX : own.min.x;
	out[at + 1] = minY < own.min.y ? minY : own.min.y;
	out[at + 2] = maxX > own.max.x ? maxX : own.max.x;
	out[at + 3] = maxY > own.max.y ? maxY : own.max.y;
	depthRange(out, at + 4, body, z);
}

/**
 * Write how far a body reaches along depth, in the world.
 *
 * Two bodies one over the other on the screen and far apart along depth
 * meet in X and Y, and used to be measured shape by shape at every step. A
 * `Sphere`, a `Capsule3d`, a `Box3d` and a `TriangleMesh3d` each end
 * somewhere along depth, and their tests read nothing beyond that: a shape's
 * centre is at `pos.z + ancestor.getAbsolutePosition().z` plus its own
 * (`absCenter` in `3d/shared.ts`; an anchor moves nothing along depth), and a
 * mesh is the box around its triangles, which is also what its grid spans.
 *
 * A flat shape has no end along depth (see `SAT_LOOKUP`), so a body with one
 * among its shapes, or with no shape with depth at all, reaches everywhere:
 * nothing is turned back for it.
 *
 * A body that moves is measured where it came from as well, as in X and Y:
 * the mesh narrowphase reads back along its travel. The range is widened by
 * its whole speed, both ways. A contact earlier in the same step can turn a
 * body's velocity toward depth, and never makes it faster.
 * @param {Float64Array} out - where the range is written, as `minZ, maxZ`
 * @param {number} at - the index of `minZ` in `out`
 * @param {Body} body - the body
 * @param {number} z - where its renderable is along depth, in the world
 * @ignore
 */
function depthRange(out, at, body, z) {
	let minZ = Number.POSITIVE_INFINITY;
	let maxZ = Number.NEGATIVE_INFINITY;
	let ends = body.hasDepth === true;
	if (ends) {
		const shapes = body.shapes;
		for (let i = 0; i < shapes.length; i++) {
			const shape = shapes[i];
			let centre = 0;
			let half = 0;
			switch (shape.type) {
				case "Sphere":
				case "Capsule3d":
					// (an upright capsule: its axis is along Y)
					centre = shape.pos.z;
					half = Math.abs(shape.radius);
					break;
				case "Box3d":
					centre = shape.pos.z;
					half = Math.abs(shape.halfExtents.z);
					break;
				case "TriangleMesh3d": {
					const box = boxOfMesh(shape);
					centre = box.pos.z;
					half = Math.abs(box.halfExtents.z);
					break;
				}
				default:
					ends = false;
			}
			if (centre - half < minZ) {
				minZ = centre - half;
			}
			if (centre + half > maxZ) {
				maxZ = centre + half;
			}
		}
	}
	// (false as well for a number that is not one: such a body is measured
	// against everything, as before)
	if (!(ends && minZ <= maxZ && Number.isFinite(z))) {
		out[at] = Number.NEGATIVE_INFINITY;
		out[at + 1] = Number.POSITIVE_INFINITY;
		return;
	}
	// what the sums can be out by, as in X and Y, and where the body was
	let reach = Math.abs(z) * 1e-9 + 1e-6;
	if (body.isStatic !== true) {
		const vz = body.velZ || 0;
		reach += Math.sqrt(
			body.vel.x * body.vel.x + body.vel.y * body.vel.y + vz * vz,
		);
	}
	out[at] = minZ + z - reach;
	out[at + 1] = maxZ + z + reach;
}

/**
 * {@link worldBounds} of a candidate, kept on its body for the step: a body
 * is offered to every body near it, and its box is the same each time unless
 * it has been moved in between. What the box is made from is checked, so a
 * body pushed out of a contact, a parent moved by a handler or a shape added
 * to the body mid-step is measured again. A body with depth is checked for
 * where it is along depth and for its velocity as well, which its box
 * follows: a contact that slows it down is one that moves its box.
 * @param {Renderable} obj - the object, with a body
 * @param {number} frame - the step being run (see `Detector#frame`)
 * @returns {Float64Array} the numbers kept on its body: its box is the six from `KEPT_BOX`
 * @ignore
 */
function candidateBox(obj, frame) {
	const body = obj.body;
	const local = body.getBounds();
	const parent = obj.ancestor;
	const px = parent ? parent.pos.x : 0;
	const py = parent ? parent.pos.y : 0;
	const deep = body.hasDepth === true;
	// The step a box was kept in is written another way for a body with
	// depth, so that one that gains or loses its depth in the middle of a
	// step is measured again, and a flat body is asked nothing more for it.
	const stamp = deep ? -2 - frame : frame;
	let kept = body._worldBox;
	if (kept === undefined) {
		kept = body._worldBox = new Float64Array(KEPT_LENGTH);
		kept[KEPT_FRAME] = -1;
	}
	if (
		kept[KEPT_FRAME] === stamp &&
		kept[KEPT_X] === obj.pos.x &&
		kept[KEPT_Y] === obj.pos.y &&
		kept[KEPT_PARENT_X] === px &&
		kept[KEPT_PARENT_Y] === py &&
		kept[KEPT_LOCAL] === local.min.x &&
		kept[KEPT_LOCAL + 1] === local.min.y &&
		kept[KEPT_LOCAL + 2] === local.max.x &&
		kept[KEPT_LOCAL + 3] === local.max.y &&
		(deep === false ||
			(kept[KEPT_Z] === obj.pos.z &&
				kept[KEPT_PARENT_Z] === (parent ? parent.pos.z : 0) &&
				kept[KEPT_VEL] === body.vel.x &&
				kept[KEPT_VEL + 1] === body.vel.y &&
				kept[KEPT_VEL + 2] === body.velZ))
	) {
		return kept;
	}
	worldBounds(kept, KEPT_BOX, obj, 0);
	kept[KEPT_FRAME] = stamp;
	kept[KEPT_X] = obj.pos.x;
	kept[KEPT_Y] = obj.pos.y;
	kept[KEPT_PARENT_X] = px;
	kept[KEPT_PARENT_Y] = py;
	kept[KEPT_LOCAL] = local.min.x;
	kept[KEPT_LOCAL + 1] = local.min.y;
	kept[KEPT_LOCAL + 2] = local.max.x;
	kept[KEPT_LOCAL + 3] = local.max.y;
	if (deep) {
		kept[KEPT_Z] = obj.pos.z;
		kept[KEPT_PARENT_Z] = parent ? parent.pos.z : 0;
		kept[KEPT_VEL] = body.vel.x;
		kept[KEPT_VEL + 1] = body.vel.y;
		// (not a number for a body that has none: measured every time)
		kept[KEPT_VEL + 2] = body.velZ;
	}
	return kept;
}

/**
 * Carry what a pair that touches in several places says of its contacts
 * (a body on a `TriangleMesh3d`: see {@link ResponseObject#grounded}) into a
 * handler's view of it, turned round for the second object's.
 * @param {object} view - the view to write into
 * @param {Vector3d[]} pool - the vectors that view's `contactNormals` is filled from
 * @param {object} satResponse - the response of the pair
 * @param {boolean} flip - true for the second object's view
 * @ignore
 */
function copyContacts(view, pool, satResponse, flip) {
	view.grounded = satResponse.grounded === true;
	const from = satResponse.contactNormals;
	const to = view.contactNormals;
	to.length = 0;
	for (let i = 0; i < from.length; i++) {
		const normal = from[i];
		pushContactNormal(to, pool, normal.x, normal.y, normal.z);
		if (flip) {
			to[i].negateSelf();
		}
	}
}

/**
 * Pass on to a body what a mesh contact says beyond its push-out, in the
 * compound sweep: that it stands on a floor, and the velocity it loses along
 * each direction it was stopped (no bounce, as for the rest of the sweep).
 * @param {Body} body - the body to tell
 * @param {object} shape - its shape in this contact
 * @param {object} response - the response of the shape pair
 * @param {number} sign - 1 for the first object of the response, -1 for the second
 * @param {number} ratio - this body's share of the response
 * @ignore
 */
function heedContacts(body, shape, response, sign, ratio) {
	// the floor is the standing body's: see `Body#respondToCollision`
	if (response.grounded === true && shape.type !== "TriangleMesh3d") {
		body._standOnFloor();
	}
	const stops = response.contactNormals;
	for (let i = 0; i < stops.length; i++) {
		const nx = stops[i].x * sign;
		const ny = stops[i].y * sign;
		const nz = stops[i].z * sign;
		const projVel = body.vel.x * nx + body.vel.y * ny + body.velZ * nz;
		if (projVel > 0) {
			body.vel.x -= projVel * ratio * nx;
			body.vel.y -= projVel * ratio * ny;
			body.velZ -= projVel * ratio * nz;
		}
	}
}

/**
 * How far a body walked across the ground this step, when it is one that may
 * be set back down on the floor it walked off (see
 * {@link Detector#keepOnFloor}): it has depth, it stood on something when the
 * step began, and it is not on its way up. `0` for any other body.
 * @param {Body} body - the body being stepped
 * @returns {number} the horizontal length of its velocity, or 0
 * @ignore
 */
function strideOf(body) {
	if (
		body.hasDepth !== true ||
		body.wasOnSurface !== true ||
		body.jumping === true ||
		!(body.vel.y >= 0)
	) {
		return 0;
	}
	const stride = Math.hypot(body.vel.x, body.velZ);
	return stride > EPSILON ? stride : 0;
}

/**
 * Whether a body carries a `TriangleMesh3d`: a level, something to walk on.
 * @param {Body} body - the body to look at
 * @returns {boolean} true when one of its shapes is a mesh
 * @ignore
 */
function hasMeshShape(body) {
	const shapes = body.shapes;
	for (let i = 0; i < shapes.length; i++) {
		if (shapes[i].type === "TriangleMesh3d") {
			return true;
		}
	}
	return false;
}

/**
 * the Detector class contains methods for detecting collisions between bodies using a broadphase algorithm.
 */
class Detector {
	/**
	 * @param {Container} world - the physic world this detector is bind to
	 */
	constructor(world) {
		// @ignore
		this.world = world;

		/**
		 * the default response object used for collisions
		 * (will be automatically populated by the collides functions)
		 * @type {ResponseObject}
		 */
		this.response = new ResponseObject();

		/**
		 * Scratch response for the compound-body separation sweep. Its own
		 * object rather than `this.response`, because by the time the sweep
		 * runs `this.response` is the contact that was already reported to the
		 * collision handlers, and the sweep visits every OTHER overlapping
		 * shape pair of the same body pair.
		 * @ignore
		 * @internal
		 */
		this.separationResponse = new ResponseObject();

		/**
		 * Pairs (key → [renderableA, renderableB]) that were colliding in
		 * the previous step. Diffed against `frameSeen` at end of step
		 * to fire `onCollisionEnd` for pairs that just separated.
		 * @ignore
		 * @internal
		 */
		this.activePairs = new Map();
		/**
		 * Pairs seen during the current step. Built up as the per-object
		 * `collisions()` calls run; consumed by `endFrame()`.
		 * @ignore
		 * @internal
		 */
		this.frameSeen = new Map();
		/**
		 * Two-slot pool of "symmetric view" objects passed to the new
		 * collision lifecycle handlers (`onCollisionStart` /
		 * `onCollisionActive` / `onCollisionEnd`). Each view carries the
		 * receiver-symmetric form: `a` = receiver, `b` = partner,
		 * `normal` = MTV of receiver, `depth` = penetration scalar,
		 * plus the SAT-legacy `overlapN` / `overlapV` / `overlap` fields
		 * flipped to match the same convention.
		 *
		 * Two slots are needed because both views may be live at the
		 * same time (one handler can dispatch into the other through
		 * world mutation). Slot 0 is used for the original-a-side
		 * dispatch, slot 1 for the original-b-side.
		 * @ignore
		 * @internal
		 */
		this.symViews = [
			{
				a: null,
				b: null,
				overlap: 0,
				overlapN: { x: 0, y: 0 },
				overlapV: { x: 0, y: 0 },
				normal: { x: 0, y: 0 },
				depth: 0,
				// Z half of the same three vectors, as scalars — see
				// `ResponseObject.overlapNZ`. Always 0 for a planar shape
				// pair. A Box3d pair puts the whole contact on one world
				// axis, so this is 0 or ±1; a Sphere contact runs along the
				// line between two centres, so it is any value in [-1, 1]
				// and the planar half is non-zero at the same time.
				overlapNZ: 0,
				overlapZ: 0,
				normalZ: 0,
				grounded: false,
				contactNormals: [],
				// which shape of `a` / `b` produced this contact (#1590), and
				// whether the contact exists only through trigger shapes.
				// Swapped alongside `a`/`b` so a receiver always reads its OWN
				// shape as `indexShapeA`.
				indexShapeA: -1,
				indexShapeB: -1,
				isTriggerContact: false,
			},
			{
				a: null,
				b: null,
				overlap: 0,
				overlapN: { x: 0, y: 0 },
				overlapV: { x: 0, y: 0 },
				normal: { x: 0, y: 0 },
				depth: 0,
				overlapNZ: 0,
				overlapZ: 0,
				normalZ: 0,
				grounded: false,
				contactNormals: [],
				indexShapeA: -1,
				indexShapeB: -1,
				isTriggerContact: false,
			},
		];

		/**
		 * Shape-pair contacts that were overlapping in the previous step (#1596).
		 * Keyed by `shapePairKey`, diffed against `frameShapeSeen` in
		 * `endFrame()` to fire `onShapeCollisionEnd`. Populated only when someone
		 * subscribes, so a game that does not use the feature keeps these empty.
		 * @ignore
		 * @internal
		 */
		this.activeShapePairs = new Map();
		/**
		 * @ignore
		 * @internal
		 */
		this.frameShapeSeen = new Map();

		/**
		 * Two-slot pool of receiver-symmetric shape-contact views, mirroring
		 * `symViews`: `a` is the receiver, `b` the partner, and `shapeA` /
		 * `indexShapeA` are always the RECEIVER's shape. Two slots because both
		 * sides may be live at once when a handler mutates the world.
		 * @ignore
		 * @internal
		 */
		this.shapeViews = [
			{
				a: null,
				b: null,
				shapeA: null,
				shapeB: null,
				overlap: 0,
				overlapN: { x: 0, y: 0 },
				overlapV: { x: 0, y: 0 },
				normal: { x: 0, y: 0 },
				depth: 0,
				overlapNZ: 0,
				overlapZ: 0,
				normalZ: 0,
				grounded: false,
				contactNormals: [],
				indexShapeA: -1,
				indexShapeB: -1,
				isTrigger: false,
			},
			{
				a: null,
				b: null,
				shapeA: null,
				shapeB: null,
				overlap: 0,
				overlapN: { x: 0, y: 0 },
				overlapV: { x: 0, y: 0 },
				normal: { x: 0, y: 0 },
				depth: 0,
				overlapNZ: 0,
				overlapZ: 0,
				normalZ: 0,
				grounded: false,
				contactNormals: [],
				indexShapeA: -1,
				indexShapeB: -1,
				isTrigger: false,
			},
		];

		/**
		 * Whether the legacy `onCollision` of the object being stepped
		 * answered `false` for the pair `collidePair` last measured.
		 * @ignore
		 * @internal
		 */
		this.declined = false;

		/**
		 * The step being run, counted from the first: what a candidate's
		 * box is kept under (see `candidateBox`).
		 * @ignore
		 * @internal
		 */
		this.frame = 0;

		/**
		 * The vectors the `contactNormals` of each handler view is filled
		 * from (see {@link ResponseObject#contactNormals}): one pool for each
		 * slot of `symViews` and of `shapeViews`, so that a view's list holds
		 * vectors of its own and none is made per contact.
		 * @ignore
		 * @internal
		 */
		this.symNormalPools = [[], []];
		/**
		 * @ignore
		 * @internal
		 */
		this.shapeNormalPools = [[], []];

		/**
		 * The levels (bodies with a `TriangleMesh3d`) near the body being
		 * stepped, and those of them whose contact waits for
		 * {@link Detector#keepOnFloor}. Filled and emptied within one
		 * `collisions` call, and only for a body that walks on a level.
		 * @ignore
		 * @internal
		 */
		this.floorCandidates = [];
		/**
		 * @ignore
		 * @internal
		 */
		this.deferredPairs = [];

		/**
		 * The pair currently being enumerated, so the contact callback can be a
		 * single pre-bound function rather than a closure allocated per body pair
		 * per frame.
		 * @ignore
		 * @internal
		 */
		this.contactObjA = null;
		/**
		 * @ignore
		 * @internal
		 */
		this.contactObjB = null;
		/**
		 * @ignore
		 * @internal
		 */
		this.onShapeContact = (shapeA, indexA, shapeB, indexB, isTrigger, res) => {
			this.dispatchShapeContact(shapeA, indexA, shapeB, indexB, isTrigger, res);
		};
	}

	/**
	 * Populate one of the pooled symmetric views from a SAT response.
	 * `flip=false` builds the view for `response.a`'s side (legacy
	 * fields kept as-is, `normal = -overlapN` = MTV of original a).
	 * `flip=true` builds it for `response.b`'s side: `a` / `b` swap,
	 * `overlapN` / `overlapV` negated, `normal = +overlapN` (the MTV
	 * of original b).
	 * @ignore
	 * @internal
	 */
	fillSymView(slot, satResponse, flip) {
		const view = this.symViews[slot];
		const oN = satResponse.overlapN;
		const oV = satResponse.overlapV;
		const oNZ = satResponse.overlapNZ;
		const oZ = satResponse.overlapZ;
		if (flip) {
			view.a = satResponse.b;
			view.b = satResponse.a;
			view.overlapN.x = -oN.x;
			view.overlapN.y = -oN.y;
			view.overlapV.x = -oV.x;
			view.overlapV.y = -oV.y;
			view.overlapNZ = -oNZ;
			view.overlapZ = -oZ;
			// MTV of original b = +overlapN (b moves along "from a to b" to escape)
			view.normal.x = oN.x;
			view.normal.y = oN.y;
			view.normalZ = oNZ;
			// the receiver is original `b`, so ITS shape is `indexShapeA`
			view.indexShapeA = satResponse.indexShapeB;
			view.indexShapeB = satResponse.indexShapeA;
		} else {
			view.a = satResponse.a;
			view.b = satResponse.b;
			view.overlapN.x = oN.x;
			view.overlapN.y = oN.y;
			view.overlapV.x = oV.x;
			view.overlapV.y = oV.y;
			view.overlapNZ = oNZ;
			view.overlapZ = oZ;
			// MTV of original a = -overlapN (a moves opposite of "from a to b" to escape)
			view.normal.x = -oN.x;
			view.normal.y = -oN.y;
			view.normalZ = -oNZ;
			view.indexShapeA = satResponse.indexShapeA;
			view.indexShapeB = satResponse.indexShapeB;
		}
		view.overlap = satResponse.overlap;
		view.depth = satResponse.overlap;
		view.isTriggerContact = satResponse.isTriggerContact === true;
		copyContacts(view, this.symNormalPools[slot], satResponse, flip);
		return view;
	}

	/**
	 * Called by the adapter at the start of a physics step. Resets the
	 * "seen this frame" set so the end-of-step diff can fire
	 * `onCollisionEnd` for pairs that no longer overlap.
	 * @ignore
	 * @internal
	 */
	beginFrame() {
		this.frameSeen.clear();
		this.frameShapeSeen.clear();
		// a new step: every box kept for the last one is measured again
		this.frame++;
	}

	/**
	 * Called by the adapter at the end of a physics step. Diffs the
	 * "seen this frame" set against the previous-frame active pairs:
	 *   - pairs in active but not seen → fire onCollisionEnd
	 *   - swap active ← seen for the next step's diff
	 * @ignore
	 * @internal
	 */
	endFrame() {
		for (const [key, pair] of this.activePairs) {
			if (this.frameSeen.has(key)) {
				continue;
			}
			const [a, b] = pair;
			// Dispatch onCollisionEnd to whichever partner is still in the
			// scene tree. If both have been detached (level teardown), skip
			// entirely. Previously this short-circuited when *either* was
			// null/undefined, which left the survivor with an unbalanced
			// onCollisionStart / no End and they'd never learn the partner
			// left. `ancestor` is set to `undefined` on removeChild, so use
			// loose `!= null` to cover both null and undefined.
			const aAttached = a.ancestor != null;
			const bAttached = b.ancestor != null;
			if (!aAttached && !bAttached) {
				continue;
			}
			if (aAttached && typeof a.onCollisionEnd === "function") {
				a.onCollisionEnd(undefined, b);
			}
			if (bAttached && typeof b.onCollisionEnd === "function") {
				b.onCollisionEnd(undefined, a);
			}
		}
		// rotate buffers: seen becomes the new active set
		// shape-pair contacts that separated this step (#1596). Mirrors the
		// per-renderable diff above, including the detached-object rule: a
		// contact whose objects have both left the world is dropped silently
		// rather than dispatched into torn-down handlers.
		for (const [key, entry] of this.activeShapePairs) {
			if (this.frameShapeSeen.has(key)) {
				continue;
			}
			const [a, b, shapeA, shapeB] = entry;
			const aAttached = a.ancestor != null;
			const bAttached = b.ancestor != null;
			if (!aAttached && !bAttached) {
				continue;
			}
			// No geometry: the shapes have separated, so there is nothing
			// truthful to measure. The view carries identity only, which is
			// why `onCollisionEnd` passes `undefined` for its response too.
			if (aAttached && typeof a.onShapeCollisionEnd === "function") {
				a.onShapeCollisionEnd(this.fillEndedView(0, a, b, shapeA, shapeB), b);
			}
			if (bAttached && typeof b.onShapeCollisionEnd === "function") {
				b.onShapeCollisionEnd(this.fillEndedView(1, b, a, shapeB, shapeA), a);
			}
		}

		const prev = this.activePairs;
		this.activePairs = this.frameSeen;
		this.frameSeen = prev;
		const prevShapes = this.activeShapePairs;
		this.activeShapePairs = this.frameShapeSeen;
		this.frameShapeSeen = prevShapes;
		this.frameShapeSeen.clear();
	}

	/**
	 * Identity-only shape-contact view for `onShapeCollisionEnd`: the shapes
	 * have separated, so every geometric field is zeroed rather than left
	 * holding the last overlap, which would read as a live contact.
	 * @ignore
	 * @internal
	 */
	fillEndedView(slot, receiver, partner, ownShape, otherShape) {
		const view = this.shapeViews[slot];
		view.a = receiver;
		view.b = partner;
		view.shapeA = ownShape;
		view.shapeB = otherShape;
		view.indexShapeA = receiver.body?.shapes.indexOf(ownShape) ?? -1;
		view.indexShapeB = partner.body?.shapes.indexOf(otherShape) ?? -1;
		view.isTrigger =
			ownShape?.isTrigger === true || otherShape?.isTrigger === true;
		view.overlap = 0;
		view.depth = 0;
		view.overlapN.x = 0;
		view.overlapN.y = 0;
		view.overlapV.x = 0;
		view.overlapV.y = 0;
		view.normal.x = 0;
		view.normal.y = 0;
		view.overlapNZ = 0;
		view.overlapZ = 0;
		view.normalZ = 0;
		// and what a mesh said of its contacts, with the rest
		view.grounded = false;
		view.contactNormals.length = 0;
		return view;
	}

	/**
	 * Build a stable order-independent key for a pair of renderables,
	 * using their GUID. Returns undefined if either lacks a GUID (defensive
	 * — detached or pool-recycled objects mid-step).
	 * @ignore
	 * @internal
	 */
	pairKey(a, b) {
		const ga = a.GUID;
		const gb = b.GUID;
		if (ga === undefined || gb === undefined) {
			return undefined;
		}
		return ga < gb ? `${ga}|${gb}` : `${gb}|${ga}`;
	}

	/**
	 * Re-run the narrowphase for a remembered shape pair and repopulate
	 * `response` from it.
	 *
	 * The scan clears `response` on every test, so whichever pair won has to be
	 * measured again before handlers and the solver read it. Indices are looked
	 * up here rather than carried from the scan because an enumeration handler
	 * may have mutated either body in between: `removeShape()` re-indexes, and
	 * `destroy()` empties the array outright. A shape that is no longer on its
	 * body has no contact left to resolve, so this reports failure and the
	 * caller falls through instead of throwing.
	 * @ignore
	 * @internal
	 * @returns {boolean} true when the pair was re-measured
	 */
	retest(bodyA, bodyB, shapeA, shapeB, response) {
		const indexA = bodyA.shapes.indexOf(shapeA);
		const indexB = bodyB.shapes.indexOf(shapeB);
		if (indexA < 0 || indexB < 0) {
			return false;
		}
		const test = SAT_LOOKUP[shapeA.type + shapeB.type];
		if (test === undefined) {
			return false;
		}
		test.call(
			this,
			bodyA.ancestor,
			shapeA,
			bodyB.ancestor,
			shapeB,
			response.clear(),
		);
		response.indexShapeA = indexA;
		response.indexShapeB = indexB;
		return true;
	}

	/**
	 * Stable, order-independent key for one SHAPE pair (#1596).
	 *
	 * The renderable GUIDs order the pair, exactly as `pairKey` does, and the
	 * two shape ids MUST swap alongside them: keying `guidA|guidB|idA|idB`
	 * without that swap gives the same physical contact two different keys
	 * depending on which object the outer loop visited first, and the contact
	 * would then End and Start every step.
	 *
	 * Shape identity is `_contactId`, stamped once in `Body#addShape` and never
	 * derived from array position, because `removeShape()` re-indexes every
	 * surviving shape.
	 * @ignore
	 * @internal
	 */
	shapePairKey(a, b, shapeA, shapeB) {
		const ga = a.GUID;
		const gb = b.GUID;
		const sa = shapeA?._contactId;
		const sb = shapeB?._contactId;
		if (
			ga === undefined ||
			gb === undefined ||
			sa === undefined ||
			sb === undefined
		) {
			return undefined;
		}
		// Order the two (renderable, shape) TUPLES, not the GUIDs alone. Sorting
		// on GUID and swapping the shape ids behind it is only canonical while
		// the GUIDs differ; if two ever tie, the same physical contact gets two
		// different keys depending on which object the outer loop visited
		// first, and the contact would End and Start on every step.
		const left = `${ga}#${sa}`;
		const right = `${gb}#${sb}`;
		return left < right ? `${left}|${right}` : `${right}|${left}`;
	}

	/**
	 * True when an object subscribes to any shape-contact event.
	 *
	 * This is the opt-in gate: `collides()` only runs the full M x N scan when
	 * this returns true for one of the two objects, so an application that
	 * never declares these handlers performs exactly the narrowphase work it
	 * did before the feature existed.
	 * @ignore
	 * @internal
	 */
	wantsShapeContacts(obj) {
		return (
			typeof obj.onShapeCollisionStart === "function" ||
			typeof obj.onShapeCollisionActive === "function" ||
			typeof obj.onShapeCollisionEnd === "function"
		);
	}

	/**
	 * Populate a pooled shape-contact view, same flip convention as
	 * `fillSymView`: `flip=false` builds the view for `response.a`'s side,
	 * `flip=true` for `response.b`'s, so `shapeA` is always the receiver's.
	 * @ignore
	 * @internal
	 */
	fillShapeView(slot, satResponse, flip, shapeA, shapeB, isTrigger) {
		const view = this.shapeViews[slot];
		const oN = satResponse.overlapN;
		const oV = satResponse.overlapV;
		const oNZ = satResponse.overlapNZ;
		const oZ = satResponse.overlapZ;
		view.overlap = satResponse.overlap;
		view.depth = satResponse.overlap;
		view.isTrigger = isTrigger === true;
		if (flip) {
			view.a = satResponse.b;
			view.b = satResponse.a;
			view.shapeA = shapeB;
			view.shapeB = shapeA;
			view.indexShapeA = satResponse.indexShapeB;
			view.indexShapeB = satResponse.indexShapeA;
			view.overlapN.x = -oN.x;
			view.overlapN.y = -oN.y;
			view.overlapV.x = -oV.x;
			view.overlapV.y = -oV.y;
			view.overlapNZ = -oNZ;
			view.overlapZ = -oZ;
			view.normal.x = oN.x;
			view.normal.y = oN.y;
			view.normalZ = oNZ;
		} else {
			view.a = satResponse.a;
			view.b = satResponse.b;
			view.shapeA = shapeA;
			view.shapeB = shapeB;
			view.indexShapeA = satResponse.indexShapeA;
			view.indexShapeB = satResponse.indexShapeB;
			view.overlapN.x = oN.x;
			view.overlapN.y = oN.y;
			view.overlapV.x = oV.x;
			view.overlapV.y = oV.y;
			view.overlapNZ = oNZ;
			view.overlapZ = oZ;
			view.normal.x = -oN.x;
			view.normal.y = -oN.y;
			view.normalZ = -oNZ;
		}
		copyContacts(view, this.shapeNormalPools[slot], satResponse, flip);
		return view;
	}

	/**
	 * Fire Start / Active for one overlapping shape pair. Called back from
	 * `collides()` once per pair, in scan order.
	 * @ignore
	 * @internal
	 */
	dispatchShapeContact(shapeA, shapeB, isTrigger, response) {
		const objA = this.contactObjA;
		const objB = this.contactObjB;
		const key = this.shapePairKey(objA, objB, shapeA, shapeB);
		if (key === undefined || this.frameShapeSeen.has(key)) {
			// a dynamic-dynamic pair is visited twice per step (once per outer
			// loop object); the second visit must not re-fire
			return;
		}
		this.frameShapeSeen.set(key, [objA, objB, shapeA, shapeB]);
		const isEntry = !this.activeShapePairs.has(key);
		const viewA = this.fillShapeView(
			0,
			response,
			false,
			shapeA,
			shapeB,
			isTrigger,
		);
		const viewB = this.fillShapeView(
			1,
			response,
			true,
			shapeA,
			shapeB,
			isTrigger,
		);
		if (isEntry) {
			if (typeof objA.onShapeCollisionStart === "function") {
				objA.onShapeCollisionStart(viewA, objB);
			}
			if (typeof objB.onShapeCollisionStart === "function") {
				objB.onShapeCollisionStart(viewB, objA);
			}
		}
		if (typeof objA.onShapeCollisionActive === "function") {
			objA.onShapeCollisionActive(viewA, objB);
		}
		if (typeof objB.onShapeCollisionActive === "function") {
			objB.onShapeCollisionActive(viewB, objA);
		}
	}

	/**
	 * Drop the references the enumeration callback reads.
	 *
	 * They are plain fields rather than a per-pair closure so the hot path
	 * allocates nothing, which means they outlive the pair unless cleared, and
	 * would hold two renderables (and everything they reach) against garbage
	 * collection until the next subscribed pair happened to overwrite them.
	 * @ignore
	 * @internal
	 */
	clearContactPair() {
		this.contactObjA = null;
		this.contactObjB = null;
	}

	/**
	 * Per-shape half of {@link Detector#shouldCollide} (#1590).
	 *
	 * A body's `collisionType` / `collisionMask` decide whether a pair of
	 * bodies reaches the narrowphase at all; these refine that per shape, so a
	 * shape can narrow what its body allows but never widen it.
	 *
	 * `isActive === false` removes a shape from the simulation entirely — no
	 * test, no contact, no events — without the cost of removing and re-adding
	 * it.
	 * @ignore
	 * @internal
	 * @returns {boolean} true when this shape pair may produce a contact
	 */
	shapesShouldCollide(bodyA, shapeA, bodyB, shapeB) {
		if (shapeA.isActive === false || shapeB.isActive === false) {
			return false;
		}
		// `??` and not `||`: 0 is a legitimate collision type, so an unset
		// field must fall through to the body while a deliberate zero must not.
		const typeA = shapeA.collisionType ?? bodyA.collisionType;
		const maskA = shapeA.collisionMask ?? bodyA.collisionMask;
		const typeB = shapeB.collisionType ?? bodyB.collisionType;
		const maskB = shapeB.collisionMask ?? bodyB.collisionMask;
		return (maskA & typeB) !== 0 && (typeA & maskB) !== 0;
	}

	/**
	 * Push a pair of bodies apart along EVERY overlapping shape pair, for the
	 * case where at least one of them carries more than one collision shape.
	 *
	 * `collides()` reports ONE contact per body pair: it returns at the first
	 * overlapping shape pair it finds, and the solver resolves that one. For a
	 * single-shape body that is the whole truth, but a compound body can be
	 * penetrated on several of its shapes at once, and the siblings of the
	 * reported pair are never even tested.
	 *
	 * This used to be handled by re-running `collides()` up to three times and
	 * applying whatever it reported, which cannot work: the re-run scans in the
	 * same order and returns the SAME pair every time. Once that pair has been
	 * resolved it is exactly touching, which still counts as a contact, so the
	 * loop spent all three passes re-resolving a zero overlap while a sibling
	 * shape was penetrated without limit. A body resting across the junction of
	 * a polyline drifted into the neighbouring segment at the full rate of its
	 * horizontal motion, and dropped out of the world when the segment it was
	 * standing on finally stopped overlapping and the accumulated penetration
	 * was resolved the short way — straight through.
	 *
	 * So the sweep enumerates the shape pairs itself and corrects each one,
	 * measuring every pair against the position the previous corrections left
	 * behind. Nothing is accumulated and re-applied, so a pair whose overlap an
	 * earlier correction already removed contributes nothing, and no contact
	 * can be counted twice.
	 * @ignore
	 * @internal
	 * @param {Renderable|Container|Entity|Sprite|NineSliceSprite} objA - object A
	 * @param {Renderable|Container|Entity|Sprite|NineSliceSprite} objB - object B
	 */
	separateCompound(objA, objB) {
		const bodyA = objA.body;
		const bodyB = objB.body;
		const aIsDynamic = bodyA.isStatic === false;
		const bIsDynamic = bodyB.isStatic === false;
		if (aIsDynamic === false && bIsDynamic === false) {
			return;
		}

		// mass ratio for proportional response, constant across the sweep
		const bothDynamic = aIsDynamic && bIsDynamic;
		const totalMass = bothDynamic ? bodyA.mass + bodyB.mass : 0;
		const ratioA = bothDynamic
			? totalMass > 0
				? bodyB.mass / totalMass
				: 0.5
			: 1;
		const ratioB = bothDynamic
			? totalMass > 0
				? bodyA.mass / totalMass
				: 0.5
			: 1;

		const response = this.separationResponse;
		let passes = COMPOUND_SEPARATION_PASSES;
		while (passes-- > 0) {
			let separated = false;
			for (
				let indexA = bodyA.shapes.length, shapeA;
				indexA--, (shapeA = bodyA.shapes[indexA]);
			) {
				for (
					let indexB = bodyB.shapes.length, shapeB;
					indexB--, (shapeB = bodyB.shapes[indexB]);
				) {
					// A trigger shape reports a contact but is never pushed out
					// of, and it must not suppress a solid sibling either — so
					// it is skipped here rather than ending the sweep.
					if (shapeA.isTrigger === true || shapeB.isTrigger === true) {
						continue;
					}
					if (!this.shapesShouldCollide(bodyA, shapeA, bodyB, shapeB)) {
						continue;
					}
					const test = SAT_LOOKUP[shapeA.type + shapeB.type];
					if (test === undefined) {
						// already warned about by `collides`
						continue;
					}
					if (
						test.call(
							this,
							bodyA.ancestor,
							shapeA,
							bodyB.ancestor,
							shapeB,
							response.clear(),
						) !== true
					) {
						continue;
					}
					// A body on a mesh is told more than a push-out (see
					// `ResponseObject#grounded`): whether it stands on a floor, and
					// each direction it was stopped along. `collides` reported
					// one shape pair to the solver, and it may not be this one:
					// a level of two meshes, met at the wall of one while
					// standing on the other. So what this pair says is passed
					// on here, touching or overlapping, or the body would be on
					// the ground and not know it.
					const several =
						response.contactNormals.length > 0 || response.grounded === true;
					if (several) {
						if (aIsDynamic) {
							heedContacts(bodyA, shapeA, response, 1, ratioA);
						}
						if (bIsDynamic) {
							heedContacts(bodyB, shapeB, response, -1, ratioB);
						}
					}
					// Exactly touching is a contact but not a penetration, and
					// it is what every resolved contact looks like. Correcting
					// it would be a no-op write; skipping it is what lets the
					// sweep below detect that there is nothing left to do.
					if (response.overlap <= 0) {
						continue;
					}
					separated = true;

					const overlap = response.overlapV;
					const overlapN = response.overlapN;
					// Z half of the same two vectors. Both are 0 for every
					// planar shape pair, so the arithmetic below is bit-for-bit
					// inert for a 2D body — no branch needed.
					const overlapZ = response.overlapZ;
					const overlapNZ = response.overlapNZ;

					if (aIsDynamic) {
						bodyA.ancestor.pos.set(
							bodyA.ancestor.pos.x - overlap.x * ratioA,
							bodyA.ancestor.pos.y - overlap.y * ratioA,
							bodyA.ancestor.pos.z - overlapZ * ratioA,
						);
						// cancel velocity into this surface (no bounce); along
						// each of a mesh's surfaces, that was done above
						if (several === false) {
							const projVel =
								bodyA.vel.x * overlapN.x +
								bodyA.vel.y * overlapN.y +
								bodyA.velZ * overlapNZ;
							if (projVel > 0) {
								bodyA.vel.x -= projVel * ratioA * overlapN.x;
								bodyA.vel.y -= projVel * ratioA * overlapN.y;
								bodyA.velZ -= projVel * ratioA * overlapNZ;
							}
						}
					}
					if (bIsDynamic) {
						bodyB.ancestor.pos.set(
							bodyB.ancestor.pos.x + overlap.x * ratioB,
							bodyB.ancestor.pos.y + overlap.y * ratioB,
							bodyB.ancestor.pos.z + overlapZ * ratioB,
						);
						if (several === false) {
							const projVel =
								bodyB.vel.x * overlapN.x +
								bodyB.vel.y * overlapN.y +
								bodyB.velZ * overlapNZ;
							if (projVel > 0) {
								bodyB.vel.x -= projVel * ratioB * overlapN.x;
								bodyB.vel.y -= projVel * ratioB * overlapN.y;
								bodyB.velZ -= projVel * ratioB * overlapNZ;
							}
						}
					}
				}
			}
			if (separated === false) {
				// every shape pair is either clear or exactly touching
				break;
			}
			// update the cached bounds after the positions changed
			worldBounds(boxA, 0, objA, 0);
		}
	}

	/**
	 * The quick test before the exact one: whether the box of the body being
	 * stepped meets a candidate's. Touching edges meet, as `Bounds#overlaps`
	 * reads them. Along depth too, for two bodies that both end there.
	 * @param {Float64Array} kept - the candidate's numbers (see `candidateBox`)
	 * @returns {boolean} false for a pair that is not worth measuring
	 * @ignore
	 * @internal
	 */
	boxesMeet(kept) {
		return !(
			boxA[2] < kept[KEPT_BOX] ||
			boxA[0] > kept[KEPT_BOX + 2] ||
			boxA[3] < kept[KEPT_BOX + 1] ||
			boxA[1] > kept[KEPT_BOX + 3] ||
			boxA[5] < kept[KEPT_BOX + 4] ||
			boxA[4] > kept[KEPT_BOX + 5]
		);
	}

	/**
	 * determine if two objects should collide (based on both respective objects body collision mask and type).<br>
	 * you can redefine this function if you need any specific rules over what should collide with what.
	 * @param {Renderable|Container|Entity|Sprite|NineSliceSprite} a - a reference to the object A.
	 * @param {Renderable|Container|Entity|Sprite|NineSliceSprite} b - a reference to the object B.
	 * @returns {boolean} true if they should collide, false otherwise
	 */
	shouldCollide(a, b) {
		const bodyA = a.body;
		const bodyB = b.body;
		return (
			typeof bodyA === "object" &&
			typeof bodyB === "object" &&
			a !== b &&
			a.isKinematic !== true &&
			b.isKinematic !== true &&
			bodyA.shapes.length > 0 &&
			bodyB.shapes.length > 0 &&
			!(bodyA.isStatic === true && bodyB.isStatic === true) &&
			(bodyA.collisionMask & bodyB.collisionType) !== 0 &&
			(bodyA.collisionType & bodyB.collisionMask) !== 0
		);
	}

	/**
	 * detect collision between two bodies.
	 * @param {Body} bodyA - a reference to body A.
	 * @param {Body} bodyB - a reference to body B.
	 * @returns {boolean} true if colliding
	 */
	collides(bodyA, bodyB, response = this.response, onContact = undefined) {
		// Shape-contact ENUMERATION is opt-in (#1596). With no `onContact` this
		// stays undefined, the loop below early-returns on the first solid pair,
		// and the number of SAT tests is exactly what it was before the feature
		// existed. Only a caller that actually subscribes pays for the full
		// M x N scan.
		const enumerate = onContact !== undefined;
		// first solid pair seen. Without enumeration the loop returns there and
		// this is unused; with it, the scan continues and this remembers which
		// pair physical resolution gets, so the CHOSEN contact is identical
		// either way.
		//
		// Shape REFERENCES, not indices: on the enumerate path user handlers run
		// inside this scan, and a handler is free to call `removeShape()` (a
		// "drop my hurtbox when it is hit" reaction is entirely reasonable),
		// which splices and re-indexes the array. An index captured mid-scan
		// then names a different shape, or none at all, and the re-run below
		// would throw on `undefined.type` and take the whole world update with
		// it. Indices are recovered from the live arrays at re-run time.
		let solidShapeA = null;
		let solidShapeB = null;
		// first trigger-only contact seen, used only when NO solid pair overlaps
		let triggerShapeA = null;
		let triggerShapeB = null;
		// for each shape in body A
		for (
			let indexA = bodyA.shapes.length, shapeA;
			indexA--, (shapeA = bodyA.shapes[indexA]);
		) {
			// for each shape in body B
			for (
				let indexB = bodyB.shapes.length, shapeB;
				indexB--, (shapeB = bodyB.shapes[indexB]);
			) {
				// Per-shape gate (#1590), before any geometry work. Shared with
				// the compound separation sweep so the two can never disagree
				// about which shape pairs exist.
				if (!this.shapesShouldCollide(bodyA, shapeA, bodyB, shapeB)) {
					continue;
				}

				// Resolve the narrowphase for this shape pair. An unlisted
				// combination used to index straight into `.call(...)` and
				// throw a TypeError mid-step, taking the whole world update
				// with it — reachable today with any user-defined shape type,
				// and newly reachable via `Box3d`. Warn once per pair and
				// treat it as "no collision" instead: a missed contact is
				// recoverable, a thrown physics step is not.
				const test = SAT_LOOKUP[shapeA.type + shapeB.type];
				if (test === undefined) {
					warnOnce(
						`melonJS: no collision test for shape pair ${shapeA.type} / ${shapeB.type}; treating as no collision`,
					);
					continue;
				}
				// full SAT collision check
				if (
					test.call(
						this,
						bodyA.ancestor, // a reference to the object A
						shapeA,
						bodyB.ancestor, // a reference to the object B
						shapeB,
						// clear response object before reusing
						response.clear(),
					) === true
				) {
					// set the shape index
					// A TRIGGER pair must not end the search. `collides` reports
					// one contact per body pair, and push-out is decided from
					// it — so returning here would let a trigger shape suppress
					// a solid sibling's push-out, and which one won would come
					// down to `shapes` array order. Remember the first trigger
					// contact and keep scanning for a solid pair, which wins if
					// one exists (#1590).
					const pairIsTrigger =
						shapeA.isTrigger === true || shapeB.isTrigger === true;
					if (enumerate === true) {
						// Every overlapping pair is reported, solid and trigger
						// alike, in the order the scan finds them. `response`
						// currently holds THIS pair's SAT result, which is what
						// the contact is describing; it is reused on the next
						// iteration, so handlers must not retain it.
						response.indexShapeA = indexA;
						response.indexShapeB = indexB;
						response.isTriggerContact = pairIsTrigger;
						onContact(shapeA, shapeB, pairIsTrigger, response);
					}
					if (pairIsTrigger) {
						if (triggerShapeA === null) {
							triggerShapeA = shapeA;
							triggerShapeB = shapeB;
						}
						continue;
					}
					if (enumerate === true) {
						// keep scanning so the remaining pairs are enumerated;
						// the first solid still wins resolution, as below
						if (solidShapeA === null) {
							solidShapeA = shapeA;
							solidShapeB = shapeB;
						}
						continue;
					}
					response.indexShapeA = indexA;
					response.indexShapeB = indexB;

					return true;
				}
			}
		}

		if (
			solidShapeA !== null &&
			this.retest(bodyA, bodyB, solidShapeA, solidShapeB, response)
		) {
			return true;
		}

		if (triggerShapeA !== null) {
			// No solid pair overlaps, so the contact is real but non-solid.
			// Re-run the remembered pair to repopulate the response: the loop
			// above cleared it on every subsequent test, and the handlers still
			// need a truthful overlap to read.
			if (this.retest(bodyA, bodyB, triggerShapeA, triggerShapeB, response)) {
				// consumed at the push-out sites — the contact reports normally
				// and simply contributes no position correction
				response.isTriggerContact = true;
				return true;
			}
		}
		return false;
	}

	/**
	 * Keep a body on the floor going down a slope.
	 *
	 * A body that walked on a floor a step ago and has none under it now,
	 * without having jumped, has only walked past where the slope fell away:
	 * the floor is still within what it travelled, and it is set back down on
	 * it, as a foot is. Without this it would fall and land again at every
	 * step down a slope, in the air half the time.
	 *
	 * This is decided once for the body, after all of its pairs, and not by
	 * each pair for itself. A pair knows one level; the body may stand on
	 * another, and the edge of the level beside it is then within reach under
	 * it. So the body is only set down when none of its pairs gave it a floor
	 * this step, and on the highest of the floors within reach, whichever
	 * level that is on.
	 *
	 * The drop is a correction of the body's position. The level it is set
	 * down on is then measured as any pair is, with the body marked as
	 * standing on it ({@link standOn}), so its handlers and the solver are
	 * told of a floor under the body: `grounded` is true and the normal is the
	 * floor's.
	 * @ignore
	 * @internal
	 * @param {Renderable|Container|Entity|Sprite|NineSliceSprite} objA - the object being stepped
	 * @param {number} stride - how far it walked this step (see `strideOf`)
	 * @returns {number} how many of the pairs left for this collide
	 */
	keepOnFloor(objA, stride) {
		const floors = this.floorCandidates;
		const deferred = this.deferredPairs;
		let collided = 0;
		let under = null;
		let drop = 0;
		const bodyA = objA.body;
		if (
			bodyA !== undefined &&
			bodyA.onSurface !== true &&
			bodyA.isSensor !== true
		) {
			let best = -1;
			for (let i = 0; i < floors.length; i++) {
				const lift = this.floorUnder(objA, floors[i], stride);
				if (lift > best) {
					best = lift;
					under = floors[i];
				}
			}
			drop = stride - best;
		}
		try {
			if (under !== null) {
				// Set down, and the level measured with the body on it. The
				// body has to be there for that; but a legacy `onCollision`
				// that answers `false` for the level has declined it, push-out
				// and all, and a level that is declined does not move the
				// body: it is put back where it was.
				objA.pos.set(objA.pos.x, objA.pos.y + drop, objA.pos.z);
				this.declined = false;
				standOn(objA, under);
				if (this.collidePair(objA, under)) {
					collided++;
				}
				standOn(null, null);
				if (this.declined === true && objA.body !== undefined) {
					objA.pos.set(objA.pos.x, objA.pos.y - drop, objA.pos.z);
				}
			}
			// the levels that stopped the body without being a floor under it
			for (let i = 0; i < deferred.length; i++) {
				const objB = deferred[i];
				if (objA.body === undefined) {
					break;
				}
				if (objB !== under && objB.body !== undefined) {
					if (this.collidePair(objA, objB)) {
						collided++;
					}
				}
			}
		} finally {
			// a handler that throws must not leave the mark, or the lists, behind
			standOn(null, null);
			floors.length = 0;
			deferred.length = 0;
		}
		return collided;
	}

	/**
	 * How far up the highest floor of a level would push a body set `reach`
	 * lower than it is, over every pair of their shapes that may collide.
	 * @ignore
	 * @internal
	 * @param {Renderable} objA - the body's renderable
	 * @param {Renderable} objB - the level's renderable
	 * @param {number} reach - how far down to look
	 * @returns {number} the lift, from 0 to `reach`, or -1 with no floor there
	 */
	floorUnder(objA, objB, reach) {
		const bodyA = objA.body;
		const bodyB = objB.body;
		if (bodyB === undefined || bodyB.isSensor === true) {
			return -1;
		}
		let best = -1;
		for (let a = 0; a < bodyA.shapes.length; a++) {
			const shapeA = bodyA.shapes[a];
			if (
				(shapeA.type !== "Sphere" && shapeA.type !== "Capsule3d") ||
				shapeA.isTrigger === true
			) {
				continue;
			}
			for (let b = 0; b < bodyB.shapes.length; b++) {
				const shapeB = bodyB.shapes[b];
				if (
					shapeB.type !== "TriangleMesh3d" ||
					shapeB.isTrigger === true ||
					!this.shapesShouldCollide(bodyA, shapeA, bodyB, shapeB)
				) {
					continue;
				}
				const lift = floorWithin(objA, shapeA, objB, shapeB, reach);
				if (lift > best) {
					best = lift;
				}
			}
		}
		return best;
	}

	/**
	 * Measure one pair of objects whose bounds overlap, tell their collision
	 * handlers, and move them apart: everything `collisions` does for a
	 * candidate once the broadphase and the bounds have let it through.
	 * @ignore
	 * @internal
	 * @param {Renderable|Container|Entity|Sprite|NineSliceSprite} objA - the object being stepped
	 * @param {Renderable|Container|Entity|Sprite|NineSliceSprite} objB - the candidate
	 * @param {boolean} [tested=false] - true when `this.response` already holds this pair
	 * @returns {boolean} true when the two collide
	 */
	collidePair(objA, objB, tested = false) {
		// Opt-in shape-contact enumeration (#1596). Resolved once
		// per candidate pair, and when neither side subscribes the
		// callback stays undefined so `collides()` takes exactly the
		// path it took before this feature existed.
		const wantsContacts =
			this.wantsShapeContacts(objA) || this.wantsShapeContacts(objB);
		let onContact;
		if (wantsContacts === true) {
			this.contactObjA = objA;
			this.contactObjB = objB;
			onContact = this.onShapeContact;
		}
		// A pair `collisions` has just measured, with no listener to tell of
		// its shapes, is not measured again: `this.response` holds it.
		const didCollide =
			(tested === true && wantsContacts === false) ||
			this.collides(objA.body, objB.body, this.response, onContact);
		if (wantsContacts === true) {
			this.clearContactPair();
		}
		if (didCollide) {
			// Frame-diff bookkeeping for the modern lifecycle
			// handlers (`onCollisionStart` / `onCollisionActive` /
			// `onCollisionEnd`). Each pair is dispatched at most
			// once per frame to these handlers (regardless of
			// the SAT detector visiting it twice across the two
			// outer iterations — once with objA as outer, once
			// with objB as outer). `frameSeen` is the per-frame
			// dedup; `activePairs` carries pair state across
			// frames so we can fire onCollisionStart on entry and
			// onCollisionEnd on separation.
			//
			// IMPORTANT: the new handlers receive a
			// receiver-symmetric view (response.a === this,
			// response.b === other, response.normal is the MTV
			// of `this`). The legacy `onCollision` dispatch
			// below uses the unmodified SAT response (fixed
			// a/b, fixed sign) for 19.4 backward compatibility.
			const pairKey = this.pairKey(objA, objB);
			const firstVisitThisFrame =
				pairKey !== undefined && !this.frameSeen.has(pairKey);
			if (firstVisitThisFrame) {
				this.frameSeen.set(pairKey, [objA, objB]);
				const isEntry = !this.activePairs.has(pairKey);
				const viewA = this.fillSymView(0, this.response, false);
				const viewB = this.fillSymView(1, this.response, true);
				// each handler is user code, and may remove either object:
				// one whose body is gone is no longer part of this contact
				if (isEntry) {
					if (typeof objA.onCollisionStart === "function") {
						objA.onCollisionStart(viewA, objB);
					}
					if (
						objB.body !== undefined &&
						typeof objB.onCollisionStart === "function"
					) {
						objB.onCollisionStart(viewB, objA);
					}
				}
				if (
					objA.body !== undefined &&
					typeof objA.onCollisionActive === "function"
				) {
					objA.onCollisionActive(viewA, objB);
				}
				if (
					objB.body !== undefined &&
					typeof objB.onCollisionActive === "function"
				) {
					objB.onCollisionActive(viewB, objA);
				}
			}

			// Legacy `onCollision` dispatch + SAT push-out.
			//
			// Two contracts coexist on this branch, gated by
			// whether the renderable defines an `onCollision`
			// handler at all:
			//
			//  - **Legacy gate (19.4 contract)** — if
			//    `onCollision` IS defined, push-out is gated on
			//    its return value. `return false` opts out;
			//    anything else (true / undefined / no return)
			//    applies push-out. `onCollision` itself fires
			//    twice per frame for dynamic-dynamic pairs (one
			//    per outer-loop visit), receives the unmodified
			//    SAT response. Bit-for-bit compatible with
			//    pre-19.5 behavior.
			//
			//  - **Modern default (matter-aligned)** — if
			//    `onCollision` is NOT defined, push-out happens
			//    by default for dynamic non-sensor bodies. This
			//    matches matter-js's "the solver always
			//    resolves contacts unless you flag the body as
			//    a sensor" model and removes the migration
			//    footgun for users who drop `onCollision` in
			//    favor of `onCollisionActive`.
			//
			// Sensor (`body.isSensor === true`) and static
			// (`body.isStatic === true`) bodies skip push-out
			// in both contracts, matching matter.
			// A trigger shape collides and reports normally; only the
			// position correction is skipped. `isTriggerContact` is
			// set by `collides` and means "this contact exists ONLY
			// through trigger shapes" — it is false whenever any
			// solid pair overlaps, so a trigger can never suppress
			// a solid sibling's push-out.
			// The Start / Active dispatch above is user code too, and may
			// have destroyed either object before the solver reads `body`.
			if (objA.body === undefined || objB.body === undefined) {
				return true;
			}
			const eitherSensor =
				objA.body.isSensor === true ||
				objB.body.isSensor === true ||
				this.response.isTriggerContact === true;
			// "supersedes" rule: if a renderable defines the
			// modern `onCollisionActive`, suppress its legacy
			// `onCollision` dispatch entirely. They are the
			// same every-frame contact handler in two API
			// styles; firing both would invoke two handlers
			// for one overlap with different response shapes.
			// Per-side so A and B can migrate independently.
			const aHasModern = typeof objA.onCollisionActive === "function";
			const bHasModern = typeof objB.onCollisionActive === "function";
			const aOptsOut =
				!aHasModern &&
				typeof objA.onCollision === "function" &&
				objA.onCollision(this.response, objB) === false;
			// (kept for `keepOnFloor`, which has moved the body for this pair)
			this.declined = aOptsOut;
			// `onCollision` is user code and may have torn either object
			// down: "remove it on pickup" is the commonest reaction there
			// is, and `Renderable.destroy()` sets `body = undefined`.
			// Everything below reads `body`, so a destroyed pair has no
			// collision left to resolve and the step moves on rather than
			// throwing out of `world.update()`. The deferred
			// `removeChild()` was always safe; `removeChildNow()` was not.
			if (objA.body === undefined || objB.body === undefined) {
				return true;
			}
			if (!aOptsOut && objA.body.isStatic === false && !eitherSensor) {
				objA.body.respondToCollision.call(objA.body, this.response);
			}
			const bOptsOut =
				!bHasModern &&
				typeof objB.onCollision === "function" &&
				objB.onCollision(this.response, objA) === false;
			// B's handler carries the same exposure as A's above
			if (objA.body === undefined || objB.body === undefined) {
				return true;
			}
			if (!bOptsOut && objB.body.isStatic === false && !eitherSensor) {
				objB.body.respondToCollision.call(objB.body, this.response);
			}

			// For multi-shape bodies (e.g. polylines), push out of every
			// OTHER overlapping shape pair too: `collides` above reported
			// only the first one it found, and the siblings it stopped
			// short of are the junctions a body falls through.
			//
			// `!eitherSensor` matters as much here as it does above: the
			// sweep writes positions DIRECTLY (`ancestor.pos.set(...)`)
			// rather than going through `respondToCollision`, and it used
			// to gate only on `isStatic`. A sensor with a single shape was
			// therefore held in place correctly, and the same sensor with
			// a second shape was pushed out anyway — the flag silently
			// stopped working the moment a body became compound.
			if (
				!eitherSensor &&
				(objA.body.shapes.length > 1 || objB.body.shapes.length > 1)
			) {
				this.separateCompound(objA, objB);
			}
		}
		return didCollide;
	}

	/**
	 * find all the collisions for the specified object using a broadphase algorithm
	 * @ignore
	 * @internal
	 * @param {Renderable|Container|Entity|Sprite|NineSliceSprite} objA - object to be tested for collision
	 * @returns {boolean} in case of collision, false otherwise
	 */
	collisions(objA) {
		let collisionCounter = 0;
		// how far the body walked this step, when it is one that may be set
		// back down on the floor it walked off (see `keepOnFloor`); 0 for
		// every other body, a 2D one included, and nothing below is done
		const stride = strideOf(objA.body);

		worldBounds(boxA, 0, objA, stride);

		// retreive a list of potential colliding objects from the game world:
		// those whose box meets this body's, the box the quick test below
		// reads, at any depth. The broadphase fills its array and says how
		// many entries of it are candidates: it stays at the length it has
		// grown to, as cutting it to size for every body allocates it again
		// for the next one.
		const broadphase = this.world.broadphase;
		let len;
		if (objA.isFloating === true && this.world.app !== undefined) {
			// on the screen: asked where that is in the world, as it is
			// filed (the quick test below reads both boxes as they are)
			const viewport = this.world.app.viewport;
			let corner = viewport.localToWorld(boxA[0], boxA[1], _corner);
			const x0 = corner.x;
			const y0 = corner.y;
			corner = viewport.localToWorld(boxA[2], boxA[3], _corner);
			len = broadphase._candidatesIn(
				Math.min(x0, corner.x),
				Math.min(y0, corner.y),
				Math.max(x0, corner.x),
				Math.max(y0, corner.y),
			);
		} else {
			len = broadphase._candidatesIn(boxA[0], boxA[1], boxA[2], boxA[3]);
		}
		const candidates = broadphase._retrieveScratch;
		if (stride > 0) {
			// (emptied by `keepOnFloor`; again here, in case a handler threw
			// before it was reached)
			this.floorCandidates.length = 0;
			this.deferredPairs.length = 0;
		}

		for (let i = 0; i < len; i++) {
			const objB = candidates[i];
			// check if both objects "should" collide
			if (this.shouldCollide(objA, objB)) {
				const boxB = candidateBox(objB, this.frame);

				// fast AABB check if both bounding boxes are overlaping
				if (this.boxesMeet(boxB)) {
					let tested = false;
					if (stride > 0 && hasMeshShape(objB.body)) {
						// a level the body may be set back down on, once all of
						// its pairs are known (see `keepOnFloor`)
						this.floorCandidates.push(objB);
						if (objA.body.onSurface !== true) {
							// Measured first without telling anyone. A level that
							// stops the body and is not a floor under it (a wall
							// it walks along) waits for that decision: set down
							// on the same level, the body meets its floor and
							// its wall as one contact, as on every other step.
							if (this.collides(objA.body, objB.body, this.response) !== true) {
								continue;
							}
							// (a sphere or a capsule against the level's mesh: the
							// one pair that is set down, and that says `grounded`)
							const mine = objA.body.shapes[this.response.indexShapeA]?.type;
							if (
								this.response.grounded !== true &&
								this.response.isTriggerContact !== true &&
								(mine === "Sphere" || mine === "Capsule3d") &&
								objB.body.shapes[this.response.indexShapeB]?.type ===
									"TriangleMesh3d"
							) {
								this.deferredPairs.push(objB);
								continue;
							}
							tested = true;
						}
					}
					const x = objA.pos.x;
					const y = objA.pos.y;
					const z = objA.pos.z;
					if (this.collidePair(objA, objB, tested)) {
						// we touched something !
						collisionCounter++;
						// and may have been moved out of it, toward what comes
						// next: its box is where it is now
						// (a handler may have destroyed it, position and all)
						if (
							objA.body !== undefined &&
							(objA.pos.x !== x || objA.pos.y !== y || objA.pos.z !== z)
						) {
							worldBounds(boxA, 0, objA, stride);
						}
					}
				}
			}
		}
		if (stride > 0) {
			collisionCounter += this.keepOnFloor(objA, stride);
		}
		// we could return the amount of objects we collided with ?
		return collisionCounter > 0;
	}

	/**
	 * Checks for object colliding with the given line
	 * @ignore
	 * @internal
	 * @param {Line} line - line to be tested for collision
	 * @param {Array.<Renderable>} [result] - a user defined array that will be populated with intersecting physic objects.
	 * @returns {Array.<Renderable>} an array of intersecting physic objects
	 * @example
	 *    // define a line accross the viewport
	 *    let ray = new Line(
	 *        // absolute position of the line
	 *        0, 0, [
	 *        // starting point relative to the initial position
	 *        new Vector2d(0, 0),
	 *        // ending point
	 *        new Vector2d(app.viewport.width, app.viewport.height)
	 *    ]);
	 *
	 *    // check for collition
	 *    result = me.collision.rayCast(ray);
	 *
	 *    if (result.length > 0) {
	 *        // ...
	 *    }
	 */
	rayCast(line, result = []) {
		// Thin wrapper over the shared `raycastQuery` (in `./2d/raycast.ts`),
		// which is also used by `BuiltinAdapter.raycast` to expose the
		// portable adapter API. We drop the per-hit `{ point, normal,
		// fraction }` info and keep just the renderable array, preserving
		// the legacy `collision.rayCast` return shape. Note that hits are
		// now sorted nearest-first (was unspecified-order previously);
		// callers that depended on the unsorted order need to re-sort.
		const fromX = line.pos.x + line.points[0].x;
		const fromY = line.pos.y + line.points[0].y;
		const toX = line.pos.x + line.points[1].x;
		const toY = line.pos.y + line.points[1].y;
		const hits = raycastQuery(this.world, fromX, fromY, toX, toY);
		for (let i = 0; i < hits.length; i++) {
			result[i] = hits[i].renderable;
		}
		result.length = hits.length;
		return result;
	}
}
export default Detector;
