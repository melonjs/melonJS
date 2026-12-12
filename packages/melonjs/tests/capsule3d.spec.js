/**
 * `Capsule3d` as a BODY shape, through the built-in 3D narrowphase (#1893).
 *
 * The built-in physics used to stand a capsule's bounding box in for it, so a
 * character rounded at both ends collided as a brick: it caught on corners it
 * should have slid round, and two of them touched a radius early on the
 * diagonal. A capsule in the built-in physics is upright, so its axis is a
 * vertical segment and the closest points against the other shapes that do
 * not turn (a sphere, a box, another capsule) are found one world axis at a
 * time. These are those three tests, exact.
 *
 * Two levels, as for the sphere: the tests themselves, then a real
 * `world.update()`, so that the pair table, the bounds pre-gate, the push-out
 * and the grounding are seen to work together.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
	axisPoint,
	closestAxisEdge,
	edgePoint,
} from "../src/geometries/closest3d.ts";
import {
	Application,
	Body,
	Box3d,
	BuiltinAdapter,
	boot,
	Capsule3d,
	collision,
	Ellipse,
	Rect,
	Renderable,
	Sphere,
	Vector2d,
	video,
	World,
} from "../src/index.js";
import { resetWarnOnce } from "../src/lang/console.js";
import {
	testBox3dCapsule3d,
	testCapsule3dBox3d,
	testCapsule3dCapsule3d,
	testCapsule3dEllipse,
	testCapsule3dPolygon,
	testCapsule3dSphere,
	testEllipseCapsule3d,
	testPolygonCapsule3d,
	testSphereCapsule3d,
} from "../src/physics/builtin/3d/sat3d.ts";
import ResponseObject from "../src/physics/response.js";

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

/** a renderable at a position, as the narrowphase reads one */
function at(x, y, z) {
	const r = new Renderable(x, y, 0, 0);
	r.anchorPoint.set(0, 0);
	r.pos.set(x, y, z);
	r.ancestor = {
		getAbsolutePosition() {
			return { x: 0, y: 0, z: 0 };
		},
	};
	return r;
}

/** a renderable carrying one 3D body shape, added to the world */
function addBody(world, { x, y, z, shape, isStatic = false, type }) {
	const r = new Renderable(x, y, 2, 2);
	r.anchorPoint.set(0.5, 0.5);
	// what a Mesh is under a Camera3d: no anchor offset
	r.applyAnchorTransform = false;
	r.isKinematic = false;
	r.alwaysUpdate = true;
	r.body = new Body(r, shape);
	r.body.collisionType = type ?? collision.types.ENEMY_OBJECT;
	r.body.collisionMask = collision.types.ALL_OBJECT;
	r.body.isStatic = isStatic;
	r.body.gravityScale = 0;
	world.addChild(r, z);
	return r;
}

/** the contact of a response: its normal and its depth */
const contact = (res) => {
	return {
		x: res.overlapN.x,
		y: res.overlapN.y,
		z: res.overlapNZ,
		depth: res.overlap,
	};
};

const expectContact = (res, x, y, z, depth) => {
	const c = contact(res);
	expect(c.x).toBeCloseTo(x, 5);
	expect(c.y).toBeCloseTo(y, 5);
	expect(c.z).toBeCloseTo(z, 5);
	expect(c.depth).toBeCloseTo(depth, 5);
	// the push-out is the normal times the depth, on all three axes
	expect(res.overlapV.x).toBeCloseTo(x * depth, 5);
	expect(res.overlapV.y).toBeCloseTo(y * depth, 5);
	expect(res.overlapZ).toBeCloseTo(z * depth, 5);
};

// radius 5, 40 tall: a straight part of 30, so 15 either side of the centre
const hero = () => {
	return new Capsule3d(0, 0, 0, 5, 40);
};

