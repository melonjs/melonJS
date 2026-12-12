import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Automatic Instancing",
	description: "Ten thousand Cube Pets, one draw per species.",
	slug: "automatic-instancing",
	module: "ExampleAutoInstancing.tsx",
	component: "ExampleAutoInstancing",
	tags: ["Demo", "3D", "3D models", "OBJ", "Rendering"],
	added: "2026-12-12",
	// a click scares a corner of the herd, so the card shows them running
	thumbnail: {
		wait: 5000,
		steps: [{ click: [0.55, 0.62] }, { wait: 500 }],
	},
} satisfies ExampleMeta;
