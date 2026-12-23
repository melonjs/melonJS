/**
 * `addVehicle()`: a body on wheels. Driven through a real world, for its
 * units and directions, the same at any frame rate, what counts as ground,
 * the wheels as they are drawn, and what is left when its body goes.
 */
import {
	Application,
	Box3d,
	boot,
	collision,
	GLTFModel,
	Mesh,
	math,
	Renderable,
	Vector3d,
	video,
	World,
} from "melonjs";
import { beforeAll, describe, expect, it } from "vitest";
import { Rapier3dAdapter, type VehicleDefinition } from "../src/index";

const GROUND = 0; // the top of the floor
const RADIUS = 10;
const WHEELS = [
	{ x: -20, y: 8, z: 26, radius: RADIUS, steering: true },
	{ x: 20, y: 8, z: 26, radius: RADIUS, steering: true },
	{ x: -20, y: 8, z: -26, radius: RADIUS, traction: true },
	{ x: 20, y: 8, z: -26, radius: RADIUS, traction: true },
];

/**
 * A square mesh, to draw a wheel with.
 * @param rightHanded - whether it turns as a glTF part does
 * @returns the mesh
 */
function wheelMesh(rightHanded: boolean) {
	return new Mesh(0, 0, {
		vertices: new Float32Array([0, -1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1]),
		uvs: new Float32Array(8),
		indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
		normalize: false,
		rightHanded,
		width: 20,
		height: 20,
	});
}

/**
 * A car a little above a wide floor.
 * @param options - the adapter's options, the frame rate, and changes to the car
 * @param options.hz - frames a second
 * @param options.adapter - the adapter's options
 * @param options.def - changes to the vehicle
 * @param options.floor - whether there is a floor
 * @param options.shape - the car's shape
 * @returns the scene, and a way to run it
 */
function scene({
	hz = 60,
	adapter: options = {},
	def = {},
	floor = true,
	shape = new Box3d(0, 0, 0, 40, 10, 70),
}: {
	hz?: number;
	adapter?: ConstructorParameters<typeof Rapier3dAdapter>[0];
	def?: Partial<VehicleDefinition>;
	floor?: boolean;
	shape?: Box3d;
} = {}) {
	const adapter = new Rapier3dAdapter(options);
	const world = new World(0, 0, 800, 600, adapter);
	const add = (shape: Box3d, y: number, extra = {}, type = "static") => {
		const r = new Renderable(0, y, 10, 10);
		r.alwaysUpdate = true;
		r.bodyDef = { type: type as "static", shapes: [shape], ...extra };
		world.addChild(r, 0);
		return r;
	};
	if (floor) {
		add(new Box3d(0, 0, 0, 20000, 40, 20000), GROUND + 20);
	}
	const car = add(shape, -25, {}, "dynamic");
	const vehicle = adapter.addVehicle(car, { wheels: WHEELS, ...def });
	const run = (seconds: number) => {
		for (let i = 0; i < Math.round(seconds * hz); i++) {
			world.update(1000 / hz);
		}
	};
	const mass = () => {
		return (car.body as Rapier3dAdapter.Body).mass();
	};
	return { adapter, world, car, vehicle, run, mass, add };
}

beforeAll(async () => {
	await Rapier3dAdapter.load();
	boot();
	const app = new Application(800, 600, {
		parent: "screen",
		renderer: video.CANVAS,
	});
	await app.init();
});

