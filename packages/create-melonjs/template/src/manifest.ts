// the assets the game loads, by name: `loader.preload()` in index.ts loads
// them all. Paths are relative, so the build works from any folder.
const DataManifest = [
	// a bitmap font: its image and its glyphs
	{ name: "PressStart2P", type: "image", src: "data/fnt/PressStart2P.png" },
	{ name: "PressStart2P", type: "binary", src: "data/fnt/PressStart2P.fnt" },
];

export default DataManifest;
