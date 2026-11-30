/**
 * melonJS — 3D Platformer: the level, built into the world.
 *
 * The sky, the light, and every piece of the layout (`layout/`): the
 * platforms and ramps the hero walks on, the coins, the blocks, the clouds,
 * the grass and the flag.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import type { World } from "melonjs";
import { UNIT } from "../constants/world";
import { Block, type BlockHost } from "../entities/Block";
import { BouncyCloud } from "../entities/BouncyCloud";
import { Cloud } from "../entities/Cloud";
import { Coin, type CoinHost } from "../entities/Coin";
import { FallingPlatform } from "../entities/FallingPlatform";
import { Flag, type FlagHost } from "../entities/Flag";
import { Platform } from "../entities/Platform";
import { GroundProbe } from "./GroundProbe";
import { addGrass } from "./grass";
import { BOUNCY_CLOUD, FLAG } from "./layout/landmarks";
import { BLOCK_SPOTS, COIN_SPOTS } from "./layout/pickups";
import { PLATFORM_DEFS } from "./layout/platforms";
import { CLOUDS } from "./layout/scenery";
import { addLights } from "./lights";
import { Sky } from "./Sky";

/** what the pieces of a level need from the run they are in */
export type LevelHost = CoinHost & BlockHost & FlagHost;

export class Level {
	/** answers what floor is under a point */
	readonly ground: GroundProbe;

	/**
	 * Build the level into the world.
	 * @param world - the game world
	 * @param host - the run the pieces report to
	 */
	constructor(world: World, host: LevelHost) {
		world.addChild(new Sky(), -10000);
		addLights(world);

		// the depth is given with each child: left out, the world would
		// number it instead (`autoDepth`)
		const platforms = PLATFORM_DEFS.map((def) => {
			const platform =
				def.falling === true ? new FallingPlatform(def) : new Platform(def);
			world.addChild(platform, platform.depth);
			return platform;
		});
		this.ground = new GroundProbe(platforms);

		for (const spot of COIN_SPOTS) {
			world.addChild(new Coin(spot, host), spot.z * UNIT);
		}
		for (const spot of BLOCK_SPOTS) {
			world.addChild(new Block(spot, spot.kind, host), spot.z * UNIT);
		}
		world.addChild(new BouncyCloud(BOUNCY_CLOUD), BOUNCY_CLOUD.z * UNIT);
		world.addChild(new Flag(FLAG, host), FLAG.z * UNIT);

		// scenery, with no body
		addGrass(world);
		for (const cloud of CLOUDS) {
			world.addChild(new Cloud(cloud, cloud.size, cloud.drift), cloud.z * UNIT);
		}
	}
}