describe("addVehicle: driving", () => {
	it("goes on two wheels, as long as the game balances it", () => {
		for (const balanced of [false, true]) {
			const { adapter, car, vehicle, run, mass } = scene({
				shape: new Box3d(0, 0, 0, 8, 14, 60),
				def: {
					wheels: [
						{ x: 0, y: 8, z: 26, radius: RADIUS, steering: true },
						{ x: 0, y: 8, z: -26, radius: RADIUS, traction: true },
					],
				},
			});
			const leanOf = () => {
				const { y } = adapter.getRotation(car).apply(new Vector3d(1, 0, 0));
				return Math.asin(math.clamp(y, -1, 1));
			};
			for (let i = 0; i < 240; i++) {
				vehicle.engineForce = vehicle.speed < 200 ? mass() * 150 : 0;
				vehicle.steering = i > 90 ? 0.15 : 0;
				if (balanced) {
					// as the README has it
					const ahead = adapter.getRotation(car).apply(new Vector3d(0, 0, 1));
					const spin = adapter.getAngularVelocity3d(car);
					const roll = -10 * leanOf() - spin.dot(ahead);
					spin.add(ahead.scale(roll, roll, roll));
					adapter.setAngularVelocity(car, spin);
				}
				run(1 / 60);
			}
			if (balanced) {
				expect(Math.abs(leanOf())).toBeLessThan(0.1);
				expect(vehicle.speed).toBeGreaterThan(150);
				const ahead = adapter.getRotation(car).apply(new Vector3d(0, 0, 1));
				expect(Math.atan2(ahead.x, ahead.z)).toBeGreaterThan(0.5);
			} else {
				expect(Math.abs(leanOf())).toBeGreaterThan(1);
			}
		}
	});

	it("stands on its wheels, sunk by a quarter of its suspension", () => {
		for (const gravity of [320, 980]) {
			for (const pixelsPerMeter of [16, 32, 100]) {
				const { car, run } = scene({
					adapter: { gravity: { x: 0, y: gravity }, pixelsPerMeter },
				});
				run(3);
				// wheel centre at 8 below pos, radius 10, suspension 10
				const sunk = car.pos.y - (GROUND - 8 - RADIUS);
				expect(sunk).toBeGreaterThan(1.7);
				expect(sunk).toBeLessThan(2.7);
			}
		}
	});

	it("gains engineForce / mass a second toward +Z, whatever the scale", () => {
		for (const pixelsPerMeter of [16, 32, 100]) {
			for (const subSteps of [1, 4]) {
				const s = scene({ adapter: { pixelsPerMeter, subSteps } });
				s.run(1);
				s.vehicle.engineForce = 120 * s.mass();
				s.run(1);
				expect(s.vehicle.speed).toBeGreaterThan(114);
				expect(s.vehicle.speed).toBeLessThan(121);
				expect(s.car.depth).toBeGreaterThan(50);
				expect(Math.abs(s.car.pos.x)).toBeLessThan(1);
			}
		}
	});

	it("goes backward on a negative force, with a negative speed", () => {
		const s = scene();
		s.run(1);
		s.vehicle.engineForce = -120 * s.mass();
		s.run(1);
		expect(s.vehicle.speed).toBeLessThan(-100);
		expect(s.car.depth).toBeLessThan(-50);
	});

	it("steers to the right on a positive angle, as yaw turns", () => {
		for (const side of [1, -1]) {
			const s = scene();
			s.run(1);
			s.vehicle.engineForce = 120 * s.mass();
			s.vehicle.steering = 0.3 * side;
			s.run(1.2);
			expect(s.car.pos.x * side).toBeGreaterThan(5);
			const front = s.adapter.getRotation(s.car).apply(new Vector3d(0, 0, 1));
			expect(front.x * side).toBeGreaterThan(0.2);
		}
	});

	it("brakes the same at any frame rate, and the brake wins over the engine", () => {
		const lost = [30, 60, 120].map((hz) => {
			const s = scene({ hz });
			s.run(1);
			s.vehicle.engineForce = 200 * s.mass();
			s.run(1.5);
			const before = s.vehicle.speed;
			// the engine is still on
			s.vehicle.brake = 100 * s.mass();
			s.run(1);
			return before - s.vehicle.speed;
		});
		for (const l of lost) {
			expect(l).toBeGreaterThan(90);
			expect(l).toBeLessThan(110);
		}
	});

	/**
	 * How fast a car pushed sideways still slides.
	 * @param def - its grip
	 * @param hz - frames a second
	 * @returns its sideways speed after 0.3 seconds, from 120 px/s
	 */
	const slide = (def: Partial<VehicleDefinition>, hz = 60) => {
		const s = scene({ hz, def });
		s.run(1);
		s.adapter.setVelocity(s.car, new Vector3d(120, 0, 0));
		s.run(0.3);
		return s.adapter.getVelocity3d(s.car).x;
	};

	it("holds the road by default, and slides on a low grip", () => {
		expect(Math.abs(slide({}))).toBeLessThan(5);
		expect(slide({ sideFriction: 1 })).toBeGreaterThan(40);
		expect(slide({ frictionSlip: 0.2 })).toBeGreaterThan(80);
	});

	/**
	 * How fast a car driven at a steady speed turns.
	 * @param options - what the car is like
	 * @param options.size - how many times the usual car it is
	 * @param options.pixelsPerMeter - the adapter's scale
	 * @param options.density - its shape's density
	 * @param options.hz - frames a second
	 * @param options.sideFriction - its tyres' grip
	 * @returns its turn as a part of the ideal one, that of wheels which never
	 * slide
	 */
	const turning = ({
		size = 1,
		pixelsPerMeter = 32,
		density = 1,
		hz = 60,
		sideFriction = 5,
	}) => {
		const adapter = new Rapier3dAdapter({ pixelsPerMeter });
		const world = new World(0, 0, 800, 600, adapter);
		const add = (shape: Box3d, y: number, type: "static" | "dynamic") => {
			const r = new Renderable(0, y, 10, 10);
			r.alwaysUpdate = true;
			r.bodyDef = { type, shapes: [shape], density };
			world.addChild(r, 0);
			return r;
		};
		add(new Box3d(0, 0, 0, 20000, 40, 20000), 20, "static");
		const car = add(
			new Box3d(0, 0, 0, 40 * size, 10 * size, 70 * size),
			-25 * size,
			"dynamic",
		);
		const { body, steering, wheels } = Object.assign(
			adapter.addVehicle(car, {
				sideFriction,
				wheels: WHEELS.map((wheel) => {
					return {
						...wheel,
						x: wheel.x * size,
						y: wheel.y * size,
						z: wheel.z * size,
						radius: wheel.radius * size,
					};
				}),
			}),
			{ steering: 0.2 },
		);
		expect(wheels).toHaveLength(4);
		const speed = 120 * size;
		let turned = 0;
		for (let i = 0; i < hz * 2; i++) {
			const { y, w } = body.rotation();
			const heading = 2 * Math.atan2(y, w);
			const [x, z] = [Math.sin(heading), Math.cos(heading)];
			const v = body.linvel();
			const slide = v.x * z - v.z * x;
			// held at one speed forward, free to slide sideways
			const forward = speed / pixelsPerMeter;
			body.setLinvel(
				{ x: x * forward + z * slide, y: v.y, z: z * forward - x * slide },
				true,
			);
			world.update(1000 / hz);
			// once it is steady
			if (i >= hz) {
				turned += body.angvel().y / hz;
			}
		}
		return turned / ((speed * Math.tan(steering)) / (52 * size));
	};

	it("turns as its wheels point, whatever its size, weight and scale", () => {
		for (const car of [
			{},
			{ size: 0.2 },
			{ size: 4 },
			{ pixelsPerMeter: 8 },
			{ pixelsPerMeter: 64 },
			{ pixelsPerMeter: 200 },
			{ density: 0.05 },
			{ density: 20 },
			{ hz: 30 },
			{ hz: 144 },
			{ sideFriction: 40 },
		]) {
			const part = turning(car);
			expect(part, JSON.stringify(car)).toBeGreaterThan(0.85);
			expect(part, JSON.stringify(car)).toBeLessThan(1.1);
		}
	});

	it("carries its weight where it is told, and drives off without rearing up", () => {
		// how far up the front of a tall car comes, driving off hard
		const rears = (def: Partial<VehicleDefinition>) => {
			const s = scene({
				shape: new Box3d(0, -30, 0, 40, 60, 70),
				def,
			});
			s.run(1);
			s.vehicle.engineForce = 700 * s.vehicle.body.mass();
			let up = 0;
			for (let i = 0; i < 40; i++) {
				s.run(1 / 60);
				const nose = new Vector3d(0, 0, 1);
				s.adapter.getRotation(s.car).apply(nose);
				up = Math.max(up, -nose.y);
			}
			return up;
		};
		// over on its back, and no more than a squat on its suspension
		expect(rears({})).toBeGreaterThan(0.9);
		expect(rears({ centerOfMass: { y: 5 } })).toBeLessThan(0.15);
	});

	it("keeps its centre of mass, its mass and its inertia, whatever happens to the body", () => {
		const s = scene({ def: { centerOfMass: { y: 6, z: -8 } } });
		const plain = scene({});
		const { body } = s.vehicle;
		const center = () => {
			const { x, y, z } = body.localCom();
			return [x, y, z].map((meters) => {
				return Math.round(s.adapter.pixelsPerMeter * meters * 100) / 100;
			});
		};
		expect(center()).toEqual([0, 6, -8]);
		expect(body.mass()).toBeCloseTo(plain.vehicle.body.mass(), 5);
		const inertia = plain.vehicle.body.principalInertia();
		expect(body.principalInertia().y).toBeCloseTo(inertia.y, 4);

		(s.car.body as Rapier3dAdapter.Body).setMass?.(3);
		s.run(0.1);
		expect(center()).toEqual([0, 6, -8]);
		expect(body.mass()).toBeCloseTo(3, 4);

		s.adapter.updateShape(s.car, [
			new Box3d(0, -10, 0, 40, 10, 70),
			new Box3d(0, -20, -10, 30, 10, 30),
		]);
		s.run(0.1);
		expect(center()).toEqual([0, 6, -8]);

		// without its wheels, it is a body like any other again
		s.adapter.removeVehicle(s.vehicle);
		expect(center()[1]).toBeLessThan(-9);
	});

	it("slides the same at any frame rate", () => {
		const at60 = slide({ sideFriction: 1 });
		expect(Math.abs(slide({ sideFriction: 1 }, 30) - at60)).toBeLessThan(4);
		expect(Math.abs(slide({ sideFriction: 1 }, 120) - at60)).toBeLessThan(4);
	});

	it("a wheel's grip is its own, and can change while it runs", () => {
		const s = scene({
			def: {
				sideFriction: 3,
				wheels: WHEELS.map((w, i) => {
					return i < 2 ? { ...w, sideFriction: 4 } : w;
				}),
			},
		});
		const grips = s.vehicle.wheels.map((w) => {
			return w.sideFriction;
		});
		expect(grips).toEqual([4, 4, 3, 3]);
		s.run(1);
		for (const wheel of s.vehicle.wheels) {
			wheel.frictionSlip = 0.1; // an oil slick
		}
		s.adapter.setVelocity(s.car, new Vector3d(120, 0, 0));
		s.run(0.3);
		expect(s.adapter.getVelocity3d(s.car).x).toBeGreaterThan(80);
	});

	it("a setting that is not a number does nothing, and leaves the car whole", () => {
		const s = scene();
		s.run(1);
		s.vehicle.engineForce = Number.NaN;
		s.vehicle.brake = Number.NaN;
		s.vehicle.steering = Number.NaN;
		s.run(0.5);
		expect(Number.isFinite(s.car.pos.y)).toBe(true);
		s.vehicle.engineForce = 100 * s.mass();
		s.vehicle.brake = 0;
		s.vehicle.steering = 0;
		s.run(1);
		expect(s.vehicle.speed).toBeGreaterThan(80);
	});

	it("wakes from its rest when it is driven", () => {
		const s = scene();
		s.run(8);
		expect(s.adapter.isSleeping(s.car)).toBe(true);
		s.vehicle.engineForce = 120 * s.mass();
		s.run(1);
		expect(s.vehicle.speed).toBeGreaterThan(80);
	});
});

