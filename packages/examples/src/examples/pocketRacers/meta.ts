import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Pocket Racers",
	description:
		"A tiny 2D racing game that looks 3D, without a 3D model: stacked sprites (`extrusion`) give the cars and the scenery height and shadows, under a `Camera2d` that leans back (`pitch`) and turns with the car. A circuit drawn in Tiled, three computer drivers, and Planck physics.",
	slug: "pocket-racers",
	module: "ExamplePocketRacers.tsx",
	component: "ExamplePocketRacers",
	shared: ["racing"],
	tags: [
		"Game",
		"2D",
		"Racing",
		"Sprites",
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
