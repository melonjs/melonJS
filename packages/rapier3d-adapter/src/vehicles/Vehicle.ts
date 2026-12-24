/**
 * A vehicle: a body carried by its wheels. Each wheel is a ray cast down from
 * the body, sprung, steered and driven by Rapier's vehicle controller.
 *
 * The body's front is its +Z side, its right +X and its underside +Y, as the
 * engine's 3D convention has them.
 */
import type * as RAPIER from "@dimforge/rapier3d-compat";
import { Quaternion, type Renderable, Vector3d } from "melonjs";
import { type Pose, poseOf, writeTransform } from "../bodies/pose";
import type { Simulation } from "../Simulation";
import { type CenterOfMass, moveCenterOfMass } from "./centerOfMass";
import { sideStiffness } from "./grip";
import { motionOf, skids } from "./skid";
import type { PlacedWheel } from "./types";
import type { WheelNode } from "./WheelNode";

const AXIS_X = new Vector3d(1, 0, 0);
const AXIS_Y = new Vector3d(0, 1, 0);
// down is +Y: a suspension reaches that way, and every axle runs along X
const DOWN = { x: 0, y: 1, z: 0 };
const AXLE = { x: 1, y: 0, z: 0 };

const DEFAULT_DAMPING = 0.5;
const DEFAULT_FRICTION_SLIP = 10.5;
const DEFAULT_SIDE_FRICTION = 5;
// how much of its suspension's length a parked vehicle sinks by, by default
const DEFAULT_SINK = 0.25;

const _turn = new Quaternion();
const _point = new Vector3d();
const _axle = new Vector3d();
const _down = new Vector3d();

/** A wheel of a {@link Vehicle}. */
export class VehicleWheel {
	/** the wheel's radius, in pixels */
	readonly radius: number;
	/** whether the vehicle's `steering` turns it */
	steering: boolean;
	/** whether the vehicle's `engineForce` drives it */
	traction: boolean;
	/** how much the tyre holds before it slips: lower it on an oil slick */
	frictionSlip: number;
	/** how fast the tyre stops a sideways slide: lower it to drift */
	sideFriction: number;
	/**
	 * How well the tyre held in the last step: 1 with full grip, down to 0
	 * when it slides as on ice, held back by its `frictionSlip`. Below 1 it
	 * skids: the moment for smoke, a tyre mark and a squeal. A wheel in the
	 * air has 1: see {@link VehicleWheel#isInContact}.
	 * @example
	 * // smoke behind each tyre that skids, the more it does the thicker
	 * for (const wheel of vehicle.wheels) {
	 *     if (wheel.skidInfo < 0.9) {
	 *         smoke(wheel.getPosition(), 1 - wheel.skidInfo);
	 *     }
	 * }
	 */
	skidInfo = 1;
	/** what draws the wheel, when it is not a part of the vehicle's model */
	readonly renderable: Renderable | undefined;

	private readonly vehicle: Vehicle;
	private readonly index: number;
	/** the renderable's transform when the vehicle was made */
	private readonly pose: Pose | undefined;
	/** the part of the vehicle's model it is, if it is one */
	private readonly node: WheelNode | undefined;

	/**
	 * @param vehicle - the vehicle it carries
	 * @param index - which of its wheels
	 * @param def - what it was made from
	 * @param node - the part of the vehicle's model it is, if it is one
	 * @ignore
	 */
	constructor(
		vehicle: Vehicle,
		index: number,
		def: PlacedWheel,
		node: WheelNode | undefined,
	) {
		this.vehicle = vehicle;
		this.index = index;
		this.radius = def.radius;
		this.steering = def.steering === true;
		this.traction = def.traction === true;
		this.frictionSlip = def.frictionSlip ?? DEFAULT_FRICTION_SLIP;
		this.sideFriction = def.sideFriction ?? DEFAULT_SIDE_FRICTION;
		this.renderable = def.renderable;
		this.pose = def.renderable ? poseOf(def.renderable) : undefined;
		this.node = node;
	}

