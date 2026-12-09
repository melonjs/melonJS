import type { ExampleMeta } from "../../catalog/types";

export default [
	{
		title: "glTF Scene",
		description:
			"A Blender-authored scene (Kenney Platformer Kit, CC0) exported to GLB.",
		slug: "gltf",
		module: "ExampleGltf.tsx",
		component: "ExampleGltf",
		tags: ["Demo", "3D", "3D models", "glTF"],
		added: "2026-06-19",
	},
	{
		title: "glTF Animated Model",
		description:
			"A rigged blocky character (Kenney, CC0) loaded from GLB, using node-TRS animation over a rigid hierarchy.",
		slug: "gltf-character",
		module: "ExampleGltfCharacter.tsx",
		component: "ExampleGltfCharacter",
		tags: ["Demo", "3D", "3D models", "glTF", "Animation"],
		added: "2026-06-19",
	},
] satisfies ExampleMeta[];
