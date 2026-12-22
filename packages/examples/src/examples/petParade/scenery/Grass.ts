/**
 * melonJS — Pet Parade: the grass, seventy tufts drawn in one call.
 *
 * An `InstancedMesh`: the tuft's geometry, taken from Kenney's glTF model
 * (see `gltfGeometry.ts`),
 * goes to the GPU once, and each tuft is only a transform in the instance
 * buffer. However many tufts there are, the meadow's grass is one draw.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	type Container,
	InstancedMesh,
	Matrix3d,
	math,
	Vector3d,
} from "melonjs";
import { GROUND_Y, MEADOW_RADIUS } from "../constants";
import { gltfGeometry } from "./gltfGeometry";

/** how many tufts */
const TUFTS = 70;
/** the vertical axis, in the model's own space (Y-up) */
const MODEL_UP = new Vector3d(0, 1, 0);

/**
 * Scatter the grass over the meadow.
 * @param world - the world to put it in
 */
export const plantGrass = (world: Container) => {
	const grass = new InstancedMesh(0, GROUND_Y, {
		// the tuft's model, at one world unit per model unit: each tuft is
		// sized by its own transform below
		...gltfGeometry("grass", 1),
		castGroundShadow: false,
		instanceCount: TUFTS,
	});
	grass.name = "grass";

	// Each tuft is placed in the model's own space: Y-up, and (glTF being
	// right-handed) with its z toward the viewer, so the world's z is negated.
	const placement = new Matrix3d();
	for (let i = 0; i < TUFTS; i++) {
		// anywhere on the meadow, spread evenly (hence the square root)
		const angle = math.randomFloat(0, math.TAU);
		const radius = Math.sqrt(math.randomFloat(0, 1)) * (MEADOW_RADIUS - 60);
		const size = math.randomFloat(110, 200);
		placement
			.identity()
			.translate(Math.cos(angle) * radius, 0, -Math.sin(angle) * radius)
			.rotate(math.randomFloat(0, math.TAU), MODEL_UP)
			// the same in all three directions
			.scale(size, size, size);
		grass.setInstance(i, placement);
	}
	world.addChild(grass, 0);
};