	/** Whether the wheel is on the ground, as of the last step. */
	get isInContact(): boolean {
		return this.vehicle.controller?.wheelIsInContact(this.index) ?? false;
	}

	/** How far the wheel has rolled, in radians: it grows going forward. */
	get rotation(): number {
		return this.vehicle.controller?.wheelRotation(this.index) ?? 0;
	}

	/**
	 * Where the wheel's centre is in the world, on its suspension.
	 * @param out - a vector to write it to
	 * @returns `out`, or a new vector, in pixels
	 */
	getPosition(out: Vector3d = new Vector3d()): Vector3d {
		if (!this.placeInBody(out)) {
			return out;
		}
		const { body, units } = this.vehicle;
		const { x, y, z, w } = body.rotation();
		const p = body.translation();
		_turn.set(x, y, z, w).apply(out);
		return out.set(
			units.toPixels(p.x) + out.x,
			units.toPixels(p.y) + out.y,
			units.toPixels(p.z) + out.z,
		);
	}

	/**
	 * What Rapier has to be told for the tyre to hold by its `sideFriction`.
	 * @param seconds - the length of the step
	 * @param wheels - how many wheels the vehicle has
	 * @returns the stiffness
	 * @ignore
	 */
	stiffness(seconds: number, wheels: number): number {
		const { body, units } = this.vehicle;
		if (!this.placeInBody(_point)) {
			return 0;
		}
		// where it touches the ground, from the body's centre of mass
		const { x, y, z, w } = body.rotation();
		const p = body.translation();
		const com = body.worldCom();
		_point.y += this.radius;
		const meters = units.toMeters(1);
		_point.scale(meters, meters, meters);
		_turn.set(x, y, z, w).apply(_point);
		_point.set(
			_point.x + p.x - com.x,
			_point.y + p.y - com.y,
			_point.z + p.z - com.z,
		);
		this.axle(_axle);
		_turn.apply(_down.set(0, 1, 0));
		return sideStiffness(
			body,
			_point,
			_axle,
			_down,
			finite(this.sideFriction),
			seconds,
			wheels,
		);
	}

	/**
	 * Which way the wheel's axle points in the world, steered.
	 * @param out - the vector to write it to
	 * @returns `out`, one unit long
	 * @ignore
	 */
	axle(out: Vector3d): Vector3d {
		const { body, steering } = this.vehicle;
		const { x, y, z, w } = body.rotation();
		const angle = this.steering ? finite(steering) : 0;
		_turn.set(x, y, z, w);
		_turn.apply(out.set(Math.cos(angle), 0, -Math.sin(angle)));
		return out;
	}

	/**
	 * Where the wheel's centre is, from the body's origin along its axes.
	 * @param out - the vector to write it to, in pixels
	 * @returns false, and `out` untouched, once the vehicle is removed
	 */
	private placeInBody(out: Vector3d): boolean {
		const { controller, units } = this.vehicle;
		const from = controller?.wheelChassisConnectionPointCs(this.index);
		if (!controller || !from) {
			return false;
		}
		// Rapier gives a length of 0 until the vehicle's first step
		const reach =
			(this.vehicle.hasRun
				? controller.wheelSuspensionLength(this.index)
				: controller.wheelSuspensionRestLength(this.index)) ?? 0;
		out.set(
			units.toPixels(from.x),
			units.toPixels(from.y + reach),
			units.toPixels(from.z),
		);
		return true;
	}

	/**
	 * Place, steer and roll what draws the wheel.
	 * @ignore
	 */
	draw(): void {
		if (this.node !== undefined && this.placeInBody(_point)) {
			this.node.draw(_point, this.turn(_turn.identity()));
		}
		if (this.renderable !== undefined && this.pose !== undefined) {
			const { x, y, z } = this.getPosition(_point);
			const body = this.vehicle.body.rotation();
			this.turn(_turn.set(body.x, body.y, body.z, body.w));
			writeTransform(this.renderable, x, y, z, _turn, this.pose);
		}
	}

