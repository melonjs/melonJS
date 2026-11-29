/**
 * melonJS — 3D Platformer: the level, built into the world.
 *
 * The light, the sky, and every piece of `layout.ts`: the platforms and
 * ramps the hero walks on, the coins, the blocks, the clouds and the flag.
 * It also answers what is under a point (`groundUnder`), with a `Ray3d` cast
 * down onto the platforms' own triangles (`Mesh#intersectRay`): where the
 * hero's shadow lies, level ground or ramp.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	InstancedMesh,
	Light3d,
	Matrix3d,
	type MeshHit,
	Ray3d,
	Vector3d,
	type World,
} from "melonjs";
import { piece } from "../assets";
import { AXIS_Y, HERO_HEIGHT, UNIT } from "../constants";
import { Block, type BlockHost } from "../entities/Block";
import { BouncyCloud, Cloud } from "../entities/Cloud";
import { Coin, type CoinHost } from "../entities/Coin";
import { FallingPlatform } from "../entities/FallingPlatform";
import { Flag, type FlagHost } from "../entities/Flag";
import { Platform } from "../entities/Platform";
import { Sky } from "../ui/Sky";
import {
	BLOCK_SPOTS,
	BOUNCY_CLOUD,
	CLOUDS,
	COIN_SPOTS,
	FLAG,
	GRASS_SPOTS,
	PLATFORM_DEFS,
} from "./layout";

/** what the pieces of a level need from the run they are in */
export type LevelHost = CoinHost & BlockHost & FlagHost;

export class Level {
	private readonly platforms: Platform[] = [];
	// straight down: +Y
	private readonly ray = new Ray3d(0, 0, 0, 0, 1, 0);
	// the record a hit is written into, and the floor found
	private hit: MeshHit | undefined;
	private readonly ground = { point: new Vector3d(), normal: new Vector3d() };

	/**
	 * Build the level into the world.
	 * @param world - the game world
	 * @param host - the run the pieces report to
	 */
	constructor(world: World, host: LevelHost) {
		world.addChild(new Sky(), -10000);

		// a warm sun from the upper left (a light travels DOWN along +Y), and
		// a cool fill so the shaded sides keep their colour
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

		// the depth is given with each child: left out, the world would
		// number it instead (`autoDepth`)
		for (const def of PLATFORM_DEFS) {
			const platform =
				def.falling === true ? new FallingPlatform(def) : new Platform(def);
			world.addChild(platform, platform.depth);
			this.platforms.push(platform);
		}
		for (const spot of COIN_SPOTS) {
			world.addChild(new Coin(spot, host), spot.z * UNIT);
		}
		for (const spot of BLOCK_SPOTS) {
			world.addChild(new Block(spot, spot.kind, host), spot.z * UNIT);
		}
		world.addChild(new BouncyCloud(BOUNCY_CLOUD), BOUNCY_CLOUD.z * UNIT);
		world.addChild(new Flag(FLAG, host), FLAG.z * UNIT);

		// Scenery, with no body. The grass is one mesh drawn once per tuft
		// (`InstancedMesh`): each tuft is a placement in the model's own
		// space, which is in units, Y-UP, and (glTF being right-handed) has
		// its z toward the viewer.
		const grass = new InstancedMesh(0, 0, {
			...piece("grass"),
			castGroundShadow: false,
			instanceCount: GRASS_SPOTS.length,
		});
		const placement = new Matrix3d();
		GRASS_SPOTS.forEach((spot, i) => {
			placement
				.identity()
				.translate(spot.x, spot.top, -spot.z)
				.rotate(spot.x * 2.1 + spot.z, AXIS_Y);
			grass.setInstance(i, placement);
		});
		world.addChild(grass, 0);

		for (const cloud of CLOUDS) {
			world.addChild(new Cloud(cloud, cloud.size, cloud.drift), cloud.z * UNIT);
		}
	}

	/**
	 * The floor under a point: the nearest platform surface below it.
	 * @param at - the point, the hero's feet
	 * @returns where the floor is and which way it faces, or `null` over the void
	 */
	groundUnder(at: Vector3d): { point: Vector3d; normal: Vector3d } | null {
		// from the hero's middle, so the floor it stands on is below the start
		this.ray.set(at.x, at.y - HERO_HEIGHT / 2, at.z, 0, 1, 0);
		let nearest = Infinity;
		// a miss costs little: each mesh tries the box round it first
		for (const platform of this.platforms) {
			const hit = platform.intersectRay(this.ray, this.hit);
			if (hit === null) {
				continue;
			}
			this.hit = hit;
			if (hit.distance < nearest) {
				nearest = hit.distance;
				this.ground.point.copy(hit.point);
				this.ground.normal.copy(hit.normal);
			}
		}
		return nearest === Infinity ? null : this.ground;
	}
}
