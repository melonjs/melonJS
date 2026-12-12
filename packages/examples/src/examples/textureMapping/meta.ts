import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Texture Mapping",
	description:
		"A town of Kenney's city kits in one glTF file compressed with meshopt, its pavements, lawns and building site tiled in world space, a flipbook billboard, a scrolling ticker and a swirling fountain.",
	slug: "texture-mapping",
	module: "ExampleTextureMapping.tsx",
	component: "ExampleTextureMapping",
	tags: ["Demo", "3D", "3D models", "glTF", "Rendering"],
	added: "2026-12-11",
	// the town is one file of about 1 MB, decoded as it loads
	thumbnail: { wait: 6000 },
} satisfies ExampleMeta;
