import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Application, boot, getPool, Text, video } from "../src/index.js";

/**
 * Changing the font of a label that already has its text lays it out again.
 *
 * `setFont()`, `bold()` and `italic()` marked the label dirty, so the next
 * draw painted the new font, but into the canvas, the box and the line breaks
 * measured for the old one: a larger or bolder text was cut off, and the
 * bounds stayed those of the old font until the next `setText()`. `bold()` on
 * a finished label is what the TSDoc example of `Text` does.
 *
 * Every check compares the label with one created in that font to begin with.
 */
describe("a font changed on a label with a text", () => {
	const TEXT = "Hello melonJS";

	let app;

	beforeAll(async () => {
		boot();
		app = new Application(600, 200, {
			parent: "screen",
			renderer: video.CANVAS,
			transparent: true,
			backgroundColor: "rgba(0, 0, 0, 0)",
		});
		await app.init();
	});

	afterAll(() => {
		app?.destroy();
	});

	const create = (settings) => {
		return new Text(300, 100, {
			font: "sans-serif",
			size: 20,
			fillStyle: "#ffffff",
			text: TEXT,
			...settings,
		});
	};

	/** draw the label alone and return the box of its ink */
	const inkOf = (label) => {
		const renderer = app.renderer;
		const context = renderer.getContext();
		const { width, height } = renderer.getCanvas();
		context.save();
		context.setTransform(1, 0, 0, 1, 0, 0);
		context.clearRect(0, 0, width, height);
		context.restore();
		label.draw(renderer);
		// as the frame loop does once the label has been drawn
		label.isDirty = false;
		const data = context.getImageData(0, 0, width, height).data;
		const box = { left: width, top: height, right: -1, bottom: -1 };
		for (let y = 0; y < height; y++) {
			for (let x = 0; x < width; x++) {
				if (data[(y * width + x) * 4 + 3] > 128) {
					box.left = Math.min(box.left, x);
					box.right = Math.max(box.right, x);
					box.top = Math.min(box.top, y);
					box.bottom = Math.max(box.bottom, y);
				}
			}
		}
		return box;
	};

	const boundsOf = (label) => {
		const { left, top, right, bottom } = label.getBounds();
		return { left, top, right, bottom };
	};

	/** the changed label is the same as one created that way */
	const expectSame = (label, expected) => {
		expect(boundsOf(label)).toEqual(boundsOf(expected));
		const ink = inkOf(label);
		expect(ink.right).toBeGreaterThan(ink.left);
		expect(ink).toEqual(inkOf(expected));
		label.destroy();
		expected.destroy();
	};

	describe.each(["left", "center", "right"])("aligned %s", (textAlign) => {
		it("setFont() to a larger size shows the whole text", () => {
			const label = create({ textAlign });
			// drawn once in the first font, as a label on screen is
			inkOf(label);
			label.setFont("sans-serif", 40);
			expectSame(label, create({ textAlign, size: 40 }));
		});

		it("setFont() to a smaller size shrinks the bounds", () => {
			const label = create({ textAlign });
			inkOf(label);
			label.setFont("sans-serif", 10);
			expectSame(label, create({ textAlign, size: 10 }));
		});

		it("bold() makes room for the wider face", () => {
			const label = create({ textAlign });
			inkOf(label);
			label.bold();
			expectSame(label, create({ textAlign, bold: true }));
		});

		it("italic() measures the slanted face", () => {
			const label = create({ textAlign });
			inkOf(label);
			label.italic();
			expectSame(label, create({ textAlign, italic: true }));
		});
	});

	it("wraps the text again, from the lines it was given", () => {
		const text = "the quick brown fox jumps\nover the lazy dog";
		const wrapped = (size) => {
			return create({ size, text, wordWrapWidth: 150 });
		};
		const label = wrapped(10);
		const small = [...label._text];

		label.setFont("sans-serif", 20);
		const large = wrapped(20);
		expect(label._text.length).toBeGreaterThan(small.length);
		expect(label._text).toEqual(large._text);
		expect(boundsOf(label)).toEqual(boundsOf(large));

		// and back: the breaks added for the larger font are gone
		label.setFont("sans-serif", 10);
		expect(label._text).toEqual(small);

		label.destroy();
		large.destroy();
	});

	it("an empty label stays empty", () => {
		const label = create({ text: "", wordWrapWidth: 100 });
		const before = label.getBounds().height;
		label.setFont("sans-serif", 40).bold();
		expect(label._text).toEqual([]);
		expect(label.getBounds().height).toBe(before);
		label.destroy();
	});

	it("a recycled label is laid out for its own text, not the last one's", () => {
		const pool = getPool("text");
		const settings = { font: "sans-serif", size: 20, fillStyle: "#ffffff" };
		const first = pool.get(300, 100, {
			...settings,
			text: "a much longer text",
		});
		pool.release(first);
		const label = pool.get(300, 100, { ...settings, bold: true, text: "12" });
		expect(label).toBe(first);
		const expected = create({ bold: true, text: "12" });
		expect(label._text).toEqual(["12"]);
		expect(boundsOf(label)).toEqual(boundsOf(expected));
		pool.release(label);
		expected.destroy();
	});
});
