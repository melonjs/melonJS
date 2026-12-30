/**
 * Gradients: a day over a lake, made of gradients only. Drag the sky to change
 * the time. `layer.ts` is what each part is made from, `sky.ts` and `land.ts`
 * are the landscape, and `title.ts` the letters.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { Application, loader, Stage, state, video } from "melonjs";
import { createExampleComponent } from "../utils";
import { Day } from "./day";
import { Fireflies } from "./fireflies";
import { Lake, Mountains, Shore } from "./land";
import { HEIGHT } from "./layer";
import { Aurora, Clouds, Sky, Stars, SunAndMoon } from "./sky";
import { Clock, Title } from "./title";

const FONTS = ["fredoka-title", "fredoka-small"];
const BASE = `${import.meta.env.BASE_URL}assets/gradients/font/`;

class LakeStage extends Stage {
	private day?: Day;

	override onResetEvent(app: Application) {
		// shortly after sunrise
		const day = new Day(app, 0.27);
		const mountains = new Mountains(day);
		[
			new Sky(day),
			new Stars(day),
			new Aurora(day),
			new SunAndMoon(day),
			new Clouds(day),
			mountains,
			new Lake(day, mountains),
			new Shore(day),
			new Fireflies(app.renderer, day),
			new Title(day),
			new Clock(day),
		].forEach((part, depth) => {
			app.world.addChild(part, depth);
		});
		this.day = day;
	}

	override onDestroyEvent() {
		this.day?.destroy();
	}
}

const createGame = async () => {
	const app = new Application(1280, HEIGHT, {
		parent: "screen",
		renderer: video.AUTO,
		// as wide as the window
		scale: "auto",
		scaleMethod: "flex-width",
		antiAlias: true,
	});
	await app.init();

	await loader.preload(
		FONTS.flatMap((name) => [
			{ name, type: "image", src: `${BASE}${name}.webp` },
			{ name, type: "binary", src: `${BASE}${name}.fnt` },
		]),
	);

	state.set(state.PLAY, new LakeStage());
	state.change(state.PLAY);
};

export const ExampleGradients = createExampleComponent(createGame);
