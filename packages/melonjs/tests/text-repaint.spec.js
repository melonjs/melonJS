import { afterEach, describe, expect, it, vi } from "vitest";
import { Color, Gradient, Text, video } from "../src/index.js";
import { TextSnapshot } from "../src/renderable/text/textsnapshot.ts";
import { GPU_BACKENDS, useGPUApp } from "./helpers/backends.js";

/**
 * A label is painted on a canvas, that is uploaded to the GPU each time it is
 * painted. It is painted again when its picture changes, and only then: not
 * when it is given the same words, moves, turns or fades.
 */

const settings = {
	font: "sans-serif",
	size: 20,
	fillStyle: "#ff0000",
	strokeStyle: "#0000ff",
	lineWidth: 2,
	text: "Hello world\nagain",
};

/** what a label's canvas shows */
const pixels = (label) => {
	const { width, height } = label.canvasTexture;
	return label.canvasTexture.context.getImageData(0, 0, width, height).data;
};

for (const [name, backend] of [["Canvas", video.CANVAS], ...GPU_BACKENDS]) {
	describe(`painting a Text on ${name}`, () => {
		const getApp = useGPUApp(backend, 128);

		/** a label in the world, drawn once, and how many times it is painted after */
		const drawn = (ctx, more = {}) => {
			const app = getApp(ctx);
			const label = new Text(10, 10, { ...settings, ...more });
			app.world.addChild(label);
			label.draw(app.renderer);
			label.isDirty = false;
			const paint = vi.spyOn(label, "_drawFont");
			const version = label.canvasTexture.canvas.version;
			return {
				app,
				label,
				draw: () => {
					label.draw(app.renderer);
					label.isDirty = false;
				},
				paints: () => {
					// each paint is uploaded, and nothing else is
					expect(label.canvasTexture.canvas.version - version).toBe(
						paint.mock.calls.length,
					);
					return paint.mock.calls.length;
				},
				done: () => {
					app.world.removeChildNow(label);
				},
			};
		};

		it("not for the same words, a move, a turn, a scale, a fade or a resize", (ctx) => {
			const { app, label, draw, paints, done } = drawn(ctx);
			for (const change of [
				() => {
					return label.setText(settings.text);
				},
				() => {
					return label.setText(settings.text.split("\n"));
				},
				() => {
					return (label.pos.x += 7);
				},
				() => {
					return (label.pos.y -= 3);
				},
				() => {
					return label.rotate(0.3);
				},
				() => {
					return label.scale(2);
				},
				() => {
					return label.setOpacity(0.5);
				},
				() => {
					return label.tint.setColor(0, 255, 0);
				},
				() => {
					return app.renderer.resize(100, 100);
				},
				() => {
					return app.renderer.resize(128, 128);
				},
			]) {
				change();
				label.isDirty = true;
				draw();
			}
			expect(paints()).toBe(0);
			done();
		});

		it("once for new words", (ctx) => {
			const { label, draw, paints, done } = drawn(ctx);
			label.setText("Other words");
			draw();
			draw();
			expect(paints()).toBe(1);
			done();
		});

		it("for a part of a pixel, that the letters are painted with", (ctx) => {
			const { label, draw, paints, done } = drawn(ctx);
			label.pos.x += 0.5;
			draw();
			expect(paints()).toBe(1);
			label.pos.x += 4;
			draw();
			expect(paints()).toBe(1);
			done();
		});

		for (const [what, change] of [
			[
				"setFont, another size",
				(l) => {
					return l.setFont("sans-serif", 30);
				},
			],
			[
				"setFont, a smaller size",
				(l) => {
					return l.setFont("sans-serif", 12);
				},
			],
			[
				"setFont, another font",
				(l) => {
					return l.setFont("monospace", 20);
				},
			],
			[
				"bold",
				(l) => {
					return l.bold();
				},
			],
			[
				"italic",
				(l) => {
					return l.italic();
				},
			],
			[
				"fillStyle",
				(l) => {
					return l.fillStyle.parseCSS("#00ff00");
				},
			],
			[
				"the alpha of fillStyle",
				(l) => {
					return (l.fillStyle.alpha = 0.5);
				},
			],
			[
				"strokeStyle",
				(l) => {
					return l.strokeStyle.parseCSS("#00ff00");
				},
			],
			[
				"lineWidth",
				(l) => {
					return (l.lineWidth = 4);
				},
			],
			[
				"lineJoin",
				(l) => {
					return (l.lineJoin = "bevel");
				},
			],
			[
				"paintOrder",
				(l) => {
					return (l.paintOrder = "fill");
				},
			],
			[
				"lineHeight",
				(l) => {
					return (l.lineHeight = 1.5);
				},
			],
			[
				"wordWrapWidth",
				(l) => {
					return (l.wordWrapWidth = 60);
				},
			],
			[
				"textAlign",
				(l) => {
					return (l.textAlign = "right");
				},
			],
			[
				"textBaseline",
				(l) => {
					return (l.textBaseline = "bottom");
				},
			],
			[
				"visibleCharacters",
				(l) => {
					return (l.visibleCharacters = 3);
				},
			],
		]) {
			it(`for ${what}, and it shows what a new label does`, (ctx) => {
				const { label, draw, paints, done } = drawn(ctx);
				const before = pixels(label).slice();
				change(label);
				label.setText(settings.text);
				draw();
				expect(paints()).toBeGreaterThan(0);
				const after = pixels(label);
				expect(
					after.length !== before.length ||
						after.some((value, i) => {
							return value !== before[i];
						}),
				).toBe(true);
				// painted from nothing, it is the same
				const kept = after.slice();
				label._snapshot.forget();
				label.isDirty = true;
				draw();
				expect(pixels(label)).toEqual(kept);
				done();
			});
		}

		it("for a gradient, another one, and a color added to it", (ctx) => {
			const { app, label, draw, paints, done } = drawn(ctx);
			const gradient = () => {
				return app.renderer
					.createLinearGradient(0, 0, 0, 20)
					.addColorStop(0, "#ff0000");
			};
			label.fillGradient = gradient();
			label.setText(settings.text);
			draw();
			expect(paints()).toBe(1);
			label.fillGradient.addColorStop(1, "#00ff00");
			label.setText(settings.text);
			draw();
			expect(paints()).toBe(2);
			label.fillGradient = gradient();
			label.setText(settings.text);
			draw();
			expect(paints()).toBe(3);
			label.gradientPerLine = false;
			label.setText(settings.text);
			draw();
			expect(paints()).toBe(4);
			done();
		});

		it("for a canvas emptied by two changes of font that cancel out", (ctx) => {
			const { label, draw, done } = drawn(ctx);
			const before = pixels(label).slice();
			label.setFont("sans-serif", 60);
			label.setFont("sans-serif", 20);
			draw();
			const count = (data) => {
				return data.reduce((sum, value) => {
					return sum + (value > 0 ? 1 : 0);
				}, 0);
			};
			expect(count(pixels(label))).toBe(count(before));
			done();
		});

		it("for a label of the pool, given other settings", (ctx) => {
			const { label, draw, paints, done } = drawn(ctx);
			label.onResetEvent(10, 10, { ...settings, fillStyle: "#00ff00" });
			draw();
			expect(paints()).toBe(1);
			done();
		});
	});
}