describe("addVehicle: what its wheels stand on", () => {
	it("wakes up, parked, to turn its wheels", () => {
		const s = scene();
		s.run(6);
		expect(s.adapter.isSleeping(s.car)).toBe(true);
		s.vehicle.steering = 0.3;
		s.run(1 / 60);
		expect(s.adapter.isSleeping(s.car)).toBe(false);
	});

	it("never on its own body, one that collides with its kind", () => {
		const { PLAYER_OBJECT, WORLD_SHAPE } = collision.types;
		const s = scene({
			// low enough for a wheel to reach into it from above
			shape: new Box3d(0, 6, 0, 60, 20, 80),
		});
		s.adapter.setCollisionType(s.car, PLAYER_OBJECT);
		s.adapter.setCollisionMask(s.car, PLAYER_OBJECT | WORLD_SHAPE);
		s.adapter.setPosition(s.car, new Vector3d(0, -5000, 0));
		s.run(0.2);
		expect(s.vehicle.isInContact).toBe(false);
	});

	it("is in contact on the ground, and not in the air", () => {
		const s = scene();
		s.run(1);
		expect(s.vehicle.isInContact).toBe(true);
		expect(
			s.vehicle.wheels.every((w) => {
				return w.isInContact;
			}),
		).toBe(true);
		s.adapter.setPosition(s.car, new Vector3d(0, -500, 0));
		s.run(0.1);
		expect(s.vehicle.isInContact).toBe(false);
	});

	it("drives through a sensor, not over it", () => {
		const s = scene();
		s.run(1);
		const rest = s.car.pos.y;
		const line = s.add(new Box3d(0, 0, 0, 400, 14, 80), GROUND - 7, {
			isSensor: true,
		});
		s.adapter.setPosition(line, new Vector3d(0, GROUND - 7, 120));
		s.vehicle.engineForce = 120 * s.mass();
		let highest = rest;
		for (let i = 0; i < 300 && s.car.depth < 240; i++) {
			s.run(1 / 60);
			highest = Math.min(highest, s.car.pos.y);
		}
		expect(s.car.depth).toBeGreaterThan(240);
		expect(rest - highest).toBeLessThan(2);
	});

	it("falls through what its body does not collide with", () => {
		const s = scene({ floor: false });
		s.add(new Box3d(0, 0, 0, 2000, 40, 2000), GROUND + 20, {
			collisionType: collision.types.WORLD_SHAPE,
		});
		s.adapter.setCollisionMask(s.car, collision.types.ENEMY_OBJECT);
		s.run(1);
		expect(s.vehicle.isInContact).toBe(false);
		expect(s.car.pos.y).toBeGreaterThan(50);
	});
});

