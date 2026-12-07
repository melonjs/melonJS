import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	type GLTFModel,
	Sprite,
	Sprite3d,
	video,
} from "../src/index.js";

/**
 * `onended` is the callback of a video: a `Sprite` calls it when the video it
 * plays reaches its end, and a game sets it by assignment. A `Sprite3d` and a
 * `GLTFModel` play no video and have no `onended`.
 *
 * This is a `.ts` file on purpose: the type check reads it, so the property
 * has to be declared on `Sprite`, and on `Sprite` alone.
 */

const sheet = () => {
	const canvas = document.createElement("canvas");
	canvas.width = 64;
	canvas.height = 32;
	return canvas;
};

// what a game might still write for a model: the type check says it is not there
const onModelEnd = (model: GLTFModel, done: () => void) => {
	// @ts-expect-error -- a model has no `onended`
	model.onended = done;
};

describe("onended is a Sprite's, and typed", () => {
	let app: Application;

	beforeAll(async () => {
		boot();
		app = new Application(64, 64, {
			parent: "screen",
			renderer: video.CANVAS,
		});
		await app.init();
	});

	afterAll(() => {
		app.destroy();
	});

	it("a Sprite takes a function, and gives it up again", () => {
		const sprite = new Sprite(0, 0, {
			image: sheet(),
			framewidth: 32,
			frameheight: 32,
		});
		expect(sprite.onended).toBeUndefined();
		const done = () => {};
		sprite.onended = done;
		expect(sprite.onended).toBe(done);
		sprite.onended = undefined;
		expect(sprite.onended).toBeUndefined();
	});

	it("a Sprite3d has none", () => {
		const sprite = new Sprite3d(0, 0, {
			image: sheet(),
			framewidth: 32,
			frameheight: 32,
			width: 32,
			height: 32,
		});
		expect("onended" in sprite).toBe(false);
		// @ts-expect-error -- a Sprite3d has no `onended`
		sprite.onended = () => {};
	});

	it("nor has a GLTFModel", () => {
		expect(typeof onModelEnd).toBe("function");
	});
});
