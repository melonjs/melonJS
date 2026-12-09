import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "AfterBurner Clone",
	description:
		"Behind-the-plane arcade shooter on Camera3d + 3D Mesh models. Rounds hit by raycast3d, planes collide as Box3d bodies.",
	slug: "after-burner",
	module: "ExampleAfterBurner.tsx",
	component: "ExampleAfterBurner",
	tags: [
		"Game",
		"3D",
		"Shooter",
		"3D models",
		"Physics",
		"Built-in",
		"Particles",
		"Audio",
	],
	added: "2026-05-30",
	thumbnail: {
		wait: 5000,
		steps: [
			{ key: "Space", hold: 1500 },
			{ key: "ArrowLeft", hold: 500 },
		],
	},
} satisfies ExampleMeta;