describe("addVehicle: the wheels as they are drawn", () => {
	it("rest on the ground, turn with the steering and roll with the road", () => {
		for (const rightHanded of [false, true]) {
			const mesh = wheelMesh(rightHanded);
			const wheels = WHEELS.map((w, i) => {
				return i === 0 ? { ...w, renderable: mesh } : w;
			});
			const s = scene({ def: { wheels } });
			s.world.addChild(mesh, 0);
			s.run(1);
			// its lowest point is on the floor, under its place on the car
			expect(mesh.pos.y + RADIUS).toBeCloseTo(GROUND, 0);
			expect(mesh.pos.x).toBeCloseTo(-20, 0);
			expect(mesh.depth).toBeCloseTo(26, 0);

			// the engine's own check of which way a drawn mesh points
			const yawBefore = mesh.yaw;
			s.vehicle.steering = 0.3;
			s.run(0.1);
			const turned = mesh.yaw - yawBefore;
			expect(Math.atan2(Math.sin(turned), Math.cos(turned))).toBeCloseTo(
				0.3,
				1,
			);
			s.vehicle.steering = 0;
		}
	});

	it("rolls forward: its top goes to its front, as far as the road", () => {
		// a plain renderable turns in the engine's own space
		const drawn = new Renderable(0, 0, 10, 10);
		const wheels = WHEELS.map((w, i) => {
			return i === 0 ? { ...w, renderable: drawn } : w;
		});
		const s = scene({ def: { wheels } });
		s.world.addChild(drawn, 0);
		s.run(1);
		const wheel = s.vehicle.wheels[0];
		const from = s.car.depth;
		const rolled = wheel.rotation;
		s.vehicle.engineForce = 120 * s.mass();
		for (let i = 0; i < 600 && wheel.rotation < 1; i++) {
			s.run(1 / 60);
		}
		const top = new Vector3d(0, -1, 0);
		drawn.currentTransform.apply(top);
		expect(top.z).toBeGreaterThan(0.7);
		expect(top.y).toBeLessThan(0);
		s.run(1);
		const road = s.car.depth - from;
		expect(road).toBeGreaterThan(50);
		expect(((wheel.rotation - rolled) * RADIUS) / road).toBeCloseTo(1, 1);
	});

	it("getPosition writes into the vector given", () => {
		const s = scene();
		s.run(1);
		const out = new Vector3d();
		expect(s.vehicle.wheels[3].getPosition(out)).toBe(out);
		expect(out.x).toBeCloseTo(20, 0);
		expect(out.z).toBeCloseTo(-26, 0);
	});
});