describe("Capsule3d against Capsule3d", () => {
	it("side by side: apart along the line between the two axes", () => {
		const res = new ResponseObject();
		// axes 8 apart on x, radii 5 and 5: overlapping by 2
		expect(
			testCapsule3dCapsule3d(at(0, 0, 0), hero(), at(8, 0, 0), hero(), res),
		).toBe(true);
		expectContact(res, 1, 0, 0, 2);
	});

	it("side by side at different heights: still level, while the straight parts overlap", () => {
		const res = new ResponseObject();
		// the second 20 lower: its straight part (5 to 35) still faces the
		// first's (-15 to 15), so the closest points share a height
		expect(
			testCapsule3dCapsule3d(at(0, 0, 0), hero(), at(0, 20, 8), hero(), res),
		).toBe(true);
		expectContact(res, 0, 0, 1, 2);
	});

	it("one on the other: apart along Y, end against end", () => {
		const res = new ResponseObject();
		// centres 38 apart: the two ends' centres are 8 apart, radii 5 and 5
		expect(
			testCapsule3dCapsule3d(at(0, 0, 0), hero(), at(0, 38, 0), hero(), res),
		).toBe(true);
		expectContact(res, 0, 1, 0, 2);
	});

	it("end against end off the axis: along the line between the two ends' centres", () => {
		const res = new ResponseObject();
		// the ends' centres are (6, 8, 0) apart: 10, exactly the two radii
		// less 0; move 3 closer on x for (3, 8, 0), 8.544 apart
		expect(
			testCapsule3dCapsule3d(at(0, 0, 0), hero(), at(3, 38, 0), hero(), res),
		).toBe(true);
		const d = Math.hypot(3, 8);
		expectContact(res, 3 / d, 8 / d, 0, 10 - d);
	});

	it("misses where the bounding boxes overlap: the corner a box has and a capsule has not", () => {
		// the ends' centres (8, 8, 0) apart: 11.3, more than the two radii,
		// though the two bounding boxes overlap by 2 on both axes
		expect(
			testCapsule3dCapsule3d(at(0, 0, 0), hero(), at(8, 38, 0), hero()),
		).toBe(false);
		// and on the diagonal of the ground plane: axes 11.3 apart
		expect(
			testCapsule3dCapsule3d(at(0, 0, 0), hero(), at(8, 0, 8), hero()),
		).toBe(false);
	});

	it("misses once apart, on each axis", () => {
		expect(
			testCapsule3dCapsule3d(at(0, 0, 0), hero(), at(10.01, 0, 0), hero()),
		).toBe(false);
		expect(
			testCapsule3dCapsule3d(at(0, 0, 0), hero(), at(0, 40.01, 0), hero()),
		).toBe(false);
		expect(
			testCapsule3dCapsule3d(at(0, 0, 0), hero(), at(0, 0, -10.01), hero()),
		).toBe(false);
	});

	it("one axis on the other: a direction is chosen, never a zero normal", () => {
		const res = new ResponseObject();
		expect(
			testCapsule3dCapsule3d(at(5, 5, 5), hero(), at(5, 9, 5), hero(), res),
		).toBe(true);
		expectContact(res, 1, 0, 0, 10);
	});

	it("says when one is inside the other", () => {
		const res = new ResponseObject();
		testCapsule3dCapsule3d(
			at(1, 2, 0),
			new Capsule3d(0, 0, 0, 2, 10),
			at(0, 0, 0),
			new Capsule3d(0, 0, 0, 8, 60),
			res,
		);
		expect(res.aInB).toBe(true);
		expect(res.bInA).toBe(false);
		// its end inside the other's rounded end: (1, 5 past) is 5.1 from
		// that end's centre, and the radii leave 6
		testCapsule3dCapsule3d(
			at(1, 24, 0),
			new Capsule3d(0, 0, 0, 2, 10),
			at(0, 0, 0),
			new Capsule3d(0, 0, 0, 8, 60),
			res.clear(),
		);
		expect(res.aInB).toBe(true);
		// 2 lower, and its end is 7.1 from it: touching still, not inside
		testCapsule3dCapsule3d(
			at(1, 26, 0),
			new Capsule3d(0, 0, 0, 2, 10),
			at(0, 0, 0),
			new Capsule3d(0, 0, 0, 8, 60),
			res.clear(),
		);
		expect(res.overlap).toBeGreaterThan(0);
		expect(res.aInB).toBe(false);
		// the other way round
		testCapsule3dCapsule3d(
			at(0, 0, 0),
			new Capsule3d(0, 0, 0, 8, 60),
			at(1, 2, 0),
			new Capsule3d(0, 0, 0, 2, 10),
			res.clear(),
		);
		expect(res.bInA).toBe(true);
		expect(res.aInB).toBe(false);
	});

	it("reads the shapes' own offsets", () => {
		const res = new ResponseObject();
		// both renderables at the origin, the shapes 8 apart on z
		expect(
			testCapsule3dCapsule3d(
				at(0, 0, 0),
				new Capsule3d(0, 0, 10, 5, 40),
				at(0, 0, 0),
				new Capsule3d(0, 0, 18, 5, 40),
				res,
			),
		).toBe(true);
		expectContact(res, 0, 0, 1, 2);
	});
});

