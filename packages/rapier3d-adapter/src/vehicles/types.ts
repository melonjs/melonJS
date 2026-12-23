/**
 * What a vehicle is made of: its wheels, and how they are sprung and grip.
 */
import type { Renderable } from "melonjs";
import type { CenterOfMass } from "./centerOfMass";

/**
 * How a wheel is sprung and how it grips. Given on a
 * {@link VehicleDefinition} for every wheel, and on a
 * {@link VehicleWheelDefinition} for that one alone.
 */
export interface VehicleWheelSettings {
	/**
	 * How far the suspension reaches when nothing weighs on it, in pixels.
	 * Default: the wheel's radius.
	 */
	suspensionLength?: number;
	/**
	 * How far the suspension moves either way from its length, in pixels.
	 * Default: its length.
	 */
	suspensionTravel?: number;
	/**
	 * How hard the suspension pushes back, whatever the vehicle weighs.
	 * Default: enough for the vehicle to sink by about a quarter of the
	 * suspension's length under the world's gravity.
	 */
	suspensionStiffness?: number;
	/**
	 * How fast the suspension stops bouncing: `0` never, `1` at once.
	 * Default `0.5`.
	 */
	suspensionDamping?: number;
	/**
	 * How much the tyre holds before it slips, driving, braking and in a
	 * bend. Default `10.5`, which hardly ever slips; below `1` it is on ice.
	 * Can be changed at any time on the wheel.
	 */
	frictionSlip?: number;
	/**
	 * How fast the tyre stops a sideways slide, the same at any frame rate.
	 * Default `5`, which holds the road; about `1` drifts. Can be changed at
	 * any time on the wheel.
	 */
	sideFriction?: number;
}

/** A wheel of a {@link VehicleDefinition}. */
export interface VehicleWheelDefinition extends VehicleWheelSettings {
	/**
	 * The part of the vehicle's own model the wheel is, by its node's name,
	 * when the vehicle is a `GLTFModel` (from melonJS 20.24). The model says
	 * where the wheel is and how large, and the adapter steers and rolls that
	 * part, so nothing else is needed. Its axle runs along the model's X.
	 */
	node?: string;
	/**
	 * The wheel's centre, from the vehicle's `pos`: negative is its left.
	 * Default: the `node`'s, as for `y`, `z` and `radius`; needed without one.
	 */
	x?: number;
	/** the wheel's centre, from the vehicle's `pos`: positive is below */
	y?: number;
	/** the wheel's centre, from the vehicle's `depth`: positive is its front */
	z?: number;
	/** the wheel's radius, in pixels */
	radius?: number;
	/** whether `steering` turns it. Default `false` */
	steering?: boolean;
	/** whether `engineForce` drives it. Default `false` */
	traction?: boolean;
	/**
	 * What draws the wheel when it is not a `node` of the vehicle, a `Mesh`
	 * for one: placed, steered and rolled by
	 * the adapter each frame, from the way it was turned when the vehicle was
	 * made. Add it to the container the vehicle is in.
	 */
	renderable?: Renderable;
}

/** A wheel whose place and size are known, given or read from its node. */
export type PlacedWheel = VehicleWheelDefinition &
	Required<Pick<VehicleWheelDefinition, "x" | "y" | "z" | "radius">>;

/** What {@link Rapier3dAdapter.addVehicle} makes. */
export interface VehicleDefinition extends VehicleWheelSettings {
	/** the wheels, at least one */
	wheels: VehicleWheelDefinition[];
	/**
	 * Where its weight is, in pixels from its `pos` (and `depth` for `z`):
	 * as low as the wheels' centres, a car neither tips over in a bend nor
	 * rears up. Default, for each axis: the middle of the body's shapes.
	 */
	centerOfMass?: CenterOfMass;
}
