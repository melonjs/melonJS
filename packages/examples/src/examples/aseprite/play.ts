/**
 * melonJS — Aseprite animation playback example.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	type Application,
	BitmapText,
	ColorLayer,
	type Sprite,
	Stage,
} from "melonjs";
import { animationName, createAtlas, getTags } from "./atlas";
import { DIRECTIONS } from "./directions";
import { createPaladin, getShownFrame, Timeline } from "./entities";

/** the animation played first */
export const FIRST_ANIMATION = "run front";

const MARGIN = 40;

/** One animation of the file, played by a paladin in each direction. */
class PlayScreen extends Stage {
	private paladins: Sprite[] = [];
	private timeline?: Timeline;
	private caption?: BitmapText;

	override onResetEvent(app: Application) {
		const { world, viewport } = app;
		const atlas = createAtlas();
		const column = viewport.width / DIRECTIONS.length;

		world.addChild(new ColorLayer("background", "#22202e"), 0);
		this.paladins = DIRECTIONS.map(({ label, color }, i) => {
			const x = (i + 0.5) * column;
			world.addChild(
				new BitmapText(x, 330, {
					font: "minogram",
					size: 2,
					textAlign: "center",
					fillStyle: color,
					text: label,
				}),
				2,
			);
			const paladin = createPaladin(atlas, x, 200);
			world.addChild(paladin, 2);
			return paladin;
		});

		this.timeline = new Timeline(
			MARGIN,
			380,
			viewport.width - MARGIN * 2,
			atlas,
			this.paladins,
		);
		world.addChild(this.timeline, 1);
		this.caption = new BitmapText(MARGIN, 500, {
			font: "minogram",
			size: 2,
			text: "",
		});
		world.addChild(this.caption, 2);
		this.play(FIRST_ANIMATION);
	}

	/** Play an animation of the file, in the four directions. */
	play(name: string) {
		const tag = getTags().find((candidate) => {
			return candidate.name === name;
		});
		if (tag === undefined) {
			return;
		}
		this.paladins.forEach((paladin, i) => {
			paladin.setCurrentAnimation(animationName(name, DIRECTIONS[i].direction));
		});
		// each frame has its own duration in the file
		const { delay } = getShownFrame(this.paladins[0]);
		this.timeline?.show(tag);
		this.caption?.setText(`Frames ${tag.from} to ${tag.to}, ${delay} ms each`);
	}

	/** Hold the frames shown, or go on from them. */
	setPaused(paused: boolean) {
		for (const paladin of this.paladins) {
			if (paused) {
				paladin.pause();
			} else {
				paladin.play();
			}
		}
	}

	/** Show the next frame of each. */
	step() {
		for (const paladin of this.paladins) {
			paladin.setAnimationFrame(paladin.getCurrentAnimationFrame() + 1);
		}
	}
}

export const playScreen = new PlayScreen();