	/**
	 * Add the wheel's steering and roll to a turn.
	 * @param turn - the turn it has with the body, or in it
	 * @returns `turn`
	 */
	private turn(turn: Quaternion): Quaternion {
		return (
			turn
				.rotate(this.steering ? this.vehicle.steering : 0, AXIS_Y)
				// the top of a wheel rolling forward goes toward +Z, and up is -Y
				.rotate(-this.rotation, AXIS_X)
		);
	}
}

/**
 * A vehicle made by {@link Rapier3dAdapter.addVehicle}: set its
 * `engineForce`, `brake` and `steering`, and read back how it runs.
 */
export class Vehicle {
	/** what the vehicle carries: the renderable its body belongs to */
	readonly renderable: Renderable;
	/** its wheels, in the order they were given */
	readonly wheels: readonly VehicleWheel[];
	/**
	 * How hard the engine pushes, shared by the wheels with `traction` that
	 * are on the ground: it gains `engineForce / mass` px/s each second, as
	 * with `applyForce`. Negative drives backward. It lasts until changed.
	 */
	engineForce = 0;
	/**
	 * How hard the brakes hold, shared by the wheels on the ground, in the
	 * same unit as `engineForce`. While it is above 0 the engine does not
	 * push. It lasts until changed.
	 */
	brake = 0;
	/**
	 * Which way the wheels with `steering` point, in radians: 0 straight
	 * ahead, positive to the right, as `yaw` turns. It lasts until changed.
	 */
	steering = 0;

	/** @ignore */
	readonly body: RAPIER.RigidBody;
	/** @ignore */
	readonly centerOfMass: CenterOfMass | undefined;
	/** @ignore */
	readonly units: Simulation["units"];
	/**
	 * Rapier's own controller, for the settings not covered here. It works
	 * in meters. Undefined once the vehicle is removed.
	 */
	controller: RAPIER.DynamicRayCastVehicleController | undefined;
	/**
	 * whether it was driven for a step yet
	 * @ignore
	 */
	hasRun = false;
	private steered = 0;

	/**
	 * @param sim - the simulation the body lives in
	 * @param renderable - the renderable the body belongs to
	 * @param body - its body
	 * @param wheels - its wheels, with the vehicle's settings under their own
	 * @param nodes - the part of its model each wheel is, if it is one
	 * @param gravity - the world's gravity, in pixels per second²
	 * @param centerOfMass - where its weight is, if not where its shapes are
	 * @ignore
	 */
	constructor(
		sim: Simulation,
		renderable: Renderable,
		body: RAPIER.RigidBody,
		wheels: PlacedWheel[],
		nodes: (WheelNode | undefined)[],
		gravity: number,
		centerOfMass?: CenterOfMass,
	) {
		this.renderable = renderable;
		this.body = body;
		this.units = sim.units;
		this.centerOfMass = centerOfMass;
		this.balance();
		const controller = sim.world.createVehicleController(body);
		controller.indexUpAxis = 1;
		controller.setIndexForwardAxis = 2;
		this.controller = controller;
		this.wheels = wheels.map((wheel, index) => {
			this.addWheel(controller, index, wheel, gravity, wheels.length);
			return new VehicleWheel(this, index, wheel, nodes[index]);
		});
	}

	/**
	 * How fast it goes toward its front, in pixels per second: negative
	 * backward, and 0 when it only slides sideways.
	 */
	get speed(): number {
		if (this.controller === undefined) {
			return 0;
		}
		const { x, y, z, w } = this.body.rotation();
		const v = this.body.linvel();
		_point.set(0, 0, 1);
		_turn.set(x, y, z, w).apply(_point);
		return this.units.toPixels(
			v.x * _point.x + v.y * _point.y + v.z * _point.z,
		);
	}

	/** Whether any wheel is on the ground, as of the last step. */
	get isInContact(): boolean {
		return this.wheels.some((wheel) => {
			return wheel.isInContact;
		});
	}

