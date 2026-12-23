/**
 * The tags an example can carry, by group. The gallery shows one filter group
 * per entry, in this order: within a group, the chosen tags add up (Matter or
 * Planck); across groups, they narrow (3D and Platformer).
 *
 * Add a tag here before using it in a `meta.ts`: the type check refuses a tag
 * that is not listed.
 */
export const TAG_GROUPS = [
	{ name: "Type", tags: ["Game", "Demo", "Tool"] },
	{ name: "Dimension", tags: ["2D", "3D"] },
	{
		name: "Genre",
		tags: ["Platformer", "Shooter", "Runner", "Racing", "Arcade", "Adventure"],
	},
	{
		name: "Feature",
		tags: [
			"Sprites",
			"Animation",
			"Tile maps",
			"Physics",
			"Lighting",
			"Effects",
			"Particles",
			"Camera",
			"Input",
			"UI",
			"Text",
			"Audio",
			"Video",
			"3D models",
			"Rendering",
		],
	},
	{ name: "Physics engine", tags: ["Built-in", "Matter", "Planck", "Rapier"] },
	{
		name: "Format / plugin",
		tags: [
			"Tiled",
			"LDtk",
			"Aseprite",
			"TexturePacker",
			"Spine",
			"glTF",
			"OBJ",
			"Pathfinding",
			"Gamepad",
		],
	},
] as const;

/**
 * The renderers an example runs on. Not written in `meta.ts`: `pnpm thumbnails`
 * opens each example with each renderer and records the ones that start
 * without an error, in `src/thumbnails/renderers.json`.
 */
export const RENDERER_TAGS = ["WebGPU", "WebGL", "Canvas"] as const;

export type Tag = (typeof TAG_GROUPS)[number]["tags"][number];
export type RendererTag = (typeof RENDERER_TAGS)[number];
