import { Renderable } from "melonjs";
import { describe, expect, it } from "vitest";
import {
	animationStamp,
	animationsOf,
	playingOf,
} from "../../src/properties/animations.ts";

// a renderable with what a sprite keeps of its animations
function spriteLike(fields: Record<string, unknown>): Renderable {
	return Object.assign(new Renderable(0, 0, 16, 16), fields);
}

// a frame as a sprite keeps one
const frame = (x: number, more: Record<string, unknown> = {}) => ({
	name: `f${String(x)}`,
	offset: { x, y: 0 },
	width: 16,
	height: 8,
	angle: 0,
	delay: 100,
	...more,
});

describe("reading a sprite's animations", () => {
	const picture = document.createElement("canvas");

	it("has none for what is no sprite, a video, or one single picture", () => {
		expect(animationsOf(new Renderable(0, 0, 1, 1))).toEqual([]);
		expect(
			animationsOf(
				spriteLike({
					image: picture,
					isVideo: true,
					anim: { default: { frames: [frame(0), frame(16)] } },
				}),
			),
		).toEqual([]);
		// one frame in all is a picture, not an animation
		expect(
			animationsOf(
				spriteLike({
					image: picture,
					anim: { default: { frames: [frame(0)] } },
				}),
			),
		).toEqual([]);
	});

	it("reads each animation with its frames, in the order they were added", () => {
		const animations = animationsOf(
			spriteLike({
				image: picture,
				anim: {
					walk: { frames: [frame(0), frame(16, { delay: 40 })] },
					idle: { frames: [frame(32, { name: 7, angle: -Math.PI / 2 })] },
					broken: { frames: "none" },
					empty: { frames: [] },
				},
			}),
		);
		expect(animations.map((animation) => animation.name)).toEqual([
			"walk",
			"idle",
		]);
		expect(animations[0].frames).toEqual([
			{
				image: picture,
				x: 0,
				y: 0,
				width: 16,
				height: 8,
				angle: 0,
				delay: 100,
				name: "f0",
			},
			{
				image: picture,
				x: 16,
				y: 0,
				width: 16,
				height: 8,
				angle: 0,
				delay: 40,
				name: "f16",
			},
		]);
		// a frame's number in its sheet is its name, a turn is kept to be undone
		expect(animations[1].frames[0].name).toBe("7");
		expect(animations[1].frames[0].angle).toBe(-Math.PI / 2);
	});

	it("takes a frame's picture from its atlas, else from the sprite", () => {
		const page = document.createElement("canvas");
		const asked: unknown[] = [];
		const first = frame(0);
		const animations = animationsOf(
			spriteLike({
				image: picture,
				source: {
					getTexture(region: unknown) {
						asked.push(region);
						return page;
					},
				},
				anim: { walk: { frames: [first, frame(16)] } },
			}),
		);
		expect(animations[0].frames[0].image).toBe(page);
		expect(asked[0]).toBe(first);
		// an atlas that cannot say: the sprite's own picture
		const fallback = animationsOf(
			spriteLike({
				image: picture,
				source: {
					getTexture() {
						throw new Error("no such region");
					},
				},
				anim: { walk: { frames: [frame(0), frame(16)] } },
			}),
		);
		expect(fallback[0].frames[0].image).toBe(picture);
	});

	it("leaves out a frame that cannot be drawn, and fills what one lacks", () => {
		const animations = animationsOf(
			spriteLike({
				image: picture,
				anim: {
					walk: {
						frames: [
							{ offset: { x: 0, y: 0 }, width: 16 },
							null,
							{ width: 16, height: 16, delay: Number.POSITIVE_INFINITY },
							{ width: 8, height: 8 },
						],
					},
				},
			}),
		);
		expect(animations[0].frames).toHaveLength(2);
		expect(animations[0].frames[0]).toMatchObject({
			x: 0,
			y: 0,
			angle: 0,
			name: "",
			// held for ever
			delay: Number.POSITIVE_INFINITY,
		});
		expect(animations[0].frames[1].delay).toBe(100);
		// without a picture there is nothing to draw at all
		expect(
			animationsOf(
				spriteLike({ anim: { a: { frames: [frame(0), frame(8)] } } }),
			),
		).toEqual([]);
	});

	it("says what a sprite is playing", () => {
		expect(playingOf(new Renderable(0, 0, 1, 1))).toBeNull();
		expect(
			playingOf(spriteLike({ current: { name: "walk", idx: 2 } })),
		).toEqual({ name: "walk", index: 2 });
		expect(playingOf(spriteLike({ current: { name: "walk" } }))).toEqual({
			name: "walk",
			index: 0,
		});
		expect(playingOf(spriteLike({ current: { idx: 1 } }))).toBeNull();
	});

	it("stamps the animations, so that a change of them shows", () => {
		const anim = {
			walk: { frames: [frame(0), frame(16)] },
		} as Record<string, { frames: unknown[] }>;
		const sprite = spriteLike({ image: picture, anim });
		const before = animationStamp(sprite);
		expect(animationStamp(sprite)).toBe(before);
		expect(animationStamp(new Renderable(0, 0, 1, 1))).toBe("");
		// the same name and as many frames, which are other frames
		anim.walk = { frames: [frame(32), frame(48)] };
		const replaced = animationStamp(sprite);
		expect(replaced).not.toBe(before);
		anim.walk.frames.push(frame(64));
		expect(animationStamp(sprite)).not.toBe(replaced);
		anim.idle = { frames: [frame(0)] };
		expect(animationStamp(sprite)).toContain("idle:");
	});
});
