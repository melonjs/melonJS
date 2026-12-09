import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Video",
	description:
		"Video playback using the asset loader and Sprite class to display an MP4 video on canvas.",
	slug: "video",
	module: "ExampleVideo.tsx",
	component: "ExampleVideo",
	tags: ["Demo", "2D", "Video"],
	added: "2026-03-11",
	thumbnail: { wait: 3000, steps: [{ click: [0.5, 0.5] }, { wait: 3000 }] },
} satisfies ExampleMeta;
