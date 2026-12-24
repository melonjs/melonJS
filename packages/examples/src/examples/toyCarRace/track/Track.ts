/**
 * Toy Car Race: the circuit. The kit's pieces of road are clipped end to end, and the
 * line down the middle of them is what the race and the rivals follow.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	type Container,
	Curve3d,
	Matrix3d,
	Quaternion,
	Vector3d,
} from "melonjs";
import type { Circuit } from "../../racing/Race";
import { UNIT } from "../constants";
import { RoadPiece } from "../entities/RoadPiece";
import { CIRCUIT, type Piece, START_PIECE } from "./pieces";

const QUARTER_TURN = Math.PI / 2;
/** from one point of the middle line to the next, in units of the kit */
const POINT_EVERY = 0.5;
const UP = new Vector3d(0, 1, 0);

/** A place, in pixels, and which way it faces, as a `yaw`. */
export interface Place {
	position: Vector3d;
	heading: number;
}

/** The angle a piece turns by: to the right is positive, as a `yaw` is. */
const turnOf = ({ turn }: Piece) => {
	if (turn === undefined) {
		return 0;
	}
	return turn === "right" ? QUARTER_TURN : -QUARTER_TURN;
};

/**
 * A place on the middle line of a piece, from where the piece begins.
 * @param piece - the piece
 * @param share - how far along it, from 0 to 1
 * @returns the place in pixels: x to the right, z ahead, and up below 0
 */
const placeOn = (piece: Piece, share: number) => {
	const { length, climb = 0 } = piece;
	const turn = turnOf(piece);
	const place = new Vector3d(0, 0, length * share);
	if (turn !== 0) {
		// a quarter of a circle, round a centre beside where it begins
		const centre = new Vector3d(Math.sign(turn) * length, 0, 0);
		const spoke = centre.clone().negateSelf();
		new Quaternion().rotate(turn * share, UP).apply(spoke);
		place.copy(centre).add(spoke);
	}
	place.y = -climb * share;
	return place.scale(UNIT, UNIT, UNIT);
};

/** The places along a piece, but for its end, where the next one begins. */
const pointsOn = (piece: Piece) => {
	const length = piece.turn ? piece.length * QUARTER_TURN : piece.length;
	const count = Math.round(length / POINT_EVERY);
	return Array.from({ length: count }, (_, i) => {
		return placeOn(piece, i / count);
	});
};

export class Track implements Circuit {
	/** the middle of the road, from the start line all the way round */
	readonly road: Curve3d;
	/** where one piece meets the next up on the bridge, at the ground below */
	readonly bridge: Place[] = [];
	/** the bananas: how far round the road, and how far to its right */
	readonly hazards: { offset: number; aside: number }[] = [];

	/** @param world - the world to lay the road in */
	constructor(readonly world: Container) {
		const points: Vector3d[] = [];
		let startsAt = 0;

		// where the next piece begins, and the way it goes
		const joint = new Matrix3d();
		let heading = 0;
		CIRCUIT.forEach((piece, i) => {
			if (i === START_PIECE) {
				startsAt = points.length;
			}
			const begin = joint.apply(new Vector3d());
			const end = joint.apply(placeOn(piece, 1));
			const next = heading + turnOf(piece);
			if (begin.y < 0) {
				this.bridge.push({
					position: new Vector3d(begin.x, 0, begin.z),
					heading,
				});
			}
			// all the kit's bends go to the right: one to the left is the same
			// piece, laid from its other end
			const road =
				piece.turn === "left"
					? new RoadPiece(piece.model, end, next + Math.PI)
					: new RoadPiece(piece.model, begin, heading);
			world.addChild(road, road.depth);
			for (const point of pointsOn(piece)) {
				points.push(joint.apply(point));
			}
			heading = next;
			joint.identity().translate(end.x, end.y, end.z).rotate(heading, UP);
		});

		// the first point is the start line's
		this.road = new Curve3d(
			[...points.slice(startsAt), ...points.slice(0, startsAt)],
			{ closed: true },
		);
	}

	/** Which way the road goes, how far round it, as a `yaw`. */
	headingAt(offset: number) {
		const { x, z } = this.road.sampleDirection(offset);
		return Math.atan2(x, z);
	}
}
