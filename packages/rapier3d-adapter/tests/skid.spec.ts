/**
 * `wheel.skidInfo`: how well a tyre held. Rapier keeps its own to itself, but
 * shows what each tyre pushed with. So the same step is run twice, with the
 * tyres' grip and with one that has no end: what the first pushed, next to
 * the second, is the share Rapier held with.
 */
import {
	Application,
	Box3d,
	boot,
	Renderable,
	Vector3d,
	video,
	World,
} from "melonjs";
import { beforeAll, describe, expect, it } from "vitest";
import { Rapier3dAdapter, type VehicleDefinition } from "../src/index";

type Scene = ReturnType<typeof scene>;

const RADIUS = 10;
const WHEELS = [
	{ x: -20, y: 8, z: 26, radius: RADIUS, steering: true },
	{ x: 20, y: 8, z: 26, radius: RADIUS, steering: true },
	{ x: -20, y: 8, z: -26, radius: RADIUS, traction: true },
	{ x: 20, y: 8, z: -26, radius: RADIUS, traction: true },
];

const scene = (
	def: Partial<VehicleDefinition> = {},
	options: ConstructorParameters<typeof Rapier3dAdapter>[0] = {},
	ground: "static" | "dynamic" = "static",
) => {
	const adapter = new Rapier3dAdapter(options);
	const world = new World(0, 0, 800, 600, adapter);
	const add = (y: number, bodyDef: Renderable["bodyDef"]) => {
		const thing = new Renderable(0, y, 10, 10);
		thing.alwaysUpdate = true;
		thing.bodyDef = bodyDef;
		world.addChild(thing, 0);
		return thing;
	};
	add(40, { type: "static", shapes: [new Box3d(0, 0, 0, 20000, 40, 20000)] });
	// something heavy, that the car stands on and that can move
	const floor = add(0, {
		type: ground,
		shapes: [new Box3d(0, 0, 0, 3000, 40, 3000)],
		density: 0.05,
		friction: 0,
	});
	const car = add(-45, {
		type: "dynamic",
		shapes: [new Box3d(0, 0, 0, 40, 10, 70)],
	});
	const vehicle = adapter.addVehicle(car, { wheels: WHEELS, ...def });
	const run = (steps: number) => {
		for (let i = 0; i < steps; i++) {
			world.update(1000 / 60);
		}
	};
	const mass = (car.body as Rapier3dAdapter.Body).mass();
	/** what each tyre pushed with in the last step */
	const pushes = () => {
		return vehicle.wheels.map((_wheel, i) => {
			return Math.hypot(
				vehicle.controller?.wheelForwardImpulse(i) ?? 0,
				vehicle.controller?.wheelSideImpulse(i) ?? 0,
			);
		});
	};
	run(60);
	return { adapter, world, car, floor, vehicle, run, mass, pushes };
};

/**
 * Drive two of the same car, and compare their last step.
 * @param make - makes the car
 * @param drive - drives it to the step before
 * @returns what `skidInfo` says, and what Rapier did
 */
const compare = (make: () => Scene, drive: (s: Scene) => void) => {
	const real = make();
	const endless = make();
	drive(real);
	drive(endless);
	for (const wheel of endless.vehicle.wheels) {
		wheel.frictionSlip = 1e6;
	}
	real.run(1);
	endless.run(1);
	const wanted = endless.pushes();
	return {
		said: real.vehicle.wheels.map((wheel) => {
			return wheel.skidInfo;
		}),
		held: real.pushes().map((push, i) => {
			return wanted[i] === 0 ? 1 : push / wanted[i];
		}),
	};
};

const expectSame = ({ said, held }: ReturnType<typeof compare>) => {
	said.forEach((skid, i) => {
		expect(skid).toBeCloseTo(held[i], 2);
	});
};

