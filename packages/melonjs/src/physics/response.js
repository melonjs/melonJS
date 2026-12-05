import { Vector2d } from "../math/vector2d.ts";
import { Vector3d } from "../math/vector3d.ts";

/**
 * additional import for TypeScript
 * @import Renderable from "../renderable/renderable.js";
 */

/**
 * Add a direction to a list of contact normals, in a vector taken from the
 * list's pool: the pool grows to the most directions a contact ever had, and
 * nothing is allocated after that. Used for {@link ResponseObject} and for
 * the views of one the detector hands to collision handlers.
 * @param {Vector3d[]} list - the list to add to (`contactNormals`)
 * @param {Vector3d[]} pool - the vectors it is filled from
 * @param {number} x - the direction
 * @param {number} y - the direction
 * @param {number} z - the direction
 * @ignore
 */
export function pushContactNormal(list, pool, x, y, z) {
	const index = list.length;
	let normal = pool[index];
	if (normal === undefined) {
		normal = new Vector3d();
		pool[index] = normal;
	}
	list.push(normal.set(x, y, z));
}
/**
 * An object representing the result of an intersection.
 */
class ResponseObject {
	constructor() {
		/**
		 * The first object participating in the intersection
		 * @type {Renderable|null}
		 */
		this.a = null;
		/**
		 * The second object participating in the intersection
		 * @type {Renderable|null}
		 */
		this.b = null;
		/**
		 * The shortest colliding axis (unit-vector)
		 * @type {Vector2d}
		 */
		this.overlapN = new Vector2d();
		/**
		 * The overlap vector (i.e. `overlapN.scale(overlap, overlap)`). If
		 * this vector is subtracted from the position of a, a and b will no
		 * longer be colliding
		 * @type {Vector2d}
		 */
		this.overlapV = new Vector2d();
		/**
		 * Z half of the minimum translation axis.
		 *
		 * Z arrives as **scalars beside** `overlapN` / `overlapV` rather than
		 * by widening them to {@link Vector3d}, because `Vector3d` is not a
		 * subclass of {@link Vector2d} — retyping them would break every
		 * existing consumer of a 2D collision response.
		 *
		 * The 2D invariant `overlapV = overlapN * overlap` extends unchanged
		 * as `overlapZ = overlapNZ * overlap`, and `overlapN` together with
		 * `overlapNZ` is always a 3D unit vector.
		 *
		 * How that vector is SHAPED depends on which 3D shapes met:
		 *
		 * - A {@link Box3d} pair separates along one world axis, so exactly
		 *   one of `overlapN.x`, `overlapN.y` and `overlapNZ` is non-zero and
		 *   that one is `-1` or `1`. A contact resolved along Z leaves
		 *   `overlapN` / `overlapV` at zero, so a legacy 2D handler reading
		 *   them applies no push, which is correct — there is no 2D push to
		 *   apply.
		 * - A {@link Sphere} against anything separates along the line
		 *   between the two closest points, which is generally DIAGONAL: all
		 *   three components can be non-zero at once, and each is any value
		 *   in `[-1, 1]`. A handler that branches on `overlapNZ !== 0` and
		 *   then ignores `overlapV` drops the planar half of such a contact.
		 *   Subtract both halves, or read `overlap` along the full normal.
		 *
		 * Both are `0` for every planar shape pair, so nothing about a 2D
		 * collision changed.
		 */
		this.overlapNZ = 0;
		/**
		 * The Z component of the overlap vector (i.e. `overlapNZ * overlap`).
		 * Always `0` for a collision between planar shapes
		 * @type {number}
		 */
		this.overlapZ = 0;
		/** Whether the first object is entirely inside the second */
		this.aInB = true;
		/** Whether the second object is entirely inside the first */
		this.bInA = true;
		/** The index of the colliding shape for the object a body */
		this.indexShapeA = -1;
		/** The index of the colliding shape for the object b body */
		this.indexShapeB = -1;
		this.isTriggerContact = false;
		/** Magnitude of the overlap on the shortest colliding axis */
		this.overlap = Number.MAX_VALUE;

		/**
		 * Whether one of the two stands on the other in this contact: the
		 * body is held up by a surface of the level within 45° of level. It
		 * is true for both objects of the pair, the body that stands and the
		 * level it stands on, and it is this that makes
		 * {@link PhysicsAdapter.isGrounded} true of the body that stands.
		 *
		 * Set for a {@link Sphere} or a {@link Capsule3d} against a
		 * {@link TriangleMesh3d}, the one pair that touches in several
		 * places at once: a character in a corner stands on the ground and
		 * leans on two walls, and `overlapN`, the direction of the whole
		 * push-out, then points between them. `false` for every other pair,
		 * where `overlapN` says it all.
		 * @type {boolean}
		 * @example
		 * // a platform that falls once something stands on it, and not when
		 * // something only brushes its side
		 * platform.onCollisionStart = (response) => {
		 *     if (response.grounded) {
		 *         startFalling(platform);
		 *     }
		 * };
		 */
		this.grounded = false;

		/**
		 * The directions the first object was stopped along, one
		 * {@link Vector3d} each, from the first object toward the second as
		 * `overlapN` is: one for the ground it stands on, which is straight
		 * down whatever its slope, and one for each wall or ceiling. Its
		 * `length` is how many there are: none for every pair but a
		 * {@link Sphere} or a {@link Capsule3d} against a
		 * {@link TriangleMesh3d}.
		 *
		 * The list and its vectors are the engine's own, used again for the
		 * next contact: they hold this contact for as long as the handler
		 * that was given it runs. A handler that keeps a direction for later
		 * keeps a copy of it (`normal.clone()`).
		 * @type {Vector3d[]}
		 * @example
		 * // was the body stopped by a wall of the level?
		 * for (const normal of response.contactNormals) {
		 *     // a direction with little of the vertical in it is a wall's
		 *     if (Math.abs(normal.y) < 0.3) {
		 *         hero.touchingWall = true;
		 *     }
		 * }
		 */
		this.contactNormals = [];

		/**
		 * The vectors `contactNormals` is filled from, kept from one test
		 * to the next so that none is made per contact.
		 * @ignore
		 * @internal
		 */
		this._normalPool = [];
	}

	/**
	 * Set some values of the response back to their defaults. <br>
	 * Call this between tests if you are going to reuse a single <br>
	 * Response object for multiple intersection tests <br>
	 * (recommended as it will avoid allocating extra memory) <br>
	 * @public
	 * @returns {object} this object for chaining
	 */
	clear() {
		this.aInB = true;
		this.bInA = true;
		this.overlap = Number.MAX_VALUE;
		this.indexShapeA = -1;
		this.indexShapeB = -1;
		this.isTriggerContact = false;
		// Reset alongside `overlap`, so a Box3d pair resolved along Z cannot
		// leak its Z push into the next test — which, for a planar pair, would
		// be a Z push that no shape in the test has any depth to justify.
		this.overlapNZ = 0;
		this.overlapZ = 0;
		this.grounded = false;
		this.contactNormals.length = 0;
		return this;
	}
}

export default ResponseObject;