describe("addVehicle: its life", () => {
	it("goes with its body, and reads as standing still from then on", () => {
		const s = scene();
		s.vehicle.engineForce = 100 * s.mass();
		s.run(1);
		s.world.removeChildNow(s.car);
		s.run(0.1);
		expect(s.vehicle.speed).toBe(0);
		expect(s.vehicle.isInContact).toBe(false);
		expect(s.vehicle.wheels[0].rotation).toBe(0);
		expect(() => {
			s.adapter.removeVehicle(s.vehicle);
		}).not.toThrow();
	});

	it("getVehicle finds a body's vehicle, until it is taken off", () => {
		const s = scene();
		expect(s.adapter.getVehicle(s.vehicle.renderable)).toBe(s.vehicle);
		expect(s.adapter.getVehicle(new Renderable(0, 0, 1, 1))).toBeUndefined();
		s.adapter.removeVehicle(s.vehicle);
		expect(s.adapter.getVehicle(s.vehicle.renderable)).toBeUndefined();
	});

	it("removeVehicle takes the wheels off, and the body drops", () => {
		const s = scene();
		s.run(1);
		const up = s.car.pos.y;
		s.adapter.removeVehicle(s.vehicle);
		s.run(1);
		expect(s.car.pos.y).toBeGreaterThan(up + 5);
	});

	it("a second vehicle on a body replaces the first", () => {
		const s = scene();
		const next = s.adapter.addVehicle(s.car, { wheels: WHEELS });
		s.vehicle.engineForce = 1000 * s.mass();
		s.adapter.removeVehicle(s.vehicle); // the old one: nothing to do
		s.run(1);
		expect(next.isInContact).toBe(true);
		expect(Math.abs(next.speed)).toBeLessThan(1);
	});

	it("reads as standing still once its adapter is gone", () => {
		const s = scene();
		s.run(1);
		s.adapter.destroy();
		expect(s.vehicle.speed).toBe(0);
	});

	it("refuses a body that cannot be driven, and a wheel with no size", () => {
		const s = scene();
		const wall = s.add(new Box3d(0, 0, 0, 10, 10, 10), -500);
		expect(() => {
			s.adapter.addVehicle(wall, { wheels: WHEELS });
		}).toThrow(/dynamic body/);
		expect(() => {
			s.adapter.addVehicle(s.car, { wheels: [] });
		}).toThrow(/at least one wheel/);
		expect(() => {
			s.adapter.addVehicle(s.car, {
				wheels: [{ x: 0, y: 0, z: 0, radius: 0 }],
			});
		}).toThrow(/wheel 0/);
	});
});

