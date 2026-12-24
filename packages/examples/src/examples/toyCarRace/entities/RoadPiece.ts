/**
 * Toy Car Race: a piece of road. The cars drive on the model as it is drawn, triangle by
 * triangle.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { TriangleMesh3d, type Vector3d } from "melonjs";
import { COLLISION } from "../../racing/collision";
import { KitModel } from "./KitModel";

export class RoadPiece extends KitModel {
	constructor(model: string, position: Vector3d, yaw: number) {
		super(model, position, yaw);
		this.castGroundShadow = false;
		this.bodyDef = {
			type: "static",
			...COLLISION.scenery,
			friction: 0.1,
			shapes: [TriangleMesh3d.fromMesh(this)],
		};
	}
}