	/**
	 * Drive the body for one step of the simulation.
	 * @param seconds - the length of the step
	 * @param flags - what the wheels never stand on
	 * @param stands - whether the wheels stand on a collider
	 * @ignore
	 */
	advance(
		seconds: number,
		flags: RAPIER.QueryFilterFlags,
		stands: (collider: RAPIER.Collider) => boolean,
	): void {
		const { body, controller, units, wheels } = this;
		if (controller === undefined || !body.isDynamic()) {
			return;
		}
		const force = finite(this.engineForce);
		const brake = Math.max(0, finite(this.brake));
		const steering = finite(this.steering);
		if (body.isSleeping()) {
			// parked: nothing moves it until it is driven
			if (force === 0 && steering === this.steered) {
				for (const wheel of wheels) {
					wheel.skidInfo = 1;
				}
				return;
			}
			body.wakeUp();
		}
		this.steered = steering;
		// a new mass or new shapes since the last step moved it
		this.balance();
		let driven = 0;
		for (const wheel of wheels) {
			if (wheel.traction) driven++;
		}
		for (let i = 0; i < wheels.length; i++) {
			const wheel = wheels[i];
			// Rapier ignores the brake of a wheel its engine drives: here the
			// brake wins
			controller.setWheelEngineForce(
				i,
				wheel.traction && brake === 0 ? units.toMeters(force) / driven : 0,
			);
			// Rapier's brake is an impulse for each step, so the same value
			// would stop a vehicle sooner at a higher frame rate
			controller.setWheelBrake(
				i,
				(units.toMeters(brake) * seconds) / wheels.length,
			);
			// Rapier turns a wheel about its up, -Y here: the other way round
			controller.setWheelSteering(i, wheel.steering ? -steering : 0);
			controller.setWheelFrictionSlip(i, finite(wheel.frictionSlip));
			controller.setWheelSideFrictionStiffness(
				i,
				wheel.stiffness(seconds, wheels.length),
			);
		}
		const before = motionOf(body);
		controller.updateVehicle(seconds, flags, undefined, stands);
		const axles = wheels.map((wheel) => {
			return wheel.axle(new Vector3d());
		});
		skids(body, controller, before, axles, seconds).forEach((skid, i) => {
			wheels[i].skidInfo = skid;
		});
		this.hasRun = true;
	}

	/** Put its weight where it was asked for. */
	private balance(): void {
		if (this.centerOfMass !== undefined) {
			moveCenterOfMass(this.body, this.centerOfMass, this.units);
		}
	}

	/**
	 * Add a wheel to the Rapier controller.
	 * @param controller - the controller
	 * @param index - which wheel
	 * @param wheel - its definition, with the vehicle's settings under its own
	 * @param gravity - the world's gravity, in pixels per second²
	 * @param count - how many wheels the vehicle has
	 */
	private addWheel(
		controller: RAPIER.DynamicRayCastVehicleController,
		index: number,
		wheel: PlacedWheel,
		gravity: number,
		count: number,
	): void {
		const { units } = this;
		const length = wheel.suspensionLength ?? wheel.radius;
		const stiffness =
			wheel.suspensionStiffness ?? gravity / (count * length * DEFAULT_SINK);
		// the ray starts where the suspension is fixed, its length above the
		// wheel's centre
		controller.addWheel(
			units.inMeters(wheel.x, wheel.y - length, wheel.z),
			DOWN,
			AXLE,
			units.toMeters(length),
			units.toMeters(wheel.radius),
		);
		controller.setWheelMaxSuspensionTravel(
			index,
			units.toMeters(wheel.suspensionTravel ?? length),
		);
		controller.setWheelSuspensionStiffness(index, stiffness);
		// Rapier takes a rate; critical damping is 2√k
		const damping =
			(wheel.suspensionDamping ?? DEFAULT_DAMPING) * 2 * Math.sqrt(stiffness);
		controller.setWheelSuspensionCompression(index, damping);
		controller.setWheelSuspensionRelaxation(index, damping);
		controller.setWheelMaxSuspensionForce(index, Number.MAX_VALUE);
	}
}

/**
 * A setting that is a number, or 0: one that is not would leave the body
 * stuck for good.
 * @param value - the setting
 * @returns the value, or 0
 */
function finite(value: number): number {
	return Number.isFinite(value) ? value : 0;
}
