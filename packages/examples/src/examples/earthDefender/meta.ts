import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Earth Defender",
	description:
		"A Stardust tribute: a Camera3d posed from the player's own surface point, blob shadows lying on a sphere through shadowGroundPoint, mesh-hosted ShaderEffect shields, spatial audio and HDR bloom.",
	slug: "earth-defender",
	module: "ExampleEarthDefender.tsx",
	component: "ExampleEarthDefender",
	tags: [
		"Game",
		"3D",
		"Shooter",
		"3D models",
		"glTF",
		"Effects",
		"Particles",
		"Audio",
	],
	added: "2026-10-18",
	thumbnail: {
		wait: 4000,
		steps: [
			{ key: "Enter" },
			{ wait: 2500 },
			{ key: "Enter" },
			{ wait: 4500 },
			{ key: "Space", hold: 1200 },
		],
	},
} satisfies ExampleMeta;
