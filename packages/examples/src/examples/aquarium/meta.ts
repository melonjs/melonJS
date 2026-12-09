import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Aquarium",
	description:
		"Screen-space refraction via renderer.toFrameTexture(): swimming fish rippled through the live scene, captured on the GPU and distorted by a scrolling NoiseTexture2d.",
	slug: "aquarium",
	module: "ExampleAquarium.tsx",
	component: "ExampleAquarium",
	tags: ["Demo", "2D", "Effects"],
	added: "2026-07-09",
} satisfies ExampleMeta;
