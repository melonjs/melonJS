/**
 * melonJS — 3D Platformer: the grass on the islands.
 *
 * Scenery, with no body: one mesh drawn once per tuft (`InstancedMesh`).
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { InstancedMesh, Matrix3d, type World } from "melonjs";
import { piece } from "../assets/piece";
import { AXIS_Y } from "../constants/world";
import { GRASS_SPOTS } from "./layout/scenery";

/**
 * Plant every tuft of the layout.
 * @param world - the game world
 */
export const addGrass = (world: World) => {
	const grass = new InstancedMesh(0, 0, {
		...piece("grass"),
		castGroundShadow: false,
		instanceCount: GRASS_SPOTS.length,
	});
	// Each tuft is a placement in the model's own space, which is in units,
	// Y-UP, and (glTF being right-handed) has its z toward the viewer.
	const placement = new Matrix3d();
	GRASS_SPOTS.forEach((spot, i) => {
		placement
			.identity()
			.translate(spot.x, spot.top, -spot.z)
			.rotate(spot.x * 2.1 + spot.z, AXIS_Y);
		grass.setInstance(i, placement);
	});
	world.addChild(grass, 0);
};