describe("Capsule3d against Sphere", () => {
	it("beside the straight part: level, wherever the sphere is along it", () => {
		const res = new ResponseObject();
		// sphere of radius 4, 7 from the axis and 10 below the centre
		expect(
			testCapsule3dSphere(
				at(0, 0, 0),
				hero(),
				at(7, 10, 0),
				new Sphere(0, 0, 0, 4),
				res,
			),
		).toBe(true);
		expectContact(res, 1, 0, 0, 2);
	});

	it("past an end: round the end's centre", () => {
		const res = new ResponseObject();
		// 23 below the centre: 8 past the end's centre, radii 5 and 4
		expect(
			testCapsule3dSphere(
				at(0, 0, 0),
				hero(),
				at(0, 23, 0),
				new Sphere(0, 0, 0, 4),
				res,
			),
		).toBe(true);
		expectContact(res, 0, 1, 0, 1);
		// and off the axis: (0, 6, 6) from the end's centre
		expect(
			testCapsule3dSphere(
				at(0, 0, 0),
				hero(),
				at(0, 21, 6),
				new Sphere(0, 0, 0, 4),
				res.clear(),
			),
		).toBe(true);
		const d = Math.hypot(6, 6);
		expectContact(res, 0, 6 / d, 6 / d, 9 - d);
	});

	it("misses the corner of its bounding box", () => {
		// (5, 5) past the end's centre: 7.07 away, the radii reach 7
		expect(
			testCapsule3dSphere(
				at(0, 0, 0),
				hero(),
				at(5, 20, 0),
				new Sphere(0, 0, 0, 2),
			),
		).toBe(false);
	});

	it("the sphere's centre on the axis: a direction is chosen", () => {
		const res = new ResponseObject();
		expect(
			testCapsule3dSphere(
				at(0, 0, 0),
				hero(),
				at(0, -3, 0),
				new Sphere(0, 0, 0, 4),
				res,
			),
		).toBe(true);
		expectContact(res, 1, 0, 0, 9);
	});

	it("says which is inside which", () => {
		const res = new ResponseObject();
		testCapsule3dSphere(
			at(0, 0, 0),
			hero(),
			at(1, 5, 0),
			new Sphere(0, 0, 0, 2),
			res,
		);
		expect(res.bInA).toBe(true);
		expect(res.aInB).toBe(false);
		testCapsule3dSphere(
			at(0, 0, 0),
			hero(),
			at(0, 0, 0),
			new Sphere(0, 0, 0, 30),
			res.clear(),
		);
		expect(res.aInB).toBe(true);
		// its ends reach 20 from the centre: a sphere of 22 does not hold a
		// capsule whose surface reaches 20 + nothing sideways... but one of
		// 19 does not hold its ends
		testCapsule3dSphere(
			at(0, 0, 0),
			hero(),
			at(0, 0, 0),
			new Sphere(0, 0, 0, 19),
			res.clear(),
		);
		expect(res.aInB).toBe(false);
	});

	it("sphere first: the same contact, turned round", () => {
		const a = new ResponseObject();
		const b = new ResponseObject();
		const sphere = at(5, 20, 2);
		const capsule = at(0, 0, 0);
		testCapsule3dSphere(capsule, hero(), sphere, new Sphere(0, 0, 0, 4), a);
		testSphereCapsule3d(sphere, new Sphere(0, 0, 0, 4), capsule, hero(), b);
		expect(b.a).toBe(sphere);
		expect(b.b).toBe(capsule);
		expectContact(b, -a.overlapN.x, -a.overlapN.y, -a.overlapNZ, a.overlap);
		expect(b.aInB).toBe(a.bInA);
		expect(b.bInA).toBe(a.aInB);
	});
});

