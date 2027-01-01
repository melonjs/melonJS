/**
 * melonJS — Solitaire: starts the engine, loads everything, and opens the table.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	Application,
	audio,
	loader,
	ScanlineEffect,
	save,
	state,
	video,
} from "melonjs";
import { MIN_HEIGHT, MIN_WIDTH } from "./constants";
import { TableStage } from "./scenes/table";
import { SWIRL_SHADER, swirlSource } from "./shaders/swirl";

const BASE = `${import.meta.env.BASE_URL}assets/`;

export const createGame = async () => {
	const app = new Application(MIN_WIDTH, MIN_HEIGHT, {
		parent: "screen",
		renderer: video.AUTO,
		scale: "auto",
		// a wider screen, such as a phone's, shows more of the table
		scaleMethod: "fill-min",
		// cards that turn smoothly, made of crisp pixels
		antiAlias: true,
		textureFilter: "nearest",
	});
	await app.init();

	// its shader is compiled as it is made: now, rather than as the table opens
	const scanlines = new ScanlineEffect(app.renderer, {
		opacity: 0.07,
		vignetteStrength: 0.1,
	});
	// it serves for every game: a table that is closed does not destroy it
	scanlines.shared = true;

	// opening the sound takes a while: now, rather than at the first card dealt
	audio.getAudioContext();

	await loader.preload([
		{ name: SWIRL_SHADER, type: "shader", data: swirlSource },
		{ name: "cards", type: "image", src: `${BASE}solitaire/cards.png` },
		{ name: "minogram", type: "image", src: `${BASE}text/minogram.png` },
		{ name: "minogram", type: "binary", src: `${BASE}text/minogram.fnt` },
		{ name: "thick", type: "image", src: `${BASE}text/thick.png` },
		{ name: "thick", type: "binary", src: `${BASE}text/thick.fnt` },
	]);

	// kept by the browser, from one visit to the next
	const saved = save.add({ solitaireBest: 0 });

	state.set(state.PLAY, new TableStage(scanlines, saved));
	state.change(state.PLAY);
};
