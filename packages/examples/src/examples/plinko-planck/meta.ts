import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Plinko (Planck)",
	description:
		"Neon-cyberpunk plinko driven by @melonjs/planck-adapter — click to drop balls, all-procedural rendering.",
	slug: "plinko-planck",
	module: "ExamplePlinko.tsx",
	component: "ExamplePlinkoPlanck",
	tags: ["Game", "2D", "Arcade", "Physics", "Planck", "Lighting", "Particles"],
	added: "2026-05-20",
	thumbnail: {
		wait: 3000,
		steps: [
			{ click: [0.5, 0.06] },
			{ wait: 200 },
			{ click: [0.4, 0.06] },
			{ wait: 200 },
			{ click: [0.6, 0.06] },
			{ wait: 200 },
			{ click: [0.45, 0.06] },
			{ wait: 200 },
			{ click: [0.55, 0.06] },
			{ wait: 1300 },
		],
	},
} satisfies ExampleMeta;
