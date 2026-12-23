/**
 * The vehicles of a world: made on a body, driven before every step of the
 * simulation, and gone with their body.
 */
import type * as RAPIER from "@dimforge/rapier3d-compat";
import type { Matrix3d, Renderable } from "melonjs";
import type { CollisionFilters } from "../colliders/CollisionFilters";
import type { Simulation } from "../Simulation";
import { resetCenterOfMass } from "./centerOfMass";
import type { PlacedWheel, VehicleDefinition } from "./types";
import { Vehicle } from "./Vehicle";
import { WheelNode } from "./WheelNode";

export class Vehicles {
	private readonly sim: Simulation;
	private readonly filters: CollisionFilters;
	/** each renderable's vehicle */
	private readonly made = new Map<Renderable, Vehicle>();

	/**
	 * @param sim - the simulation whose bodies it drives
	 * @param filters - what each collider collides with
	 */
	constructor(sim: Simulation, filters: CollisionFilters) {
		this.sim = sim;
		this.filters = filters;
	}

	/**
	 * Put a body on wheels.
	 * @param renderable - the renderable whose body it is
	 * @param def - the wheels
	 * @param gravity - the world's gravity, in pixels per second²
	 * @param base - the transform the renderable had when its body was made
	 * @returns the vehicle
	 */
	add(
		renderable: Renderable,
		def: VehicleDefinition,
		gravity: number,
		base: Matrix3d,
	): Vehicle {
		const body = this.sim.bodies.get(renderable);
		if (body === undefined || !body.isDynamic()) {
			throw new Error(
				"@melonjs/rapier3d-adapter: addVehicle() needs a renderable with a dynamic body in the world; give it a `bodyDef` and add it with addChild() first.",
			);
		}
		if (def.wheels.length === 0) {
			throw new Error(
				"@melonjs/rapier3d-adapter: addVehicle() needs at least one wheel.",
			);
		}
		// a body has one set of wheels: a second one replaces the first
		this.forget(renderable);
		const nodes = def.wheels.map(({ node }) => {
			return node === undefined
				? undefined
				: new WheelNode(renderable, body, base, node);
		});
		const wheels = def.wheels.map((wheel, i): PlacedWheel => {
			const place = nodes[i]?.place;
			const x = wheel.x ?? place?.x ?? Number.NaN;
			const y = wheel.y ?? place?.y ?? Number.NaN;
			const z = wheel.z ?? place?.z ?? Number.NaN;
			const radius = wheel.radius ?? nodes[i]?.radius ?? Number.NaN;
			if (!(radius > 0) || ![x, y, z, radius].every(Number.isFinite)) {
				throw new Error(
					`@melonjs/rapier3d-adapter: wheel ${i} needs a position and a radius above 0, in pixels (got x ${x}, y ${y}, z ${z}, radius ${radius}).`,
				);
			}
			return { ...def, ...wheel, x, y, z, radius };
		});
		const vehicle = new Vehicle(
			this.sim,
			renderable,
			body,
			wheels,
			nodes,
			gravity,
			def.centerOfMass,
		);
		this.made.set(renderable, vehicle);
		return vehicle;
	}

	/**
	 * @param renderable - a renderable
	 * @returns its vehicle, if it has one
	 */
	get(renderable: Renderable): Vehicle | undefined {
		return this.made.get(renderable);
	}

	/**
	 * Take the wheels off a body.
	 * @param renderable - the renderable whose body it is
	 */
	forget(renderable: Renderable): void {
		const vehicle = this.made.get(renderable);
		if (vehicle?.controller !== undefined) {
			this.sim.world.removeVehicleController(vehicle.controller);
			vehicle.controller = undefined;
			if (vehicle.centerOfMass !== undefined) {
				resetCenterOfMass(vehicle.body);
			}
			// parked, its body would stay up in the air, asleep
			vehicle.body.wakeUp();
		}
		this.made.delete(renderable);
	}

	/**
	 * Drive every vehicle, before a step of the simulation.
	 * @param seconds - the length of the step
	 */
	advance(seconds: number): void {
		for (const vehicle of this.made.values()) {
			const own = this.sim.collidersOf.get(vehicle.renderable) ?? [];
			vehicle.advance(
				seconds,
				// a finish line or a pickup is not ground
				this.sim.rapier.QueryFilterFlags.EXCLUDE_SENSORS,
				(collider: RAPIER.Collider) => {
					// (Rapier leaves the vehicle's own body out)
					return own.some((mine) => {
						return this.filters.passes(mine.handle, collider.handle);
					});
				},
			);
		}
	}

	/** Place what draws the wheels. */
	draw(): void {
		for (const vehicle of this.made.values()) {
			for (const wheel of vehicle.wheels) {
				wheel.draw();
			}
		}
	}

	/** Forget every vehicle, when the Rapier world that held them is freed. */
	clear(): void {
		for (const vehicle of this.made.values()) {
			vehicle.controller = undefined;
		}
		this.made.clear();
	}
}
