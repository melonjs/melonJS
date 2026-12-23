import {
	Application,
	boot,
	Rect,
	Renderable,
	Vector2d,
	video,
	World,
} from "melonjs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { RapierAdapter } from "../src/index";

// Every step writes the body's turn onto the renderable. It used to start from
// nothing, so a sprite scaled, flipped or turned before its body was made (a
// tile object of a Tiled map, resized or rotated) was drawn plain again.
describe("RapierAdapter: a renderable keeps how it stood under its body's turn", () => {
	let world: World;
	let adapter: RapierAdapter;

	beforeAll(async () => {
		await RapierAdapter.load();
		boot();
		const app = new Application(800, 600, {
			parent: "screen",
			renderer: video.CANVAS,
		});
		await app.init();
	});

	beforeEach(() => {
		adapter = new RapierAdapter({ gravity: { x: 0, y: 0 } });
		world = new World(0, 0, 800, 600, adapter);
	});

	// a renderable of 40 by 40 with a body, scaled or turned beforehand
	const add = (prepare: (box: Renderable) => void, x = 100) => {
		const box = new Renderable(x, 100, 40, 40);
		box.anchorPoint.set(0, 0);
		box.alwaysUpdate = true;
		box.bodyDef = { type: "dynamic", shapes: [new Rect(0, 0, 40, 40)] };
		prepare(box);
		world.addChild(box);
		return box;
	};

	// where a point of the picture is drawn, from the renderable's `pos`
	const expectDrawn = (
		box: Renderable,
		from: [number, number],
		at: [number, number],
	) => {
		const point = new Vector2d(from[0], from[1]);
		box.currentTransform.apply(point);
		expect(point.x).toBeCloseTo(at[0], 3);
		expect(point.y).toBeCloseTo(at[1], 3);
	};

	it("its scale and its turn, with a body that is not turned", () => {
		const scaled = add((box) => {
			box.scale(2, 3);
		});
		const turned = add((box) => {
			box.rotate(Math.PI / 2);
		}, 400);
		world.update(16);
		world.update(16);
		expectDrawn(scaled, [10, 10], [20, 30]);
		expectDrawn(turned, [10, 0], [0, 10]);
	});

	it("the body turns it about the middle of its shape, scale and all", () => {
		const box = add((it) => {
			it.scale(2, 1);
		});
		adapter.setAngle(box, Math.PI / 2);
		// at once: (20, 20) is drawn at (40, 20), 20 to the right of the
		// middle, and a quarter turn takes it 20 below
		expectDrawn(box, [20, 20], [20, 40]);
		world.update(16);
		expectDrawn(box, [20, 20], [20, 40]);
	});

	it("a second body starts from there too, not from the first one's turn", () => {
		const box = add((it) => {
			it.scale(2, 1);
		});
		adapter.setAngle(box, 1);
		world.update(16);
		world.removeChildNow(box, true);
		world.addChild(box);
		world.update(16);
		expectDrawn(box, [10, 10], [20, 10]);
	});

	it("nor does a new shape count the turn twice", () => {
		const box = add((it) => {
			it.scale(2, 1);
		});
		adapter.setAngle(box, Math.PI / 2);
		world.update(16);
		adapter.updateShape(box, [new Rect(0, 0, 40, 40)]);
		adapter.setAngle(box, Math.PI / 2);
		world.update(16);
		expectDrawn(box, [20, 20], [20, 40]);
	});
});
