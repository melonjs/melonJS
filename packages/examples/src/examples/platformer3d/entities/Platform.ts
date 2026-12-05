/**
 * melonJS — 3D Platformer: a platform, level or tilted into a ramp.
 *
 * Its body is the `TriangleMesh3d` of its own model, built with
 * `TriangleMesh3d.fromMesh()` once the mesh is turned and tilted: the shape
 * is the model as it is drawn, so a tilted platform is a ramp the hero walks
 * up, with nothing else to say about slopes.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { TriangleMesh3d, Vector3d } from "melonjs";
import { BODIES } from "../constants/collision";
import { AXIS_X, AXIS_Y, UNIT, yOf } from "../constants/world";
import { PLATFORMS } from "../level/layout/platformModels";
import type { PlatformDef } from "../level/layout/types";
import { Piece } from "./Piece";

export class Platform extends Piece {
	/** where a hero that fell off is put back: standing on its middle */
	readonly respawn: Vector3d;
	/** a hero is not put back on a platform that falls away */
	readonly safe: boolean = true;
	/** where it rests: a falling platform comes back here */
	protected readonly rest: Vector3d;

	/**
	 * @param def - which model, where, and how it is tilted
	 */
	constructor(def: PlatformDef) {
		super(0, 0, def.model);

		// A mesh turns about its model's origin, in the model's own Y-up
		// space: about Y to face the way it rises, then about X to rise.
		if (def.heading !== undefined && def.heading !== 0) {
			this.rotate(-def.heading, AXIS_Y);
		}
		if (def.tilt !== undefined && def.tilt !== 0) {
			this.rotate(def.tilt, AXIS_X);
		}

		// The level places a platform by the middle of its top surface, and
		// the model's origin is the middle of its underside: where the turn
		// carried the top, read from the same transform the mesh is drawn
		// with (the model is Y-up and right-handed, so y and z change sign).
		const m = this.currentTransform.val;
		const top = PLATFORMS[def.model].top * UNIT;
		this.rest = new Vector3d(
			def.x * UNIT - m[4] * top,
			yOf(def.top) + m[5] * top,
			def.z * UNIT + m[6] * top,
		);
		this.pos.set(this.rest.x, this.rest.y);
		this.depth = this.rest.z;
		// its feet a little over the surface, to settle onto it
		this.respawn = new Vector3d(def.x * UNIT, yOf(def.top) - 8, def.z * UNIT);

		// the model itself is the collision shape, as it is turned and scaled
		this.bodyDef = {
			type: "static",
			...BODIES.level,
			shapes: [TriangleMesh3d.fromMesh(this)],
		};
	}
}
