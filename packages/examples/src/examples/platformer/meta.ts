import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Platformer",
	description:
		"Side-scrolling platformer with physics, tile collisions, enemies, collectibles, custom shaders, blend modes, particles, and multi-camera minimap.",
	slug: "platformer",
	module: "ExamplePlatformer.tsx",
	component: "ExamplePlatformer",
	tags: [
		"Game",
		"2D",
		"Platformer",
		"Tile maps",
		"Tiled",
		"Physics",
		"Built-in",
		"Effects",
		"Particles",
		"Camera",
		"Audio",
		"Gamepad",
	],
	added: "2024-07-11",
	thumbnail: { wait: 4000, steps: [{ key: "ArrowRight", hold: 900 }] },
} satisfies ExampleMeta;
