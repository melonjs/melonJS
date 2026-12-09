import type { ExampleMeta } from "../../catalog/types";

export default {
	title: "Jungle Rabbit",
	description:
		"A low-poly river endless runner: Blender-modelled props through InstancedMesh, a rigged paddling boat, and a procedural valley.",
	slug: "jungle-rabbit",
	module: "ExampleJungleRabbit.tsx",
	component: "ExampleJungleRabbit",
	tags: ["Game", "3D", "Runner", "3D models", "glTF", "Particles", "Audio"],
	added: "2026-09-15",
	thumbnail: { wait: 4000, steps: [{ key: "Space" }, { wait: 3500 }] },
} satisfies ExampleMeta;