describe("Capsule3d against Box3d", () => {
	// a floor 400 × 10 × 400 whose top is at y = 25
	const floor = () => {
		return new Box3d(0, 0, 0, 400, 10, 400);
	};

	it("standing on a floor: up out of it, by how far the end has sunk", () => {
		const res = new ResponseObject();
		// centre at 7: the bottom of the capsule at 27, 2 into the floor
		expect(
			testCapsule3dBox3d(at(0, 7, 0), hero(), at(0, 30, 0), floor(), res),
		).toBe(true);
		// from the capsule toward the box: down, Y being down
		expectContact(res, 0, 1, 0, 2);
	});

	it("against a wall: level, while the straight part faces it", () => {
		const res = new ResponseObject();
		// a wall whose face is at x = 15, the capsule's side at 16
		expect(
			testCapsule3dBox3d(
				at(11, -30, 0),
				hero(),
				at(20, 0, 0),
				new Box3d(0, 0, 0, 10, 200, 200),
				res,
			),
		).toBe(true);
		expectContact(res, 1, 0, 0, 1);
	});

	it("round the upright edge of a wall: the corner a box catches on", () => {
		const res = new ResponseObject();
		// the edge at (15, 15) in the ground plane, the axis (3, 3) from it
		const wall = new Box3d(0, 0, 0, 10, 200, 10);
		expect(
			testCapsule3dBox3d(at(12, 0, 12), hero(), at(20, 0, 20), wall, res),
		).toBe(true);
		const d = Math.hypot(3, 3);
		expectContact(res, 3 / d, 0, 3 / d, 5 - d);
		// (4, 4) from it: 5.66 away, clear, where its bounding box still
		// overlaps the wall by 1 on both axes
		expect(testCapsule3dBox3d(at(11, 0, 11), hero(), at(20, 0, 20), wall)).toBe(
			false,
		);
	});

	it("over the top edge of a step: round the end's centre", () => {
		const res = new ResponseObject();
		// a step whose top edge is at x = 10, y = 20; the end's centre at
		// (7, 16): (3, 4) from the edge, 5 away, the radius exactly; 1 closer
		const step = new Box3d(0, 0, 0, 20, 20, 200);
		expect(
			testCapsule3dBox3d(at(7.6, 1.8, 0), hero(), at(20, 30, 0), step, res),
		).toBe(true);
		// the end's centre is at (7.6, 16.8): (2.4, 3.2) from the edge, 4 away
		expectContact(res, 0.6, 0.8, 0, 1);
	});

	it("misses once clear, on each axis", () => {
		expect(
			testCapsule3dBox3d(at(0, 4.99, 0), hero(), at(0, 30, 0), floor()),
		).toBe(false);
		expect(
			testCapsule3dBox3d(
				at(9.99, 0, 0),
				hero(),
				at(20, 0, 0),
				new Box3d(0, 0, 0, 10, 200, 200),
			),
		).toBe(false);
		expect(
			testCapsule3dBox3d(
				at(0, 0, -9.99),
				hero(),
				at(0, 0, -19.98),
				new Box3d(0, 0, 0, 200, 200, 10),
			),
		).toBe(true);
		expect(
			testCapsule3dBox3d(
				at(0, 0, -9.99),
				hero(),
				at(0, 0, -20.02),
				new Box3d(0, 0, 0, 200, 200, 10),
			),
		).toBe(false);
	});

	it("the axis through the box: out through the nearest face", () => {
		const res = new ResponseObject();
		const box = new Box3d(0, 0, 0, 20, 80, 60);
		// 4 right of the centre: 6 to the x face, further to the others
		expect(testCapsule3dBox3d(at(4, 0, 0), hero(), at(0, 0, 0), box, res)).toBe(
			true,
		);
		// the capsule leaves by +x, so the normal toward the box is -x
		expectContact(res, -1, 0, 0, 11);
		// a tall thin capsule low in a slab: out through the top
		const slab = new Box3d(0, 0, 0, 400, 20, 400);
		expect(
			testCapsule3dBox3d(at(0, -12, 0), hero(), at(0, 0, 0), slab, res.clear()),
		).toBe(true);
		// 12 above the centre, the straight part reaching into the slab: 10
		// + 15 - 12 = 13 to the top face, plus the radius
		expectContact(res, 0, 1, 0, 18);
	});

	it("says which is inside which", () => {
		const res = new ResponseObject();
		testCapsule3dBox3d(
			at(0, 0, 0),
			hero(),
			at(0, 0, 0),
			new Box3d(0, 0, 0, 20, 60, 20),
			res,
		);
		expect(res.aInB).toBe(true);
		expect(res.bInA).toBe(false);
		testCapsule3dBox3d(
			at(0, 0, 0),
			hero(),
			at(0, 10, 0),
			new Box3d(0, 0, 0, 4, 8, 4),
			res.clear(),
		);
		expect(res.bInA).toBe(true);
		expect(res.aInB).toBe(false);
	});

	it("box first: the same contact, turned round", () => {
		const a = new ResponseObject();
		const b = new ResponseObject();
		const capsule = at(12, 3, 12);
		const wall = at(20, 0, 20);
		const box = new Box3d(0, 0, 0, 10, 200, 10);
		testCapsule3dBox3d(capsule, hero(), wall, box, a);
		testBox3dCapsule3d(wall, box, capsule, hero(), b);
		expect(b.a).toBe(wall);
		expect(b.b).toBe(capsule);
		expectContact(b, -a.overlapN.x, -a.overlapN.y, -a.overlapNZ, a.overlap);
		expect(b.aInB).toBe(a.bInA);
		expect(b.bInA).toBe(a.aInB);
	});
});

