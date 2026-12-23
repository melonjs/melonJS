/**
 * Toy Car Race: the circuit. A list of the kit's pieces, clipped end to end,
 * and the line down the middle of them, which the race and the rivals follow.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	type Container,
	Curve3d,
	Mesh,
	TriangleMesh3d,
	Vector3d,
} from "melonjs";
import { COLLISION } from "../racing/collision";
import type { Circuit } from "../racing/Race";
import { UNIT } from "./constants";

const QUARTER = Math.PI / 2;

/**
 * A piece as the cars drive it, in units of the kit: how far it goes, or the
 * radius of its bend, which way it turns, and how much it climbs.
 */
interface Piece {
	model: string;
	length: number;
	turn?: "left" | "right";
	climb?: number;
}

const PIECES = {
	straight: { model: "track-road-wide-straight", length: 4 },
	bump: { model: "track-road-wide-straight-bump-up", length: 4 },
	right: { model: "track-road-wide-corner-large", length: 4, turn: "right" },
	left: { model: "track-road-wide-corner-large", length: 4, turn: "left" },
	tightRight: {
		model: "track-road-wide-corner-small",
		length: 2,
		turn: "right",
	},
	tightLeft: {
		model: "track-road-wide-corner-small",
		length: 2,
		turn: "left",
	},
	climbRight: {
		model: "track-road-wide-corner-large-ramp",
		length: 4,
		turn: "right",
		climb: 1,
	},
	dropLeft: {
		model: "track-road-wide-corner-large-ramp",
		length: 4,
		turn: "left",
		climb: -1,
	},
} satisfies Record<string, Piece>;

/** A figure of eight: the long straight in the middle goes over the first. */
const LAYOUT: (keyof typeof PIECES)[] = [
	...(["straight", "straight", "straight", "bump"] as const),
	...(["right", "straight", "bump", "right"] as const),
	...(["tightRight", "tightLeft", "straight", "climbRight"] as const),
	...(["straight", "straight", "straight", "straight", "straight"] as const),
	...(["dropLeft", "straight", "tightLeft", "tightRight"] as const),
	...(["left", "bump", "left", "straight", "straight"] as const),
];
/** the piece the start line is at the beginning of */
const START_PIECE = 3;

export const TRACK_MODELS = [
	...new Set(
		Object.values(PIECES).map((piece) => {
			return piece.model;
		}),
	),
];

/** between two points of the middle line, in units of the kit */
const STEP = 0.5;

/** A place, in pixels, and which way it faces, as a `yaw`. */
export interface Place {
	x: number;
	y: number;
	z: number;
	heading: number;
}

export class Track implements Circuit {
	/** the line down the middle of the road, from the start line all the way round */
	readonly road: Curve3d;
	/** where one piece meets the next, up on the bridge */
	readonly bridge: Place[] = [];
	/** the bananas on the road: how far round it, and how far to its right */
	readonly hazards: { offset: number; aside: number }[] = [];

	constructor(readonly world: Container) {
		const points: Vector3d[] = [];
		let x = 0;
		let y = 0;
		let z = 0;
		let heading = 0;
		let start = 0;
		LAYOUT.forEach((name, i) => {
			const { model, length, turn, climb = 0 }: Piece = PIECES[name];
			if (i === START_PIECE) {
				start = points.length;
			}
			if (y > 0) {
				this.bridge.push({ x: x * UNIT, y: 0, z: z * UNIT, heading });
			}
			/** a place on this piece, from how far ahead and to the right it is */
			const at = (ahead: number, aside: number) => {
				return {
					x: x + Math.sin(heading) * ahead + Math.cos(heading) * aside,
					z: z + Math.cos(heading) * ahead - Math.sin(heading) * aside,
				};
			};
			const side = turn === "left" ? -1 : 1;

			// the kit's bends all go to the right: one to the left is the same
			// piece, driven from its other end
			const backward = turn === "left";
			const from = backward ? at(length, -length) : { x, z };
			this.addPiece(
				world,
				model,
				from.x,
				backward ? y + climb : y,
				from.z,
				backward ? heading + QUARTER : heading,
			);

			const steps = Math.round((turn ? length * QUARTER : length) / STEP);
			for (let s = 0; s < steps; s++) {
				const share = s / steps;
				const angle = share * QUARTER;
				const place = turn
					? at(length * Math.sin(angle), side * length * (1 - Math.cos(angle)))
					: at(length * share, 0);
				points.push(
					new Vector3d(
						place.x * UNIT,
						-(y + climb * share) * UNIT,
						place.z * UNIT,
					),
				);
			}

			const end = at(length, turn ? side * length : 0);
			x = end.x;
			z = end.z;
			y += climb;
			heading += turn ? side * QUARTER : 0;
		});
		// the first point is the start line's
		points.push(...points.splice(0, start));
		this.road = new Curve3d(points, { closed: true });
	}

	/** Lay a piece of road: its shape is the model as it is drawn. */
	private addPiece(
		world: Container,
		model: string,
		x: number,
		y: number,
		z: number,
		yaw: number,
	) {
		const piece = new Mesh(x * UNIT, -y * UNIT, {
			model,
			scale: UNIT,
			lit: true,
			castGroundShadow: false,
		});
		piece.name = model;
		piece.yaw = yaw;
		piece.bodyDef = {
			type: "static",
			...COLLISION.scenery,
			friction: 0.1,
			shapes: [TriangleMesh3d.fromMesh(piece)],
		};
		world.addChild(piece, z * UNIT);
	}

	/** Which way the road goes, how far round it, as a `yaw`. */
	headingAt(offset: number) {
		const { x, z } = this.road.sampleDirection(offset);
		return Math.atan2(x, z);
	}

	/** A place on the road: how far round it, and how far to its right. */
	place(offset: number, aside: number): Place {
		const { x, y, z } = this.road.sample(offset);
		const heading = this.headingAt(offset);
		return {
			x: x + Math.cos(heading) * aside,
			y,
			z: z - Math.sin(heading) * aside,
			heading,
		};
	}
}
