/**
 * A leaning view (`Camera2d#pitch`) on the Canvas renderer, whose context has
 * no perspective: the world is drawn flat on a canvas of its own, then put on
 * the screen row by row. That it shows what the other renderers do is in
 * `camera-roll-canvas.spec.js`; here is what only this renderer has to get
 * right.
 */
import {
	afterAll,
	afterEach,
	beforeAll,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { Container, Rect, Renderable, state, video } from "../src/index.js";
import { drawIn, makeApp } from "./helpers/tile-layer-compare.js";

const WIDTH = 160;
const HEIGHT = 120;

/** draws what it is told to, over the whole world */
class Drawing extends Renderable {
	constructor(paint, x = 0, y = 0, width = 1000, height = 1000) {
		super(x, y, width, height);
		this.anchorPoint.set(0, 0);
		this.draw = paint;
	}
}

const fillRed = (renderer) => {
	renderer.setColor("#ff0000");
	renderer.fillRect(-2000, -2000, 5000, 5000);
};

describe("a leaning view on Canvas", () => {
	let app, camera, renderer;

	beforeAll(async () => {
		app = await makeApp(video.CANVAS, "CANVAS", WIDTH, HEIGHT);
		({ renderer } = app);
		camera = state.current().cameras.get("default");
	});
	afterEach(() => {
		app.world.reset();
		camera.reset(0, 0);
		camera.zoom = 1;
		renderer.settings.subPixel = true;
	});
	afterAll(() => {
		return app.destroy();
	});

	const show = async (...renderables) => {
		renderables.forEach((renderable, depth) => {
			app.world.addChild(renderable, depth);
		});
		app.world.sortNow(true);
		const { frame } = await drawIn(app, [], undefined);
		return (x, y) => {
			return frame.data[(Math.floor(y) * WIDTH + Math.floor(x)) * 4];
		};
	};

	it("draws on the screen again once the frame is done, with nothing left over", async () => {
		const screen = renderer.getContext();
		const before = screen.getTransform().toString();
		let during = null;
		camera.pitch = 0.6;
		await show(
			new Drawing((r) => {
				during = r.getContext();
			}),
		);
		expect(during).not.toBe(screen);
		expect(renderer.getContext()).toBe(screen);
		expect(screen.canvas).toBe(renderer.getCanvas());
		expect(screen.getTransform().toString()).toBe(before);
	});

	it("draws lines as they were set before it", async () => {
		const seen = [];
		renderer.save();
		renderer.lineWidth = 3;
		renderer.lineJoin = "bevel";
		renderer.miterLimit = 4;
		camera.pitch = 0.6;
		await show(
			new Drawing((r) => {
				seen.push(r.lineWidth, r.lineJoin, r.miterLimit);
			}),
		);
		renderer.restore();
		expect(seen.slice(0, 3)).toEqual([3, "bevel", 4]);
		expect(renderer.miterLimit).toBe(10);
	});

	it("draws no more than it has to: far out, leaning all the way", async () => {
		let canvas = null;
		camera.pitch = 1;
		camera.zoom = 0.1;
		const red = await show(
			new Drawing((r) => {
				({ canvas } = r.getContext());
				r.setColor("#ff0000");
				r.fillRect(-1e5, -1e5, 2e5, 2e5);
			}),
		);
		expect(canvas.width * canvas.height).toBeLessThan(WIDTH * HEIGHT * 4 * 1.1);
		for (const [x, y] of [
			[0, 0],
			[159, 0],
			[0, 119],
			[159, 119],
			[80, 60],
		]) {
			expect(red(x, y)).toBe(255);
		}
	});

	it("clips a container where it is seen", async () => {
		camera.moveTo(300, 200);
		camera.pitch = 0.6;
		// as large as the view, which is a clip a flat view can leave out
		const box = new Container(300, 260, WIDTH, HEIGHT);
		box.anchorPoint.set(0, 0);
		box.clipping = true;
		box.addChild(new Drawing(fillRed));
		const red = await show(box);
		const { y } = camera.worldToLocal(380, 260);
		expect(red(80, y - 3)).toBeLessThan(50);
		expect(red(80, y + 3)).toBe(255);
		expect(red(80, 118)).toBe(255);
	});

	it("keeps the clip of what floats apart from the world's", async () => {
		camera.pitch = 0.6;
		const panel = new Container(0, 0, 40, 40);
		panel.anchorPoint.set(0, 0);
		panel.clipping = true;
		panel.floating = true;
		panel.addChild(new Drawing(fillRed));
		const red = await show(new Drawing(() => {}), panel, new Drawing(() => {}));
		expect([red(39, 39), red(2, 2)]).toEqual([255, 255]);
		expect(red(42, 20)).toBeLessThan(50);
		expect(red(20, 42)).toBeLessThan(50);
	});

	for (const [how, hold] of [
		[
			"clips",
			(box) => {
				box.clipping = true;
			},
		],
		[
			"is masked",
			(box) => {
				box.mask = new Rect(0, 0, 40, 40);
			},
		],
	]) {
		it(`draws nothing twice when something floats in a container that ${how}`, async () => {
			camera.pitch = 0.6;
			const box = new Container(60, 60, 40, 40);
			box.anchorPoint.set(0, 0);
			hold(box);
			const cover = new Drawing((r) => {
				r.setColor("#0000ff");
				r.fillRect(0, 0, WIDTH, HEIGHT);
			});
			cover.floating = true;
			box.addChild(cover);
			// red all over, blue over it, then a dot
			const red = await show(
				new Drawing(fillRed),
				box,
				new Drawing((r) => {
					r.setColor("#ff0000");
					r.fillRect(75, 55, 10, 10);
				}),
			);
			expect(red(80, 60)).toBe(255);
			for (const [x, y] of [
				[5, 5],
				[150, 10],
				[80, 100],
				[62, 80],
			]) {
				expect(red(x, y)).toBe(0);
			}
		});
	}

	it("keeps the mask of a container and one that floats in it apart", async () => {
		camera.pitch = 0.6;
		const box = new Container(60, 60, 40, 40);
		box.anchorPoint.set(0, 0);
		box.mask = new Rect(0, 0, 40, 40);
		const cover = new Drawing((r) => {
			r.setColor("#0000ff");
			r.fillRect(0, 0, WIDTH, HEIGHT);
		});
		cover.floating = true;
		cover.mask = new Rect(0, 0, 20, 20);
		box.addChild(cover, 0);
		const inside = new Drawing((r) => {
			r.setColor("#00ff00");
			r.fillRect(-2000, -2000, 5000, 5000);
		});
		box.addChild(inside, 1);
		const red = await show(new Drawing(fillRed), box, new Drawing(() => {}));
		// the one that floats, in its own mask
		expect([red(5, 5), red(15, 15)]).toEqual([0, 0]);
		expect([red(25, 5), red(5, 25)]).toEqual([255, 255]);
		// what comes after it, in the mask of the container
		expect(red(80, 80)).toBe(0);
		expect([red(80, 40), red(30, 80), red(130, 80)]).toEqual([255, 255, 255]);
	});

	it("does not take a clip of one context for one of the other", async () => {
		camera.pitch = 0.6;
		let t = null;
		await show(
			new Drawing((r) => {
				t = r.getContext().getTransform();
			}),
		);
		app.world.reset();
		// what covers these pixels of the canvas the world is drawn on
		const over = (x, y, width, height) => {
			return [
				(x + 0.25 - t.e) / t.a,
				(y + 0.25 - t.f) / t.d,
				(width - 0.5) / t.a,
				(height - 0.5) / t.d,
			];
		};
		// the same numbers as the camera's part of the screen
		let red = await show(
			new Drawing((r) => {
				r.save();
				r.clipRect(...over(0, 0, WIDTH, HEIGHT));
				fillRed(r);
				r.restore();
			}),
		);
		expect(red(80, 20)).toBe(255);
		expect(red(80, 118)).toBeLessThan(50);

		// one that floats, with the same numbers as the container it is in
		app.world.reset();
		const box = new Container(...over(20, 20, 40, 40));
		box.anchorPoint.set(0, 0);
		box.clipping = true;
		const panel = new Container(20.25, 20.25, 39.5, 39.5);
		panel.anchorPoint.set(0, 0);
		panel.clipping = true;
		panel.floating = true;
		panel.addChild(new Drawing(fillRed));
		box.addChild(panel);
		red = await show(box);
		expect(red(40, 40)).toBe(255);
		expect(red(70, 40)).toBeLessThan(50);
		expect(red(40, 70)).toBeLessThan(50);
	});

	it("writes no pixels to clear where nothing is clipped any more", async () => {
		camera.pitch = 0.6;
		const box = new Container(60, 60, 40, 40);
		box.anchorPoint.set(0, 0);
		box.clipping = true;
		box.addChild(new Drawing(fillRed));
		const label = new Drawing(fillRed, 0, 0, 10, 10);
		label.floating = true;
		const written = vi.spyOn(
			CanvasRenderingContext2D.prototype,
			"putImageData",
		);
		try {
			await show(box, label);
			expect(written).not.toHaveBeenCalled();
		} finally {
			written.mockRestore();
		}
	});

	it("shows nothing of the frames before it, whatever they were as large as", async () => {
		const red = [];
		for (const [pitch, paint] of [
			[0.8, fillRed],
			[0.1, fillRed],
			[0.8, () => {}],
		]) {
			camera.pitch = pitch;
			app.world.reset();
			red.push(
				await show(
					new Drawing((r) => {
						r.getContext();
						paint(r);
					}),
				),
			);
		}
		for (const [x, y] of [
			[0, 0],
			[159, 0],
			[80, 60],
			[159, 119],
		]) {
			expect(red[0](x, y)).toBe(255);
			expect(red[2](x, y)).toBeLessThan(50);
		}
	});

	it("captures the world drawn so far", async () => {
		let captured = null;
		camera.pitch = 0.6;
		const red = await show(
			new Drawing(fillRed),
			new Drawing((r) => {
				captured = r.toFrameTexture({ target: null });
			}),
			new Drawing((r) => {
				r.setColor("#0000ff");
				r.fillRect(-2000, -2000, 5000, 5000);
			}),
		);
		const context = captured.canvas.getContext("2d");
		expect([...context.getImageData(80, 60, 1, 1).data]).toEqual([
			255, 0, 0, 255,
		]);
		expect(red(80, 60)).toBe(0);
	});

	it("snaps to whole pixels in a flat view alone", async () => {
		renderer.settings.subPixel = false;
		const snapped = [];
		const snaps = new Drawing((r) => {
			snapped.push(r._snapsToPixels());
		});
		await show(snaps);
		camera.pitch = 0.6;
		await drawIn(app, [], undefined);
		camera.pitch = 0;
		await drawIn(app, [], undefined);
		expect(snapped).toEqual([true, false, true]);
	});
});