describe("Capsule3d against the planar shapes", () => {
	// a planar shape has no depth: the pair is the 2D test on the capsule's
	// bounding rectangle, as it was when its bounding box stood in for it

	it("collides with a rectangle as its bounding rectangle, with no depth in the result", () => {
		const res = new ResponseObject();
		// the capsule's rectangle spans x 30..40, y 0..40; the rect x 0..32
		expect(
			testCapsule3dPolygon(
				at(35, 20, 0),
				hero(),
				at(0, 0, 0),
				new Rect(0, 0, 32, 40).toPolygon(),
				res,
			),
		).toBe(true);
		expect(res.overlap).toBeCloseTo(2, 5);
		expect(res.overlapN.x).toBeCloseTo(-1, 5);
		expect(res.overlapZ).toBe(0);
		expect(res.overlapNZ).toBe(0);
	});

	it("is unbounded along Z", () => {
		expect(
			testCapsule3dPolygon(
				at(35, 20, 900),
				hero(),
				at(0, 0, 0),
				new Rect(0, 0, 32, 40).toPolygon(),
			),
		).toBe(true);
	});

	it("polygon first: the same contact, turned round", () => {
		const a = new ResponseObject();
		const b = new ResponseObject();
		const poly = new Rect(0, 0, 32, 40).toPolygon();
		testCapsule3dPolygon(at(35, 20, 0), hero(), at(0, 0, 0), poly, a);
		testPolygonCapsule3d(at(0, 0, 0), poly, at(35, 20, 0), hero(), b);
		expect(b.overlap).toBeCloseTo(a.overlap, 5);
		expect(b.overlapN.x).toBeCloseTo(-a.overlapN.x, 5);
	});

	it("collides with an ellipse, either way round", () => {
		// a circle of radius 10 centred 13 right of the rectangle's edge...
		// the capsule's rectangle spans x -5..5; the circle reaches x 3
		const circle = new Ellipse(0, 0, 20, 20);
		expect(
			testCapsule3dEllipse(at(0, 0, 0), hero(), at(13, 0, 0), circle),
		).toBe(true);
		expect(
			testEllipseCapsule3d(at(13, 0, 0), circle, at(0, 0, 0), hero()),
		).toBe(true);
		expect(
			testCapsule3dEllipse(at(0, 0, 0), hero(), at(15.5, 0, 0), circle),
		).toBe(false);
	});

	it("follows a capsule that is changed afterwards", () => {
		const capsule = hero();
		const poly = new Rect(0, 0, 32, 40).toPolygon();
		expect(
			testCapsule3dPolygon(at(40, 20, 0), capsule, at(0, 0, 0), poly),
		).toBe(false);
		capsule.radius = 10;
		expect(
			testCapsule3dPolygon(at(40, 20, 0), capsule, at(0, 0, 0), poly),
		).toBe(true);
	});
});

describe("Capsule3d as a body shape", () => {
	const holder = () => {
		const r = new Renderable(0, 0, 10, 10);
		r.isKinematic = false;
		return r;
	};

	it("is kept as itself, with its collision settings, and says nothing", () => {
		resetWarnOnce();
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const shape = new Capsule3d(3, 4, 5, 5, 40);
		shape.collisionType = collision.types.ENEMY_OBJECT;
		shape.isTrigger = true;
		const body = new Body(holder(), shape);
		expect(body.shapes).toEqual([shape]);
		expect(body.shapes[0]).toBe(shape);
		expect(body.hasDepth).toBe(true);
		expect(shape.collisionType).toBe(collision.types.ENEMY_OBJECT);
		expect(shape.isTrigger).toBe(true);
		expect(warn).not.toHaveBeenCalled();
		warn.mockRestore();
	});

	it("gives the body its outline in X and Y", () => {
		const body = new Body(holder(), new Capsule3d(100, 50, 7, 5, 40));
		const b = body.getBounds();
		expect(b.min.x).toBeCloseTo(95, 5);
		expect(b.max.x).toBeCloseTo(105, 5);
		expect(b.min.y).toBeCloseTo(30, 5);
		expect(b.max.y).toBeCloseTo(70, 5);
	});

	it("is added once, removed, and rebuilt with the other shapes", () => {
		const capsule = hero();
		const body = new Body(holder(), capsule);
		body.addShape(new Box3d(40, 0, 0, 10, 10, 10));
		body.addShape(new Sphere(-40, 0, 0, 5));
		expect(body.shapes.length).toBe(3);
		// removing the box rebuilds the bounds from the two that are left
		expect(body.removeShapeAt(1)).toBe(2);
		expect(body.shapes[0]).toBe(capsule);
		expect(body.hasDepth).toBe(true);
		const b = body.getBounds();
		expect(b.max.x).toBeCloseTo(5, 5);
		expect(b.min.x).toBeCloseTo(-45, 5);
		expect(body.removeShape(capsule)).toBe(1);
		expect(() => {
			body.destroy();
		}).not.toThrow();
	});

	it("is drawn by the debug overlay, stroked and filled", () => {
		expect(() => {
			app.renderer.stroke(hero());
			app.renderer.stroke(hero(), true);
		}).not.toThrow();
	});

	it("is stroked as its outline in X and Y: a rectangle rounded by its radius", () => {
		const renderer = app.renderer;
		const spies = {};
		for (const name of [
			"strokeRoundRect",
			"fillRoundRect",
			"strokeRect",
			"fillRect",
			"strokeEllipse",
			"fillEllipse",
			"strokePolygon",
			"fillPolygon",
		]) {
			spies[name] = vi.spyOn(renderer, name).mockImplementation(() => {});
		}
		const calls = () => {
			return Object.fromEntries(
				Object.entries(spies)
					.filter(([, spy]) => {
						return spy.mock.calls.length > 0;
					})
					.map(([name, spy]) => {
						return [name, spy.mock.calls];
					}),
			);
		};
		const clear = () => {
			for (const spy of Object.values(spies)) {
				spy.mockClear();
			}
		};
		try {
			// centred on (30, 40), radius 10 and 60 tall: x 20..40, y 10..70,
			// wherever it is in depth
			const capsule = new Capsule3d(30, 40, 500, 10, 60);
			renderer.stroke(capsule);
			expect(calls()).toEqual({ strokeRoundRect: [[20, 10, 20, 60, 10]] });
			clear();
			renderer.stroke(capsule, true);
			expect(calls()).toEqual({ fillRoundRect: [[20, 10, 20, 60, 10]] });
			clear();
			// a radius given negative is its size all the same
			renderer.stroke(new Capsule3d(0, 0, 0, -5, 40));
			expect(calls()).toEqual({ strokeRoundRect: [[-5, -20, 10, 40, 5]] });
			clear();
			// no straight part left: a circle, as a sphere is
			renderer.stroke(new Capsule3d(0, 0, 0, 8, 16));
			expect(calls()).toEqual({ strokeRoundRect: [[-8, -8, 16, 16, 8]] });
		} finally {
			for (const spy of Object.values(spies)) {
				spy.mockRestore();
			}
		}
	});
});

