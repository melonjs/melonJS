/**
 * melonJS — Aseprite animation playback example.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { DebugPanelPlugin } from "@melonjs/debug-plugin";
import { Application, loader, plugin, state } from "melonjs";
import { playScreen } from "./play";

const base = `${import.meta.env.BASE_URL}assets/`;
const resources = [
	{ name: "paladin", type: "json", src: `${base}aseprite/paladin.json` },
	{ name: "paladin", type: "image", src: `${base}aseprite/paladin.png` },
	{ name: "minogram", type: "image", src: `${base}text/minogram.png` },
	{ name: "minogram", type: "binary", src: `${base}text/minogram.fnt` },
];

export const createGame = async () => {
	const app = new Application(960, 540, {
		parent: "screen",
		// fit the window, whatever its size
		scale: "auto",
	});
	await app.init();

	// register the debug plugin
	plugin.register(DebugPanelPlugin, "debugPanel");

	loader.setOptions({ withCredentials: true });

	// set all resources to be loaded
	loader.preload(resources, () => {
		state.set(state.PLAY, playScreen);

		// Start the game.
		state.change(state.PLAY);
	});
};