describe("a wheel that is a part of the vehicle's model", () => {
	const SCALE = 10;

	/**
	 * A part of a model: a box, in the file's units.
	 * @param w - its width
	 * @param h - its height
	 * @param d - its depth
	 * @returns the primitive, as the loader gives it
	 */
	const part = (w: number, h: number, d: number) => {
		const box = new Mesh(0, 0, { shape: new Box3d(0, 0, 0, w, h, d) });
		return {
			vertices: box.originalVertices,
			uvs: box.uvs,
			indices: box.indices,
			vertexCount: box.vertexCount,
		};
	};

	/**
	 * A car as a file has it, Y-up: a body, and two wheels 4 wide on it. The
	 * back one is on a node turned a quarter round its axle, and twice as big.
	 * @returns the model
	 */
	const carModel = () => {
		const node = (index: number, name: string, extra: object) => {
			return {
				index,
				name,
				translation: [0, 0, 0],
				rotation: [0, 0, 0, 1],
				scale: [1, 1, 1],
				children: [],
				primitives: [],
				...extra,
			};
		};
		return new GLTFModel(
			{
				nodes: [],
				animations: [],
				bounds: { min: [-3, 0, -4], max: [3, 3, 4] },
				graph: {
					roots: [0],
					nodes: {
						0: node(0, "body", {
							translation: [0, 1, 0],
							children: [1, 2],
							primitives: [part(3, 1, 6)],
						}),
						1: node(1, "front", {
							translation: [2, -1, -3],
							primitives: [part(1, 2, 0)],
						}),
						2: node(2, "back", {
							translation: [2, -1, 3],
							rotation: [Math.SQRT1_2, 0, 0, Math.SQRT1_2],
							scale: [2, 2, 2],
							primitives: [part(1, 1, 0)],
						}),
					},
				},
			} as unknown as ConstructorParameters<typeof GLTFModel>[0],
			{ scale: SCALE },
		);
	};

	/**
	 * The model on its wheels, over a floor.
	 * @param turn - how far it is turned before it gets its body
	 * @returns the scene, and a way to run it
	 */
	const drive = (turn = 0) => {
		const adapter = new Rapier3dAdapter();
		const world = new World(0, 0, 800, 600, adapter);
		const floor = new Renderable(0, 20, 10, 10);
		floor.bodyDef = {
			type: "static",
			shapes: [new Box3d(0, 10, 0, 4000, 20, 4000)],
		};
		world.addChild(floor, 0);
		const car = carModel();
		car.alwaysUpdate = true;
		car.yaw += turn;
		car.pos.set(0, 0);
		car.bodyDef = {
			type: "dynamic",
			shapes: [new Box3d(0, -10, 0, 30, 10, 60)],
			fixedRotation: false,
		};
		world.addChild(car, 0);
		const vehicle = adapter.addVehicle(car, {
			wheels: [
				{ node: "front", steering: true },
				{ node: "back", traction: true },
			],
		});
		return {
			car,
			vehicle,
			run: (seconds: number) => {
				for (let i = 0; i < seconds * 60; i++) {
					world.update(1000 / 60);
				}
			},
		};
	};

	it("takes its place and its size from the model", () => {
		// as it loads, and one made facing the file's +Z, turned round
		for (const turn of [0, Math.PI]) {
			const { vehicle } = drive(turn);
			const [front, back] = vehicle.wheels;
			// the file's 2 high, 10 pixels to a unit
			expect(front.radius).toBeCloseTo(10, 3);
			// 1 high, twice as big
			expect(back.radius).toBeCloseTo(10, 3);
			const { x, y, z } = front.getPosition();
			const ahead = new Vector3d(Math.sin(turn), 0, Math.cos(turn));
			const right = new Vector3d(Math.cos(turn), 0, -Math.sin(turn));
			// the file's -Z is the front, and its +Y is up
			expect(x).toBeCloseTo(30 * ahead.x + 20 * right.x, 2);
			expect(y).toBeCloseTo(0, 2);
			expect(z).toBeCloseTo(30 * ahead.z + 20 * right.z, 2);
		}
	});

	it("is drawn where it is, steered and rolling", () => {
		for (const turn of [0, Math.PI]) {
			const { car, vehicle, run } = drive(turn);
			vehicle.engineForce = 200;
			vehicle.steering = 0.3;
			run(0.5);
			for (const [i, name] of ["front", "back"].entries()) {
				const { val } = car.getNodeTransform(name);
				const { x, y, z } = vehicle.wheels[i].getPosition();
				expect(val[12]).toBeCloseTo(x, 2);
				expect(val[13]).toBeCloseTo(y, 2);
				expect(val[14]).toBeCloseTo(z, 2);
			}
			// the front wheel's axle, in the car: turned to the right, its
			// right end is further back
			const axle = car.getNodePose("front").val;
			expect(axle[0]).toBeCloseTo(Math.cos(0.3), 3);
			expect(axle[2]).toBeCloseTo(-Math.sin(0.3), 3);
			expect(car.getNodePose("back").val[0]).toBeCloseTo(1, 3);
		}
	});

	it("rolls about its axle, from the way it was modelled", () => {
		const { car, vehicle, run } = drive();
		const before = car.getNodePose("back").val.slice();
		vehicle.engineForce = 200;
		run(0.5);
		const rolled = vehicle.wheels[1].rotation;
		expect(rolled).toBeGreaterThan(0.1);
		const after = car.getNodePose("back").val;
		// the angle between where its own up was and where it is now
		const cosine =
			before[4] * after[4] + before[5] * after[5] + before[6] * after[6];
		expect(cosine).toBeCloseTo(Math.cos(rolled), 3);
	});

	it("needs a model that has the node", () => {
		const { adapter, car } = scene();
		expect(() => {
			return adapter.addVehicle(car, { wheels: [{ node: "wheel" }] });
		}).toThrow(/has to be a GLTFModel/);
	});
});
