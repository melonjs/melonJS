/**
 * How a tyre stops a sideways slide.
 *
 * Rapier takes a share of the slide off each wheel at every step, but works
 * out the impulse from the wrong mass: the part of it that turns the body has
 * its inverse inertia twice over (`resolve_single_unilateral`, where the code
 * for the brakes is right). So the same car hardly steers when it is small or
 * light, and is thrown round when it is large. Told how far off Rapier is, a
 * wheel holds the same at any size, weight, scale and frame rate.
 */
import type * as RAPIER from "@dimforge/rapier3d-compat";
import { Vector3d } from "melonjs";

/** the share of a slide Rapier takes off when told to hold by 1 */
export const RAPIER_SHARE = 0.2;
/** how much of the wheel's height Rapier pushes at, so a car does not roll over */
const ROLL_INFLUENCE = 0.1;
/** how many times a second a slide is divided by e, on a `sideFriction` of 1 */
const RATE = 3;

const _measured = new Vector3d();
const _pushed = new Vector3d();
const _turned = new Vector3d();

/**
 * How a push turns a body.
 * @param body - the body
 * @param push - the push times its lever, from the body's centre of mass, in
 * the world: turned into what it adds to how fast the body turns
 * @returns `push`
 */
export function turnedBy(body: RAPIER.RigidBody, push: Vector3d): Vector3d {
	const inverse = body.effectiveWorldInvInertia();
	const { x, y, z } = push;
	return push.set(
		inverse.m11 * x + inverse.m12 * y + inverse.m13 * z,
		inverse.m21 * x + inverse.m22 * y + inverse.m23 * z,
		inverse.m31 * x + inverse.m32 * y + inverse.m33 * z,
	);
}

/**
 * What to tell Rapier for a wheel to take its part of a slide off.
 * @param body - the vehicle's body
 * @param contact - where the wheel meets the ground, from the body's centre
 * of mass along the world's axes, in meters
 * @param axle - which way its axle points in the world, one unit long
 * @param down - which way the body's underside points, one unit long
 * @param sideFriction - how fast the tyre stops a slide
 * @param seconds - the length of the step
 * @param wheels - how many wheels hold the vehicle
 * @returns the wheel's side friction stiffness, as Rapier takes it
 */
export function sideStiffness(
	body: RAPIER.RigidBody,
	contact: Vector3d,
	axle: Vector3d,
	down: Vector3d,
	sideFriction: number,
	seconds: number,
	wheels: number,
): number {
	const mass = body.invMass();
	// the slide is measured on the ground
	_measured.copy(contact).cross(axle);
	const rapiers = mass + turnedBy(body, _turned.copy(_measured)).length2();

	// the push is given nearly as high as the centre of mass
	const height = down.dot(contact) * (1 - ROLL_INFLUENCE);
	_pushed
		.set(
			contact.x - down.x * height,
			contact.y - down.y * height,
			contact.z - down.z * height,
		)
		.cross(axle);
	const right = mass + turnedBy(body, _turned.copy(_pushed)).dot(_measured);

	// never the whole of it in a step, so a slide is not turned into another
	const share = 1 - Math.exp(-RATE * Math.max(0, sideFriction) * seconds);
	// the wheels act together, those in front and those behind each for half
	return ((share * 2) / wheels / RAPIER_SHARE) * (rapiers / right);
}
