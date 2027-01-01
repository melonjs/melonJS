import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Solitaire",
	description:
		"The classic card game, Klondike, played with drag and drop: cards that lean and cast a shadow as they move, piles with their own rules, and a table painted by a shader.",
	slug: "solitaire",
	module: "ExampleSolitaire.tsx",
	component: "ExampleSolitaire",
	tags: ["Game", "2D", "Sprites", "Input", "UI", "Effects"],
	added: "2027-01-01",
	aliases: ["drag-and-drop"],
	// dealt, then a few cards turned over from the stock
	thumbnail: {
		steps: [
			{ click: [0.5, 0.5] },
			{ wait: 3000 },
			{ click: [0.07, 0.5] },
			{ wait: 500 },
			{ click: [0.07, 0.5] },
			{ wait: 500 },
			{ move: [0.45, 0.2] },
			{ wait: 500 },
		],
	},
} satisfies ExampleMeta;
