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
 * `onended` is the callback a sprite or a model calls when its video or its
 * animation reaches the end: a game sets it by assignment.
 *
 * This is a `.ts` file on purpose: the type check reads it, so the property
 * has to be declared on `Sprite` and `GLTFModel` as it is on `Sprite3d`.
 */

const sheet = () => {
	const canvas = document.createElement("canvas");
	canvas.width = 64;
	canvas.height = 32;
	return canvas;
};

// `update()` is the engine's to call: the tests step a sprite by hand
const step = (sprite: Sprite | Sprite3d, dt: number) => {
	(sprite as unknown as { update(dt: number): boolean }).update(dt);
};

// what a game writes for a model: the type check is the test
const onModelEnd = (model: GLTFModel, done: () => void) => {
	model.onended = done;
	return model.onended;
};

describe("onended is assignable, and typed", () => {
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

	it("a Sprite calls the function assigned to it", () => {
		const sprite = new Sprite(0, 0, {
			image: sheet(),
			framewidth: 32,
			frameheight: 32,
		});
		let ended = 0;
		sprite.onended = () => {
			ended++;
		};
		sprite.addAnimation("once", [1], 80);
		sprite.setCurrentAnimation("once", { loop: false });
		step(sprite, 1000);
		expect(ended).toBe(1);
		// and it can be taken away again
		sprite.onended = undefined;
		expect(sprite.onended).toBeUndefined();
	});

	it("a Sprite3d calls the function assigned to it", () => {
		const sprite = new Sprite3d(0, 0, {
			image: sheet(),
			framewidth: 32,
			frameheight: 32,
			width: 32,
			height: 32,
		});
		let ended = 0;
		sprite.onended = () => {
			ended++;
		};
		sprite.addAnimation("once", [1], 80);
		sprite.setCurrentAnimation("once", { loop: false });
		step(sprite, 1000);
		expect(ended).toBe(1);
		sprite.onended = undefined;
		expect(sprite.onended).toBeUndefined();
	});

	it("a GLTFModel takes one the same way", () => {
		const done = () => {};
		expect(onModelEnd({} as GLTFModel, done)).toBe(done);
	});
});
