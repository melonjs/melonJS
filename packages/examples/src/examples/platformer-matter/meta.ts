import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Matter Platformer",
	description:
		"A version of the platformer using custom physics through the @melonjs/matter-adapter package.",
	slug: "platformer-matter",
	module: "ExamplePlatformer.tsx",
	component: "ExamplePlatformerMatter",
	tags: [
		"Game",
		"2D",
		"Platformer",
		"Tile maps",
		"Tiled",
		"Physics",
		"Matter",
		"Particles",
		"Audio",
		"Gamepad",
	],
	added: "2026-05-17",
	thumbnail: { wait: 4000, steps: [{ key: "ArrowRight", hold: 900 }] },
} satisfies ExampleMeta;
