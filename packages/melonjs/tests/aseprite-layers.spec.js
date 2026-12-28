import { describe, expect, it } from "vitest";
import { parseAseprite } from "../src/loader/parsers/aseprite.js";
import {
	patchU32,
	Writer,
	writeFrame,
	writeHeader,
} from "./helpers/aseprite-file.js";

// How the layers of an .aseprite file are drawn together. The colors expected
// are the ones Aseprite's own blend functions give.

const GROUP = 1;
const VISIBLE = 1;
const BACKGROUND = 8;
const REFERENCE = 64;

const RED = [255, 0, 0, 255];
const GREEN = [0, 255, 0, 255];
const BLUE = [0, 0, 255, 255];
const NOTHING = [0, 0, 0, 0];

/**
 * a file, and the color of each pixel of its first row, frame after frame
 * @param header - what differs from a 1 x 1 sprite in full colors, whose
 * layers and groups have an opacity and a blend mode
 * @param frames - what writes each frame
 */
async function draw(header, ...frames) {
	const w = new Writer();
	const size = { width: 1, height: 1, ...header };
	writeHeader(w, { flags: 3, ...size, frames: frames.length });
	for (const frame of frames) {
		await writeFrame(w, { duration: 100 }, frame);
	}
	const buffer = w.toBuffer();
	patchU32(buffer, 0, buffer.byteLength);
	const { bitmap } = await parseAseprite(buffer, "layers");
	const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
	const ctx = canvas.getContext("2d");
	ctx.drawImage(bitmap, 0, 0);
	return Array.from({ length: bitmap.width }, (_, x) => {
		return [...ctx.getImageData(x, 0, 1, 1).data];
	});
}

/** one pixel of a layer */
const dot = (layer, color, settings) => {
	return {
		layer,
		x: 0,
		y: 0,
		width: 1,
		height: 1,
		rgbaPixels: color,
		...settings,
	};
};

/** the same color, give or take the rounding of a canvas */
const expectColor = (color, expected) => {
	const off = color.map((value, i) => {
		return Math.abs(value - expected[i]);
	});
	expect(
		Math.max(...off),
		`${String(color)} for ${String(expected)}`,
	).toBeLessThanOrEqual(2);
};

