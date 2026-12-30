/**
 * melonJS — Aseprite animation playback example.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { loader, TextureAtlas } from "melonjs";
import { DIRECTIONS, type Direction } from "./directions";

/** an animation, as Aseprite exports it: a range of frames with a name */
export interface Tag {
	name: string;
	from: number;
	to: number;
	direction: string;
}

/** the part of the exported file that is read here */
interface AsepriteFile extends JSON {
	meta: { frameTags: Tag[] };
}

const getFile = () => {
	return loader.getJSON("paladin") as AsepriteFile | null;
};

/** The animations of the paladin's file: none until it is loaded. */
export function getTags() {
	return getFile()?.meta.frameTags ?? [];
}

/** What the animation of a tag is called, in one of the directions. */
export function animationName(tag: string, direction: Direction) {
	return `${tag} (${direction})`;
}

/**
 * The paladin's atlas. The direction of an animation is a property of its tag,
 * set in Aseprite, and this file's all play forward: each is given again here
 * with the other three, to compare them.
 */
export function createAtlas() {
	const file = getFile();
	const frameTags = getTags().flatMap((tag) => {
		return DIRECTIONS.map(({ direction }) => {
			return { ...tag, name: animationName(tag.name, direction), direction };
		});
	});
	return new TextureAtlas(
		{ ...file, meta: { ...file?.meta, frameTags } },
		// (the image by the name it was loaded under)
		"paladin",
	);
}
