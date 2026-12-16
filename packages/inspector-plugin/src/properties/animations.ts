import type { Renderable } from "melonjs";
import { asNumber, asObject, asText, call, read } from "../util/read.ts";

/**
 * A sprite's animations, as the engine keeps them: read here so that the
 * preview draws frames without knowing how a sprite stores them.
 */

/** one frame of an animation: a region of a picture, and how long it shows */
export interface AnimationFrame {
	/** the picture the frame is a region of */
	image: CanvasImageSource;
	/** the region's corner in the picture */
	x: number;
	y: number;
	/** the frame's size, as it is drawn */
	width: number;
	height: number;
	/** the turn a packed frame was saved with, in radians: undone to draw */
	angle: number;
	/** how long the frame shows, in milliseconds; `Infinity` holds it */
	delay: number;
	/** the frame's name in its atlas, or its number in its sheet */
	name: string;
}

/** one animation of a sprite */
export interface SpriteAnimation {
	name: string;
	frames: AnimationFrame[];
}

/** what a sprite is playing */
export interface Playing {
	name: string;
	index: number;
}

function frameOf(sprite: Renderable, saved: object): AnimationFrame | null {
	// the picture of the frame's own atlas, else the sprite's
	const image =
		call(asObject(read(sprite, "source")), "getTexture", saved) ??
		read(sprite, "image");
	const offset = asObject(read(saved, "offset"));
	const width = asNumber(read(saved, "width"));
	const height = asNumber(read(saved, "height"));
	if (
		typeof image !== "object" ||
		image === null ||
		width === undefined ||
		height === undefined
	) {
		return null;
	}
	const delay = read(saved, "delay");
	const name: unknown = read(saved, "name");
	return {
		image: image as CanvasImageSource,
		x: asNumber(read(offset, "x")) ?? 0,
		y: asNumber(read(offset, "y")) ?? 0,
		width,
		height,
		angle: asNumber(read(saved, "angle")) ?? 0,
		delay: typeof delay === "number" ? delay : 100,
		name:
			typeof name === "string" || typeof name === "number" ? String(name) : "",
	};
}

/**
 * The animations of a sprite, in the order they were added.
 * @param target - a renderable, which may not be a sprite at all
 * @returns its animations, or an empty list for what has none to show: a
 * renderable that is no sprite, a video, a sprite of one single frame
 */
export function animationsOf(target: Renderable): SpriteAnimation[] {
	const saved = asObject(read(target, "anim"));
	if (saved === undefined || read(target, "isVideo") === true) {
		return [];
	}
	const animations: SpriteAnimation[] = [];
	let total = 0;
	for (const name of Object.keys(saved)) {
		const list = read(asObject(read(saved, name)), "frames");
		if (!Array.isArray(list)) {
			continue;
		}
		const frames: AnimationFrame[] = [];
		for (const entry of list) {
			const frame =
				typeof entry === "object" && entry !== null
					? frameOf(target, entry as object)
					: null;
			if (frame !== null) {
				frames.push(frame);
			}
		}
		if (frames.length > 0) {
			animations.push({ name, frames });
			total += frames.length;
		}
	}
	// one picture that never changes is no animation
	return total > 1 ? animations : [];
}

/**
 * @param target - a sprite
 * @returns the animation it plays and the frame it is on, or `null`
 */
export function playingOf(target: Renderable): Playing | null {
	const current = asObject(read(target, "current"));
	const name = asText(read(current, "name"));
	return name === undefined
		? null
		: { name, index: asNumber(read(current, "idx")) ?? 0 };
}

/**
 * What changes when a sprite's animations do: their names, how many frames
 * each has, and where each frame is in its picture. Cheap to work out, so
 * that the animations themselves are read again only when it differs.
 * @param target - a renderable, which may not be a sprite at all
 * @returns the stamp, an empty string for what has no animation
 */
export function animationStamp(target: Renderable): string {
	const saved = asObject(read(target, "anim"));
	if (saved === undefined) {
		return "";
	}
	const parts: string[] = [];
	for (const name of Object.keys(saved)) {
		const frames = read(asObject(read(saved, name)), "frames");
		if (!Array.isArray(frames)) {
			continue;
		}
		let places = "";
		for (const entry of frames) {
			const frame = asObject(entry);
			const offset = asObject(read(frame, "offset"));
			places += `${String(read(offset, "x"))},${String(read(offset, "y"))},${String(read(frame, "width"))},${String(read(frame, "height"))},${String(read(frame, "delay"))};`;
		}
		parts.push(`${name}:${places}`);
	}
	return parts.join("|");
}

/**
 * How many animations a sprite has, when it has more than one frame to
 * show: counted from the lists the sprite keeps, without reading a frame,
 * so that it can be asked of every row of a tree.
 * @param target - a renderable, which may not be a sprite at all
 * @returns the number of animations, 0 for what {@link animationsOf} would
 * list nothing for
 */
export function animationCount(target: Renderable): number {
	const saved = asObject(read(target, "anim"));
	if (saved === undefined || read(target, "isVideo") === true) {
		return 0;
	}
	let animations = 0;
	let frames = 0;
	for (const name in saved) {
		const list = read(asObject(read(saved, name)), "frames");
		if (Array.isArray(list) && list.length > 0) {
			animations++;
			frames += list.length;
		}
	}
	return frames > 1 ? animations : 0;
}
