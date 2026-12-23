/**
 * Toy Car Race: the table, the light, what stands beside the road, and what
 * lies on it.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	Box3d,
	Color,
	type Container,
	ConvexHull3d,
	InstancedMesh,
	Light3d,
	Matrix3d,
	Mesh,
	math,
	Sphere,
	Vector3d,
} from "melonjs";
import { COLLISION } from "../racing/collision";
import { Car } from "./Car";
import { TABLE_MIDDLE, UNIT } from "./constants";
import type { Track } from "./Track";

/** the table's size, and how many tiles of its texture go along it */
const TABLE = 90 * UNIT;
const TILES = 22;
const TABLE_DEPTH = 40;

const TREES = 900;
/** how far a tree stays from the middle of the road, and from other trees */
const CLEAR_OF_ROAD = 2.4 * UNIT;
const CLEAR_OF_TREES = 1.2 * UNIT;
/** how far from another tree one grows, and how many start a wood instead */
const WOOD = 3 * UNIT;
const NEW_WOOD = 0.2;
const UP = new Vector3d(0, 1, 0);

/** how long a box is gone for, in ms */
const BOX_BACK_AFTER = 4000;

/** How far round the track, from 0 to 1, and how far to the right, in units. */
const BOXES = [
	[0.13, -0.4],
	[0.13, 0.4],
	[0.47, 0],
	[0.76, -0.4],
	[0.76, 0.4],
];
// on the long straights: there is room to spin
const BANANAS = [
	[0.41, -0.35],
	[0.5, 0.35],
	[0.87, -0.35],
];
const CONES = [
	[0.05, 0.75],
	[0.07, 0.75],
	[0.09, 0.75],
	[0.3, -0.7],
	[0.32, -0.7],
	[0.84, 0.7],
	[0.86, 0.7],
];

/** What every model of the kit is drawn with. */
const prop = (model: string, x: number, y: number) => {
	const mesh = new Mesh(x, y, { model, scale: UNIT, lit: true });
	mesh.name = model;
	mesh.shadowGroundY = y;
	return mesh;
};

const buildTable = (world: Container) => {
	// what is drawn is also what the cars stand on
	const shape = new Box3d(0, TABLE_DEPTH / 2, 0, TABLE, TABLE_DEPTH, TABLE);
	const table = new Mesh(TABLE_MIDDLE.x, 0, {
		shape,
		texture: "floor",
		uvScale: TILES,
		lit: true,
		castGroundShadow: false,
	});
	table.name = "table";
	table.bodyDef = { type: "static", ...COLLISION.scenery, shapes: [shape] };
	world.addChild(table, TABLE_MIDDLE.z);
};

/**
 * Woods all over the table, but not on the road. Each tree grows near another
 * one, or here and there starts a wood of its own. All the trees of a kind are
 * one `InstancedMesh`: one draw call, however many there are.
 */
const plantTrees = (world: Container, { road }: Track) => {
	const [pines, trees] = ["tree-pine", "tree"].map((model) => {
		const wood = new InstancedMesh(0, 0, {
			model,
			scale: UNIT,
			lit: true,
			instanceColors: true,
			shadowGroundY: 0,
		});
		wood.name = `${model} woods`;
		world.addChild(wood, 0);
		return wood;
	});
	const planted: Vector3d[] = [];
	const near = ({ x, z }: Vector3d, reach: number) => {
		return new Vector3d(
			x + math.randomFloat(-reach, reach),
			0,
			z + math.randomFloat(-reach, reach),
		);
	};
	const fits = (place: Vector3d) => {
		const nearest = road.sample(road.getClosestOffset(place));
		// the bridge is overhead: measured on the ground
		nearest.y = 0;
		return (
			Math.abs(place.x - TABLE_MIDDLE.x) < TABLE / 2 - CLEAR_OF_TREES &&
			Math.abs(place.z - TABLE_MIDDLE.z) < TABLE / 2 - CLEAR_OF_TREES &&
			nearest.distance(place) > CLEAR_OF_ROAD &&
			planted.every((tree) => {
				return tree.distance(place) > CLEAR_OF_TREES;
			})
		);
	};
	const transform = new Matrix3d();
	const color = new Color();
	for (let i = 0; i < 5 * TREES && planted.length < TREES; i++) {
		const place =
			planted.length === 0 || Math.random() < NEW_WOOD
				? near(TABLE_MIDDLE, TABLE / 2)
				: near(planted[math.random(0, planted.length)], WOOD);
		if (fits(place)) {
			planted.push(place);
			const size = math.randomFloat(1.3, 2.1);
			// as the model has it: in its units, and a glTF's z the other way
			transform
				.identity()
				.translate(place.x / UNIT, 0, -place.z / UNIT)
				.rotate(math.randomFloat(0, math.TAU), UP)
				.scale(size, size, size);
			// no two of quite the same green
			const shade = math.random(190, 256);
			color.setColor(shade, 255, shade);
			(i % 3 === 0 ? trees : pines).addInstance(transform, { color });
		}
	}
};

