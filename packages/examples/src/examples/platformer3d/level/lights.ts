/**
 * melonJS — 3D Platformer: the level's light.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { Light3d, type World } from "melonjs";

/**
 * A warm sun from the upper left (a light travels DOWN along +Y), and a cool
 * fill so the shaded sides keep their colour.
 * @param world - the game world
 */
export const addLights = (world: World) => {
	world.addChild(
		new Light3d({
			type: "directional",
			direction: [0.45, 0.8, 0.4],
			color: "#fff6e8",
			intensity: 0.95,
		}),
	);
	world.addChild(
		new Light3d({ type: "ambient", color: "#b9b4ff", intensity: 0.8 }),
	);
};
