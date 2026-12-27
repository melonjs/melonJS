import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Raptor Rush",
	description:
		"An endless runner in one button: ride a Spine-animated raptor through a 3D prehistoric world, jump over what the invaders left behind, dodge what the aliens shoot, squash them, and grab the coins. Spine characters stand in a perspective scene with the plugin's `billboard` option, the jungle is drawn with one `InstancedMesh` per plant, and it all runs on the built-in 3D physics.",
	slug: "raptor-rush",
	module: "ExampleRaptorRush.tsx",
	component: "ExampleRaptorRush",
	tags: [
		"Game",
		"3D",
		"Spine",
		"Animation",
		"3D models",
		"Lighting",
		"Effects",
		"Particles",
		"Audio",
		"glTF",
		"Gamepad",
	],
	added: "2026-12-27",
	thumbnail: {
		wait: 2500,
		steps: [
			{ key: "Space", hold: 60 },
			{ wait: 1000 },
			{ key: "Space", hold: 260 },
		],
	},
} satisfies ExampleMeta;