describe("Capsule3d through a world step", () => {
	let world;

	beforeEach(() => {
		world = new World(0, 0, 800, 600);
		world.sortOn = "depth";
	});

	it("is pushed out of a static capsule along z", () => {
		addBody(world, {
			x: 100,
			y: 100,
			z: 200,
			shape: hero(),
			isStatic: true,
			type: collision.types.WORLD_SHAPE,
		});
		const mover = addBody(world, {
			x: 100,
			y: 100,
			z: 193,
			shape: hero(),
			type: collision.types.PLAYER_OBJECT,
		});
		world.update(16);
		// 3 into it along z, and nowhere else to go
		expect(mover.pos.z).toBeCloseTo(190, 3);
		expect(mover.pos.x).toBeCloseTo(100, 3);
		expect(mover.pos.y).toBeCloseTo(100, 3);
	});

	it("is pushed out of a Box3d wall, and a sphere out of a capsule", () => {
		addBody(world, {
			x: 300,
			y: 100,
			z: 0,
			shape: new Box3d(0, 0, 0, 20, 200, 200),
			isStatic: true,
			type: collision.types.WORLD_SHAPE,
		});
		const walker = addBody(world, {
			x: 287,
			y: 100,
			z: 0,
			shape: hero(),
			type: collision.types.PLAYER_OBJECT,
		});
		addBody(world, {
			x: 500,
			y: 100,
			z: 0,
			shape: hero(),
			isStatic: true,
			type: collision.types.WORLD_SHAPE,
		});
		const ball = addBody(world, {
			x: 507,
			y: 110,
			z: 0,
			shape: new Sphere(0, 0, 0, 4),
			type: collision.types.PLAYER_OBJECT,
		});
		world.update(16);
		// the wall's face is at 290, the capsule's radius 5
		expect(walker.pos.x).toBeCloseTo(285, 3);
		// the ball beside the straight part: out to 9 from the axis, level
		expect(ball.pos.x).toBeCloseTo(509, 3);
		expect(ball.pos.y).toBeCloseTo(110, 3);
	});

	it("slides round the upright edge of a wall instead of catching on it", () => {
		// a pillar 20 × 20 in the ground plane, and a capsule pressed against
		// its corner, moving along +x: a box would stop dead on the corner
		addBody(world, {
			x: 300,
			y: 100,
			z: 100,
			shape: new Box3d(0, 0, 0, 20, 200, 20),
			isStatic: true,
			type: collision.types.WORLD_SHAPE,
		});
		// the corner is at (290, 90); the axis (2, 3) outside it
		const walker = addBody(world, {
			x: 288,
			y: 100,
			z: 87,
			shape: hero(),
			type: collision.types.PLAYER_OBJECT,
		});
		world.update(16);
		// pushed out along the line from the corner to the axis, to 5 from it
		const dx = walker.pos.x - 290;
		const dz = walker.pos.z - 90;
		expect(Math.hypot(dx, dz)).toBeCloseTo(5, 3);
		// on both axes at once: neither is left where it was
		expect(walker.pos.x).toBeLessThan(288);
		expect(walker.pos.z).toBeLessThan(87);
	});

	it("does not collide across depth", () => {
		addBody(world, {
			x: 100,
			y: 100,
			z: 0,
			shape: hero(),
			isStatic: true,
			type: collision.types.WORLD_SHAPE,
		});
		const far = addBody(world, {
			x: 100,
			y: 100,
			z: 11,
			shape: hero(),
			type: collision.types.PLAYER_OBJECT,
		});
		world.update(16);
		expect(far.pos.z).toBe(11);
		expect(far.pos.x).toBe(100);
	});
});

