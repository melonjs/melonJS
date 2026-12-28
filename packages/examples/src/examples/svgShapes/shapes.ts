/**
 * melonJS — SVG shape parsing + rendering example: the shapes.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import type { Renderer } from "melonjs";

type Path2D = Renderer["path2D"];

export interface Shape {
	/** an SVG path, or the calls that draw it */
	path: string | ((path: Path2D) => void);
	/** the middle of the shape, which goes in the middle of its cell */
	middle: [x: number, y: number];
	stroke: string;
	fill?: string;
}

/** the corners of the plus sign, clockwise */
const PLUS = [
	[66, 0],
	[66, 34],
	[100, 34],
	[100, 66],
	[66, 66],
	[66, 100],
	[34, 100],
	[34, 66],
	[0, 66],
	[0, 34],
	[34, 34],
	[34, 0],
];

/**
 * In a path of several parts, the first is the outline and the others are
 * holes. A hole goes round the other way, which the Canvas renderer needs to
 * leave it empty.
 */
export const SHAPES: Shape[] = [
	// Sword
	{
		path: "M 40 0 L 45 60 L 55 65 L 55 70 L 45 70 L 45 90 L 50 95 L 50 100 L 30 100 L 30 95 L 35 90 L 35 70 L 25 70 L 25 65 L 35 60 Z",
		middle: [40, 50],
		stroke: "#B0BEC5",
		fill: "#78909C",
	},
	// Gem
	{
		path: "M 40 0 L 75 10 L 80 30 L 40 80 L 0 30 L 5 10 Z",
		middle: [40, 40],
		stroke: "#00BCD4",
		fill: "#006064",
	},
	// Crown
	{
		path: "M 0 70 L 0 30 L 25 50 L 45 10 L 65 50 L 90 30 L 90 70 Z",
		middle: [45, 40],
		stroke: "#FFD600",
		fill: "#F9A825",
	},
	// Potion
	{
		path: "M 30 0 L 50 0 L 50 15 L 60 30 L 60 75 L 55 80 L 25 80 L 20 75 L 20 30 L 30 15 Z",
		middle: [40, 40],
		stroke: "#7B1FA2",
		fill: "#CE93D8",
	},
	// Treasure chest
	{
		path: "M 0 35 L 10 10 L 80 10 L 90 35 L 90 75 L 0 75 Z",
		middle: [45, 43],
		stroke: "#8D6E63",
		fill: "#795548",
	},
	// Shield
	{
		path: "M 45 0 L 90 15 L 85 55 L 45 90 L 5 55 L 0 15 Z",
		middle: [45, 45],
		stroke: "#C62828",
		fill: "#EF5350",
	},
	// Ghost
	{
		path: "M 0 80 L 0 35 Q 0 0 40 0 Q 80 0 80 35 L 80 80 Q 70 65 60 80 Q 50 65 40 80 Q 30 65 20 80 Q 10 65 0 80 Z",
		middle: [40, 40],
		stroke: "#E91E63",
		fill: "#F48FB1",
	},
	// Mushroom
	{
		path: "M 0 45 Q 0 0 50 0 Q 100 0 100 45 L 85 45 L 85 50 L 75 80 L 25 80 L 15 50 L 15 45 Z",
		middle: [50, 40],
		stroke: "#D32F2F",
		fill: "#EF9A9A",
	},
	// Key
	{
		path: "M 25 0 Q 50 0 50 25 Q 50 42 35 48 L 35 70 L 45 70 L 45 78 L 35 78 L 35 90 L 15 90 L 15 48 Q 0 42 0 25 Q 0 0 25 0 Z",
		middle: [25, 45],
		stroke: "#FFC107",
		fill: "#FFD54F",
	},
	// Speech bubble
	{
		path: "M 10 0 L 90 0 Q 100 0 100 10 L 100 50 Q 100 60 90 60 L 40 60 L 20 80 L 25 60 L 10 60 Q 0 60 0 50 L 0 10 Q 0 0 10 0 Z",
		middle: [50, 40],
		stroke: "#333333",
		fill: "#FAFAFA",
	},
	// Bomb
	{
		path: "M 35 10 L 45 10 L 45 25 Q 80 25 80 55 Q 80 85 40 85 Q 0 85 0 55 Q 0 25 35 25 Z",
		middle: [40, 48],
		stroke: "#333333",
		fill: "#424242",
	},
	// Lightning bolt
	{
		path: "M 45 0 L 15 45 L 35 45 L 20 90 L 70 35 L 48 35 L 65 0 Z",
		middle: [43, 45],
		stroke: "#FF6F00",
		fill: "#FFB300",
	},
	// Dragon wing
	{
		path: "M 0 80 C 5 40 20 10 60 0 C 45 20 50 35 55 50 C 70 25 85 15 110 10 C 90 30 85 45 80 60 C 100 45 110 40 120 38 C 105 55 90 70 50 85 Z",
		middle: [60, 43],
		stroke: "#4A148C",
		fill: "#7E57C2",
	},
	// Flame
	{
		path: "M 40 90 C 10 70 -5 40 15 10 C 20 30 30 35 40 15 C 50 35 60 30 65 10 C 85 40 70 70 40 90 Z",
		middle: [40, 50],
		stroke: "#E65100",
		fill: "#FF9800",
	},
	// Tree
	{
		path: "M 45 95 L 35 95 L 35 70 C 10 70 0 50 15 35 C 5 30 0 15 20 5 C 30 -5 50 -5 60 5 C 80 15 75 30 65 35 C 80 50 70 70 45 70 Z",
		middle: [40, 46],
		stroke: "#1B5E20",
		fill: "#4CAF50",
	},
	// Cloud
	{
		path: "M 30 60 C 0 60 0 35 15 25 C 5 10 25 0 40 10 C 45 0 70 0 75 15 C 90 5 110 20 100 35 C 115 45 105 65 85 60 Z",
		middle: [56, 32],
		stroke: "#546E7A",
		fill: "#ECEFF1",
	},
	// Skull
	{
		path: "M 40 0 C 0 0 0 35 0 50 C 0 70 15 80 25 80 L 25 90 L 32 90 L 32 80 L 38 80 L 38 90 L 45 90 L 45 80 L 52 80 L 52 90 L 58 90 L 58 80 C 68 80 80 70 80 50 C 80 35 80 0 40 0 Z",
		middle: [40, 45],
		stroke: "#F5F5F5",
		fill: "#E0E0E0",
	},
	// Spaceship
	{
		path: "M 40 0 C 45 10 50 30 50 50 L 65 70 L 65 85 L 50 70 L 50 90 L 40 95 L 30 90 L 30 70 L 15 85 L 15 70 L 30 50 C 30 30 35 10 40 0 Z",
		middle: [40, 48],
		stroke: "#00BCD4",
		fill: "#0097A7",
	},
	// Heart: two arcs and two curves
	{
		path: "M 10 30 A 20 20 0 0 1 50 30 A 20 20 0 0 1 90 30 Q 90 60 50 90 Q 10 60 10 30 Z",
		middle: [50, 50],
		stroke: "#B71C1C",
		fill: "#EF5350",
	},
	// Pac-Man
	{
		path: "M 50 25 L 85 50 L 50 75 A 35 35 0 1 0 50 25 Z",
		middle: [80, 50],
		stroke: "#F57F17",
		fill: "#FFEE58",
	},
	// Coin: an elliptical arc
	{
		path: "M 0 40 A 50 40 0 0 1 100 40 A 50 40 0 0 1 0 40 Z",
		middle: [50, 40],
		stroke: "#F9A825",
		fill: "#FDD835",
	},
	// Crescent moon
	{
		path: "M 40 0 A 40 40 0 1 1 40 80 A 30 40 0 1 0 40 0 Z",
		middle: [60, 40],
		stroke: "#F9A825",
		fill: "#FFF176",
	},
	// Pill
	{
		path: "M 25 0 L 75 0 A 25 25 0 0 1 75 50 L 25 50 A 25 25 0 0 1 25 0 Z",
		middle: [50, 25],
		stroke: "#00695C",
		fill: "#80CBC4",
	},
	// Rotated ellipse
	{
		path: (path) => {
			path.ellipse(0, 0, 60, 30, Math.PI / 4, 0, 2 * Math.PI);
		},
		middle: [0, 0],
		stroke: "#4A148C",
		fill: "#BA68C8",
	},
	// Square frame
	{
		path: "M 0 0 L 100 0 L 100 100 L 0 100 Z M 25 25 L 25 75 L 75 75 L 75 25 Z",
		middle: [50, 50],
		stroke: "#26A69A",
		fill: "#00897B",
	},
	// Donut: two half circles, and two the other way
	{
		path: "M 0 50 A 50 50 0 0 1 100 50 A 50 50 0 0 1 0 50 Z M 25 50 A 25 25 0 0 0 75 50 A 25 25 0 0 0 25 50 Z",
		middle: [50, 50],
		stroke: "#FB8C00",
		fill: "#FFB74D",
	},
	// Letter O
	{
		path: "M 0 50 A 42 50 0 0 1 84 50 A 42 50 0 0 1 0 50 Z M 22 50 A 20 30 0 0 0 62 50 A 20 30 0 0 0 22 50 Z",
		middle: [42, 50],
		stroke: "#5C6BC0",
		fill: "#9FA8DA",
	},
	// Letter A
	{
		path: "M 45 0 L 90 100 L 66 100 L 58 76 L 32 76 L 24 100 L 0 100 Z M 45 26 L 38 56 L 52 56 Z",
		middle: [45, 50],
		stroke: "#EC407A",
		fill: "#F48FB1",
	},
	// Window: two holes
	{
		path: "M 0 0 L 70 0 L 70 100 L 0 100 Z M 15 12 L 15 44 L 55 44 L 55 12 Z M 15 56 L 15 88 L 55 88 L 55 56 Z",
		middle: [35, 50],
		stroke: "#7E57C2",
		fill: "#B39DDB",
	},
	// Hex nut
	{
		path: "M 47 0 L 92 24 L 92 72 L 47 96 L 2 72 L 2 24 Z M 24 48 A 23 23 0 0 0 70 48 A 23 23 0 0 0 24 48 Z",
		middle: [47, 48],
		stroke: "#78909C",
		fill: "#B0BEC5",
	},
	// Square with a round hole: the hole begins with a curve
	{
		path: "M 0 0 L 100 0 L 100 100 L 0 100 Z M 50 20 C 33 20 20 33 20 50 C 20 67 33 80 50 80 C 67 80 80 67 80 50 C 80 33 67 20 50 20 Z",
		middle: [50, 50],
		stroke: "#1565C0",
		fill: "#64B5F6",
	},
	// Badge with a heart in it: so does this one
	{
		path: "M 0 50 A 50 50 0 0 1 100 50 A 50 50 0 0 1 0 50 Z M 50 38 C 44 22 20 24 22 46 C 24 60 40 68 50 80 C 60 68 76 60 78 46 C 80 24 56 22 50 38 Z",
		middle: [50, 50],
		stroke: "#AD1457",
		fill: "#F48FB1",
	},
	// Half disc
	{
		path: "M 2 30 A 52 52 0 0 1 98 70 Z",
		middle: [52, 34],
		stroke: "#0277BD",
		fill: "#4FC3F7",
	},
	// Disc: two half circles on a slant
	{
		path: "M 2 30 A 52 52 0 0 1 98 70 A 52 52 0 0 1 2 30 Z",
		middle: [50, 50],
		stroke: "#AD1457",
		fill: "#F06292",
	},
	// Slanted capsule
	{
		path: "M 30 2 L 78 22 A 26 26 0 0 1 58 70 L 10 50 A 26 26 0 0 1 30 2 Z",
		middle: [44, 36],
		stroke: "#2E7D32",
		fill: "#81C784",
	},
	// Wave: an outline only
	{
		path: "M 2 60 A 13 13 0 0 1 26 50 A 13 13 0 0 0 50 40 A 13 13 0 0 1 74 30 A 13 13 0 0 0 98 20",
		middle: [50, 40],
		stroke: "#FFB300",
	},
	// Awning: arcs whose radius is too small to reach, made larger
	{
		path: "M 0 50 A 1 1 0 0 1 25 45 A 1 1 0 0 1 50 50 A 1 1 0 0 1 75 45 A 1 1 0 0 1 100 50 L 100 90 L 0 90 Z",
		middle: [50, 62],
		stroke: "#6A1B9A",
		fill: "#BA68C8",
	},
	// Half moon
	{
		path: "M 14 70 A 39 39 0 0 1 86 40 A 60 60 0 0 0 14 70 Z",
		middle: [49, 43],
		stroke: "#F9A825",
		fill: "#FFF176",
	},
	// Plus sign: its corners are rounded by `arcTo`, to the right and to the left
	{
		path: (path) => {
			path.moveTo(50, 0);
			PLUS.forEach(([x, y], i) => {
				const [nextX, nextY] = PLUS[(i + 1) % PLUS.length];
				path.arcTo(x, y, nextX, nextY, 12);
			});
			path.closePath();
		},
		middle: [50, 50],
		stroke: "#2E7D32",
		fill: "#A5D6A7",
	},
	// Bowl: half an ellipse, and its rim
	{
		path: (path) => {
			path.ellipse(50, 30, 50, 50, 0, 0, Math.PI);
			path.lineTo(12, 18);
			path.lineTo(88, 18);
			path.closePath();
		},
		middle: [50, 49],
		stroke: "#BF360C",
		fill: "#FF8A65",
	},
	// Stairs: from here on, straight lines given by one coordinate (H and V)
	{
		path: "M 10 90 V 70 H 30 V 50 H 50 V 30 H 70 V 10 H 90 V 90 Z",
		middle: [50, 50],
		stroke: "#8D6E63",
		fill: "#BCAAA4",
	},
	// Castle: battlements, and an arched door
	{
		path: "M 10 10 H 26 V 24 H 42 V 10 H 58 V 24 H 74 V 10 H 90 V 90 H 62 V 62 A 12 12 0 0 0 38 62 V 90 H 10 Z",
		middle: [50, 50],
		stroke: "#546E7A",
		fill: "#90A4AE",
	},
	// Floppy disk: two square holes, which go round the other way
	{
		path: "M 10 10 H 76 L 90 24 V 90 H 10 Z M 28 18 V 40 H 66 V 18 Z M 26 54 V 82 H 74 V 54 Z",
		middle: [50, 50],
		stroke: "#1565C0",
		fill: "#64B5F6",
	},
	// Labyrinth: an outline only
	{
		path: "M 10 90 V 10 H 90 V 90 H 26 V 26 H 74 V 74 H 42 V 42 H 58 V 58",
		middle: [50, 50],
		stroke: "#26A69A",
	},
	// Rounded square: sides in H and V, corners in arcs
	{
		path: "M 28 10 H 72 A 18 18 0 0 1 90 28 V 72 A 18 18 0 0 1 72 90 H 28 A 18 18 0 0 1 10 72 V 28 A 18 18 0 0 1 28 10 Z",
		middle: [50, 50],
		stroke: "#AD1457",
		fill: "#F06292",
	},
	// Star: from here on, paths written as editors and minifiers do, with one
	// command for several points. After the first point of an M come lines
	{
		path: "M 50 2 61 38 98 38 68 60 79 96 50 74 21 96 32 60 2 38 39 38 Z",
		middle: [50, 50],
		stroke: "#F57F17",
		fill: "#FFEE58",
	},
	// Fir tree
	{
		path: "M50 2 78 36 64 36 88 68 58 68 58 98 42 98 42 68 12 68 36 36 22 36Z",
		middle: [50, 50],
		stroke: "#1B5E20",
		fill: "#66BB6A",
	},
	// Fish: five curves in one C
	{
		path: "M2 50C20 15 55 15 72 45 78 40 88 28 98 26 92 42 92 58 98 74 88 72 78 60 72 55 55 85 20 85 2 50Z",
		middle: [50, 50],
		stroke: "#0277BD",
		fill: "#4FC3F7",
	},
	// Pinwheel: eight curves in one Q
	{
		path: "M50 50Q20 45 5 5 45 20 50 50 55 20 95 5 80 45 50 50 80 55 95 95 55 80 50 50 45 80 5 95 20 55 50 50Z",
		middle: [50, 50],
		stroke: "#AD1457",
		fill: "#F06292",
	},
	// Flower: six arcs in one A, with no space after their two flags (0 or 1)
	{
		path: "M50 20A17 17 0 1176 35 17 17 0 1176 65 17 17 0 1150 80 17 17 0 1124 65 17 17 0 1124 35 17 17 0 1150 20Z",
		middle: [50, 50],
		stroke: "#6A1B9A",
		fill: "#CE93D8",
	},
	// Rain cloud: three arcs of different sizes
	{
		path: "M20 75A18 18 0 0122 39 26 26 0 0170 32 22 22 0 0180 75Z",
		middle: [52, 47],
		stroke: "#455A64",
		fill: "#90A4AE",
	},
	// Map pin: its hole goes round the other way
	{
		path: "M50 98C50 98 84 62 84 36A34 34 0 1016 36C16 62 50 98 50 98ZM50 50A14 14 0 1150 22 14 14 0 1150 50Z",
		middle: [50, 50],
		stroke: "#B71C1C",
		fill: "#EF5350",
	},
	// Arrow: numbers told apart by their sign or their decimal point alone
	{
		path: "M-48-15 0-15 0-40 48 .5.5 40.5 0 15-48 15Z",
		middle: [0, 0],
		stroke: "#00695C",
		fill: "#4DB6AC",
	},
	// Heartbeat: an outline only
	{
		path: "M2 55 28 55 36 40 46 90 56 10 66 55 98 55",
		middle: [50, 50],
		stroke: "#66BB6A",
	},
];
