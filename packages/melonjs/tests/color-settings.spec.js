import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	Camera3d,
	Color,
	Light3d,
	Mesh,
	video,
} from "../src/index.js";

let app;
beforeAll(async () => {
	boot();
	app = new Application(32, 32, { parent: "screen", renderer: video.CANVAS });
	await app.init();
});
afterAll(() => {
	app?.destroy();
});

/**
 * The colour settings that take a `Color`, a CSS colour or `[r, g, b]` in 0..1:
 * each one builds its owner from the setting, and says what colour it has.
 */
const mesh = (settings) => {
	const texture = document.createElement("canvas");
	texture.width = texture.height = 1;
	return new Mesh(0, 0, {
		vertices: new Float32Array(9),
		uvs: new Float32Array(6),
		indices: new Uint16Array([0, 1, 2]),
		texture,
		width: 1,
		height: 1,
		...settings,
	});
};
const BACKGROUND = new Color(1, 2, 3);
const OWNERS = [
	[
		"Mesh outlineColor",
		(color) => {
			return mesh({ outlineColor: color }).outlineColor;
		},
		[0, 0, 0],
	],
	[
		"Mesh rimColor",
		(color) => {
			return mesh({ rimColor: color }).rimColor;
		},
		[255, 255, 255],
	],
	[
		"Light3d color",
		(color) => {
			return new Light3d({ color }).color;
		},
		[255, 255, 255],
	],
];

const rgba = (color) => {
	return [color.r, color.g, color.b, color.alpha];
};

/** the color a camera's fog is drawn with, 0..1 */
const fogOf = (color) => {
	const camera = new Camera3d(0, 0, 100, 100);
	camera.setFog({ color });
	return camera;
};
const drawnFog = (camera) => {
	const state = camera._fog3dState({ backgroundColor: BACKGROUND });
	return Array.from(state.color, (c) => {
		return Math.round(c * 255);
	}).slice(0, 3);
};

describe.each(OWNERS)("%s", (_name, colorOf, byDefault) => {
	it("takes a CSS color, by name or by value", () => {
		expect(rgba(colorOf("red"))).toEqual([255, 0, 0, 1]);
		expect(rgba(colorOf("#336699"))).toEqual([51, 102, 153, 1]);
		expect(rgba(colorOf("rgba(10, 20, 30, 0.5)"))).toEqual([10, 20, 30, 0.5]);
	});

	it("takes [r, g, b] from 0 to 1, as glTF gives it", () => {
		expect(rgba(colorOf([1, 0.2, 0]))).toEqual([255, 51, 0, 1]);
	});

	it("keeps the Color it is given: changing that one changes it", () => {
		const color = new Color(10, 20, 30);
		expect(colorOf(color)).toBe(color);
	});

	it("has its default without one, and one of its own", () => {
		for (const none of [undefined, null]) {
			expect(rgba(colorOf(none))).toEqual([...byDefault, 1]);
		}
		expect(colorOf(undefined)).not.toBe(colorOf(undefined));
	});

	it("has its default for what is not a color", () => {
		for (const junk of [0xff0000, {}, true]) {
			expect(rgba(colorOf(junk))).toEqual([...byDefault, 1]);
		}
	});
});

describe("Camera3d#setFog color", () => {
	it("takes a CSS color, or [r, g, b] from 0 to 1", () => {
		expect(drawnFog(fogOf("#336699"))).toEqual([51, 102, 153]);
		expect(drawnFog(fogOf([1, 0.2, 0]))).toEqual([255, 51, 0]);
	});

	it("follows the Color it is given", () => {
		const color = new Color(10, 20, 30);
		const camera = fogOf(color);
		expect(drawnFog(camera)).toEqual([10, 20, 30]);
		color.setColor(40, 50, 60);
		expect(drawnFog(camera)).toEqual([40, 50, 60]);
	});

	it("is the background's without one", () => {
		expect(drawnFog(fogOf(undefined))).toEqual([1, 2, 3]);
	});

	it("keeps none of an earlier color", () => {
		const camera = fogOf("#336699");
		camera.setFog({});
		expect(drawnFog(camera)).toEqual([1, 2, 3]);
	});
});