describe("a font that comes after the label", () => {
	const getApp = useGPUApp(video.CANVAS, 128);
	// every letter of it is a square
	const src = "url(/data/fnt/squares.ttf)";

	it("is painted when the same words are set again, or the label moves", async (ctx) => {
		const app = getApp(ctx);
		for (const again of [
			(label) => {
				return label.setText(settings.text);
			},
			(label) => {
				label.pos.x += 10;
				label.draw(app.renderer);
			},
		]) {
			const label = new Text(10, 10, { ...settings, font: "late font" });
			label.draw(app.renderer);
			const before = pixels(label).slice();
			const font = new FontFace("late font", src);
			// known to the page, then loaded: the label is asked in between
			document.fonts.add(font);
			label.setText(settings.text);
			await font.load();
			again(label);
			const paint = vi.spyOn(label, "_drawFont");
			await document.fonts.ready;
			label.setText(settings.text);
			label.setText(settings.text);
			// settled: at most one more
			expect(paint.mock.calls.length).toBeLessThan(2);
			const after = pixels(label);
			expect(
				after.length !== before.length ||
					after.some((value, i) => {
						return value !== before[i];
					}),
			).toBe(true);
			document.fonts.delete(font);
			label.destroy();
		}
	});
});

/** each value alone: on a real label, one often changes with another */
describe("what a label was painted with", () => {
	const label = () => {
		return {
			_text: ["one", "two"],
			font: '20px "Arial"',
			fillStyle: new Color(10, 20, 30, 1),
			fillGradient: undefined,
			gradientPerLine: true,
			strokeStyle: new Color(40, 50, 60, 1),
			lineWidth: 1,
			lineJoin: "round",
			miterLimit: 10,
			paintOrder: "stroke",
			textAlign: "left",
			textBaseline: "top",
			visibleCharacters: -1,
			metrics: {
				height: 40,
				inkPadLeft: 1,
				inkPadTop: 2,
				line: 20,
				lineHeight() {
					return this.line;
				},
			},
		};
	};
	const gradient = () => {
		return new Gradient("linear", [0, 0, 0, 20]).addColorStop(0, "#ff0000");
	};

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("nothing changed", () => {
		const snapshot = new TextSnapshot();
		expect(snapshot.changed(label(), 1, 2)).toBe(true);
		snapshot.painted();
		// another label with the same values has the same picture
		expect(snapshot.changed(label(), 1, 2)).toBe(false);
		expect(snapshot.changed(label(), 1, 2)).toBe(false);
	});

	it("where the text starts in its canvas", () => {
		const snapshot = new TextSnapshot();
		snapshot.changed(label(), 1, 2);
		expect(snapshot.changed(label(), 1.5, 2)).toBe(true);
		expect(snapshot.changed(label(), 1.5, 2.5)).toBe(true);
		expect(snapshot.changed(label(), 1.5, 2.5)).toBe(false);
	});

	for (const [what, change] of [
		[
			"a line",
			(l) => {
				return (l._text = ["one", "two", "three"]);
			},
		],
		[
			"a line changed in place",
			(l) => {
				return (l._text[1] = "tow");
			},
		],
		[
			"font",
			(l) => {
				return (l.font = '21px "Arial"');
			},
		],
		[
			"fillStyle, red",
			(l) => {
				return (l.fillStyle.r = 11);
			},
		],
		[
			"fillStyle, green",
			(l) => {
				return (l.fillStyle.g = 21);
			},
		],
		[
			"fillStyle, blue",
			(l) => {
				return (l.fillStyle.b = 31);
			},
		],
		[
			"fillStyle, alpha",
			(l) => {
				return (l.fillStyle.alpha = 0.99);
			},
		],
		[
			"strokeStyle, red",
			(l) => {
				return (l.strokeStyle.r = 11);
			},
		],
		[
			"strokeStyle, green",
			(l) => {
				return (l.strokeStyle.g = 21);
			},
		],
		[
			"strokeStyle, blue",
			(l) => {
				return (l.strokeStyle.b = 31);
			},
		],
		[
			"strokeStyle, alpha",
			(l) => {
				return (l.strokeStyle.alpha = 0.99);
			},
		],
		[
			"a gradient",
			(l) => {
				return (l.fillGradient = gradient());
			},
		],
		[
			"gradientPerLine",
			(l) => {
				return (l.gradientPerLine = false);
			},
		],
		[
			"lineWidth",
			(l) => {
				return (l.lineWidth = 2);
			},
		],
		[
			"lineJoin",
			(l) => {
				return (l.lineJoin = "miter");
			},
		],
		[
			"miterLimit",
			(l) => {
				return (l.miterLimit = 3);
			},
		],
		[
			"paintOrder",
			(l) => {
				return (l.paintOrder = "fill");
			},
		],
		[
			"textAlign",
			(l) => {
				return (l.textAlign = "right");
			},
		],
		[
			"textBaseline",
			(l) => {
				return (l.textBaseline = "bottom");
			},
		],
		[
			"visibleCharacters",
			(l) => {
				return (l.visibleCharacters = 3);
			},
		],
		[
			"the height",
			(l) => {
				return (l.metrics.height = 41);
			},
		],
		[
			"the height of a line",
			(l) => {
				return (l.metrics.line = 21);
			},
		],
		[
			"the room on the left",
			(l) => {
				return (l.metrics.inkPadLeft = 3);
			},
		],
		[
			"the room above",
			(l) => {
				return (l.metrics.inkPadTop = 3);
			},
		],
	]) {
		it(what, () => {
			const snapshot = new TextSnapshot();
			const l = label();
			snapshot.changed(l, 1, 2);
			change(l);
			expect(snapshot.changed(l, 1, 2)).toBe(true);
			expect(snapshot.changed(l, 1, 2)).toBe(false);
		});
	}

	it("another gradient of the same colors, and a color added to it", () => {
		const snapshot = new TextSnapshot();
		const l = label();
		l.fillGradient = gradient();
		snapshot.changed(l, 1, 2);
		l.fillGradient = gradient();
		expect(snapshot.changed(l, 1, 2)).toBe(true);
		l.fillGradient.addColorStop(1, "#0000ff");
		expect(snapshot.changed(l, 1, 2)).toBe(true);
		expect(snapshot.changed(l, 1, 2)).toBe(false);
	});

	it("a font added to the page", () => {
		const snapshot = new TextSnapshot();
		snapshot.changed(label(), 1, 2);
		const font = new FontFace("added", "url(/data/fnt/squares.ttf)");
		document.fonts.add(font);
		expect(snapshot.changed(label(), 1, 2)).toBe(true);
		document.fonts.delete(font);
	});

	it("painted while a font loads, it has to be painted again", () => {
		const status = vi
			.spyOn(document.fonts, "status", "get")
			.mockReturnValue("loading");
		const snapshot = new TextSnapshot();
		for (let i = 0; i < 3; i++) {
			expect(snapshot.changed(label(), 1, 2)).toBe(true);
			snapshot.painted();
		}
		status.mockReturnValue("loaded");
		expect(snapshot.changed(label(), 1, 2)).toBe(true);
		snapshot.painted();
		expect(snapshot.changed(label(), 1, 2)).toBe(false);
	});
});
