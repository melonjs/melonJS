/**
 * melonJS — 3D Platformer: a piece of the level, one model of the kit.
 *
 * What every platform, coin, block and cloud starts from: a lit `Mesh` of
 * one model, placed by the model's own origin (the middle of its underside).
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { Mesh } from "melonjs";
import { piece } from "../assets";

export class Piece extends Mesh {
	/**
	 * @param x - where its origin is, along X
	 * @param y - and along Y; its depth is given when it is added to the world
	 * @param model - the preloaded model
	 * @param size - how many times the model's size it is drawn at
	 */
	constructor(x: number, y: number, model: string, size = 1) {
		// floating in the sky: there is no ground for a shadow to land on
		super(x, y, { ...piece(model, size), castGroundShadow: false });
		this.name = model;
		// A mesh under a Camera3d turns about its model's origin, with no
		// anchor, and says so the first time it is DRAWN. Its body is tested
		// before that, and for as long as it stays out of view: said here,
		// its shapes are where the mesh is from the first step.
		this.applyAnchorTransform = false;
	}
}
