/**
 * Toy Car Race: the woods round the track. All the trees of a kind are one
 * `InstancedMesh`: one draw call, however many there are.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	Color,
	type Container,
	type Curve3d,
	InstancedMesh,
	Matrix3d,
	math,
	Vector3d,
} from "melonjs";
import { TABLE_MIDDLE, TABLE_SIZE, UNIT } from "../constants";

const TREES = 900;
/** how far a tree stays from the middle of the road, and from other trees */
const FROM_ROAD = 2.4 * UNIT;
const FROM_TREES = 1.2 * UNIT;
/** a tree grows this close to another one, but for some that start a wood */
const WOOD_SIZE = 3 * UNIT;
const NEW_WOOD_CHANCE = 0.2;
/** how much larger than the model they are, from the smallest to the largest */
const SMALLEST = 1.3;
const LARGEST = 2.1;

const UP = new Vector3d(0, 1, 0);

/** Somewhere on the table around a place, up to so far from it. */
const placeNear = ({ x, z }: Vector3d, reach: number) => {
	return new Vector3d(
		x + math.randomFloat(-reach, reach),
		0,
		z + math.randomFloat(-reach, reach),
	);
};

const isOnTable = ({ x, z }: Vector3d) => {
	const reach = TABLE_SIZE / 2 - FROM_TREES;
	return (
		Math.abs(x - TABLE_MIDDLE.x) < reach && Math.abs(z - TABLE_MIDDLE.z) < reach
	);
};

const isClearOfRoad = (place: Vector3d, road: Curve3d) => {
	const nearest = road.sample(road.getClosestOffset(place));
	// the bridge is overhead: measured on the ground
	nearest.y = 0;
	return nearest.distance(place) > FROM_ROAD;
};

/** Where the trees stand: in woods, on the table, clear of the road. */
const choosePlaces = (road: Curve3d) => {
	const places: Vector3d[] = [];
	const isClearOfTrees = (place: Vector3d) => {
		return places.every((tree) => {
			return tree.distance(place) > FROM_TREES;
		});
	};
	// not every try finds room
	for (let i = 0; i < 5 * TREES && places.length < TREES; i++) {
		const startsWood = places.length === 0 || Math.random() < NEW_WOOD_CHANCE;
		const place = startsWood
			? placeNear(TABLE_MIDDLE, TABLE_SIZE / 2)
			: placeNear(places[math.random(0, places.length)], WOOD_SIZE);
		if (
			isOnTable(place) &&
			isClearOfRoad(place, road) &&
			isClearOfTrees(place)
		) {
			places.push(place);
		}
	}
	return places;
};

/** Plant a tree at each place, all of the same kind. */
const plant = (world: Container, model: string, places: Vector3d[]) => {
	const wood = new InstancedMesh(0, 0, {
		model,
		scale: UNIT,
		lit: true,
		instanceColors: true,
		shadowGroundY: 0,
	});
	wood.name = `${model} woods`;
	const transform = new Matrix3d();
	const color = new Color();
	for (const { x, z } of places) {
		const size = math.randomFloat(SMALLEST, LARGEST);
		// placed as the model is made: in its units, and a glTF's z the other way
		transform
			.identity()
			.translate(x / UNIT, 0, -z / UNIT)
			.rotate(math.randomFloat(0, math.TAU), UP)
			.scale(size, size, size);
		// no two of quite the same green
		const shade = math.random(190, 256);
		wood.addInstance(transform, { color: color.setColor(shade, 255, shade) });
	}
	world.addChild(wood, 0);
};

export const plantWoods = (world: Container, road: Curve3d) => {
	const pines: Vector3d[] = [];
	const others: Vector3d[] = [];
	choosePlaces(road).forEach((place, i) => {
		(i % 3 === 0 ? others : pines).push(place);
	});
	plant(world, "tree-pine", pines);
	plant(world, "tree", others);
};
