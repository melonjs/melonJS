/**
 * melonJS — 3D Platformer: the hero's shadow, on whatever is under it.
 *
 * The engine's ground shadow lies on the floor it is given
 * (`shadowGroundPoint` / `shadowGroundNormal`), level or ramp.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { type GLTFModel, Mesh } from "melonjs";
import type { Ground } from "../../level/GroundProbe";

export class GroundShadow {
	// the part of the model that casts the shadow
	private caster: Mesh | null = null;

	/**
	 * One shadow under the model, the torso's: the other parts cast none.
	 * @param model - the hero's model
	 */
	constructor(model: GLTFModel) {
		for (const part of model.getChildren()) {
			if (part instanceof Mesh) {
				if (part.name === "torso") {
					this.caster = part;
				} else {
					part.castGroundShadow = false;
				}
			}
		}
	}

	/**
	 * Lay the shadow on a floor.
	 * @param ground - the floor under the hero, or `null` over the void
	 */
	lieOn(ground: Ground | null) {
		if (this.caster === null) {
			return;
		}
		// nothing below but sky: no shadow
		this.caster.castGroundShadow = ground !== null;
		if (ground !== null) {
			this.caster.shadowGroundPoint = ground.point;
			this.caster.shadowGroundNormal = ground.normal;
		}
	}
}
