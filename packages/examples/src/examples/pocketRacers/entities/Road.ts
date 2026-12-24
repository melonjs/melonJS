/**
 * Pocket Racers: the middle of the road, drawn in Tiled as a polygon of the class
 * "Road". The race measures how far the cars are along it. There is nothing to see.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { Curve2d, Renderable, type TMXObject } from "melonjs";

export class Road extends Renderable {
	readonly line: Curve2d;

	constructor(x: number, y: number, settings: TMXObject) {
		super(x, y, 0, 0);
		const points = (settings.points ?? []).map((point) => {
			return { x: x + point.x, y: y + point.y };
		});
		this.line = new Curve2d(points, { closed: true });
	}
}
