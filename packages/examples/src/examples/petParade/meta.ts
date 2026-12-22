import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Pet Parade",
	description:
		"A tiny 3D game: walk a toon-shaded glTF hero around a floating meadow, find eight lost Kenney Cube Pets before the sun sets, and lead them home in a parade.",
	slug: "pet-parade",
	module: "ExamplePetParade.tsx",
	component: "ExamplePetParade",
	tags: [
		"Game",
		"3D",
		"Adventure",
		"3D models",
		"Lighting",
		"Effects",
		"Particles",
		"Audio",
		"glTF",
		"OBJ",
		"Gamepad",
	],
	added: "2026-12-22",
	thumbnail: {
		wait: 3000,
		steps: [{ key: "ArrowUp", hold: 1500 }, { wait: 500 }],
	},
} satisfies ExampleMeta;
