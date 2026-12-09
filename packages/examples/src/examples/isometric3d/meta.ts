import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Isometric 3D",
	description:
		"An isometric tactics board in real 3D (Kenney, CC0): an orthographic Camera3d, an instanced board whose tiles are picked by the pointer, and a hero that walks the path found by @melonjs/pathfinding-plugin.",
	slug: "isometric-3d",
	module: "ExampleIsometric3d.tsx",
	component: "ExampleIsometric3d",
	tags: ["Demo", "3D", "3D models", "glTF", "Camera", "Input", "Pathfinding"],
	added: "2026-11-15",
} satisfies ExampleMeta;
