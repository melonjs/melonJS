import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
	Application,
	Body,
	BuiltinAdapter,
	boot,
	Container,
	Ellipse,
	Point,
	Rect,
	Renderable,
	Sphere,
	video,
	World,
} from "../src/index.js";

/**
 * Coverage for the portable `adapter.queryAABB(rect)` query exposed on
 * BuiltinAdapter (mirrors the MatterAdapter / PlanckAdapter surface).
 * Verifies:
 *  - broadphase walk surfaces the right candidate set
 *  - actual AABB filter (not just same-partition leakage)
 *  - portability-shaped edge cases (empty world, nested containers,
 *    edge-touching query, polygon vs ellipse bounds, kinematic skip)
 */

const makeRectBody = (world, x, y, w, h) => {
	const r = new Renderable(x, y, w, h);
	r.anchorPoint.set(0, 0);
	r.isKinematic = false;
	r.body = new Body(r, [new Rect(0, 0, w, h)]);
	world.addChild(r);
	return r;
};

const makeEllipseBody = (world, cx, cy, rx, ry) => {
	const r = new Renderable(cx - rx, cy - ry, rx * 2, ry * 2);
	r.anchorPoint.set(0, 0);
	r.isKinematic = false;
	r.body = new Body(r, [new Ellipse(rx, ry, rx * 2, ry * 2)]);
	world.addChild(r);
	return r;
};

const rebuildBroadphase = (world) => {
	world.broadphase.clear();
	world.broadphase.insertContainer(world);
};

