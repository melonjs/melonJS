/**
 * melonJS — Aseprite animation playback example.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	Container,
	Renderable,
	type Renderer,
	type Sprite,
	type TextureAtlas,
} from "melonjs";
import type { Tag } from "./atlas";
import { DIRECTIONS } from "./directions";

/**
 * A paladin: one sprite holding every animation of its Aseprite atlas.
 */
export function createPaladin(atlas: TextureAtlas, x: number, y: number) {
	// with no list of names: every frame of the atlas, and an animation for
	// each tag set in Aseprite
	const paladin = atlas.createAnimationFromName();
	paladin.pos.set(x, y);
	paladin.scale(3);
	return paladin;
}

/** The frame a sprite shows: its number in the file, and its duration. */
export function getShownFrame(sprite: Sprite) {
	const animations = sprite.anim as Record<
		string,
		{ frames: { name: number; delay: number }[] }
	>;
	const { name } = sprite.current as { name: string };
	return animations[name].frames[sprite.getCurrentAnimationFrame()];
}

const CELL_HEIGHT = 64;
const MARKER_HEIGHT = 6;
const MARKER_GAP = 4;
/** the width a frame is drawn at, at its own size: most of it is empty */
const FRAME_WIDTH = 56;

/** Under the frames, a mark for each paladin at the one it shows. */
class Markers extends Renderable {
	first = 0;
	count = 0;
	cellWidth = 0;

	constructor(
		width: number,
		private readonly paladins: Sprite[],
	) {
		super(0, 0, width, CELL_HEIGHT * 2);
		this.anchorPoint.set(0, 0);
	}

	override draw(renderer: Renderer) {
		this.paladins.forEach((paladin, row) => {
			const y = CELL_HEIGHT + row * (MARKER_HEIGHT + MARKER_GAP);
			renderer.setColor("#353141");
			renderer.fillRect(0, y, this.count * this.cellWidth, MARKER_HEIGHT);

			const frame = getShownFrame(paladin).name - this.first;
			renderer.setColor(DIRECTIONS[row].color);
			renderer.fillRect(
				frame * this.cellWidth,
				y,
				this.cellWidth,
				MARKER_HEIGHT,
			);
		});
	}
}

/**
 * The frames of an animation side by side, as on the timeline of Aseprite.
 */
export class Timeline extends Container {
	private readonly frames: Container;
	private readonly markers: Markers;

	constructor(
		x: number,
		y: number,
		width: number,
		private readonly atlas: TextureAtlas,
		paladins: Sprite[],
	) {
		super(x, y, width, CELL_HEIGHT * 2);
		this.frames = new Container(0, 0, width, CELL_HEIGHT);
		this.markers = new Markers(width, paladins);
		this.addChild(this.frames, 0);
		this.addChild(this.markers, 1);
	}

	/** Lay out the frames of a tag. */
	show({ from, to }: Tag) {
		const count = to - from + 1;
		const cellWidth = Math.min(FRAME_WIDTH, this.width / count);
		this.markers.first = from;
		this.markers.count = count;
		this.markers.cellWidth = cellWidth;

		this.frames.reset();
		for (let i = 0; i < count; i++) {
			const frame = this.atlas.createSpriteFromName(`${from + i}`);
			frame.pos.set((i + 0.5) * cellWidth, CELL_HEIGHT / 2);
			frame.scale(cellWidth / FRAME_WIDTH);
			this.frames.addChild(frame);
		}
	}
}