describe("Capsule3d under gravity", () => {
	it("falls onto a Box3d floor, rests on its end, and is grounded", () => {
		const adapter = new BuiltinAdapter({ gravity: new Vector2d(0, 1) });
		const world = new World(0, 0, 800, 600, adapter);
		world.sortOn = "depth";

		const floor = new Renderable(0, 0, 400, 20);
		floor.applyAnchorTransform = false;
		floor.bodyDef = {
			type: "static",
			shapes: [new Box3d(0, 0, 0, 400, 20, 400)],
		};
		world.addChild(floor, 0);
		floor.pos.set(200, 300, 0);

		const walker = new Renderable(0, 0, 10, 40);
		walker.applyAnchorTransform = false;
		walker.alwaysUpdate = true;
		walker.bodyDef = {
			type: "dynamic",
			shapes: [hero()],
			maxVelocity: { x: 6, y: 6 },
		};
		world.addChild(walker, 0);
		walker.pos.set(200, 200, 0);

		expect(adapter.isGrounded(walker)).toBe(false);
		for (let i = 0; i < 240; i++) {
			world.update(1000 / 60);
		}
		// the floor's top is at 290 and the capsule is 40 tall: its centre
		// rests 20 above, give or take what gravity sinks it in one step
		expect(walker.pos.y).toBeGreaterThan(268);
		expect(walker.pos.y).toBeLessThanOrEqual(270.5);
		expect(adapter.isGrounded(walker)).toBe(true);
	});

	it("is not grounded by a wall it leans on", () => {
		const adapter = new BuiltinAdapter({ gravity: new Vector2d(0, 0) });
		const world = new World(0, 0, 800, 600, adapter);
		world.sortOn = "depth";
		const wall = new Renderable(0, 0, 20, 200);
		wall.applyAnchorTransform = false;
		wall.bodyDef = {
			type: "static",
			shapes: [new Box3d(0, 0, 0, 20, 200, 200)],
		};
		world.addChild(wall, 0);
		wall.pos.set(300, 100, 0);
		const walker = new Renderable(0, 0, 10, 40);
		walker.applyAnchorTransform = false;
		walker.alwaysUpdate = true;
		walker.bodyDef = { type: "dynamic", shapes: [hero()] };
		world.addChild(walker, 0);
		walker.pos.set(287, 100, 0);
		world.update(16);
		expect(walker.pos.x).toBeCloseTo(285, 3);
		expect(adapter.isGrounded(walker)).toBe(false);
	});
});

describe("Capsule3d under a ceiling", () => {
	it("jumping into a Box3d ceiling: pushed back down, its rise stopped, and not grounded", () => {
		const adapter = new BuiltinAdapter({ gravity: new Vector2d(0, 1) });
		const world = new World(0, 0, 800, 600, adapter);
		world.sortOn = "depth";
		// a slab 400 × 20 × 400 centred at a height
		const slab = (y) => {
			const r = new Renderable(0, 0, 400, 20);
			r.applyAnchorTransform = false;
			r.bodyDef = {
				type: "static",
				shapes: [new Box3d(0, 0, 0, 400, 20, 400)],
			};
			world.addChild(r, 0);
			r.pos.set(200, y, 0);
			return r;
		};
		// the floor's top is at 290, the ceiling's underside at 200
		slab(300);
		const ceiling = slab(190);

		const walker = new Renderable(0, 0, 10, 40);
		walker.applyAnchorTransform = false;
		walker.alwaysUpdate = true;
		walker.bodyDef = {
			type: "dynamic",
			shapes: [hero()],
			maxVelocity: { x: 6, y: 12 },
		};
		world.addChild(walker, 0);
		walker.pos.set(200, 260, 0);
		for (let i = 0; i < 60; i++) {
			world.update(1000 / 60);
		}
		// at rest: 40 tall, its head at 250, 50 under the ceiling
		expect(walker.pos.y).toBeCloseTo(270, 0);
		expect(adapter.isGrounded(walker)).toBe(true);

		const bumps = [];
		walker.onCollisionActive = (response, other) => {
			if (other === ceiling) {
				bumps.push({ ny: response.normal.y, depth: response.depth });
			}
		};
		// a jump of 66 with nothing over it: 11, 10, 9... a step
		walker.body.vel.y = -12;
		walker.body.jumping = true;
		let highest = Infinity;
		let grounded = 0;
		let bumpedAt = -1;
		for (let i = 0; i < 12 && bumpedAt < 0; i++) {
			world.update(1000 / 60);
			highest = Math.min(highest, walker.pos.y);
			if (adapter.isGrounded(walker)) {
				grounded++;
			}
			if (bumps.length > 0) {
				bumpedAt = i;
			}
		}
		// its head met the ceiling on the sixth step, still going up
		expect(bumpedAt).toBe(5);
		expect(bumps).toHaveLength(1);
		// the way out is down (Y is down), by how far the head went in
		expect(bumps[0].ny).toBeCloseTo(1, 6);
		expect(bumps[0].depth).toBeCloseTo(1, 3);
		// put back under it: its head at the underside, and never higher
		expect(walker.pos.y).toBeCloseTo(220, 3);
		expect(highest).toBeCloseTo(220, 3);
		// the rise is stopped there, not carried on or turned into a bounce
		expect(walker.body.vel.y).toBe(0);
		expect(walker.body.velZ).toBe(0);
		// a ceiling is no ground, and the jump is over: it falls
		expect(grounded).toBe(0);
		expect(walker.body.jumping).toBe(false);
		expect(walker.body.falling).toBe(true);

		// and it comes back down to the floor
		let down = 0;
		for (let i = 0; i < 60; i++) {
			world.update(1000 / 60);
			highest = Math.min(highest, walker.pos.y);
			if (adapter.isGrounded(walker)) {
				down++;
			}
		}
		expect(highest).toBeCloseTo(220, 3);
		expect(walker.pos.y).toBeCloseTo(270, 0);
		expect(down).toBeGreaterThan(40);
		expect(adapter.isGrounded(walker)).toBe(true);
	});

	it("a sphere and a box over a capsule's head: the contact points up, either way round", () => {
		const res = new ResponseObject();
		// a sphere of radius 4, 23 over the centre: 8 over the top end's
		// centre, the radii 5 and 4
		expect(
			testCapsule3dSphere(
				at(0, 0, 0),
				hero(),
				at(0, -23, 0),
				new Sphere(0, 0, 0, 4),
				res,
			),
		).toBe(true);
		// from the capsule toward the sphere: up, which is -Y
		expectContact(res, 0, -1, 0, 1);
		expect(
			testSphereCapsule3d(
				at(0, -23, 0),
				new Sphere(0, 0, 0, 4),
				at(0, 0, 0),
				hero(),
				res.clear(),
			),
		).toBe(true);
		expectContact(res, 0, 1, 0, 1);

		// a slab whose underside is 2 into the capsule's head
		const slab = new Box3d(0, 0, 0, 400, 10, 400);
		expect(
			testCapsule3dBox3d(at(0, 0, 0), hero(), at(0, -23, 0), slab, res.clear()),
		).toBe(true);
		expectContact(res, 0, -1, 0, 2);
		expect(
			testBox3dCapsule3d(at(0, -23, 0), slab, at(0, 0, 0), hero(), res.clear()),
		).toBe(true);
		expectContact(res, 0, 1, 0, 2);
		// and off the axis, round the top end: the sphere (3, -4) from its
		// centre, 5 away, the radii 5 and 4
		expect(
			testCapsule3dSphere(
				at(0, 0, 0),
				hero(),
				at(3, -19, 0),
				new Sphere(0, 0, 0, 4),
				res.clear(),
			),
		).toBe(true);
		expectContact(res, 0.6, -0.8, 0, 4);

		// another capsule standing on its head: the ends' centres 8 apart
		expect(
			testCapsule3dCapsule3d(
				at(0, 0, 0),
				hero(),
				at(0, -38, 0),
				hero(),
				res.clear(),
			),
		).toBe(true);
		expectContact(res, 0, -1, 0, 2);
	});
});

