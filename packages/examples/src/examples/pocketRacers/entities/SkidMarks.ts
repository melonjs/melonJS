/**
 * Pocket Racers: the marks the back tyres of a car leave when it slides. What is on the
 * road fades, and goes away by itself.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Renderable, Trail, Vector2d, type World } from "melonjs";
import { DEPTH } from "../constants";

/** where the back tyres are, from the middle of the car */
const TYRES = [
	{ x: -14, y: 24 },
	{ x: 14, y: 24 },
];
const COLOR = "#2c2f4a50";

export class SkidMarks {
	/** the marks being left now, one for each back tyre */
	private marks: Trail[] = [];

	constructor(private readonly world: World) {}

	/**
	 * @param car - the car
	 * @param heading - which way it faces, in radians
	 */
	draw(car: Renderable, heading: number) {
		if (this.marks.length === 0) {
			this.marks = TYRES.map(() => {
				return this.addMark();
			});
		}
		TYRES.forEach(({ x, y }, i) => {
			const tyre = new Vector2d(x, y).rotate(heading).add(car.pos);
			this.marks[i].addPoint(tyre.x, tyre.y);
		});
	}

	/** The tyres hold again: the next slide leaves marks of its own. */
	stop() {
		this.marks = [];
	}

	private addMark() {
		const mark = new Trail({
			width: 7,
			// as wide and as dark from one end to the other
			widthCurve: [1, 1],
			gradient: [COLOR, COLOR],
			length: 120,
			lifetime: 2600,
			minDistance: 8,
			autoDestroyOnComplete: true,
		});
		this.world.addChild(mark, DEPTH.marks);
		return mark;
	}
}
