/**
 * Where a vehicle's weight is: low, for a car that does not tip over.
 *
 * A body's centre of mass comes from its colliders. Moving it gives each of
 * them the mass and the share of the inertia it had, about the new centre.
 */
import type * as RAPIER from "@dimforge/rapier3d-compat";
import type { Units } from "../math/units";

/** how far off, in meters, still counts as in place */
const CLOSE = 1e-4;

/** A place on a body in pixels: an axis left out is where the shapes have it. */
export interface CenterOfMass {
	x?: number;
	y?: number;
	z?: number;
}

/**
 * Put a body's centre of mass where it is wanted, unless it is there already.
 * @param body - the body
 * @param wanted - the place, from the body's origin along its own axes
 * @param units - the simulation's scale
 */
export function moveCenterOfMass(
	body: RAPIER.RigidBody,
	wanted: CenterOfMass,
	units: Units,
): void {
	const now = body.localCom();
	const on = (value: number | undefined, current: number) => {
		return Number.isFinite(value) ? units.toMeters(value as number) : current;
	};
	const x = on(wanted.x, now.x);
	const y = on(wanted.y, now.y);
	const z = on(wanted.z, now.z);
	if (Math.hypot(x - now.x, y - now.y, z - now.z) < CLOSE) {
		return;
	}
	const mass = body.mass();
	if (!(mass > 0)) {
		return;
	}
	const inertia = body.principalInertia();
	const frame = body.principalInertiaLocalFrame();
	for (let i = 0; i < body.numColliders(); i++) {
		const collider = body.collider(i);
		const at = collider.translationWrtParent() ?? { x: 0, y: 0, z: 0 };
		const share = collider.mass() / mass;
		collider.setMassProperties(
			collider.mass(),
			{ x: x - at.x, y: y - at.y, z: z - at.z },
			{ x: inertia.x * share, y: inertia.y * share, z: inertia.z * share },
			frame,
		);
	}
	body.recomputeMassPropertiesFromColliders();
}

/**
 * Give a body the centre of mass its shapes have, again.
 * @param body - the body
 */
export function resetCenterOfMass(body: RAPIER.RigidBody): void {
	for (let i = 0; i < body.numColliders(); i++) {
		const collider = body.collider(i);
		collider.setDensity(collider.density());
	}
	body.recomputeMassPropertiesFromColliders();
}
