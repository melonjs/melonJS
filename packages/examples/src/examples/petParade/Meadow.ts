/**
 * Pet Parade: the island, its grass, and the clouds around it.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Container, Mesh, math, TriangleMesh3d, Tween } from "melonjs";
import { COLLISION, GROUND_Y, MEADOW_RADIUS } from "./constants";

/** its model is 5 units wide and half a unit thick */
const ISLAND_SCALE = MEADOW_RADIUS / 2.5;
const ISLAND_THICKNESS = ISLAND_SCALE / 2;
const TUFTS = 70;
const CLOUDS = 9;

const createIsland = () => {
	// placed by its underside
	const island = new Mesh(0, GROUND_Y + ISLAND_THICKNESS, {
		model: "island",
		scale: ISLAND_SCALE,
		lit: true,
		castGroundShadow: false,
	});
	island.name = "island";
	island.bodyDef = {
		type: "static",
		...COLLISION.meadow,
		// the model itself: they stand on what is drawn
		shapes: [TriangleMesh3d.fromMesh(island)],
	};
	return island;
};

const createTuft = (x: number) => {
	const tuft = new Mesh(x, GROUND_Y, {
		model: "grass",
		scale: math.randomFloat(110, 200),
		lit: true,
		castGroundShadow: false,
	});
	tuft.name = "grass";
	tuft.yaw = math.randomFloat(0, math.TAU);
	return tuft;
};

const createCloud = (x: number) => {
	const y = math.randomFloat(380, 640);
	const cloud = new Mesh(x, y, {
		model: "cloud",
		scale: math.randomFloat(240, 360),
		castGroundShadow: false,
	});
	cloud.name = "cloud";
	cloud.yaw = math.randomFloat(0, math.TAU);
	new Tween(cloud.pos)
		.to(
			{ y: y - 40 },
			{
				duration: math.randomFloat(2500, 4000),
				easing: Tween.Easing.Sinusoidal.InOut,
				yoyo: true,
				repeat: Infinity,
			},
		)
		.start();
	return cloud;
};

export const buildMeadow = (world: Container) => {
	world.addChild(createIsland(), 0);

	for (let i = 0; i < TUFTS; i++) {
		// the square root spreads them evenly over the round meadow
		const angle = math.randomFloat(0, math.TAU);
		const radius = Math.sqrt(math.randomFloat(0, 1)) * (MEADOW_RADIUS - 60);
		world.addChild(
			createTuft(Math.cos(angle) * radius),
			Math.sin(angle) * radius,
		);
	}

	// around the island, and below it
	for (let i = 0; i < CLOUDS; i++) {
		const angle = (i / CLOUDS) * math.TAU;
		const radius = MEADOW_RADIUS + math.randomFloat(150, 550);
		world.addChild(
			createCloud(Math.cos(angle) * radius),
			Math.sin(angle) * radius,
		);
	}
};
