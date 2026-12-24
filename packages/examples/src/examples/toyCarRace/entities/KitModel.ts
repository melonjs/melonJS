/**
 * Toy Car Race: a model of the kit, standing in the scene.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { Mesh, type Vector3d } from "melonjs";
import { UNIT } from "../constants";

export class KitModel extends Mesh {
	/**
	 * @param model - the name it is loaded under
	 * @param position - where it stands, in pixels
	 * @param yaw - which way it faces
	 */
	constructor(model: string, position: Vector3d, yaw = 0) {
		super(position.x, position.y, { model, scale: UNIT, lit: true });
		this.depth = position.z;
		this.name = model;
		this.yaw = yaw;
		// its shadow lies where it stands
		this.shadowGroundY = position.y;
	}
}
