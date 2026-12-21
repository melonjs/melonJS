import { Application, audio, loader, plugin, state } from "melonjs";
import DataManifest from "./manifest";
import PlayScreen from "./scripts/stage/play";
import TitleScreen from "./scripts/stage/title";
import "./index.css";

// the game, in the "screen" element of index.html
const app = new Application(1218, 562, {
	parent: "screen",
	scale: "auto",
});

// builds the renderer (WebGPU, WebGL 2 or Canvas) and adds the canvas to
// the page: nothing is drawn before it resolves
await app.init();

// the audio formats the game ships, before any sound is loaded
audio.init("mp3,ogg");

// the inspector, in development only: press I, or click its button, to see
// the scene tree and the properties of what is on screen
if (import.meta.env.DEV) {
	const { InspectorPlugin } = await import("@melonjs/inspector-plugin");
	plugin.register(InspectorPlugin, "inspector");
}

// load the assets listed in manifest.ts, with the loading screen up
await loader.preload(DataManifest);

// the game's screens
state.set(state.MENU, new TitleScreen());
state.set(state.PLAY, new PlayScreen());

// leave the loading screen for the game
state.change(state.PLAY);