/** A box that gives a push to whoever drives into it, and comes back later. */
class ItemBox extends Mesh {
	private awayFor = 0;

	constructor(x: number, y: number) {
		super(x, y, { model: "item-box", scale: UNIT, lit: true });
		this.name = "item-box";
		this.shadowGroundY = y;
		// it comes back off screen too
		this.alwaysUpdate = true;
		this.bodyDef = {
			type: "static",
			isSensor: true,
			...COLLISION.item,
			shapes: [new Sphere(0, -0.25 * UNIT, 0, 0.3 * UNIT)],
		};
	}

	onCollisionStart(_response: object, other: unknown) {
		if (other instanceof Car && this.awayFor <= 0) {
			this.awayFor = BOX_BACK_AFTER;
			other.turbo();
		}
	}

	override update(dt: number) {
		this.awayFor -= dt;
		this.setOpacity(this.awayFor > 0 ? 0 : 1);
		this.yaw += dt / 700;
		return super.update(dt);
	}
}

const addBanana = (world: Container, x: number, y: number, z: number) => {
	const banana = prop("item-banana", x, y) as Mesh & {
		onCollisionStart: (response: object, other: unknown) => void;
	};
	banana.yaw = math.randomFloat(0, math.TAU);
	banana.bodyDef = {
		type: "static",
		isSensor: true,
		...COLLISION.item,
		shapes: [new Sphere(0, -0.1 * UNIT, 0, 0.14 * UNIT)],
	};
	banana.onCollisionStart = (_response, other) => {
		if (other instanceof Car) {
			other.spin();
		}
	};
	world.addChild(banana, z);
};

/** A cone, light enough to be sent flying. */
const addCone = (world: Container, x: number, y: number, z: number) => {
	const cone = prop("item-cone", x, y - 2);
	cone.bodyDef = {
		type: "dynamic",
		...COLLISION.loose,
		shapes: [ConvexHull3d.fromMesh(cone)],
		density: 0.15,
		friction: 0.6,
	};
	world.addChild(cone, z);
};

export const buildScenery = (world: Container, track: Track) => {
	world.addChild(
		new Light3d({
			type: "directional",
			direction: [-0.5, 1, 0.45],
			intensity: 0.72,
			color: "#fff1da",
		}),
	);
	world.addChild(
		new Light3d({ type: "ambient", intensity: 0.5, color: "#d6defa" }),
	);
	buildTable(world);
	plantTrees(world, track);
	const length = track.road.getLength();

	// the start line, and an arch half way round
	for (const [model, share] of [
		["gate-finish", 0],
		["gate", 0.5],
	] as const) {
		const { x, y, z } = track.road.sample(share * length);
		const gate = prop(model, x, y);
		gate.yaw = track.headingAt(share * length);
		// the kit's arch is a little narrower than its wide road
		gate.scale(1.35);
		world.addChild(gate, z);
	}

	// what holds the bridge up, but where the road goes under it
	for (const { x, y, z, heading } of track.bridge) {
		if (x !== 0) {
			const support = prop("supports-wide", x, y);
			support.yaw = heading;
			world.addChild(support, z);
		}
	}

	for (const [share, lane] of BOXES) {
		const { x, y, z } = track.road.sample(share * length, lane * UNIT);
		world.addChild(new ItemBox(x, y - 0.12 * UNIT), z);
	}
	for (const [share, lane] of BANANAS) {
		const banana = { offset: share * length, aside: lane * UNIT };
		const { x, y, z } = track.road.sample(banana.offset, banana.aside);
		addBanana(world, x, y - 0.1 * UNIT, z);
		track.hazards.push(banana);
	}
	for (const [share, lane] of CONES) {
		const { x, y, z } = track.road.sample(share * length, lane * UNIT);
		addCone(world, x, y - 0.12 * UNIT, z);
	}
};
