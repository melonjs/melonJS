// the assets the game loads, by name: `loader.preload()` in index.ts loads
// them all. Paths are relative, so the build works from any folder.
const DataManifest = [
	// a bitmap font: its image and its glyphs
	{ name: "PressStart2P", type: "image", src: "data/fnt/PressStart2P.png" },
	{ name: "PressStart2P", type: "binary", src: "data/fnt/PressStart2P.fnt" },
	// a 3D model, as a binary glTF (.glb): the format Blender and most 3D
	// tools export
	{ name: "cube", type: "glb", src: "data/model/cube.glb" },
];

export default DataManifest;
