import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Toy Car Race",
	description:
		"A tiny 3D racing game: three laps of a Kenney toy track against three computer drivers, on Rapier 3D vehicles with suspension, drifts, jumps and bananas, and a camera that stays behind the car.",
	slug: "toy-car-race",
	module: "ExampleToyCarRace.tsx",
	component: "ExampleToyCarRace",
	shared: ["racing"],
	tags: [
		"Game",
		"3D",
		"Racing",
		"Physics",
		"3D models",
		"Camera",
		"Particles",
		"Audio",
		"UI",
		"Rapier",
		"glTF",
		"Gamepad",
	],
	added: "2026-12-23",
	thumbnail: {
		wait: 2000,
		// off the title screen, the countdown, then into the first bend
		steps: [
			{ key: "Enter", hold: 100 },
			{ wait: 3300 },
			{ key: "ArrowUp", hold: 2600 },
		],
	},
} satisfies ExampleMeta;