describe("wheel.skidInfo", () => {
	beforeAll(async () => {
		await Rapier3dAdapter.load();
		boot();
		const app = new Application(800, 600, {
			parent: "screen",
			renderer: video.CANVAS,
		});
		await app.init();
	});

	it("is 1 for a car that stands, drives and turns within its grip", () => {
		const s = scene();
		const all = () => {
			return s.vehicle.wheels.map((wheel) => {
				return wheel.skidInfo;
			});
		};
		expect(all()).toEqual([1, 1, 1, 1]);
		s.vehicle.engineForce = 100 * s.mass;
		s.run(60);
		expect(all()).toEqual([1, 1, 1, 1]);
		s.vehicle.steering = 0.2;
		s.run(20);
		expect(all()).toEqual([1, 1, 1, 1]);
	});

	it("tells the wheels that spin under too much gas from the others", () => {
		const result = compare(
			() => {
				return scene({ frictionSlip: 0.5 });
			},
			({ vehicle, mass }) => {
				vehicle.engineForce = 2000 * mass;
			},
		);
		expectSame(result);
		const [frontLeft, frontRight, backLeft, backRight] = result.said;
		// only those behind are driven
		expect([frontLeft, frontRight]).toEqual([1, 1]);
		expect(backLeft).toBeLessThan(0.5);
		expect(backRight).toBeLessThan(0.5);
	});

	it("tells a car thrown sideways how little each tyre holds", () => {
		for (const pixelsPerMeter of [16, 32, 100]) {
			for (const frictionSlip of [0.1, 0.4, 0.8]) {
				const result = compare(
					() => {
						return scene({ frictionSlip }, { pixelsPerMeter });
					},
					({ adapter, car }) => {
						adapter.setVelocity(car, new Vector3d(300, 0, 100));
					},
				);
				expectSame(result);
				expect(Math.max(...result.said)).toBeLessThan(1);
			}
		}
	});

	it("counts the brakes, straight on and in a bend", () => {
		for (const steering of [0, 0.4]) {
			const result = compare(
				() => {
					return scene({ frictionSlip: 0.3 });
				},
				({ adapter, car, vehicle, mass }) => {
					adapter.setVelocity(car, new Vector3d(0, 0, 400));
					vehicle.steering = steering;
					vehicle.brake = 3000 * mass;
				},
			);
			expectSame(result);
			expect(Math.min(...result.said)).toBeLessThan(0.9);
		}
	});

	it("holds for a car that slides, spins and is driven, step after step", () => {
		let state = 5;
		const between = (low: number, high: number) => {
			state = (state * 1664525 + 1013904223) % 4294967296;
			return low + (state / 4294967296) * (high - low);
		};
		let skidded = 0;
		for (let i = 0; i < 40; i++) {
			const velocity = new Vector3d(between(-300, 300), 0, between(-300, 300));
			const spin = new Vector3d(0, between(-4, 4), 0);
			const frictionSlip = between(0.1, 1.5);
			const [steering, engine] = [between(-0.6, 0.6), between(-800, 800)];
			const braking = between(0, 1) > 0.6;
			const steps = Math.floor(between(0, 20));
			const result = compare(
				() => {
					return scene({ frictionSlip });
				},
				(s) => {
					s.adapter.setVelocity(s.car, velocity);
					s.adapter.setAngularVelocity(s.car, spin);
					s.vehicle.steering = steering;
					s.vehicle.engineForce = braking ? 0 : engine * s.mass;
					s.vehicle.brake = braking ? 500 * s.mass : 0;
					s.run(steps);
				},
			);
			expectSame(result);
			skidded += result.said.filter((skid) => {
				return skid < 0.95;
			}).length;
		}
		// it is not only 1s that agree
		expect(skidded).toBeGreaterThan(40);
	});

	it("holds on ground that moves", () => {
		const result = compare(
			() => {
				return scene({ frictionSlip: 0.3 }, {}, "dynamic");
			},
			({ adapter, car, floor }) => {
				adapter.setVelocity(floor, new Vector3d(-200, 0, 80));
				adapter.setVelocity(car, new Vector3d(250, 0, 100));
			},
		);
		expectSame(result);
		expect(Math.max(...result.said)).toBeLessThan(1);
	});

	it("is 1 in the air, and again once the car is parked", () => {
		const s = scene({ frictionSlip: 0.2 });
		s.adapter.setVelocity(s.car, new Vector3d(300, 0, 0));
		s.run(2);
		const [wheel] = s.vehicle.wheels;
		expect(wheel.skidInfo).toBeLessThan(1);
		s.adapter.setVelocity(s.car, new Vector3d(300, -400, 0));
		s.run(10);
		expect(wheel.isInContact).toBe(false);
		expect(wheel.skidInfo).toBe(1);
		s.run(900);
		expect(wheel.isInContact).toBe(true);
		expect(wheel.skidInfo).toBe(1);
	});
});