describe("layers of an .aseprite file", () => {
	it.each([
		["normal", 0, [100, 180, 60]],
		["multiply", 1, [78, 71, 9]],
		["screen", 2, [222, 209, 91]],
		["overlay", 3, [188, 141, 19]],
		["darken", 4, [100, 100, 40]],
		["lighten", 5, [200, 180, 60]],
		["color dodge", 6, [255, 255, 52]],
		["color burn", 7, [115, 35, 0]],
		["hard light", 8, [157, 164, 19]],
		["soft light", 9, [191, 125, 22]],
		["difference", 10, [100, 80, 20]],
		["exclusion", 11, [144, 138, 82]],
		["hue", 12, [66, 173, 12]],
		["saturation", 13, [180, 105, 60]],
		["color", 14, [80, 160, 40]],
		["luminosity", 15, [219, 119, 59]],
		["addition", 16, [255, 255, 100]],
		["subtract", 17, [100, 0, 0]],
		["divide", 18, [255, 142, 170]],
	])("blends a layer in %s mode", async (_name, blendMode, expected) => {
		const [color] = await draw({}, ({ layer, rawCel }) => {
			layer("below");
			layer("above", 255, { blendMode });
			rawCel(dot(0, [200, 100, 40, 255]));
			rawCel(dot(1, [100, 180, 60, 255]));
		});
		expectColor(color, [...expected, 255]);
	});

	it("blends by as much as the layer is opaque, and not with what is empty", async () => {
		// addition, which a canvas does not have
		const [half, alone] = await draw(
			{},
			({ layer, rawCel }) => {
				layer("below");
				layer("above", 128, { blendMode: 16 });
				rawCel(dot(0, [100, 0, 0, 255]));
				rawCel(dot(1, [100, 200, 0, 255]));
			},
			({ rawCel }) => {
				rawCel(dot(1, [100, 200, 0, 255]));
			},
		);
		expectColor(half, [150, 100, 0, 255]);
		expectColor(alone, [100, 200, 0, 128]);
	});

	it("blends a cel where it is, with a backdrop that is not opaque", async () => {
		// a 2 x 2 cel in Addition, half out of a 3 x 1 sprite
		const colors = await draw({ width: 3 }, ({ layer, rawCel }) => {
			layer("below");
			layer("above", 255, { blendMode: 16 });
			rawCel({
				...dot(0, Array(3).fill([100, 0, 0, 128]).flat()),
				width: 3,
			});
			rawCel({
				...dot(1, [NOTHING, NOTHING, GREEN, [0, 0, 200, 128]].flat(), {
					x: 1,
					y: -1,
				}),
				width: 2,
				height: 2,
			});
		});
		expectColor(colors[0], [100, 0, 0, 128]);
		// a half of the sum of both, and a half of the green alone
		expectColor(colors[1], [50, 255, 0, 255]);
		expectColor(colors[2], [67, 0, 133, 192]);
	});

	it("blends what is left of a cel cut by the left side", async () => {
		const [color] = await draw({}, ({ layer, rawCel }) => {
			layer("below");
			layer("above", 255, { blendMode: 16 });
			rawCel(dot(0, RED));
			rawCel({ ...dot(1, [...GREEN, ...BLUE], { x: -1 }), width: 2 });
		});
		expect(color).toEqual([255, 0, 255, 255]);
	});

	it("draws nothing of a blended cel that is out of the sprite", async () => {
		const [color] = await draw({}, ({ layer, rawCel }) => {
			layer("below");
			layer("above", 255, { blendMode: 16 });
			rawCel(dot(0, RED));
			// right beside it
			rawCel(dot(1, GREEN, { x: 1 }));
		});
		expect(color).toEqual(RED);
	});

	it("draws a mode it does not know as a normal one", async () => {
		const [color] = await draw({}, ({ layer, rawCel }) => {
			layer("below");
			layer("above", 255, { blendMode: 99 });
			rawCel(dot(0, RED));
			rawCel(dot(1, BLUE));
		});
		expect(color).toEqual(BLUE);
	});

	const group = (settings, opacity) => {
		return ({ layer, rawCel }) => {
			layer("below");
			layer("group", opacity, { type: GROUP, ...settings });
			layer("first", 255, { level: 1 });
			layer("second", 255, { level: 1 });
			rawCel(dot(0, RED));
			rawCel(dot(2, GREEN));
			rawCel(dot(3, BLUE));
		};
	};

	it("draws a group as one image, with its opacity", async () => {
		// no green: the layers of the group do not show through each other
		const [color] = await draw({}, group({}, 128));
		expectColor(color, [127, 0, 128, 255]);
	});

	it("blends a group in its mode", async () => {
		const [color] = await draw({}, group({ blendMode: 16 }, 255));
		expect(color).toEqual([255, 0, 255, 255]);
	});

	it("ignores the opacity and mode of a group when the header says they are not valid", async () => {
		const [color] = await draw({ flags: 1 }, group({ blendMode: 16 }, 0));
		expect(color).toEqual(BLUE);
	});

	it("draws groups in groups, and nothing of a hidden one", async () => {
		const nested = (flags) => {
			return ({ layer, rawCel }) => {
				layer("outer", 128, { type: GROUP, flags });
				layer("inner", 128, { type: GROUP, level: 1 });
				layer("inside", 255, { level: 2 });
				layer("after");
				rawCel(dot(2, RED));
			};
		};
		const [shown] = await draw({}, nested(VISIBLE));
		expectColor(shown, [255, 0, 0, 64]);
		const [hidden] = await draw({}, nested(0));
		expect(hidden).toEqual(NOTHING);
	});

	it("moves a cel forward or back in its frame with its z-index", async () => {
		const layers = ({ layer }) => {
			layer("a");
			layer("b");
			layer("c");
		};
		const cels = (a, b, c) => {
			return ({ rawCel }) => {
				rawCel(dot(0, RED, { zIndex: a }));
				rawCel(dot(1, GREEN, { zIndex: b }));
				rawCel(dot(2, BLUE, { zIndex: c }));
			};
		};
		const colors = await draw(
			{},
			(chunks) => {
				layers(chunks);
				cels(0, 0, 0)(chunks);
			},
			cels(2, 0, 0), // in the place of "c": the higher z-index is over
			cels(0, 0, -1), // in the place of "b": the lower one is under
		);
		expect(colors).toEqual([BLUE, RED, GREEN]);
	});

	it("counts hidden layers, and groups that are not blended, in the order", async () => {
		const file = (between) => {
			return ({ layer, rawCel }) => {
				layer("back");
				layer("between", 255, between);
				layer("front", 255, { level: between.type === GROUP ? 1 : 0 });
				rawCel(dot(0, RED, { zIndex: 1 }));
				rawCel(dot(2, GREEN));
			};
		};
		// one layer forward is not over "front", which is two layers away
		const [hidden] = await draw({}, file({ flags: 0 }));
		expect(hidden).toEqual(GREEN);
		const [grouped] = await draw({ flags: 1 }, file({ type: GROUP }));
		expect(grouped).toEqual(GREEN);
	});

	it("orders the cels of a group among themselves", async () => {
		const [color] = await draw({}, ({ layer, rawCel }) => {
			layer("below");
			layer("group", 255, { type: GROUP });
			layer("first", 255, { level: 1 });
			// a group counts as one, whatever it holds
			layer("nested", 255, { type: GROUP, level: 1 });
			layer("inside", 255, { level: 2 });
			layer("last", 255, { level: 1 });
			layer("over", 128);
			rawCel(dot(2, RED, { zIndex: 2 }));
			rawCel(dot(5, GREEN));
			rawCel(dot(6, BLUE));
		});
		// over "last", and still in the group: under "over"
		expectColor(color, [127, 0, 128, 255]);
	});

	it("does not draw what is in a hidden group when groups are not blended", async () => {
		const [color] = await draw({ flags: 1 }, ({ layer, rawCel }) => {
			layer("group", 255, { type: GROUP, flags: 0 });
			layer("inside", 255, { level: 1 });
			rawCel(dot(1, RED));
		});
		expect(color).toEqual(NOTHING);
	});

	it("draws a linked cel with its own place, opacity and palette", async () => {
		const colors = await draw(
			{ width: 2, depth: 8 },
			({ layer, palette, rawCel }) => {
				palette(0, [NOTHING, RED]);
				layer("art");
				rawCel(dot(0, [1]));
			},
			({ palette, linkedCel }) => {
				palette(1, [BLUE]);
				linkedCel({ layer: 0, x: 1, y: 0, opacity: 128, linkFrame: 0 });
			},
		);
		expect(colors.slice(0, 3)).toEqual([RED, NOTHING, NOTHING]);
		expectColor(colors[3], [0, 0, 255, 128]);
	});

	it("leaves reference layers out", async () => {
		const [color] = await draw({}, ({ layer, rawCel }) => {
			layer("art");
			layer("photo", 255, { flags: VISIBLE | REFERENCE });
			rawCel(dot(0, RED));
			rawCel(dot(1, BLUE));
		});
		expect(color).toEqual(RED);
	});

	it("does not draw what is out of the sprite on the frames beside", async () => {
		const colors = await draw(
			{},
			({ layer }) => {
				layer("wide");
			},
			({ rawCel }) => {
				rawCel({
					...dot(0, [...RED, ...GREEN, ...BLUE], { x: -1 }),
					width: 3,
				});
			},
			() => {},
		);
		expect(colors).toEqual([NOTHING, GREEN, NOTHING]);
	});

	it("gives each frame the palette it changes to", async () => {
		const colors = await draw(
			{ depth: 8 },
			({ layer, palette, rawCel }) => {
				palette(0, [NOTHING, RED]);
				layer("art");
				rawCel(dot(0, [1]));
			},
			({ rawCel }) => {
				rawCel(dot(0, [1]));
			},
			({ palette, rawCel }) => {
				palette(1, [BLUE]);
				rawCel(dot(0, [1]));
			},
		);
		expect(colors).toEqual([RED, RED, BLUE]);
	});

	it("reads the palette changes of the old palette chunks, unless there are new ones", async () => {
		const file = (first) => {
			return [
				(chunks) => {
					chunks[first](0, [NOTHING, RED]);
					chunks.layer("art");
					chunks.rawCel(dot(0, [1]));
				},
				({ oldPalette, rawCel }) => {
					oldPalette(1, [BLUE]);
					rawCel(dot(0, [1]));
				},
			];
		};
		expect(await draw({ depth: 8 }, ...file("oldPalette"))).toEqual([
			RED,
			BLUE,
		]);
		expect(await draw({ depth: 8 }, ...file("palette"))).toEqual([RED, RED]);
	});

	it("has no transparent color in a background layer", async () => {
		const indexed = (flags) => {
			return ({ layer, palette, rawCel }) => {
				palette(0, [GREEN, RED]);
				layer("art", 255, { flags });
				rawCel(dot(0, [0]));
			};
		};
		const [layer] = await draw({ depth: 8 }, indexed(VISIBLE));
		expect(layer).toEqual(NOTHING);
		const [background] = await draw(
			{ depth: 8 },
			indexed(VISIBLE | BACKGROUND),
		);
		expect(background).toEqual(GREEN);
	});
});
