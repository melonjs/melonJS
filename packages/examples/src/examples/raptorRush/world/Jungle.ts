/**
 * Raptor Rush: the plants and the trees. All those of a kind are one
 * `InstancedMesh`: one object and one draw call, however many there are.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	Color,
	type Container,
	InstancedMesh,
	Matrix3d,
	math,
	Vector3d,
} from "melonjs";
import { GROUND_Y, UNIT } from "../constants";
import { goRound, layOut, type Place, type Row } from "./rows";

const ROWS: Row[] = [
	// a few trees close to the camera, which rush by
	{
		models: ["palm", "treefern", "palm"],
		count: 3,
		z: [-760, -660],
		x: [-1100, 7300],
		size: [0.95, 1.1],
	},
	// low plants, all the way from the camera to the lane
	{
		models: ["fern", "bigleaf", "grass", "fern", "flower-red", "bigleaf"],
		count: 32,
		z: [-820, -620],
		x: [-1000, 2100],
		size: [0.4, 0.65],
	},
	{
		models: ["fern", "grass", "bigleaf", "flower-pink", "fern", "horsetail"],
		count: 46,
		z: [-620, -300],
		x: [-1100, 2800],
		size: [0.35, 0.6],
	},
	{
		models: ["grass"],
		count: 146,
		z: [-800, -290],
		x: [-1000, 2700],
		size: [0.35, 0.8],
	},
	// along both sides of it
	{
		models: ["grass", "grass", "flower-red", "grass", "grass", "flower-pink"],
		count: 68,
		z: [-290, -190],
		x: [-900, 2900],
		size: [0.35, 0.75],
	},
	{
		models: ["grass", "flower-pink", "grass", "fern", "grass", "flower-red"],
		count: 104,
		z: [190, 480],
		x: [-1300, 4400],
		size: [0.5, 0.95],
	},
	// the edge of the jungle, then the jungle
	{
		models: ["palm", "fern", "horsetail", "bigleaf", "treefern", "fern"],
		count: 88,
		z: [300, 900],
		x: [-2400, 5700],
		size: [0.7, 1.25],
	},
	{
		models: ["grass", "fern", "bigleaf"],
		count: 162,
		z: [480, 1500],
		x: [-2600, 6900],
		size: [0.8, 1.4],
	},
	{
		models: ["palm", "treefern", "bigleaf", "palm", "horsetail", "treefern"],
		count: 142,
		z: [1000, 2800],
		x: [-4200, 9700],
		size: [1.1, 1.8],
	},
];

/** too small for a shadow */
const NO_SHADOW = new Set(["grass", "flower-red", "flower-pink"]);

const UP = new Vector3d(0, 1, 0);
const placement = new Matrix3d();

interface Plant extends Place {
	yaw: number;
}

/** All the plants of a kind, near and far. */
class Plants extends InstancedMesh {
	private readonly plants: Plant[];

	constructor(model: string, places: Place[]) {
		super(0, GROUND_Y, {
			model,
			scale: UNIT,
			lit: true,
			instanceColors: true,
			instanceCount: places.length,
			shadowGroundY: GROUND_Y,
			castGroundShadow: !NO_SHADOW.has(model),
		});
		this.name = model;
		const color = new Color();
		this.plants = places.map((place, i) => {
			// no two of quite the same green
			const shade = math.random(195, 256);
			this.setInstanceColor(i, color.setColor(shade, 255, shade));
			return { ...place, yaw: math.randomFloat(0, math.TAU) };
		});
		this.plants.forEach((plant, i) => {
			this.plant(i, plant);
		});
	}

	follow(viewX: number) {
		this.plants.forEach((plant, i) => {
			const x = goRound(plant.x, plant.row, viewX);
			if (x !== plant.x) {
				plant.x = x;
				this.plant(i, plant);
			}
		});
	}

	private plant(i: number, { x, z, size, yaw }: Plant) {
		// placed as the model is made: in its units, and a glTF's z the other way
		placement
			.identity()
			.translate(x / UNIT, 0, -z / UNIT)
			.rotate(yaw, UP)
			.scale(size, size, size);
		this.setInstance(i, placement);
	}
}

export class Jungle {
	private readonly kinds: Plants[];

	constructor(world: Container) {
		const places = ROWS.flatMap(layOut);
		const models = new Set(ROWS.flatMap((row) => row.models));
		this.kinds = [...models].map((model) => {
			const plants = new Plants(
				model,
				places.filter((place) => place.model === model),
			);
			world.addChild(plants, 0);
			return plants;
		});
	}

	/** Bring what is behind round to the front. */
	follow(viewX: number) {
		for (const plants of this.kinds) {
			plants.follow(viewX);
		}
	}
}
