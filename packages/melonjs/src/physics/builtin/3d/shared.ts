import type { Vector3d } from "../../../math/vector3d.ts";
import type Renderable from "../../../renderable/renderable.js";
import type ResponseObject from "../../response.js";
import { anchorOffsetX, anchorOffsetY } from "../2d/sat.ts";

/** a shape with depth, as far as its place goes: anything with a 3D `pos` */
interface Placed {
	pos: { x: number; y: number; z: number };
}

/**
 * What the tests of shapes with depth share (`sat3d.ts`, and a round body
 * against a mesh in `resolve.ts`): the rule of what is a floor, where a shape
 * is in the world, and how a contact is written into a response.
 */

/**
 * How far up a contact normal points for the contact to be a floor: within
 * 45° of up, and a hundredth of a radian more so that a slope of exactly 45°
 * is one. The one rule of what is ground between two bodies with depth:
 * {@link Body#respondToCollision} reads the direction of a push-out by it,
 * and the mesh narrowphase each of its contacts.
 * @ignore
 */
export const FLOOR_NORMAL_UP = Math.cos(Math.PI / 4 + 0.01);

/**
 * A pool of `[x, y, z]` triples the tests work their two centres out into, to
 * avoid allocating memory: the 3D counterpart of `T_VECTORS` in `sat.ts`.
 *
 * Typed arrays, not `Vector3d`: a number written into a `Float64Array` is
 * stored as it is, where one written into a field of an object costs an
 * allocation of its own each time it is not a whole number. Measured, a pool
 * of vectors left 37 to 63 kB more for the garbage collector at every step
 * of a scene of 200 bodies.
 * @ignore
 * @internal
 */
const T_CENTERS: Float64Array[] = [];
for (let c = 0; c < 8; c++) {
	T_CENTERS.push(new Float64Array(3));
}
/**
 * Stack index for the T_CENTERS pool. Points to the next available slot.
 * @ignore
 * @internal
 */
let T_CENTERS_IDX = 8;

/**
 * The absolute (world) centre of a shape with depth, as `[x, y, z]` in a
 * triple taken from the pool: give it back with {@link releaseCenters} once
 * it is read.
 *
 * Mirrors the convention the 2D SAT tests use — a shape's world position is
 * `renderable.pos + renderable.ancestor.getAbsolutePosition() + shape.pos` —
 * except that all three terms are read in 3D. `getAbsolutePosition()` already
 * sums z across the whole ancestor chain.
 * @param renderable - the renderable owning the shape
 * @param box - the shape: anything with a 3D `pos`
 * @returns its centre in the world, a pooled `[x, y, z]`
 * @ignore
 * @internal
 */
export function absCenter(renderable: Renderable, box: Placed): Float64Array {
	const out = T_CENTERS[--T_CENTERS_IDX];
	const anc = renderable.ancestor.getAbsolutePosition();
	// `anchorPoint` moves the drawn frame in XY; shapes are measured from
	// it, so the same offset comes off here. It has no Z term.
	//
	// Unless the renderable opts out of the anchor the way `preDraw` reads it,
	// which is the normal case for the things that carry a `Box3d`: a
	// `GLTFModel` sets `applyAnchorTransform = false` outright, and a `Mesh`
	// clears it on the `Camera3d` world-space path, because both emit world
	// coordinates and pivot about their own model origin. Taking an anchor off
	// those moved each body by half its OWN bounds box, and a scene sizes that
	// box per node, so a hull and the props it should hit were displaced by
	// different amounts and the contact was simply never reported.
	out[0] = renderable.pos.x + anc.x + box.pos.x - anchorOffsetX(renderable);
	out[1] = renderable.pos.y + anc.y + box.pos.y - anchorOffsetY(renderable);
	// (`pos` is declared a `Vector2d`, and holds the z that `depth` reads)
	out[2] = (renderable.pos as unknown as { z: number }).z + anc.z + box.pos.z;
	return out;
}

/**
 * Give back the triples {@link absCenter} handed out, once they are read.
 * @param count - how many: one for each `absCenter` call
 * @ignore
 * @internal
 */
export function releaseCenters(count: number) {
	T_CENTERS_IDX += count;
}

/**
 * Write a 3D contact into a response, from a separating direction and a
 * penetration depth.
 *
 * The response splits a 3D normal across a 2D vector and a scalar z, which
 * is how the whole pipeline carries depth: `overlapN` / `overlapV` are the
 * XY part and `overlapNZ` / `overlapZ` the Z part. Doing it in one place
 * keeps the sphere tests from each re-deriving the convention.
 * @ignore
 * @internal
 */
export function writeContact(
	response: ResponseObject,
	nx: number,
	ny: number,
	nz: number,
	depth: number,
) {
	response.overlap = depth;
	response.overlapN.set(nx, ny);
	response.overlapV.set(nx * depth, ny * depth);
	response.overlapNZ = nz;
	response.overlapZ = nz * depth;
}

/**
 * Run a test written for (B, A) on (A, B): the response comes back from B's
 * point of view, so everything in it that has a direction is turned round.
 * That is the normal, the two "inside" flags, and the directions a body was
 * stopped along by a mesh (see {@link ResponseObject#contactNormals}), which
 * run from the first object toward the second as the normal does.
 * @param test - the test, taking the second shape first
 * @param a - a reference to the object A.
 * @param shapeA - the shape of A
 * @param b - a reference to the object B.
 * @param shapeB - the shape of B
 * @param [response] - Response object that will be populated if they intersect.
 * @returns true if they intersect, false if they don't.
 * @ignore
 * @internal
 */
export function mirrored<A, B>(
	test: (
		a: Renderable,
		shapeA: B,
		b: Renderable,
		shapeB: A,
		response?: ResponseObject,
	) => boolean,
	a: Renderable,
	shapeA: A,
	b: Renderable,
	shapeB: B,
	response?: ResponseObject,
): boolean {
	const hit = test(b, shapeB, a, shapeA, response);
	if (hit && response) {
		response.a = a;
		response.b = b;
		writeContact(
			response,
			-response.overlapN.x,
			-response.overlapN.y,
			-response.overlapNZ,
			response.overlap,
		);
		const aInB = response.aInB;
		response.aInB = response.bInA;
		response.bInA = aInB;
		// (none for a pair without a mesh, or a response written by hand)
		const normals = (response as { contactNormals?: Vector3d[] })
			.contactNormals;
		if (normals !== undefined) {
			for (let n = 0; n < normals.length; n++) {
				normals[n].negateSelf();
			}
		}
	}
	return hit;
}
