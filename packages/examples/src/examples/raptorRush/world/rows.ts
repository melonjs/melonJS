/**
 * Raptor Rush: rows of scenery beside the lane. A row goes round: what is left
 * behind comes back ahead, out of sight.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { math } from "melonjs";

export interface Row {
	/** the models it is made of, more often the more they are listed */
	models: string[];
	count: number;
	/** how far from the raptor's lane it is, from the nearest to the farthest */
	z: [number, number];
	/**
	 * The stretch it fills, from behind the raptor to ahead of it. The camera
	 * looks ahead, so it sees much farther that way, and the more so the
	 * farther the row is. This must reach past both sides of the screen: what
	 * comes round to the front has to arrive before it can be seen.
	 */
	x: [number, number];
	/** how much larger than the model, from the smallest to the largest */
	size: [number, number];
}

/** One thing in a row, and where it stands. */
export interface Place {
	model: string;
	x: number;
	z: number;
	size: number;
	row: Row;
}

/** Lay out a row, around a raptor at the start. */
export const layOut = (row: Row): Place[] => {
	return Array.from({ length: row.count }, (_, i) => {
		// one in each part of the row, not quite in the middle of it
		const share = (i + math.randomFloat(0.1, 0.9)) / row.count;
		return {
			model: row.models[i % row.models.length],
			x: math.lerp(...row.x, share),
			z: math.randomFloat(...row.z),
			size: math.randomFloat(...row.size),
			row,
		};
	});
};

/** Where something in a row is, once the view has come this far. */
export const goRound = (
	x: number,
	{ x: [behind, ahead] }: Row,
	viewX: number,
) => {
	return math.wrap(x, viewX + behind, viewX + ahead);
};
