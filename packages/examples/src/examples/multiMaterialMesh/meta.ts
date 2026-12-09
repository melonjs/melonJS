import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Multi-material OBJ",
	description:
		"Rotating 3D models with multiple materials and per-mesh tinting — each material region picks up its diffuse color from the .mtl file, multiplied by a runtime tint.",
	slug: "multi-material-mesh",
	module: "ExampleMultiMaterialMesh.tsx",
	component: "ExampleMultiMaterialMesh",
	tags: ["Demo", "3D", "3D models", "OBJ"],
	added: "2026-05-26",
} satisfies ExampleMeta;