describe("BuiltinAdapter.queryAABB", () => {
	let adapter;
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
		// release the WebGL context this describe owns — browsers cap
		// live contexts, and a leak surfaces as UNRELATED specs failing
		app?.destroy();
	});

	beforeEach(() => {
		adapter = new BuiltinAdapter();
		world = new World(0, 0, 800, 600, adapter);
	});

	it("returns an empty array on an empty world", () => {
		rebuildBroadphase(world);
		const hits = adapter.queryAABB(new Rect(0, 0, 800, 600));
		expect(hits).toEqual([]);
	});

	it("returns a body whose bounds are fully inside the query", () => {
		const box = makeRectBody(world, 100, 100, 50, 50);
		rebuildBroadphase(world);

		const hits = adapter.queryAABB(new Rect(80, 80, 100, 100));
		expect(hits).toContain(box);
		expect(hits).toHaveLength(1);
	});

	it("excludes bodies that don't overlap the query rect", () => {
		const inside = makeRectBody(world, 100, 100, 50, 50);
		const outside = makeRectBody(world, 500, 400, 50, 50);
		rebuildBroadphase(world);

		const hits = adapter.queryAABB(new Rect(80, 80, 100, 100));
		expect(hits).toContain(inside);
		expect(hits).not.toContain(outside);
	});

	it("includes a body whose bounds partially overlap the query", () => {
		const box = makeRectBody(world, 100, 100, 60, 60);
		rebuildBroadphase(world);

		// Query overlaps only the lower-right corner of the box.
		const hits = adapter.queryAABB(new Rect(140, 140, 200, 200));
		expect(hits).toContain(box);
	});

	it("includes a body whose edge exactly touches the query (inclusive overlap)", () => {
		const box = makeRectBody(world, 100, 100, 50, 50);
		rebuildBroadphase(world);

		// Box right edge = 150; query left edge = 150. They touch.
		const hits = adapter.queryAABB(new Rect(150, 100, 50, 50));
		expect(hits).toContain(box);
	});

	it("returns every body when the query covers the whole world", () => {
		const a = makeRectBody(world, 50, 50, 30, 30);
		const b = makeRectBody(world, 400, 200, 30, 30);
		const c = makeRectBody(world, 700, 550, 30, 30);
		rebuildBroadphase(world);

		const hits = adapter.queryAABB(new Rect(0, 0, 800, 600));
		expect(hits).toContain(a);
		expect(hits).toContain(b);
		expect(hits).toContain(c);
		expect(hits).toHaveLength(3);
	});

	it("handles ellipse-bodied renderables (filters by AABB of the ellipse)", () => {
		const ball = makeEllipseBody(world, 200, 200, 30, 30);
		rebuildBroadphase(world);

		// Query that overlaps the ellipse's AABB
		expect(adapter.queryAABB(new Rect(180, 180, 60, 60))).toContain(ball);
		// Query entirely outside the ellipse's AABB
		expect(adapter.queryAABB(new Rect(0, 0, 50, 50))).not.toContain(ball);
	});

	it("walks nested containers via insertContainer's recursion", () => {
		const group = new Container(0, 0, 800, 600);
		const box = new Renderable(100, 100, 40, 40);
		box.anchorPoint.set(0, 0);
		box.isKinematic = false;
		box.body = new Body(box, [new Rect(0, 0, 40, 40)]);
		group.addChild(box);
		world.addChild(group);
		rebuildBroadphase(world);

		const hits = adapter.queryAABB(new Rect(90, 90, 80, 80));
		expect(hits).toContain(box);
	});

	it("finds a body by its shapes where they reach beyond its renderable", () => {
		// a level kept in a small renderable: a floor along the bottom of the
		// world, and a wall at its right side
		const level = new Renderable(0, 0, 32, 32);
		level.anchorPoint.set(0, 0);
		level.isKinematic = false;
		level.body = new Body(level, [
			new Rect(0, 500, 800, 100),
			new Rect(700, 0, 100, 500),
		]);
		world.addChild(level);
		rebuildBroadphase(world);

		// on the floor, against the wall, and the renderable itself
		expect(adapter.queryAABB(new Rect(380, 480, 40, 40))).toEqual([level]);
		expect(adapter.queryAABB(new Rect(690, 200, 20, 20))).toEqual([level]);
		expect(adapter.queryAABB(new Rect(10, 10, 4, 4))).toEqual([level]);
		// inside the box round the shapes, but on none of them
		expect(adapter.queryAABB(new Rect(380, 200, 40, 40))).toEqual([]);
	});

	it("places the shapes as the collision detector does: anchor and container", () => {
		const room = new Container(300, 200, 400, 400);
		world.addChild(room);
		// drawn from (95, 95) in the room, so (395, 295) in the world; its
		// shape runs from x = 445 to 645
		const r = new Renderable(100, 100, 10, 10);
		r.anchorPoint.set(0.5, 0.5);
		r.isKinematic = false;
		r.body = new Body(r, [new Rect(50, 0, 200, 10)]);
		room.addChild(r);
		rebuildBroadphase(world);

		// (the room is found too: it is in the query)
		expect(adapter.queryAABB(new Rect(446, 298, 2, 4))).toContain(r);
		expect(adapter.queryAABB(new Rect(645, 298, 2, 4))).toContain(r);
		// before its start, past its end, and below it
		expect(adapter.queryAABB(new Rect(440, 298, 2, 4))).not.toContain(r);
		expect(adapter.queryAABB(new Rect(647, 298, 2, 4))).not.toContain(r);
		expect(adapter.queryAABB(new Rect(500, 310, 4, 4))).not.toContain(r);
	});

	it("measures a point and a sphere beyond the renderable", () => {
		const r = new Renderable(0, 0, 10, 10);
		r.anchorPoint.set(0, 0);
		r.isKinematic = false;
		r.body = new Body(r, [new Point(300, 300), new Sphere(500, 100, 0, 20)]);
		world.addChild(r);
		rebuildBroadphase(world);
		expect(adapter.queryAABB(new Rect(298, 298, 4, 4))).toEqual([r]);
		expect(adapter.queryAABB(new Rect(302, 302, 4, 4))).toEqual([]);
		expect(adapter.queryAABB(new Rect(515, 95, 10, 10))).toEqual([r]);
		expect(adapter.queryAABB(new Rect(522, 95, 10, 10))).toEqual([]);
	});

	it("leaves out a shape that is not active", () => {
		const level = new Renderable(0, 0, 32, 32);
		level.anchorPoint.set(0, 0);
		level.isKinematic = false;
		const floor = new Rect(0, 500, 800, 100);
		level.body = new Body(level, [floor]);
		world.addChild(level);
		rebuildBroadphase(world);
		expect(adapter.queryAABB(new Rect(380, 480, 40, 40))).toEqual([level]);
		level.body.getShape(0).isActive = false;
		expect(adapter.queryAABB(new Rect(380, 480, 40, 40))).toEqual([]);
	});

	it("skips kinematic decorations (no body, marked isKinematic=true)", () => {
		const dynamic = makeRectBody(world, 100, 100, 40, 40);
		// Plain decoration — has bounds but no body, default isKinematic=true.
		// `insertContainer` skips these so they never enter the broadphase
		// and queryAABB shouldn't see them.
		const decoration = new Renderable(120, 120, 40, 40);
		decoration.anchorPoint.set(0, 0);
		world.addChild(decoration);
		rebuildBroadphase(world);

		const hits = adapter.queryAABB(new Rect(80, 80, 100, 100));
		expect(hits).toContain(dynamic);
		expect(hits).not.toContain(decoration);
	});

	it("zero-sized query rect acts as a point query", () => {
		const box = makeRectBody(world, 100, 100, 50, 50);
		rebuildBroadphase(world);

		// Point inside the box → hit.
		expect(adapter.queryAABB(new Rect(120, 120, 0, 0))).toContain(box);
		// Point outside the box → no hit.
		expect(adapter.queryAABB(new Rect(300, 300, 0, 0))).not.toContain(box);
	});

	it("returns a fresh array (not the broadphase scratch) so callers can keep the result", () => {
		makeRectBody(world, 100, 100, 50, 50);
		rebuildBroadphase(world);

		const a = adapter.queryAABB(new Rect(80, 80, 100, 100));
		// A second query in the same frame must not mutate the first result.
		const b = adapter.queryAABB(new Rect(0, 0, 800, 600));
		expect(a).toHaveLength(1);
		expect(b).toHaveLength(1);
		expect(a).not.toBe(b);
	});

	it("is re-entrancy safe — a nested queryAABB during iteration of an outer one doesn't corrupt the outer", () => {
		// Three bodies in two distinct regions.
		const aBox = makeRectBody(world, 100, 100, 30, 30);
		const bBox = makeRectBody(world, 500, 500, 30, 30);
		const cBox = makeRectBody(world, 510, 510, 30, 30);
		rebuildBroadphase(world);

		const outer = adapter.queryAABB(new Rect(80, 80, 70, 70));
		expect(outer).toEqual([aBox]);

		// While "iterating" the outer result, fire a nested query in a
		// different region (mimics what would happen if a user called
		// queryAABB from inside an onCollisionStart handler dispatched
		// during the SAT detector's scratch walk).
		for (const r of outer) {
			const inner = adapter.queryAABB(new Rect(480, 480, 80, 80));
			expect(inner).toContain(bBox);
			expect(inner).toContain(cBox);
			// Outer must still refer to its own result, untouched.
			expect(outer).toEqual([aBox]);
			expect(r).toBe(aBox);
		}
	});
});