describe("Capsule3d and the ray casts", () => {
	let world;

	const worldWith = (shape, { x = 400, y = 300, z = 100 } = {}) => {
		world = new World(0, 0, 800, 600);
		world.sortOn = "depth";
		const target = addBody(world, { x, y, z, shape });
		world.update(16);
		return target;
	};

	it("raycast3d meets it at its bounding box, over its whole height", () => {
		const target = worldWith(hero());
		// down the z axis, 18 below the centre: past the straight part's end
		// on a sphere of the same radius, still inside the capsule's box
		const hit = world.adapter.raycast3d(
			{ x: 400, y: 318, z: 0 },
			{ x: 400, y: 318, z: 400 },
		);
		expect(hit).not.toBeNull();
		expect(hit.renderable).toBe(target);
		expect(hit.point.z).toBeCloseTo(95, 4);
		// and misses above its top
		expect(
			world.adapter.raycast3d(
				{ x: 400, y: 279, z: 0 },
				{ x: 400, y: 279, z: 400 },
			),
		).toBeNull();
	});
});

describe("Capsule3d: the closest points of its axis and a mesh edge", () => {
	// an upright axis from y = 0 to 1, and a level edge across it at half its
	// height, a tenth in front: the closest points are the middle of the axis
	// and the point of the edge in front of it. Shrunk, the answer shrinks
	// with it: a small capsule or a small mesh is not taken for parallel to
	// the edge, nor its edge for a point.
	for (const scale of [1, 1e-4, 1e-7]) {
		it(`at ${scale}`, () => {
			const v = [-1, 0.5, 0.1, 1, 0.5, 0.1].map((c) => {
				return c * scale;
			});
			const d2 = closestAxisEdge(0, 0, scale, 0, v, 0, 3);
			expect(d2 / (scale * scale)).toBeCloseTo(0.01, 6);
			expect(axisPoint[1] / scale).toBeCloseTo(0.5, 6);
			expect(edgePoint[0] / scale).toBeCloseTo(0, 6);
			expect(edgePoint[2] / scale).toBeCloseTo(0.1, 6);
		});
	}
});
