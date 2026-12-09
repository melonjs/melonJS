import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Isometric Dungeon",
	description:
		"A big isometric Tiled dungeon: depth-sorted walls, flickering wall torches, chests, doors and a locked gate. Walk with the arrow keys or click to move, along paths found by @melonjs/pathfinding-plugin.",
	slug: "isometric-dungeon",
	module: "ExampleIsometricDungeon.tsx",
	component: "ExampleIsometricDungeon",
	tags: [
		"Game",
		"2D",
		"Adventure",
		"Tile maps",
		"Tiled",
		"Lighting",
		"Particles",
		"Audio",
		"Input",
		"Pathfinding",
	],
	added: "2026-10-27",
	// a few steps clear the hint shown at the start
	thumbnail: {
		wait: 8000,
		steps: [{ key: "ArrowDown", hold: 800 }, { wait: 500 }],
	},
} satisfies ExampleMeta;
