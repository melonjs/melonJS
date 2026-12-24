/**
 * Toy Car Race: the kit's pieces of road, and the order they are laid in.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
/** A piece as the cars drive it. Lengths are in units of the kit. */
export interface Piece {
	model: string;
	/** how far it goes or, for a bend, its radius */
	length: number;
	/** which way it bends, by a quarter of a turn: straight on when left out */
	turn?: "left" | "right";
	/** how much higher it ends */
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

/** the pieces of the circuit, in the order they are driven */
export const CIRCUIT = LAYOUT.map((name): Piece => {
	return PIECES[name];
});
/** which of them begins at the start line */
export const START_PIECE = 3;

/** the models to load */
export const TRACK_MODELS = [
	...new Set(
		Object.values(PIECES).map(({ model }) => {
			return model;
		}),
	),
];
