import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Sprite Benchmark",
	description:
		"Stress test rendering thousands of animated sprites to measure engine performance.",
	slug: "benchmark",
	module: "ExampleBenchmark.tsx",
	component: "ExampleBenchmark",
	tags: ["Tool", "2D", "Sprites"],
	added: "2024-07-21",
	// each click adds sprites
	thumbnail: {
		wait: 6000,
		steps: [
			{ click: [0.3, 0.4] },
			{ wait: 300 },
			{ click: [0.5, 0.5] },
			{ wait: 300 },
			{ click: [0.7, 0.4] },
			{ wait: 300 },
			{ click: [0.4, 0.6] },
			{ wait: 300 },
			{ click: [0.6, 0.6] },
			{ wait: 2000 },
		],
	},
} satisfies ExampleMeta;
