/**
 * A concave polygon collides as its outline on planck.
 *
 * Box2D only builds convex polygons: given a concave one, it collided as its
 * convex hull, so a box dropped into a U stopped on its rim. The engine now
 * splits a concave polygon of a `bodyDef` into convex pieces before the
 * adapter sees it, one fixture each.
 */
import {
	Application,
	type BodyShape,
	boot,
	Polygon,
	Rect,
	Renderable,
	video,
	World,
} from "melonjs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PlanckAdapter } from "../src/index";

// a cup 120 wide and 100 deep, open at the top, its notch floor 80 below the
// rim
const cupOutline = () => {
	return new Polygon(0, 0, [
		{ x: 0, y: 0 },
		{ x: 20, y: 0 },
		{ x: 20, y: 80 },
		{ x: 100, y: 80 },
		{ x: 100, y: 0 },
		{ x: 120, y: 0 },
		{ x: 120, y: 100 },
		{ x: 0, y: 100 },
	]);
};

interface Contact {
	shapeA: Polygon;
}

describe("PlanckAdapter — a concave polygon collides as its outline", () => {
	let adapter: PlanckAdapter;
	let world: World;

	beforeAll(async () => {
		boot();
		const app = new Application(800, 600, {
			parent: "screen",
			scale: "auto",
			renderer: video.CANVAS,
		});
		await app.init();
	});

	beforeEach(() => {
		adapter = new PlanckAdapter();
		world = new World(0, 0, 800, 600, adapter);
	});

	const make = (
		x: number,
		y: number,
		w: number,
		h: number,
		def: Renderable["bodyDef"],
	) => {
		const r = new Renderable(x, y, w, h);
		r.anchorPoint.set(0, 0);
		r.alwaysUpdate = true;
		r.bodyDef = def;
		world.addChild(r);
		return r;
	};

	const run = (frames: number) => {
		for (let i = 0; i < frames; i++) {
			adapter.step(16.6667);
			adapter.syncFromPhysics();
		}
	};

	// a box dropped over the middle of a cup whose rim is at y = 300
	const dropIntoCup = (shapes: BodyShape[]) => {
		const cup = make(100, 300, 120, 100, { type: "static", shapes });
		const box = make(150, 200, 20, 20, {
			type: "dynamic",
			shapes: [new Rect(0, 0, 20, 20)],
			fixedRotation: true,
		});
		run(240);
		return { cup, box };
	};

	it("builds one convex fixture per piece", () => {
		const cup = make(100, 300, 120, 100, {
			type: "static",
			shapes: [cupOutline()],
		});
		const shapes = adapter.getBodyShapes(cup);
		expect(shapes.length).toBe(3);
		for (const shape of shapes) {
			expect((shape as Polygon).isConvex()).toBe(true);
		}
	});

	it("a box dropped into the cup lands on its floor, not on its rim", () => {
		const { box } = dropIntoCup([cupOutline()]);
		// the floor of the notch is at 300 + 80; the rim, where the hull held
		// it, at 300
		expect(box.pos.y).toBeGreaterThan(355);
		expect(box.pos.y).toBeLessThan(361);
	});

	it("the same beside another shape of the same body", () => {
		const { box } = dropIntoCup([cupOutline(), new Rect(400, 0, 50, 50)]);
		expect(box.pos.y).toBeGreaterThan(355);
		expect(box.pos.y).toBeLessThan(361);
	});

	it("is split again when the world switches to planck", () => {
		const builtin = new World(0, 0, 800, 600);
		const cup = new Renderable(100, 300, 120, 100);
		cup.anchorPoint.set(0, 0);
		cup.bodyDef = { type: "static", shapes: [cupOutline()] };
		builtin.addChild(cup);
		expect(builtin.adapter.getBodyShapes(cup).length).toBe(3);
		const planck = new PlanckAdapter();
		builtin.setAdapter(planck);
		const shapes = planck.getBodyShapes(cup);
		expect(shapes.length).toBe(3);
		for (const shape of shapes) {
			expect((shape as Polygon).isConvex()).toBe(true);
		}
	});

	it("a contact names a convex piece of the outline", () => {
		const outline = cupOutline();
		const touched: Polygon[] = [];
		const cup = make(100, 300, 120, 100, {
			type: "static",
			shapes: [outline],
		}) as Renderable & { onShapeCollisionStart?: (c: Contact) => void };
		cup.onShapeCollisionStart = (contact: Contact) => {
			touched.push(contact.shapeA);
		};
		make(150, 200, 20, 20, {
			type: "dynamic",
			shapes: [new Rect(0, 0, 20, 20)],
			fixedRotation: true,
		});
		run(240);
		expect(touched.length).toBeGreaterThan(0);
		for (const shape of touched) {
			// a convex piece of the outline, never the outline itself
			expect(shape).not.toBe(outline);
			expect(shape.isConvex()).toBe(true);
			for (const p of shape.points) {
				expect(
					outline.points.some((q) => {
						return q.x === p.x && q.y === p.y;
					}),
				).toBe(true);
			}
		}
	});
});
