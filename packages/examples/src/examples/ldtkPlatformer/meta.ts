import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "LDtk Platformer",
	description:
		"A platformer on LDtk's GridVania sample world: rooms loaded and freed around the player, walls and water from an IntGrid layer, ladders, items and teleports between two depths, sprites from a layered Aseprite file, with squash and stretch, particles and procedural sound.",
	slug: "ldtk-platformer",
	module: "ExampleLDtkPlatformer.tsx",
	component: "ExampleLDtkPlatformer",
	tags: [
		"Game",
		"2D",
		"Platformer",
		"Tile maps",
		"LDtk",
		"Aseprite",
		"Physics",
		"Built-in",
		"Particles",
		"Gamepad",
	],
	added: "2026-11-24",
	// once the room's name has faded out
	thumbnail: { wait: 7000 },
} satisfies ExampleMeta;
