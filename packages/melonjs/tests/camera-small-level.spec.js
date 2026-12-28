/**
 * A level smaller than the view is drawn in the middle of it, at any zoom.
 *
 * `level.load` moves the world to centre such a level, and gives the camera
 * bounds as large as the view. A zoomed camera draws without that move, so
 * the level left the middle as soon as the zoom was not 1.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	level,
	loader,
	Renderable,
	Vector2d,
	video,
} from "../src/index.js";

const VIEW = [200, 100];
// 3 x 2 tiles of 20 pixels
const LEVEL = [60, 40];

class Ground extends Renderable {
	constructor() {
		super(0, 0, ...LEVEL);
		this.anchorPoint.set(0, 0);
	}
	draw(renderer) {
		renderer.setColor("#0000ff");
		renderer.fillRect(this.pos.x, this.pos.y, this.width, this.height);
	}
}

describe("a level smaller than the view", () => {
	let app;

	beforeAll(async () => {
		boot();
		app = new Application(...VIEW, {
			parent: "screen",
			renderer: video.CANVAS,
			scale: "1.0",
			antiAlias: false,
			consoleHeader: false,
		});
		await app.init();
		const map = {
			type: "map",
			version: "1.10",
			orientation: "orthogonal",
			renderorder: "right-down",
			width: 3,
			height: 2,
			tilewidth: 20,
			tileheight: 20,
			infinite: false,
			layers: [],
			tilesets: [],
		};
		await new Promise((resolve) => {
			loader.load(
				{ name: "small-level", type: "tmx", format: "json", data: map },
				resolve,
			);
		});
	});

	afterAll(() => {
		app?.destroy();
	});

	beforeEach(async () => {
		app.viewport.unfollow();
		app.viewport.zoom = 1;
		await level.load("small-level", { container: app.world, async: true });
		app.world.addChild(new Ground());
	});

	/** the middle of what is drawn, on the screen */
	const middle = () => {
		app.world.update(16);
		app.viewport.update(16);
		app.isDirty = true;
		app.draw();
		const [w, h] = VIEW;
		const { data } = app.renderer.getContext().getImageData(0, 0, w, h);
		let left = w;
		let right = 0;
		let top = h;
		let bottom = 0;
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				if (data[(y * w + x) * 4 + 2] > 128) {
					left = Math.min(left, x);
					right = Math.max(right, x + 1);
					top = Math.min(top, y);
					bottom = Math.max(bottom, y + 1);
				}
			}
		}
		return [(left + right) / 2, (top + bottom) / 2];
	};

	for (const zoom of [0.5, 0.9, 1, 1.1, 2]) {
		it(`is in the middle at zoom ${zoom}`, () => {
			const { viewport } = app;
			viewport.zoom = zoom;
			viewport.moveTo(0, 0);
			let [x, y] = middle();
			expect(Math.abs(x - 100)).toBeLessThanOrEqual(1);
			expect(Math.abs(y - 50)).toBeLessThanOrEqual(1);

			// and with a target that walks across the level
			const target = new Vector2d(0, 0);
			viewport.follow(target, viewport.AXIS.BOTH, 0.1);
			for (const at of [0, 30, 60, 0]) {
				target.set(at, at / 2);
				[x, y] = middle();
				expect(Math.abs(x - 100), `at ${at}`).toBeLessThanOrEqual(1);
				expect(Math.abs(y - 50), `at ${at}`).toBeLessThanOrEqual(1);
			}
		});
	}

	it("shows no more than the level to a camera zoomed in on it", () => {
		const { viewport } = app;
		// sees 40 x 20 of a level of 60 x 40
		viewport.zoom = 5;
		viewport.moveTo(500, 500);
		expect(viewport.worldView.right).toBeCloseTo(60, 5);
		expect(viewport.worldView.bottom).toBeCloseTo(40, 5);
	});

	it("takes bounds set by the game as they are", () => {
		const { viewport } = app;
		viewport.zoom = 0.5;
		viewport.setBounds(0, 0, 400, 200);
		expect([viewport.pos.x, viewport.pos.y]).toEqual([0, 0]);
	});
});
