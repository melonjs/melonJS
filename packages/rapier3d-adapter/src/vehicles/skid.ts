/**
 * How well the tyres of a vehicle hold.
 *
 * Rapier works out what each tyre would need to hold the vehicle, and gives
 * it less when its grip does not reach that far: it keeps the share it gave
 * to itself. Everything it takes to work it out again is there, so this does
 * as its `update_friction`, for the tyres that gave all they had.
 */
import type * as RAPIER from "@dimforge/rapier3d-compat";
import { math, Vector3d } from "melonjs";
import { RAPIER_SHARE, turnedBy } from "./grip";

type XYZ = { x: number; y: number; z: number };

/** what Rapier counts of a push forward, next to a push sideways */
const FORWARD_SHARE = 0.5;
/** what rounding can leave between a tyre's grip and the whole of it */
const ROUNDING = 1e-3;

/** how a body moves: its speed, and how fast it turns */
interface Motion {
	linear: Vector3d;
	angular: Vector3d;
}

const vector = ({ x, y, z }: XYZ) => {
	return new Vector3d(x, y, z);
};

/**
 * How a body moves now.
 * @param body - the body
 * @returns its speed and how fast it turns
 */
export function motionOf(body: RAPIER.RigidBody): Motion {
	return { linear: vector(body.linvel()), angular: vector(body.angvel()) };
}

/**
 * How well each tyre held in the step that was just driven.
 * @param body - the vehicle's body
 * @param controller - its Rapier controller
 * @param before - how the body moved before the step
 * @param axles - which way each wheel's axle points in the world
 * @param seconds - the length of the step
 * @returns for each wheel, the share of what it needed that it held with: 1
 * when it did not slip, or is in the air
 */
export function skids(
	body: RAPIER.RigidBody,
	controller: RAPIER.DynamicRayCastVehicleController,
	before: Motion,
	axles: Vector3d[],
	seconds: number,
): number[] {
	const grips = axles.map((_axle, i) => {
		return (
			(controller.wheelSuspensionForce(i) ?? 0) *
			seconds *
			(controller.wheelFrictionSlip(i) ?? 0)
		);
	});
	const slips = grips.map((grip, i) => {
		const forward = controller.wheelForwardImpulse(i) ?? 0;
		const side = controller.wheelSideImpulse(i) ?? 0;
		const used = Math.hypot(forward * FORWARD_SHARE, side);
		return (
			controller.wheelIsInContact(i) &&
			used > 0 &&
			used >= grip * (1 - ROUNDING)
		);
	});
	if (!slips.includes(true)) {
		return slips.map(() => {
			return 1;
		});
	}

	// the suspension pushes first: the tyres hold what is left
	const linear = before.linear.clone();
	const angular = before.angular.clone();
	const onGround = grips.filter((_grip, i) => {
		return controller.wheelIsInContact(i);
	}).length;
	for (let i = 0; i < grips.length; i++) {
		const point = controller.wheelContactPoint(i);
		const normal = controller.wheelContactNormal(i);
		if (controller.wheelIsInContact(i) && point && normal) {
			const force = (controller.wheelSuspensionForce(i) ?? 0) * seconds;
			const push = vector(normal).scale(force, force, force);
			angular.add(turnedBy(body, fromCenter(body, point).cross(push)));
			const mass = body.invMass();
			linear.add(push.scale(mass, mass, mass));
		}
	}

	return slips.map((slipped, i) => {
		const point = controller.wheelContactPoint(i);
		const normal = controller.wheelContactNormal(i);
		if (!slipped || !point || !normal) {
			return 1;
		}
		const up = vector(normal);
		const across = axles[i].clone();
		const lean = across.dot(up);
		across.sub(up.clone().scale(lean, lean, lean)).normalize();
		const ahead = up.clone().cross(across).normalize();

		// what stands on something that moves pushes it too
		const parent = controller.wheelGroundObject(i)?.parent();
		const ground = parent?.isDynamic() ? parent : undefined;
		const speed = speedAt(body, { linear, angular }, point);
		if (ground !== undefined) {
			speed.sub(speedAt(ground, motionOf(ground), point));
		}
		// how much a push that way, there, changes the speed there
		const give = (
			way: Vector3d,
			effect: (lever: Vector3d, one: RAPIER.RigidBody) => number,
		) => {
			return [body, ground].reduce((sum, one) => {
				if (one === undefined) {
					return sum;
				}
				const lever = fromCenter(one, point).cross(way);
				return sum + one.invMass() + effect(lever.clone(), one);
			}, 0);
		};

		// (Rapier has the inertia twice over sideways: see `sideStiffness`)
		const side =
			(RAPIER_SHARE *
				speed.dot(across) *
				(controller.wheelSideFrictionStiffness(i) ?? 0)) /
			give(across, (lever, one) => {
				return turnedBy(one, lever).length2();
			});
		const engine = (controller.wheelEngineForce(i) ?? 0) * seconds;
		const brake = controller.wheelBrake(i) ?? 0;
		const forward =
			engine !== 0
				? engine
				: math.clamp(
						speed.dot(ahead) /
							give(ahead, (lever, one) => {
								return lever.dot(turnedBy(one, lever.clone()));
							}) /
							onGround,
						-brake,
						brake,
					);
		const wanted = Math.hypot(forward * FORWARD_SHARE, side);
		return wanted > 0 ? Math.min(1, grips[i] / wanted) : 1;
	});
}

/**
 * @param body - a body
 * @param point - a point of the world, in meters
 * @returns the way there from the body's centre of mass
 */
function fromCenter(body: RAPIER.RigidBody, point: XYZ): Vector3d {
	return vector(point).sub(vector(body.worldCom()));
}

/**
 * @param body - a body
 * @param motion - how it moves
 * @param motion.linear - its speed
 * @param motion.angular - how fast it turns
 * @param point - a point of it, in the world, in meters
 * @returns how fast that point goes
 */
function speedAt(
	body: RAPIER.RigidBody,
	{ linear, angular }: Motion,
	point: XYZ,
): Vector3d {
	return angular.clone().cross(fromCenter(body, point)).add(linear);
}
