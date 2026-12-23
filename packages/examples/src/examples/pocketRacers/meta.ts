import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Pocket Racers",
	description:
		"A tiny 2D racing game: three laps of a circuit drawn in Tiled against three computer drivers, under a camera that turns with the car and leans back. The cars drift, bump into each other and send cones flying, on Planck physics.",
	slug: "pocket-racers",
	module: "ExamplePocketRacers.tsx",
	component: "ExamplePocketRacers",
	shared: ["racing"],
	tags: [
		"Game",
		"2D",
		"Racing",
		"Physics",
		"Tile maps",
		"Camera",
		"Particles",
		"Audio",
		"UI",
		"Planck",
		"Tiled",
		"Gamepad",
	],
	added: "2026-12-23",
	thumbnail: {
		wait: 2000,
		// off the title screen, the countdown, then into the first bend
		steps: [
			{ key: "Enter", hold: 100 },
			{ wait: 3300 },
			{ key: "ArrowUp", hold: 1800 },
		],
	},
} satisfies ExampleMeta;
