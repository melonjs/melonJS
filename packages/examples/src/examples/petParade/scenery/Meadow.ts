/**
 * melonJS — Pet Parade: the meadow, a round island floating above the clouds.
 *
 * The island is the round grass platform of Kenney's Starter Kit 3D
 * Platformer, scaled up, as a `Mesh` with a static body: its collision shape
 * is the model itself (`TriangleMesh3d.fromMesh()`), so the hero and the pets
 * stand on exactly what is drawn, and fall off its edge. On top, tufts of
 * grass (one `InstancedMesh`, see `Grass.ts`); below, clouds drifting on
 * looping `Tween`s.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	type Container,
	GLTFModel,
	loader,
	Mesh,
	math,
	TriangleMesh3d,
	Tween,
} from "melonjs";
import { BODIES, GROUND_Y, MEADOW_RADIUS } from "../constants";
import { UP } from "../entities/Heading";
import { plantGrass } from "./Grass";
import { gltfGeometry } from "./gltfGeometry";

/**
 * The island model is 5 units wide and half a unit thick, its origin in the
 * middle of its underside: scaled to the meadow's size, its top is this far
 * above its origin.
 */
const ISLAND_SCALE = MEADOW_RADIUS / 2.5;
const ISLAND_TOP = ISLAND_SCALE * 0.5;
/** how many clouds */
const CLOUDS = 9;

/**
 * The island: a mesh the hero and the pets stand on.
 * @returns the island, with its body
 */
const createIsland = () => {
	// placed so its top is at the ground's height (y is down)
	const island = new Mesh(0, GROUND_Y + ISLAND_TOP, {
		...gltfGeometry("island", ISLAND_SCALE),
		castGroundShadow: false,
	});
	island.name = "meadow";
	// the model itself is the collision shape, as it is drawn
	island.bodyDef = {
		type: "static",
		...BODIES.meadow,
		shapes: [TriangleMesh3d.fromMesh(island)],
	};
	return island;
};

/**
 * A cloud, drifting slowly up and down for ever.
 * @param x - where it floats
 * @param y - where it floats
 * @param z - where it floats
 * @returns the cloud
 */
const createCloud = (x: number, y: number, z: number) => {
	const data = loader.getGLTF("cloud");
	if (!data) {
		throw new Error('Pet Parade: "cloud" did not preload.');
	}
	const cloud = new GLTFModel(data, {
		scale: math.randomFloat(240, 360),
		// unlit, it stays white from every side
		lit: false,
	});
	cloud.name = "cloud";
	cloud.pos.set(x, y);
	cloud.depth = z;
	cloud.rotate(math.randomFloat(0, math.TAU), UP);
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

/**
 * Build the meadow into the world.
 * @param world - the world to build it in
 */
export const buildMeadow = (world: Container) => {
	world.addChild(createIsland(), 0);
	plantGrass(world);

	// clouds round the island and below its rim: the meadow floats above them
	for (let i = 0; i < CLOUDS; i++) {
		const angle = (i / CLOUDS) * math.TAU;
		const radius = MEADOW_RADIUS + math.randomFloat(150, 550);
		const z = Math.sin(angle) * radius;
		const cloud = createCloud(
			Math.cos(angle) * radius,
			math.randomFloat(380, 640),
			z,
		);
		world.addChild(cloud, z);
	}
};
