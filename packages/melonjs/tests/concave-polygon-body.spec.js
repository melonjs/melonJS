/**
 * A concave polygon on a body collides as its outline.
 *
 * The narrowphase only tests convex shapes, so a concave polygon is split into
 * convex pieces when it joins a body: by `Body#addShape` (every path of the
 * built-in physics) and, for a `bodyDef`, when the renderable is added to the
 * world (every adapter). Before, the built-in tested it as if it were convex,
 * so a box dropped into a U stopped on top of it.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
	Application,
	Body,
	boot,
	collision,
	Polygon,
	Rect,
	Renderable,
	video,
	World,
} from "../src/index.js";

// a cup 120 wide and 100 deep, open at the top: walls 20 thick, the notch
// floor 80 below the rim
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

describe("Physics : a concave polygon collides as its outline", () => {
	/** @type {World} */
	let world;
	let app;

	beforeAll(async () => {
		boot();
		app = new Application(800, 600, {
			parent: "screen",
			scale: "auto",
			renderer: video.CANVAS,
		});
		await app.init();
	});

	afterAll(() => {
		app?.destroy();
	});

	beforeEach(() => {
		world = new World(0, 0, 800, 600);
	});

	const make = (x, y, w, h) => {
		const r = new Renderable(x, y, w, h);
		r.anchorPoint.set(0, 0);
		r.alwaysUpdate = true;
		return r;
	};

	const run = (frames) => {
		for (let i = 0; i < frames; i++) {
			world.update(16);
		}
	};

	// a box dropped over the middle of a cup whose rim is at y = 300
	const dropIntoCup = (cupShapes) => {
		const cup = make(100, 300, 120, 100);
		cup.bodyDef = { type: "static", shapes: cupShapes };
		world.addChild(cup);
		const box = make(150, 200, 20, 20);
		box.bodyDef = {
			type: "dynamic",
			shapes: [new Rect(0, 0, 20, 20)],
			collisionType: collision.types.PLAYER_OBJECT,
			collisionMask: collision.types.ALL_OBJECT,
		};
		world.addChild(box);
		run(240);
		return { cup, box };
	};

	describe("Body", () => {
		it("holds a concave polygon as convex pieces, each naming it", () => {
			const outline = cupOutline();
			const body = new Body(make(0, 0, 120, 100), [outline]);
			expect(body.shapes.length).toBe(3);
			for (const shape of body.shapes) {
				expect(shape.isConvex()).toBe(true);
				expect(shape._sourcePolygon).toBe(outline);
			}
		});

		it("holds a convex polygon as it is", () => {
			const triangle = new Polygon(0, 0, [
				{ x: 0, y: 0 },
				{ x: 30, y: 0 },
				{ x: 0, y: 30 },
			]);
			const body = new Body(make(0, 0, 30, 30), [triangle]);
			expect(body.shapes.length).toBe(1);
			expect(body.shapes[0]).toBe(triangle);
			expect(triangle._sourcePolygon).toBeUndefined();
		});

		it("gives every piece the polygon's own collision settings", () => {
			const outline = cupOutline();
			outline.isTrigger = true;
			outline.collisionMask = collision.types.ENEMY_OBJECT;
			const body = new Body(make(0, 0, 120, 100), [outline]);
			for (const shape of body.shapes) {
				expect(shape.isTrigger).toBe(true);
				expect(shape.isActive).toBe(true);
				expect(shape.collisionMask).toBe(collision.types.ENEMY_OBJECT);
			}
		});

		it("splits a concave polygon added later, after the other shapes", () => {
			const body = new Body(make(0, 0, 200, 100), [new Rect(150, 0, 50, 50)]);
			const count = body.addShape(cupOutline());
			expect(count).toBe(4);
			expect(body.shapes[0]._sourcePolygon).toBeUndefined();
		});

		it("removing one piece keeps the others, without splitting again", () => {
			const body = new Body(make(0, 0, 120, 100), [cupOutline()]);
			const [first, second, third] = body.shapes;
			body.removeShape(first);
			expect(body.shapes).toEqual([second, third]);
		});

		it("setVertices edits its shape in place, as before, whatever the points", () => {
			// it takes a convex outline; given a concave one, it still edits
			// the one shape rather than adding pieces beside it
			const triangle = new Polygon(0, 0, [
				{ x: 0, y: 0 },
				{ x: 30, y: 0 },
				{ x: 0, y: 30 },
			]);
			const body = new Body(make(0, 0, 120, 100), [triangle]);
			body.setVertices(cupOutline().points);
			expect(body.shapes).toEqual([triangle]);
			expect(triangle.points.length).toBe(8);
		});

		it("covers the outline's area, so the body bounds are the outline's", () => {
			const body = new Body(make(0, 0, 120, 100), [cupOutline()]);
			const bounds = body.getBounds();
			expect(bounds.left).toBe(0);
			expect(bounds.top).toBe(0);
			expect(bounds.width).toBe(120);
			expect(bounds.height).toBe(100);
		});
	});

	describe("in the world", () => {
		it("a box dropped into a concave cup lands on its floor, not on its rim", () => {
			const { box } = dropIntoCup([cupOutline()]);
			// the floor of the notch is at 300 + 80
			expect(box.pos.y).toBeCloseTo(360, 0);
			expect(box.pos.x).toBeGreaterThan(120);
			expect(box.pos.x).toBeLessThan(180);
		});

		it("the same beside another shape of the same body", () => {
			const { box } = dropIntoCup([cupOutline(), new Rect(400, 0, 50, 50)]);
			expect(box.pos.y).toBeCloseTo(360, 0);
		});

		it("the same for a body built directly, without a bodyDef", () => {
			const cup = make(100, 300, 120, 100);
			cup.body = new Body(cup, [cupOutline()]);
			cup.body.setStatic(true);
			world.addChild(cup);
			const box = make(150, 200, 20, 20);
			box.bodyDef = { type: "dynamic", shapes: [new Rect(0, 0, 20, 20)] };
			world.addChild(box);
			run(240);
			expect(box.pos.y).toBeCloseTo(360, 0);
		});

		it("leaves the bodyDef as written, so it can be shared", () => {
			const outline = cupOutline();
			const def = { type: "static", shapes: [outline] };
			const a = make(100, 300, 120, 100);
			a.bodyDef = def;
			world.addChild(a);
			const b = make(400, 300, 120, 100);
			b.bodyDef = def;
			world.addChild(b);
			expect(def.shapes).toEqual([outline]);
			expect(a.body.shapes.length).toBe(3);
			expect(b.body.shapes.length).toBe(3);
			// each body has pieces of its own
			for (const piece of a.body.shapes) {
				expect(b.body.shapes.includes(piece)).toBe(false);
				expect(piece._sourcePolygon).toBe(outline);
			}
		});

		it("a contact names the piece, and the piece names the outline", () => {
			const outline = cupOutline();
			const touched = [];
			const cup = make(100, 300, 120, 100);
			cup.bodyDef = { type: "static", shapes: [outline] };
			cup.onShapeCollisionStart = (contact) => {
				touched.push(contact.shapeA);
			};
			world.addChild(cup);
			const box = make(150, 200, 20, 20);
			box.bodyDef = {
				type: "dynamic",
				shapes: [new Rect(0, 0, 20, 20)],
				collisionType: collision.types.PLAYER_OBJECT,
				collisionMask: collision.types.ALL_OBJECT,
			};
			world.addChild(box);
			run(240);
			expect(touched.length).toBeGreaterThan(0);
			for (const shape of touched) {
				expect(cup.body.shapes.includes(shape)).toBe(true);
				expect(shape._sourcePolygon).toBe(outline);
			}
		});
	});
});
