/**
 * A sphere and an upright capsule on a `TriangleMesh3d`, through the built-in
 * physics (#1893): a character on a level.
 *
 * The built-in used to stand a mesh's bounding box in for it, so a level
 * loaded from a model was one big box and nothing could walk on it. A mesh is
 * now resolved triangle by triangle against the two shapes a character is
 * made of. One pair touches in several places at once (a floor and two walls
 * in a corner), which the rest of the built-in never does, so this is also
 * where the push-out is the sum of several contacts, where a floor is told
 * from a wall by its angle, and where a body is held still on a slope.
 *
 * Two levels: the tests themselves, on meshes small enough to work out by
 * hand, then a real `world.update()` with gravity, for what the ticket asks:
 * land, walk up a ramp, stop against a wall, cross a seam without a bump.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { treeOf } from "../src/geometries/meshtree.ts";
import {
	Application,
	Body,
	Box3d,
	BuiltinAdapter,
	boot,
	Capsule3d,
	collision,
	Matrix3d,
	Renderable,
	Sphere,
	TriangleMesh3d,
	Vector2d,
	Vector3d,
	video,
	World,
} from "../src/index.js";
import { resetWarnOnce } from "../src/lang/console.ts";
import {
	collectContacts,
	contacts,
	STRIDE,
	TRIANGLE,
} from "../src/physics/builtin/3d/contacts.ts";
import {
	testBox3dTriangleMesh3d,
	testCapsule3dTriangleMesh3d,
	testSphereTriangleMesh3d,
	testTriangleMesh3dCapsule3d,
	testTriangleMesh3dSphere,
} from "../src/physics/builtin/3d/sat3d.ts";
import { FLOOR_NORMAL_UP } from "../src/physics/builtin/3d/shared.ts";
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

// Y is down: a floor faces -Y. Four corners in this order, cut in two along
// the diagonal from the first to the third, face up (or toward -X for a wall
// listed from the ground up).
const QUAD = [0, 1, 2, 0, 2, 3];

/** a level floor at y = 0, 400 × 400, facing up */
const floor = () => {
	return new TriangleMesh3d(
		[-200, 0, -200, 200, 0, -200, 200, 0, 200, -200, 0, 200],
		QUAD,
	);
};

/** a slope rising toward +x by `degrees`, through the origin, facing up */
const slope = (degrees) => {
	const rise = 200 * Math.tan((degrees * Math.PI) / 180);
	return new TriangleMesh3d(
		[-200, rise, -200, 200, -rise, -200, 200, -rise, 200, -200, rise, 200],
		QUAD,
	);
};

/** a floor at y = 0 and a wall at x = 100 facing -x, in one mesh */
const corner = () => {
	return new TriangleMesh3d(
		[
			-200, 0, -200, 200, 0, -200, 200, 0, 200, -200, 0, 200,
			// the wall, from the ground up
			100, 0, -200, 100, -300, -200, 100, -300, 200, 100, 0, 200,
		],
		[...QUAD, 4, 5, 6, 4, 6, 7],
	);
};

const ball = () => {
	return new Sphere(0, 0, 0, 10);
};

// radius 10, 60 tall: a straight part of 40, 20 either side of the centre
const hero = () => {
	return new Capsule3d(0, 0, 0, 10, 60);
};

/** the whole push-out of a response, as the body is moved: `-overlapV` */
const pushOut = (res) => {
	return { x: -res.overlapV.x, y: -res.overlapV.y, z: -res.overlapZ };
};

const expectPush = (res, x, y, z) => {
	const p = pushOut(res);
	expect(p.x).toBeCloseTo(x, 5);
	expect(p.y).toBeCloseTo(y, 5);
	expect(p.z).toBeCloseTo(z, 5);
	expect(res.overlap).toBeCloseTo(Math.hypot(x, y, z), 5);
};

/** the directions a response says the body was stopped along, A toward B */
const stops = (res) => {
	const list = [];
	for (const normal of res.contactNormals) {
		list.push([normal.x, normal.y, normal.z]);
	}
	return list;
};

describe("Sphere against TriangleMesh3d", () => {
	it("on a floor: straight up out of it, and it is a floor", () => {
		const res = new ResponseObject();
		// the centre 8 above the floor, radius 10: 2 into it
		expect(
			testSphereTriangleMesh3d(
				at(30, -8, -40),
				ball(),
				at(0, 0, 0),
				floor(),
				res,
			),
		).toBe(true);
		expectPush(res, 0, -2, 0);
		// the normal runs from the sphere toward the mesh: down
		expect(res.overlapN.y).toBeCloseTo(1, 5);
		expect(res.grounded).toBe(true);
		expect(stops(res)).toEqual([[0, 1, 0]]);
		expect(res.aInB).toBe(false);
		expect(res.bInA).toBe(false);
	});

	it("misses above it, and past its edge", () => {
		expect(
			testSphereTriangleMesh3d(at(0, -10.01, 0), ball(), at(0, 0, 0), floor()),
		).toBe(false);
		expect(
			testSphereTriangleMesh3d(at(210.01, 0, 0), ball(), at(0, 0, 0), floor()),
		).toBe(false);
		// nowhere near: outside the grid altogether
		expect(
			testSphereTriangleMesh3d(
				at(5000, -5000, 5000),
				ball(),
				at(0, 0, 0),
				floor(),
			),
		).toBe(false);
	});

	it("is not stopped from behind, unless the mesh says so", () => {
		const mesh = floor();
		// the centre 5 under the floor
		expect(
			testSphereTriangleMesh3d(at(0, 5, 0), ball(), at(0, 0, 0), mesh),
		).toBe(false);
		mesh.backFaceCollision = true;
		const res = new ResponseObject();
		expect(
			testSphereTriangleMesh3d(at(0, 5, 0), ball(), at(0, 0, 0), mesh, res),
		).toBe(true);
		// out by the side it is on: down, 5 to go
		expectPush(res, 0, 5, 0);
		// a ceiling to it, not a floor
		expect(res.grounded).toBe(false);
	});

	it("its centre exactly on a triangle: out through the front, by its radius", () => {
		const res = new ResponseObject();
		// on the floor's plane: off the seam of its two triangles, and on it
		for (const [x, z] of [
			[50, -20],
			[-30, 110],
			[0, 0],
			[70, 70],
		]) {
			for (const twoSided of [false, true]) {
				const mesh = floor();
				mesh.backFaceCollision = twoSided;
				expect(
					testSphereTriangleMesh3d(
						at(x, 0, z),
						ball(),
						at(0, 0, 0),
						mesh,
						res.clear(),
					),
				).toBe(true);
				// neither in front nor behind: it is the front it leaves by
				expectPush(res, 0, -10, 0);
				expect(res.grounded).toBe(true);
				expect(stops(res)).toEqual([[0, 1, 0]]);
			}
		}
		// and on a wall's: out the way the wall faces, which is -x
		expect(
			testSphereTriangleMesh3d(
				at(100, -100, 30),
				ball(),
				at(0, 0, 0),
				corner(),
				res.clear(),
			),
		).toBe(true);
		expectPush(res, -10, 0, 0);
		expect(res.grounded).toBe(false);
		expect(res.contactNormals.length).toBe(1);
	});

	it("over the seam of two triangles: as on one, with no sideways nudge", () => {
		const res = new ResponseObject();
		// the diagonal runs from (-200, -200) to (200, 200): on it, beside
		// it, and across it
		for (const [x, z] of [
			[50, 50],
			[50, 49],
			[50, 51],
			[-120, -113],
		]) {
			expect(
				testSphereTriangleMesh3d(
					at(x, -9, z),
					ball(),
					at(0, 0, 0),
					floor(),
					res.clear(),
				),
			).toBe(true);
			expectPush(res, 0, -1, 0);
			expect(stops(res)).toEqual([[0, 1, 0]]);
		}
	});

	it("on a walkable slope: straight up, not along the slope", () => {
		const res = new ResponseObject();
		// 30°: the surface's normal is (-sin, -cos, 0); 2 into it along that
		const n = { x: -Math.sin(Math.PI / 6), y: -Math.cos(Math.PI / 6) };
		expect(
			testSphereTriangleMesh3d(
				at(n.x * 8, n.y * 8, 0),
				ball(),
				at(0, 0, 0),
				slope(30),
				res,
			),
		).toBe(true);
		// straight up, by what clears the surface: 2 / cos(30°)
		expectPush(res, 0, -2 / Math.cos(Math.PI / 6), 0);
		expect(res.grounded).toBe(true);
		// stopped along straight down, whatever the slope
		expect(stops(res)).toEqual([[0, 1, 0]]);
	});

	it("a slope of 45° is a floor, one of 50° is a wall", () => {
		const res = new ResponseObject();
		const onSlope = (degrees) => {
			const a = (degrees * Math.PI) / 180;
			return testSphereTriangleMesh3d(
				at(-Math.sin(a) * 8, -Math.cos(a) * 8, 0),
				ball(),
				at(0, 0, 0),
				slope(degrees),
				res.clear(),
			);
		};
		expect(onSlope(45)).toBe(true);
		expect(res.grounded).toBe(true);
		expect(pushOut(res).x).toBeCloseTo(0, 5);

		expect(onSlope(50)).toBe(true);
		expect(res.grounded).toBe(false);
		// along its normal: back down the slope as much as up
		const a = (50 * Math.PI) / 180;
		expectPush(res, -Math.sin(a) * 2, -Math.cos(a) * 2, 0);
		// the threshold, as the rest of the engine reads it
		expect(FLOOR_NORMAL_UP).toBeCloseTo(Math.cos(Math.PI / 4 + 0.01), 10);
	});

	describe.each([
		{
			name: "a sphere",
			shape: ball,
			half: 0,
			test: testSphereTriangleMesh3d,
		},
		{
			name: "a capsule",
			shape: hero,
			half: 20,
			test: testCapsule3dTriangleMesh3d,
		},
	])("the limit of a floor, for $name", ({ shape, half, test }) => {
		/** a slope rising toward +z by `degrees`, through the origin, facing up */
		const slopeInDepth = (degrees) => {
			const rise = 200 * Math.tan((degrees * Math.PI) / 180);
			return new TriangleMesh3d(
				[-200, rise, -200, 200, rise, -200, 200, -rise, 200, -200, -rise, 200],
				QUAD,
			);
		};

		it.each([
			{ way: "across the screen", mesh: slope, x: 1, z: 0 },
			{ way: "in depth", mesh: slopeInDepth, x: 0, z: 1 },
		])(
			"a slope of 44° $way is a floor, one of 46° is not",
			({ mesh, x, z }) => {
				const res = new ResponseObject();
				// its foot 2 into a slope of `degrees`, along the slope's normal
				const onSlope = (degrees) => {
					const a = (degrees * Math.PI) / 180;
					const out = -Math.sin(a) * 8;
					return test(
						at(out * x, -Math.cos(a) * 8 - half, out * z),
						shape(),
						at(0, 0, 0),
						mesh(degrees),
						res.clear(),
					);
				};
				// just under: a floor, and straight up out of it
				expect(onSlope(44)).toBe(true);
				expect(res.grounded).toBe(true);
				expectPush(res, 0, -2 / Math.cos((44 * Math.PI) / 180), 0);
				expect(stops(res)).toEqual([[0, 1, 0]]);

				// just over: not a floor, and out along its normal
				expect(onSlope(46)).toBe(true);
				expect(res.grounded).toBe(false);
				const a = (46 * Math.PI) / 180;
				expectPush(
					res,
					-Math.sin(a) * 2 * x,
					-Math.cos(a) * 2,
					-Math.sin(a) * 2 * z,
				);
				// stopped along the way into the slope, not straight down
				const [stop] = stops(res);
				expect(res.contactNormals.length).toBe(1);
				expect(stop[0]).toBeCloseTo(Math.sin(a) * x, 5);
				expect(stop[1]).toBeCloseTo(Math.cos(a), 5);
				expect(stop[2]).toBeCloseTo(Math.sin(a) * z, 5);
			},
		);
	});

	it("in a corner: out of the floor and out of the wall, and still on the floor", () => {
		const res = new ResponseObject();
		// 8 above the floor (2 in) and 5 from the wall (5 in)
		expect(
			testSphereTriangleMesh3d(
				at(95, -8, 0),
				ball(),
				at(0, 0, 0),
				corner(),
				res,
			),
		).toBe(true);
		expectPush(res, -5, -2, 0);
		// the one normal of the pair points between the two...
		expect(res.overlapN.x).toBeGreaterThan(0.9);
		// ...which is why the pair says it has a floor
		expect(res.grounded).toBe(true);
		// and what it was stopped along: the wall (deepest first), the floor
		expect(res.contactNormals.length).toBe(2);
		const [wall, ground] = stops(res);
		expect(wall[0]).toBeCloseTo(1, 5);
		expect(wall[1]).toBeCloseTo(0, 5);
		expect(ground).toEqual([0, 1, 0]);
	});

	it("against a wall alone: level, and no floor", () => {
		const res = new ResponseObject();
		expect(
			testSphereTriangleMesh3d(
				at(93, -100, 30),
				ball(),
				at(0, 0, 0),
				corner(),
				res,
			),
		).toBe(true);
		expectPush(res, -3, 0, 0);
		expect(res.grounded).toBe(false);
		expect(res.contactNormals.length).toBe(1);
	});

	it("touching without overlap: a contact, and nothing to move", () => {
		const res = new ResponseObject();
		expect(
			testSphereTriangleMesh3d(
				at(0, -10 + 1e-9, 0),
				ball(),
				at(0, 0, 0),
				floor(),
				res,
			),
		).toBe(true);
		expect(res.overlap).toBeCloseTo(0, 6);
		expect(res.overlapN.y).toBeCloseTo(1, 5);
		expect(res.grounded).toBe(true);
	});

	it("without a response: says whether they touch, and nothing else", () => {
		expect(
			testSphereTriangleMesh3d(at(0, -8, 0), ball(), at(0, 0, 0), floor()),
		).toBe(true);
	});

	it("reads where the mesh's body is, and the two shapes' own offsets", () => {
		const res = new ResponseObject();
		const mesh = floor();
		mesh.pos.set(1000, 50, -300);
		const sphere = new Sphere(5, 6, 7, 10);
		// the floor is at y = 500 + 50; the sphere's centre 9 above it
		expect(
			testSphereTriangleMesh3d(
				at(2000 - 5, 541 - 6, 0 - 7),
				sphere,
				at(1000, 500, 300),
				mesh,
				res,
			),
		).toBe(true);
		expectPush(res, 0, -1, 0);
	});

	it("mesh first: the same contact, turned round", () => {
		const a = new ResponseObject();
		const b = new ResponseObject();
		const body = at(95, -8, 0);
		const level = at(0, 0, 0);
		testSphereTriangleMesh3d(body, ball(), level, corner(), a);
		testTriangleMesh3dSphere(level, corner(), body, ball(), b);
		expect(b.a).toBe(level);
		expect(b.b).toBe(body);
		expect(b.overlap).toBeCloseTo(a.overlap, 9);
		expect(b.overlapN.x).toBeCloseTo(-a.overlapN.x, 9);
		expect(b.overlapN.y).toBeCloseTo(-a.overlapN.y, 9);
		expect(b.overlapV.x).toBeCloseTo(-a.overlapV.x, 9);
		expect(b.grounded).toBe(true);
		expect(b.contactNormals.length).toBe(a.contactNormals.length);
		stops(a).forEach((normal, i) => {
			normal.forEach((value, k) => {
				expect(stops(b)[i][k]).toBeCloseTo(-value, 9);
			});
		});
	});

	it("the stops are a list of vectors, the same ones for the next contact", () => {
		const res = new ResponseObject();
		const mesh = corner();
		// in the corner: the floor and the wall
		testSphereTriangleMesh3d(at(92, -8, 0), ball(), at(0, 0, 0), mesh, res);
		expect(res.contactNormals).toHaveLength(2);
		for (const normal of res.contactNormals) {
			expect(normal).toBeInstanceOf(Vector3d);
			expect(normal.length()).toBeCloseTo(1, 9);
		}
		const [first, second] = res.contactNormals;
		const kept = first.clone();
		// cleared: none, and the list is the same list
		const list = res.contactNormals;
		expect(res.clear().contactNormals).toBe(list);
		expect(list).toHaveLength(0);
		// against the wall alone, mesh first: one, turned round, and written
		// into the vector the first of the last contact was in
		testTriangleMesh3dSphere(at(0, 0, 0), mesh, at(92, -150, 0), ball(), res);
		expect(res.contactNormals).toHaveLength(1);
		expect(res.contactNormals[0]).toBe(first);
		expect([first.x, first.y, first.z]).toEqual([-1, 0, 0]);
		// what was copied is what it was; what was only held is not
		expect([kept.x, kept.y, kept.z]).not.toEqual([-1, 0, 0]);
		// and no third vector was made for it
		testSphereTriangleMesh3d(
			at(92, -8, 0),
			ball(),
			at(0, 0, 0),
			mesh,
			res.clear(),
		);
		expect(res.contactNormals[0]).toBe(first);
		expect(res.contactNormals[1]).toBe(second);
	});

	it("a response cleared for the next pair forgets the floor and the stops", () => {
		const res = new ResponseObject();
		testSphereTriangleMesh3d(at(95, -8, 0), ball(), at(0, 0, 0), corner(), res);
		res.clear();
		expect(res.grounded).toBe(false);
		expect(res.contactNormals.length).toBe(0);
	});
});

describe("Capsule3d against TriangleMesh3d", () => {
	it("standing on a floor: up by how far its end has sunk", () => {
		const res = new ResponseObject();
		// centre 28 above: its lower end's centre 8 above, radius 10
		expect(
			testCapsule3dTriangleMesh3d(
				at(0, -28, 0),
				hero(),
				at(0, 0, 0),
				floor(),
				res,
			),
		).toBe(true);
		expectPush(res, 0, -2, 0);
		expect(res.grounded).toBe(true);
	});

	it("its axis through the floor: out by the radius and by what is under", () => {
		const res = new ResponseObject();
		// centre 15 above: the lower end's centre 5 under the floor
		expect(
			testCapsule3dTriangleMesh3d(
				at(0, -15, 0),
				hero(),
				at(0, 0, 0),
				floor(),
				res,
			),
		).toBe(true);
		expectPush(res, 0, -15, 0);
		expect(res.grounded).toBe(true);
	});

	it("against a wall: level, by its straight part", () => {
		const res = new ResponseObject();
		expect(
			testCapsule3dTriangleMesh3d(
				at(96, -150, 0),
				hero(),
				at(0, 0, 0),
				corner(),
				res,
			),
		).toBe(true);
		expectPush(res, -6, 0, 0);
		expect(res.grounded).toBe(false);
	});

	it("in a corner: floor and wall together", () => {
		const res = new ResponseObject();
		expect(
			testCapsule3dTriangleMesh3d(
				at(95, -28, 0),
				hero(),
				at(0, 0, 0),
				corner(),
				res,
			),
		).toBe(true);
		expectPush(res, -5, -2, 0);
		expect(res.grounded).toBe(true);
		expect(res.contactNormals.length).toBe(2);
	});

	it("over the top edge of a wall: round its end, off the edge", () => {
		const res = new ResponseObject();
		// the wall's top edge is at x = 100, y = -300; the lower end's
		// centre at (94, -308): (-6, -8) from it, 10 away exactly; 1 closer
		expect(
			testCapsule3dTriangleMesh3d(
				at(94.6, -327.2, 0),
				hero(),
				at(0, 0, 0),
				corner(),
				res,
			),
		).toBe(true);
		// the end's centre is (-5.4, -7.2) from the edge: 9 away, 1 to go.
		// 7.2 / 9 = 0.8 of it is up, which is a floor: straight up
		expect(res.grounded).toBe(true);
		expectPush(res, 0, -1 / 0.8, 0);
	});

	it("on a walkable slope: straight up", () => {
		const res = new ResponseObject();
		const a = Math.PI / 6;
		// its lower end's centre 8 from the surface, along the normal
		expect(
			testCapsule3dTriangleMesh3d(
				at(-Math.sin(a) * 8, -Math.cos(a) * 8 - 20, 0),
				hero(),
				at(0, 0, 0),
				slope(30),
				res,
			),
		).toBe(true);
		expectPush(res, 0, -2 / Math.cos(a), 0);
	});

	it("misses above a floor, and is not stopped from behind", () => {
		expect(
			testCapsule3dTriangleMesh3d(
				at(0, -30.01, 0),
				hero(),
				at(0, 0, 0),
				floor(),
			),
		).toBe(false);
		// its centre under the floor: behind it
		expect(
			testCapsule3dTriangleMesh3d(at(0, 5, 0), hero(), at(0, 0, 0), floor()),
		).toBe(false);
	});

	it("from behind a mesh that stops both ways: out by the side it is on", () => {
		const res = new ResponseObject();
		const sheet = floor();
		sheet.backFaceCollision = true;
		// under the floor, its upper end 8 from it: 2 in, and down out of it
		expect(
			testCapsule3dTriangleMesh3d(
				at(0, 28, 0),
				hero(),
				at(0, 0, 0),
				sheet,
				res,
			),
		).toBe(true);
		expectPush(res, 0, 2, 0);
		// over its head: a ceiling, and what stopped it is up (-Y)
		expect(res.grounded).toBe(false);
		expect(stops(res)).toEqual([[0, -1, 0]]);

		// its axis through the floor from under it, the centre 15 below: out
		// by its radius and by the 5 of it that is above
		expect(
			testCapsule3dTriangleMesh3d(
				at(0, 15, 0),
				hero(),
				at(0, 0, 0),
				sheet,
				res.clear(),
			),
		).toBe(true);
		expectPush(res, 0, 15, 0);
		expect(res.grounded).toBe(false);
		expect(stops(res)).toEqual([[0, -1, 0]]);

		// behind a wall: the wall at x = 100 faces -x, the capsule beyond it
		const fence = corner();
		fence.backFaceCollision = true;
		expect(
			testCapsule3dTriangleMesh3d(
				at(104, -150, 0),
				hero(),
				at(0, 0, 0),
				fence,
				res.clear(),
			),
		).toBe(true);
		// on by the side it is on: +x, and not back through to the front
		expectPush(res, 6, 0, 0);
		expect(res.grounded).toBe(false);

		// the same three with a mesh that stops from its front only: nothing
		for (const [x, y, mesh] of [
			[0, 28, floor()],
			[0, 15, floor()],
			[104, -150, corner()],
		]) {
			expect(
				testCapsule3dTriangleMesh3d(at(x, y, 0), hero(), at(0, 0, 0), mesh),
			).toBe(false);
		}
	});

	it("its axis lying in a wall: out through the wall's front", () => {
		const res = new ResponseObject();
		expect(
			testCapsule3dTriangleMesh3d(
				at(100, -150, 0),
				hero(),
				at(0, 0, 0),
				corner(),
				res,
			),
		).toBe(true);
		expectPush(res, -10, 0, 0);
		expect(res.grounded).toBe(false);
	});

	it("mesh first: the same contact, turned round", () => {
		const a = new ResponseObject();
		const b = new ResponseObject();
		testCapsule3dTriangleMesh3d(
			at(95, -28, 0),
			hero(),
			at(0, 0, 0),
			corner(),
			a,
		);
		testTriangleMesh3dCapsule3d(
			at(0, 0, 0),
			corner(),
			at(95, -28, 0),
			hero(),
			b,
		);
		expect(b.overlapV.x).toBeCloseTo(-a.overlapV.x, 9);
		expect(b.overlapV.y).toBeCloseTo(-a.overlapV.y, 9);
		expect(b.grounded).toBe(true);
	});
});

describe("a mesh of many triangles", () => {
	// a terrain of 40 × 40 cells, 3200 triangles, rolling gently
	const SIZE = 40;
	const CELL = 50;
	const heightAt = (x, z) => {
		return 30 * Math.sin(x / 300) * Math.cos(z / 250);
	};
	const terrain = () => {
		const vertices = [];
		const indices = [];
		for (let j = 0; j <= SIZE; j++) {
			for (let i = 0; i <= SIZE; i++) {
				const x = i * CELL;
				const z = j * CELL;
				vertices.push(x, heightAt(x, z), z);
			}
		}
		const row = SIZE + 1;
		for (let j = 0; j < SIZE; j++) {
			for (let i = 0; i < SIZE; i++) {
				const a = j * row + i;
				indices.push(a, a + 1, a + row + 1, a, a + row + 1, a + row);
			}
		}
		return new TriangleMesh3d(vertices, indices);
	};

	it("finds the triangles under a body wherever it is, the same as a search of them all", () => {
		const mesh = terrain();
		expect(mesh.triangleCount).toBe(3200);
		const level = at(0, 0, 0);
		const res = new ResponseObject();
		let touched = 0;
		for (const [x, z] of [
			[25, 25],
			[1000, 1000],
			[1975, 1975],
			[333, 1777],
			[1500, 60],
			[0, 2000],
			[2000, 0],
		]) {
			// one unit into the surface under it
			const y = heightAt(x, z) - 9;
			const hit = testSphereTriangleMesh3d(
				at(x, y, z),
				ball(),
				level,
				mesh,
				res.clear(),
			);
			// the same body against only the triangles near it, with a grid
			// of its own: nothing but the search differs
			const near = [];
			const v = mesh.vertices;
			const idx = mesh.indices;
			for (let t = 0; t < idx.length; t += 3) {
				const close = [0, 1, 2].some((k) => {
					const p = idx[t + k] * 3;
					return Math.abs(v[p] - x) <= 120 && Math.abs(v[p + 2] - z) <= 120;
				});
				if (close) {
					for (let k = 0; k < 3; k++) {
						const p = idx[t + k] * 3;
						near.push(v[p], v[p + 1], v[p + 2]);
					}
				}
			}
			const few = new ResponseObject();
			const hitFew = testSphereTriangleMesh3d(
				at(x, y, z),
				ball(),
				level,
				new TriangleMesh3d(near),
				few,
			);
			expect(hit).toBe(hitFew);
			expect(hit).toBe(true);
			touched++;
			expect(res.overlapV.x).toBeCloseTo(few.overlapV.x, 6);
			expect(res.overlapV.y).toBeCloseTo(few.overlapV.y, 6);
			expect(res.overlapZ).toBeCloseTo(few.overlapZ, 6);
			expect(res.grounded).toBe(true);
		}
		expect(touched).toBe(7);
		// and well above it, nothing
		expect(
			testSphereTriangleMesh3d(at(1000, -200, 1000), ball(), level, mesh),
		).toBe(false);
	});

	/** how many times a call looks a cell up in a grid (a `Map`) */
	const lookups = (call) => {
		const get = vi.spyOn(Map.prototype, "get");
		try {
			call();
			return get.mock.calls.length;
		} finally {
			get.mockRestore();
		}
	};

	it("a body away from the mesh's box is turned back before its grid", () => {
		const mesh = terrain();
		const res = new ResponseObject();
		const level = at(0, 0, 0);
		// over it once, so that its grid is made
		testSphereTriangleMesh3d(
			at(1000, -500, 1000),
			ball(),
			level,
			mesh,
			res.clear(),
		);
		// far in depth, far above, far to the side: the detector's own check
		// is of X and Y, so a body at another depth comes this far every step
		for (const [x, y, z] of [
			[1000, 0, 7000],
			[1000, -5000, 1000],
			[7000, 0, 1000],
		]) {
			let hit = true;
			const cells = lookups(() => {
				hit = testCapsule3dTriangleMesh3d(
					at(x, y, z),
					hero(),
					level,
					mesh,
					res.clear(),
				);
			});
			expect(hit).toBe(false);
			expect(cells).toBe(0);
		}
		// a step that began on the other side of it is not one of those
		const far = at(1000, 5000, 1000);
		far.body = { vel: { x: 0, y: 10000 }, velZ: 0 };
		expect(
			testSphereTriangleMesh3d(far, ball(), level, mesh, res.clear()),
		).toBe(true);
	});

	it("a body larger than the mesh meets its triangles, not every cell of its grid", () => {
		const mesh = terrain();
		const res = new ResponseObject();
		const level = at(0, 0, 0);
		const giant = new Sphere(0, 0, 0, 5000);
		// over it once, so that its grid is made
		testSphereTriangleMesh3d(
			at(1000, -500, 1000),
			ball(),
			level,
			mesh,
			res.clear(),
		);
		// what it is to find: the same as a ball of that size finds one
		// triangle at a time
		let hit = false;
		const cells = lookups(() => {
			hit = testSphereTriangleMesh3d(
				at(1000, -4960, 1000),
				giant,
				level,
				mesh,
				res.clear(),
			);
		});
		expect(hit).toBe(true);
		expect(res.grounded).toBe(true);
		expect(-res.overlapV.y).toBeLessThan(0);
		// The grid of this mesh has as many cells as it has triangles, and
		// a larger one far more, most of them empty. A body that covers
		// them all is tested against the triangles instead, so no search
		// looks up as many cells as there are triangles: here the first is
		// of the triangles, and the second, once the ball is moved up out
		// of the lower cells, of half the grid.
		expect(cells).toBeLessThan(mesh.triangleCount);
	});

	describe("cut finer than a body can touch one triangle at a time", () => {
		/**
		 * The corner (a floor at y = 0 and a wall at x = 100 facing -x) again,
		 * near the wall only, and cut into squares of `cell`: the floor from
		 * x = 20 to 100, the wall 80 high, both from z = -40 to 40.
		 */
		const cutCorner = (cell) => {
			const vertices = [];
			const indices = [];
			const n = 80 / cell;
			const row = n + 1;
			for (let j = 0; j <= n; j++) {
				for (let i = 0; i <= n; i++) {
					vertices.push(20 + i * cell, 0, -40 + j * cell);
				}
			}
			for (let j = 0; j <= n; j++) {
				for (let i = 0; i <= n; i++) {
					// the wall, from the ground up
					vertices.push(100, -i * cell, -40 + j * cell);
				}
			}
			for (const base of [0, row * row]) {
				for (let j = 0; j < n; j++) {
					for (let i = 0; i < n; i++) {
						const a = base + j * row + i;
						// as QUAD: the floor faces up, the wall -x
						indices.push(a, a + 1, a + row + 1, a, a + row + 1, a + row);
					}
				}
			}
			return new TriangleMesh3d(vertices, indices);
		};

		/** how many triangles of a mesh a ball at a point is into */
		const touched = (mesh, x, y, z, radius) => {
			const v = mesh.vertices;
			const idx = mesh.indices;
			let count = 0;
			for (let t = 0; t < idx.length; t += 3) {
				// (one with a corner inside the ball is touched for sure)
				const inside = [0, 1, 2].some((k) => {
					const p = idx[t + k] * 3;
					return Math.hypot(v[p] - x, v[p + 1] - y, v[p + 2] - z) < radius;
				});
				if (inside) {
					count++;
				}
			}
			return count;
		};

		it.each([
			{
				name: "a sphere",
				shape: ball,
				half: 0,
				test: testSphereTriangleMesh3d,
			},
			{
				name: "a capsule",
				shape: hero,
				half: 20,
				test: testCapsule3dTriangleMesh3d,
			},
		])(
			"$name into more triangles than it keeps contacts of is moved as by two big ones",
			({ shape, half, test }) => {
				const fine = cutCorner(2);
				const coarse = corner();
				expect(fine.triangleCount).toBe(6400);
				const level = at(0, 0, 0);
				const few = new ResponseObject();
				const many = new ResponseObject();
				for (const [x, up, z] of [
					// on the floor alone: over a corner of the squares, over
					// an edge, and inside one
					[60, 8, 0],
					[61, 5, 0],
					[60.7, 4, 1.3],
					// against the wall alone
					[95, 30, 0],
					[93, 31, 0.7],
					// in the corner: the floor and the wall together
					[95, 8, 0],
					[94.3, 6, -10.6],
					[92, 9.5, 21],
				]) {
					// the foot's centre `up` above the floor
					const body = at(x, -up - half, z);
					// far more of them than the 32 contacts kept in one pass
					if (up < 10) {
						expect(touched(fine, x, -up, z, 10)).toBeGreaterThan(32);
					}
					expect(test(body, shape(), level, coarse, few.clear())).toBe(true);
					expect(test(body, shape(), level, fine, many.clear())).toBe(true);
					const one = pushOut(few);
					expectPush(many, one.x, one.y, one.z);
					expect(many.grounded).toBe(few.grounded);
					// the same directions, each once: not one for every seam
					expect(many.contactNormals.length).toBe(few.contactNormals.length);
					stops(few).forEach((stop, i) => {
						stop.forEach((value, k) => {
							expect(stops(many)[i][k]).toBeCloseTo(value, 5);
						});
					});
				}
			},
		);
		it.each([
			{
				name: "a sphere",
				shape: ball,
				half: 0,
				test: testSphereTriangleMesh3d,
			},
			{
				name: "a capsule",
				shape: hero,
				half: 20,
				test: testCapsule3dTriangleMesh3d,
			},
		])(
			"$name is moved the same whatever order the mesh lists its triangles in",
			({ shape, half, test }) => {
				// More contacts than are kept, many as deep as each other: which
				// are kept, and which rims are let go, must not depend on the
				// order the triangles are tried in, which is the tree's.
				const fine = cutCorner(2);
				const idx = Array.from(fine.indices);
				const order = Array.from({ length: idx.length / 3 }, (_, i) => {
					return i;
				});
				let seed = 3;
				for (let i = order.length - 1; i > 0; i--) {
					seed = (seed * 1664525 + 1013904223) >>> 0;
					const j = seed % (i + 1);
					[order[i], order[j]] = [order[j], order[i]];
				}
				const shuffled = new TriangleMesh3d(
					Array.from(fine.vertices),
					order.flatMap((t) => {
						return [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]];
					}),
				);
				const reversed = new TriangleMesh3d(
					Array.from(fine.vertices),
					order
						.map((_, i) => {
							return order.length - 1 - i;
						})
						.flatMap((t) => {
							return [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]];
						}),
				);
				const level = at(0, 0, 0);
				for (const [x, up, z] of [
					[60, 8, 0],
					[61, 5, 0],
					[60.7, 4, 1.3],
					[95, 30, 0],
					[95, 8, 0],
					[94.3, 6, -10.6],
					[92, 9.5, 21],
				]) {
					const body = at(x, -up - half, z);
					const results = [fine, shuffled, reversed].map((mesh) => {
						const res = new ResponseObject();
						expect(test(body, shape(), level, mesh, res)).toBe(true);
						return {
							push: pushOut(res),
							grounded: res.grounded,
							normals: res.contactNormals.map((n) => {
								return [n.x, n.y, n.z];
							}),
						};
					});
					expect(results[1]).toEqual(results[0]);
					expect(results[2]).toEqual(results[0]);
				}
			},
		);
	});

	describe("the contacts kept, whatever order the triangles come in", () => {
		// the mesh's tree, made one leaf that hands its triangles in the order
		// given: only the order differs from one to the other
		const handing = (mesh, order) => {
			const tree = treeOf(mesh);
			return {
				...tree,
				triangles: Uint32Array.from(order),
				boxes: tree.boxes.slice(0, 6),
				first: Uint32Array.of(0),
				count: Uint32Array.of(order.length),
				found: new Uint32Array(order.length),
			};
		};
		const kept = (tree) => {
			const count = collectContacts(tree, true, 0, -8, 0, 10, 0, false);
			const out = [];
			for (let i = 0; i < count; i++) {
				out.push(contacts[i * STRIDE + TRIANGLE]);
			}
			return out.sort((a, b) => {
				return a - b;
			});
		};

		it("of more as deep as each other than are kept, those of the triangles first in the mesh", () => {
			// 40 copies of a floor and 40 of a wall, each 8 from the ball's
			// centre: 80 contacts exactly as deep, for 32 places
			const vertices = [
				-100, 0, -100, 100, 0, -100, 0, 0, 100, 8, 100, -100, 8, -100, -100, 8,
				0, 100,
			];
			const indices = [];
			for (let i = 0; i < 40; i++) {
				indices.push(0, 1, 2);
			}
			for (let i = 0; i < 40; i++) {
				indices.push(3, 4, 5);
			}
			const mesh = new TriangleMesh3d(vertices, indices);
			const order = Array.from({ length: 80 }, (_, i) => {
				return i;
			});
			const forward = kept(handing(mesh, order));
			const backward = kept(handing(mesh, [...order].reverse()));
			expect(forward).toEqual(
				Array.from({ length: 32 }, (_, i) => {
					return i;
				}),
			);
			expect(backward).toEqual(forward);
		});

		it("of two rims met at one place as deeply, the one of the triangle first in the mesh", () => {
			// three copies of a floor whose edge is right under the ball
			const vertices = [-100, 0, 0, 100, 0, 0, 0, 0, 100];
			const mesh = new TriangleMesh3d(vertices, [0, 1, 2, 0, 1, 2, 0, 1, 2]);
			expect(kept(handing(mesh, [0, 1, 2]))).toEqual([0]);
			expect(kept(handing(mesh, [2, 1, 0]))).toEqual([0]);
		});
	});

	it("is searched again when the mesh is given other triangles", () => {
		const mesh = floor();
		const level = at(0, 0, 0);
		expect(testSphereTriangleMesh3d(at(0, -8, 0), ball(), level, mesh)).toBe(
			true,
		);
		// the floor is moved 100 down
		mesh.vertices = Float32Array.from([
			-200, 100, -200, 200, 100, -200, 200, 100, 200, -200, 100, 200,
		]);
		expect(testSphereTriangleMesh3d(at(0, -8, 0), ball(), level, mesh)).toBe(
			false,
		);
		expect(testSphereTriangleMesh3d(at(0, 92, 0), ball(), level, mesh)).toBe(
			true,
		);
	});

	it("is searched again when the mesh is given other indices alone", () => {
		const mesh = floor();
		const level = at(0, 0, 0);
		const vertices = mesh.vertices;
		// over each of its two triangles: the first is where x > z
		const overFirst = at(100, -8, -100);
		const overSecond = at(-100, -8, 100);
		expect(testSphereTriangleMesh3d(overFirst, ball(), level, mesh)).toBe(true);
		expect(testSphereTriangleMesh3d(overSecond, ball(), level, mesh)).toBe(
			true,
		);
		// the second triangle alone, of the same vertices
		mesh.indices = Uint32Array.from([0, 2, 3]);
		expect(mesh.vertices).toBe(vertices);
		expect(testSphereTriangleMesh3d(overFirst, ball(), level, mesh)).toBe(
			false,
		);
		expect(testSphereTriangleMesh3d(overSecond, ball(), level, mesh)).toBe(
			true,
		);
		// both again, their corners the other way round: the floor faces
		// down, and stops what is under it
		mesh.indices = Uint32Array.from([0, 2, 1, 0, 3, 2]);
		const res = new ResponseObject();
		expect(testSphereTriangleMesh3d(overFirst, ball(), level, mesh)).toBe(
			false,
		);
		expect(
			testSphereTriangleMesh3d(at(100, 8, -100), ball(), level, mesh, res),
		).toBe(true);
		expectPush(res, 0, 2, 0);
		expect(res.grounded).toBe(false);
	});

	it("is searched again when its fronts are turned over", () => {
		const mesh = floor();
		const level = at(0, 0, 0);
		const res = new ResponseObject();
		const above = at(30, -8, 40);
		const below = at(30, 8, 40);
		expect(testSphereTriangleMesh3d(above, ball(), level, mesh)).toBe(true);
		expect(testSphereTriangleMesh3d(below, ball(), level, mesh)).toBe(false);
		// what `fromMesh` notes of a mirrored model: the same triangles,
		// their fronts on the other side
		mesh._frontSign = -1;
		expect(testSphereTriangleMesh3d(above, ball(), level, mesh)).toBe(false);
		expect(
			testSphereTriangleMesh3d(below, ball(), level, mesh, res.clear()),
		).toBe(true);
		expectPush(res, 0, 2, 0);
		// and back
		mesh._frontSign = 1;
		expect(
			testSphereTriangleMesh3d(above, ball(), level, mesh, res.clear()),
		).toBe(true);
		expectPush(res, 0, -2, 0);
		expect(testSphereTriangleMesh3d(below, ball(), level, mesh)).toBe(false);
	});

	it("a vertex that is infinite takes its triangle out, and leaves the others to be found", () => {
		// the floor, and one more triangle with a corner nowhere
		const mesh = new TriangleMesh3d(
			[
				-200,
				0,
				-200,
				200,
				0,
				-200,
				200,
				0,
				200,
				-200,
				0,
				200,
				0,
				Number.POSITIVE_INFINITY,
				0,
			],
			[...QUAD, 0, 1, 4],
		);
		const res = new ResponseObject();
		expect(
			testSphereTriangleMesh3d(at(50, -8, -50), ball(), at(0, 0, 0), mesh, res),
		).toBe(true);
		expect(res.grounded).toBe(true);
		expectPush(res, 0, -2, 0);
	});

	it("a triangle with no area, or a vertex that is not a number, is left out", () => {
		const mesh = new TriangleMesh3d([
			-200,
			0,
			-200,
			200,
			0,
			-200,
			200,
			0,
			200,
			// three points in a line
			0,
			-5,
			0,
			10,
			-5,
			0,
			20,
			-5,
			0,
			// not a number
			Number.NaN,
			0,
			0,
			1,
			0,
			0,
			0,
			0,
			1,
		]);
		const res = new ResponseObject();
		expect(() => {
			testSphereTriangleMesh3d(
				at(100, -8, -100),
				ball(),
				at(0, 0, 0),
				mesh,
				res,
			);
		}).not.toThrow();
		expectPush(res, 0, -2, 0);
		// and a mesh of nothing touches nothing
		expect(
			testSphereTriangleMesh3d(
				at(0, 0, 0),
				ball(),
				at(0, 0, 0),
				new TriangleMesh3d([]),
			),
		).toBe(false);
	});
});

describe("TriangleMesh3d.fromMesh: the fronts of a model", () => {
	// a floor as a model has it: Y up, facing up, its corners running
	// counter-clockwise seen from above
	const source = (extra) => {
		return {
			originalVertices: [-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1],
			indices: [0, 2, 1, 0, 3, 2],
			vertexCount: 4,
			currentTransform: new Matrix3d(),
			meshScale: 100,
			...extra,
		};
	};
	const above = at(20, -8, 30);
	const below = at(20, 8, 30);
	const level = at(0, 0, 0);

	it("stops a body from where the model is seen, whichever way its source is handed", () => {
		for (const rightHanded of [false, true]) {
			const mesh = TriangleMesh3d.fromMesh(source({ rightHanded }));
			expect(testSphereTriangleMesh3d(above, ball(), level, mesh)).toBe(true);
			expect(testSphereTriangleMesh3d(below, ball(), level, mesh)).toBe(false);
			// its triangles as they were loaded
			expect(Array.from(mesh.indices)).toEqual([0, 2, 1, 0, 3, 2]);
		}
	});

	it("and still does for a model that is mirrored, or turned over", () => {
		// mirrored across X: the same floor, its triangles the other way round
		const mirror = new Matrix3d();
		mirror.scale(-1, 1, 1);
		// turned upside down about X: now a ceiling, seen from below
		const over = new Matrix3d();
		over.rotate(Math.PI, new Vector3d(1, 0, 0));
		for (const rightHanded of [false, true]) {
			const mirrored = TriangleMesh3d.fromMesh(
				source({ rightHanded, currentTransform: mirror }),
			);
			expect(testSphereTriangleMesh3d(above, ball(), level, mirrored)).toBe(
				true,
			);
			expect(testSphereTriangleMesh3d(below, ball(), level, mirrored)).toBe(
				false,
			);

			const turned = TriangleMesh3d.fromMesh(
				source({ rightHanded, currentTransform: over }),
			);
			expect(testSphereTriangleMesh3d(above, ball(), level, turned)).toBe(
				false,
			);
			expect(testSphereTriangleMesh3d(below, ball(), level, turned)).toBe(true);
		}
	});

	it("a copy keeps its fronts and what it says of its backs", () => {
		const mesh = TriangleMesh3d.fromMesh(source({ rightHanded: false }));
		mesh.backFaceCollision = true;
		const copy = mesh.clone();
		expect(copy.backFaceCollision).toBe(true);
		copy.backFaceCollision = false;
		expect(testSphereTriangleMesh3d(above, ball(), level, copy)).toBe(true);
		expect(testSphereTriangleMesh3d(below, ball(), level, copy)).toBe(false);
	});
});

describe("TriangleMesh3d as a body shape", () => {
	const holder = () => {
		const r = new Renderable(0, 0, 10, 10);
		r.isKinematic = false;
		return r;
	};

	it("is kept as itself, with its collision settings, and says nothing", () => {
		resetWarnOnce();
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const shape = floor();
		shape.collisionType = collision.types.WORLD_SHAPE;
		const body = new Body(holder(), shape);
		expect(body.shapes[0]).toBe(shape);
		expect(body.hasDepth).toBe(true);
		expect(shape.collisionType).toBe(collision.types.WORLD_SHAPE);
		const b = body.getBounds();
		expect(b.min.x).toBeCloseTo(-200, 5);
		expect(b.max.x).toBeCloseTo(200, 5);
		// against a sphere and a capsule too: resolved exactly
		const res = new ResponseObject();
		testSphereTriangleMesh3d(at(0, -8, 0), ball(), at(0, 0, 0), shape, res);
		testCapsule3dTriangleMesh3d(at(0, -28, 0), hero(), at(0, 0, 0), shape, res);
		expect(warn).not.toHaveBeenCalled();
		warn.mockRestore();
	});

	it("contains a point within its bounds, as a box does, and so does its body", () => {
		// the slope's bounds: 400 across, 200 × tan(30°) either side of 0, 400 deep
		const shape = slope(30);
		const rise = 200 * Math.tan(Math.PI / 6);
		expect(shape.contains(0, 0, 0)).toBe(true);
		// its bounds, not its surface: a corner of the box no triangle is near
		expect(shape.contains(-200, -rise + 1, 200)).toBe(true);
		expect(shape.contains(201, 0, 0)).toBe(false);
		expect(shape.contains(0, rise + 1, 0)).toBe(false);
		expect(shape.contains(0, 0, 201)).toBe(false);
		// y and z default to 0, and a vector carries all three
		expect(shape.contains(150)).toBe(true);
		expect(shape.contains(new Vector3d(0, 0, 150))).toBe(true);
		expect(shape.contains(new Vector3d(0, 0, 250))).toBe(false);
		// moved with the shape
		shape.shift(1000, 0, 0);
		expect(shape.contains(0, 0, 0)).toBe(false);
		expect(shape.contains(1000, 0, 0)).toBe(true);
		// Body#contains asks every shape: it used to throw on a mesh
		const body = new Body(holder(), slope(30));
		expect(body.contains(0, 0)).toBe(true);
		expect(body.contains(new Vector2d(150, 50))).toBe(true);
		expect(body.contains(250, 0)).toBe(false);
	});

	it("against a box: its bounding box, said once", () => {
		resetWarnOnce();
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const res = new ResponseObject();
		// a slope's bounding box is a slab: a box above the low end of the
		// slope, clear of it, is in the slab
		const box = new Box3d(0, 0, 0, 20, 20, 20);
		expect(
			testBox3dTriangleMesh3d(at(-150, 0, 0), box, at(0, 0, 0), slope(30), res),
		).toBe(true);
		testBox3dTriangleMesh3d(at(-150, 0, 0), box, at(0, 0, 0), slope(30), res);
		const said = warn.mock.calls.filter((call) => {
			return String(call[0]).includes("TriangleMesh3d");
		});
		expect(said).toHaveLength(1);
		expect(said[0][0]).toContain("@melonjs/rapier3d-adapter");
		warn.mockRestore();
	});

	it("is stroked as the rectangle around it in X and Y, wherever it is moved to", () => {
		const renderer = app.renderer;
		const spies = {};
		for (const name of [
			"strokeRect",
			"fillRect",
			"strokeRoundRect",
			"fillRoundRect",
			"strokePolygon",
			"fillPolygon",
			"strokeLine",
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
			// a ramp from (-200, 115) up to (200, -115), 400 deep: the
			// rectangle around it, and none of its triangles
			const ramp = slope(30);
			const rise = Math.fround(200 * Math.tan(Math.PI / 6));
			renderer.stroke(ramp);
			expect(calls()).toEqual({ strokeRect: [[-200, -rise, 400, 2 * rise]] });
			clear();
			renderer.stroke(ramp, true);
			expect(calls()).toEqual({ fillRect: [[-200, -rise, 400, 2 * rise]] });
			clear();
			// moved on its body: drawn where it is
			ramp.shift(1000, 50, -300);
			renderer.stroke(ramp);
			expect(calls()).toEqual({
				strokeRect: [[800, 50 - rise, 400, 2 * rise]],
			});
			clear();
			// and given other vertices: the level floor, which has no height
			ramp.vertices = floor().vertices;
			renderer.stroke(ramp);
			expect(calls()).toEqual({ strokeRect: [[800, 50, 400, 0]] });
		} finally {
			for (const spy of Object.values(spies)) {
				spy.mockRestore();
			}
		}
	});

	it("is drawn by the debug overlay, and removed without a throw", () => {
		const shape = floor();
		const body = new Body(holder(), shape);
		expect(() => {
			app.renderer.stroke(shape);
			app.renderer.stroke(shape, true);
			body.removeShape(shape);
			body.destroy();
		}).not.toThrow();
	});
});

describe("a body on a mesh level, through the world", () => {
	const RISE = 400 * Math.tan(Math.PI / 6);

	/**
	 * A level in one mesh: a floor from x = -400 to 0 at y = 0, a ramp of 30°
	 * up to x = 400, a floor on from there to 800, and a wall at x = -300.
	 * Placed at (500, 500, 0) in the world.
	 */
	const levelMesh = () => {
		return new TriangleMesh3d(
			[
				-400,
				0,
				-200,
				0,
				0,
				-200,
				0,
				0,
				200,
				-400,
				0,
				200,
				400,
				-RISE,
				-200,
				400,
				-RISE,
				200,
				800,
				-RISE,
				-200,
				800,
				-RISE,
				200,
				// the wall, facing +x
				-300,
				0,
				-200,
				-300,
				-300,
				-200,
				-300,
				-300,
				200,
				-300,
				0,
				200,
			],
			[
				0, 1, 2, 0, 2, 3, 1, 4, 5, 1, 5, 2, 4, 6, 7, 4, 7, 5, 8, 10, 9, 8, 11,
				10,
			],
		);
	};

	let adapter;
	let world;
	let walker;

	const build = (shape, { gravity = 1 } = {}) => {
		adapter = new BuiltinAdapter({ gravity: new Vector2d(0, gravity) });
		world = new World(0, 0, 2000, 2000, adapter);
		world.sortOn = "depth";
		const level = new Renderable(0, 0, 10, 10);
		level.applyAnchorTransform = false;
		level.bodyDef = { type: "static", shapes: [levelMesh()] };
		world.addChild(level, 0);
		level.pos.set(500, 500, 0);

		walker = new Renderable(0, 0, 10, 40);
		walker.applyAnchorTransform = false;
		walker.alwaysUpdate = true;
		walker.bodyDef = {
			type: "dynamic",
			shapes: [shape],
			maxVelocity: { x: 6, y: 12 },
		};
		world.addChild(walker, 0);
		walker.pos.set(300, 300, 0);
	};

	/** step the world, moving the walker by a velocity each step */
	const walk = (steps, vx = 0, vz = 0) => {
		const seen = { grounded: 0, minY: Infinity, maxY: -Infinity };
		for (let i = 0; i < steps; i++) {
			walker.body.vel.x = vx;
			walker.body.velZ = vz;
			world.update(1000 / 60);
			if (adapter.isGrounded(walker)) {
				seen.grounded++;
			}
			seen.minY = Math.min(seen.minY, walker.pos.y);
			seen.maxY = Math.max(seen.maxY, walker.pos.y);
		}
		return seen;
	};

	describe.each([
		{ name: "a sphere", shape: ball, foot: 10 },
		{ name: "a capsule", shape: hero, foot: 30 },
	])("$name", ({ shape, foot }) => {
		beforeEach(() => {
			resetWarnOnce();
			build(shape());
		});

		it("falls onto the floor, rests on it, and is grounded", () => {
			const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
			expect(adapter.isGrounded(walker)).toBe(false);
			walk(120);
			expect(walker.pos.y).toBeCloseTo(500 - foot, 3);
			expect(walker.pos.x).toBeCloseTo(300, 6);
			expect(walker.body.vel.y).toBe(0);
			expect(adapter.isGrounded(walker)).toBe(true);
			// and stays so: every step of a second more
			expect(walk(60).grounded).toBe(60);
			// a level is what the built-in is for now: nothing to warn of
			expect(
				warn.mock.calls.filter((call) => {
					return String(call[0]).includes("melonJS");
				}),
			).toHaveLength(0);
			warn.mockRestore();
		});

		it("falling faster than it is thick does not go through the floor", () => {
			// 12 a step, against a floor with no thickness and a radius of 10
			walker.pos.set(300, 100, 0);
			walk(200);
			expect(walker.pos.y).toBeCloseTo(500 - foot, 3);
			expect(adapter.isGrounded(walker)).toBe(true);
		});

		it("stops against the wall, on the floor, without a hop", () => {
			walk(120);
			const seen = walk(100, -2);
			// the wall is at x = 200, the radius 10
			expect(walker.pos.x).toBeCloseTo(210, 3);
			expect(seen.grounded).toBe(100);
			// never lifted off the floor by walking into the wall
			expect(seen.minY).toBeCloseTo(500 - foot, 3);
			expect(seen.maxY).toBeCloseTo(500 - foot, 3);
		});

		it("walks up the ramp, grounded all the way, at the speed it walks", () => {
			walk(120);
			// to the foot of the ramp and up it: 300 across
			const seen = walk(250, 2);
			expect(walker.pos.x).toBeCloseTo(800, 3);
			expect(seen.grounded).toBe(250);
			// on the ramp, 300 past its foot: up by 300 × tan(30°), less
			// what a round foot stands off a slope
			const onRamp = 500 - 300 * Math.tan(Math.PI / 6);
			expect(walker.pos.y).toBeLessThan(onRamp - foot + 1);
			expect(walker.pos.y).toBeGreaterThan(onRamp - foot - 3);
		});

		it("stands still on the ramp: gravity does not slide it down", () => {
			walk(120);
			walk(200, 2);
			const x = walker.pos.x;
			const y = walker.pos.y;
			const seen = walk(180);
			expect(walker.pos.x).toBe(x);
			expect(walker.pos.y).toBeCloseTo(y, 6);
			expect(seen.grounded).toBe(180);
		});

		it("walks back down the ramp without leaving the ground", () => {
			walk(120);
			walk(300, 2);
			const seen = walk(300, -2);
			expect(walker.pos.x).toBeCloseTo(300, 3);
			expect(walker.pos.y).toBeCloseTo(500 - foot, 3);
			expect(seen.grounded).toBe(300);
		});

		it("runs up and down it too", () => {
			walk(120);
			expect(walk(80, 6).grounded).toBe(80);
			expect(walk(80, -6).grounded).toBe(80);
			expect(walker.pos.z).toBe(0);
		});

		it("crosses the seams of the floor's triangles without a bump or a nudge", () => {
			walk(120);
			// across the floor's diagonal, and along it
			const seen = walk(60, -1, 3);
			expect(seen.minY).toBeCloseTo(500 - foot, 6);
			expect(seen.maxY).toBeCloseTo(500 - foot, 6);
			expect(walker.pos.x).toBeCloseTo(240, 6);
			expect(walker.pos.z).toBeCloseTo(180, 6);
			expect(seen.grounded).toBe(60);
		});

		it("walks off the end of the level and falls", () => {
			walk(120);
			// to the edge at z = 200 and past it
			walk(80, 0, 3);
			const seen = walk(60);
			expect(walker.pos.y).toBeGreaterThan(500);
			expect(seen.grounded).toBe(0);
		});

		it("is not grounded by a wall it leans on, with nothing under it", () => {
			build(shape(), { gravity: 0 });
			// beside the wall, above the floor
			walker.pos.set(215, 300, 0);
			const seen = walk(30, -2);
			expect(walker.pos.x).toBeCloseTo(210, 3);
			expect(seen.grounded).toBe(0);
		});
	});

	describe("beside the edge of a platform", () => {
		/**
		 * A platform as a model has one: a top from x = -100 to 100 at
		 * y = 0, and a side at x = 100 going down, facing +x. Placed at
		 * (500, 500, 0).
		 */
		const platform = () => {
			return new TriangleMesh3d(
				[
					-100, 0, -100, 100, 0, -100, 100, 0, 100, -100, 0, 100,
					// the side, from its foot up
					100, 300, -100, 100, 0, -100, 100, 0, 100, 100, 300, 100,
				],
				[0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6],
			);
		};

		const drop = (shape, x, vx = 0, y = 380, steps = 70) => {
			adapter = new BuiltinAdapter({ gravity: new Vector2d(0, 0.98) });
			world = new World(0, 0, 2000, 2000, adapter);
			world.sortOn = "depth";
			const level = new Renderable(0, 0, 10, 10);
			level.applyAnchorTransform = false;
			level.bodyDef = { type: "static", shapes: [platform()] };
			world.addChild(level, 0);
			level.pos.set(500, 500, 0);
			walker = new Renderable(0, 0, 10, 40);
			walker.applyAnchorTransform = false;
			walker.alwaysUpdate = true;
			walker.bodyDef = {
				type: "dynamic",
				shapes: [shape],
				maxVelocity: { x: 8, y: 20 },
			};
			world.addChild(walker, 0);
			walker.pos.set(x, y, 0);
			return walk(steps, vx);
		};

		it.each([
			{ name: "a sphere", shape: ball, radius: 10 },
			{ name: "a capsule", shape: hero, radius: 10 },
		])(
			"$name falling past it within its radius falls on, and is never grounded",
			({ shape, radius }) => {
				// its centre outside the edge (x = 600) by less than its radius,
				// by its radius, and by more: beside the platform, not over it
				for (const outside of [
					radius * 0.3,
					radius * 0.8,
					radius,
					radius + 5,
				]) {
					const seen = drop(shape(), 600 + outside);
					// past the top (y = 500) and far below it
					expect(walker.pos.y).toBeGreaterThan(700);
					expect(seen.grounded).toBe(0);
					// pushed off the side it grazed, never back over the top
					expect(walker.pos.x).toBeGreaterThanOrEqual(600 + radius - 0.001);
				}
			},
		);

		it("pressing into the side on the way down does not lift it onto the top", () => {
			// from beside the platform, a little below its top (y = 500), at
			// each height a missed jump arrives at
			for (const shape of [ball, hero]) {
				for (const below of [5, 20, 40]) {
					// 15 steps: still beside the side, which goes 300 down
					const seen = drop(shape(), 630, -6, 500 + below, 15);
					expect(walker.pos.y).toBeGreaterThan(500 + below + 80);
					expect(walker.pos.y).toBeLessThan(800);
					expect(seen.grounded).toBe(0);
					// held off the side by its radius, all the way down it
					expect(walker.pos.x).toBeCloseTo(610, 3);
				}
			}
		});

		it("over the edge by its centre, it still lands on the top", () => {
			for (const [shape, foot] of [
				[ball, 10],
				[hero, 30],
			]) {
				drop(shape(), 598);
				expect(walker.pos.y).toBeCloseTo(500 - foot, 3);
				expect(adapter.isGrounded(walker)).toBe(true);
			}
		});
	});

	it("a collision handler is told of the floor, and is not in a corner's diagonal", () => {
		build(hero());
		const seen = [];
		walker.onCollisionActive = (response) => {
			seen.push({ grounded: response.grounded, ny: response.normal.y });
		};
		walk(120);
		expect(seen.length).toBeGreaterThan(0);
		expect(seen.at(-1).grounded).toBe(true);
		// into the wall, on the floor: the push-out is mostly sideways, and
		// the floor is still said
		seen.length = 0;
		walk(100, -2);
		const last = seen.at(-1);
		expect(last.grounded).toBe(true);
		expect(Math.abs(last.ny)).toBeLessThan(0.7);
		// against the wall with nothing under it: no floor
		build(hero(), { gravity: 0 });
		const air = [];
		walker.onCollisionActive = (response) => {
			air.push(response.grounded);
		};
		walker.pos.set(215, 300, 0);
		walk(30, -2);
		expect(air.length).toBeGreaterThan(0);
		expect(
			air.every((floor) => {
				return floor === false;
			}),
		).toBe(true);
	});

	it("a jump leaves the ground, and lands again", () => {
		build(hero());
		walk(120);
		expect(adapter.isGrounded(walker)).toBe(true);
		walker.body.vel.y = -10;
		walker.body.jumping = true;
		const up = walk(5, 2);
		expect(up.grounded).toBe(0);
		expect(walker.pos.y).toBeLessThan(470 - 20);
		walk(120, 0);
		expect(adapter.isGrounded(walker)).toBe(true);
		expect(walker.body.jumping).toBe(false);
	});

	it("the level answers a ray by its surface, not by the box round it", () => {
		build(hero());
		world.update(16);
		// straight down, half way up the ramp
		const hit = world.adapter.raycast3d(
			new Vector3d(700, 0, 0),
			new Vector3d(700, 1000, 0),
		);
		expect(hit).not.toBeNull();
		expect(hit.point.y).toBeCloseTo(500 - RISE / 2, 3);
		// up, and back down the slope
		expect(hit.normal.x).toBeCloseTo(-Math.sin(Math.PI / 6), 5);
		expect(hit.normal.y).toBeCloseTo(-Math.cos(Math.PI / 6), 5);
		expect(hit.normal.z).toBeCloseTo(0, 5);

		// along the z axis under the ramp: through the box round the level
		// from end to end, and across none of its triangles
		expect(
			world.adapter.raycast3d(
				new Vector3d(700, 450, -600),
				new Vector3d(700, 450, 600),
			),
		).toBeNull();
	});
});

describe("a level in several bodies, and the floor a walker is kept on", () => {
	const RISE = 400 * Math.tan(Math.PI / 6);

	/** a level floor at y = 0 from `x0` to `x1`, 400 deep, facing up */
	const tile = (x0, x1) => {
		return new TriangleMesh3d(
			[x0, 0, -200, x1, 0, -200, x1, 0, 200, x0, 0, 200],
			QUAD,
		);
	};

	/** a slope of 30° down from x = -400 to the ground at x = 0 */
	const downhill = () => {
		return new TriangleMesh3d(
			[-400, -RISE, -200, 0, 0, -200, 0, 0, 200, -400, -RISE, 200],
			QUAD,
		);
	};

	let adapter;
	let world;
	let walker;
	let parts;

	/** each mesh a static body of its own at (500, 500, 0), and a walker */
	const build = (meshes, shape, x, y) => {
		adapter = new BuiltinAdapter({ gravity: new Vector2d(0, 1) });
		world = new World(0, 0, 2000, 2000, adapter);
		world.sortOn = "depth";
		parts = meshes.map((mesh) => {
			const part = new Renderable(0, 0, 10, 10);
			part.applyAnchorTransform = false;
			part.bodyDef = { type: "static", shapes: [mesh] };
			world.addChild(part, 0);
			part.pos.set(500, 500, 0);
			return part;
		});
		walker = new Renderable(0, 0, 10, 40);
		walker.applyAnchorTransform = false;
		walker.alwaysUpdate = true;
		walker.bodyDef = {
			type: "dynamic",
			shapes: [shape],
			maxVelocity: { x: 6, y: 12 },
		};
		world.addChild(walker, 0);
		walker.pos.set(x, y, 0);
	};

	const walk = (steps, vx = 0, vz = 0, each = undefined) => {
		const seen = { grounded: 0, minY: Infinity, maxY: -Infinity };
		for (let i = 0; i < steps; i++) {
			walker.body.vel.x = vx;
			walker.body.velZ = vz;
			world.update(1000 / 60);
			if (adapter.isGrounded(walker)) {
				seen.grounded++;
			}
			seen.minY = Math.min(seen.minY, walker.pos.y);
			seen.maxY = Math.max(seen.maxY, walker.pos.y);
			each?.();
		}
		return seen;
	};

	describe.each([
		{ name: "a sphere", shape: ball, foot: 10 },
		{ name: "a capsule", shape: hero, foot: 30 },
	])("$name", ({ shape, foot }) => {
		it("crosses the seam of two levels side by side without sinking into the one it stands on", () => {
			// either body first in the world, walking either way across x = 500
			for (const order of ["left first", "right first"]) {
				for (const way of [1, -1]) {
					const meshes = [tile(-200, 0), tile(0, 200)];
					if (order === "right first") {
						meshes.reverse();
					}
					build(meshes, shape(), 500 - 60 * way, 400);
					walk(120);
					expect(walker.pos.y).toBeCloseTo(500 - foot, 6);
					const seen = walk(40, 3 * way);
					expect(walker.pos.x).toBeCloseTo(500 + 60 * way, 6);
					// never lower than it stands, nor higher
					expect(seen.maxY).toBeCloseTo(500 - foot, 6);
					expect(seen.minY).toBeCloseTo(500 - foot, 6);
					expect(seen.grounded).toBe(40);
				}
			}
		});

		it("walks beside another level without touching it", () => {
			for (const order of ["left first", "right first"]) {
				const meshes = [tile(-200, 0), tile(0, 200)];
				if (order === "right first") {
					meshes.reverse();
				}
				// on the left one, 5 from the seam: further from the edge of
				// the right one than its radius, all the way along
				build(meshes, shape(), 495, 400);
				const beside = parts[order === "right first" ? 0 : 1];
				walk(120);
				const heard = [];
				beside.onCollisionActive = (response) => {
					heard.push(response.grounded);
				};
				const seen = walk(40, 0, 3);
				expect(heard).toEqual([]);
				expect(seen.maxY).toBeCloseTo(500 - foot, 6);
				expect(seen.grounded).toBe(40);
			}
		});

		it("walks downhill off one level onto the next, on the ground all the way", () => {
			for (const order of ["slope first", "ground first"]) {
				const meshes = [downhill(), tile(0, 400)];
				if (order === "ground first") {
					meshes.reverse();
				}
				// over the slope, 300 up it
				build(
					meshes,
					shape(),
					200,
					500 - foot - 300 * Math.tan(Math.PI / 6) - 40,
				);
				walk(120);
				expect(adapter.isGrounded(walker)).toBe(true);
				const seen = walk(250, 2);
				expect(walker.pos.x).toBeCloseTo(700, 6);
				expect(walker.pos.y).toBeCloseTo(500 - foot, 3);
				expect(seen.grounded).toBe(250);
			}
		});

		it("set down on a slope, it is on a floor and under nothing: so its handlers hear", () => {
			build([downhill(), tile(0, 400)], shape(), 200, 300);
			const heard = [];
			walker.onCollisionActive = (response) => {
				heard.push({ grounded: response.grounded, ny: response.normal.y });
			};
			walk(120);
			heard.length = 0;
			let blockedUp = 0;
			const seen = walk(100, 2, 0, () => {
				// BLOCKED_UP: pushed down out of something over it
				if ((walker.body.immovableBlock & 4) !== 0) {
					blockedUp++;
				}
			});
			expect(seen.grounded).toBe(100);
			// every step of the way down, one contact, with the slope
			expect(heard).toHaveLength(100);
			for (const contact of heard) {
				expect(contact.grounded).toBe(true);
				// the way out is up: never "under the level"
				expect(contact.ny).toBeLessThan(-0.7);
			}
			expect(blockedUp).toBe(0);
		});

		it("downhill along a wall of the same level: floor and wall, in one contact a step", () => {
			// the slope, with a wall along its far side facing the walker
			const mesh = new TriangleMesh3d(
				[
					-400,
					-RISE,
					-200,
					0,
					0,
					-200,
					0,
					0,
					200,
					-400,
					-RISE,
					200,
					// the wall at z = 100, facing -z, from under the slope up
					-400,
					100,
					100,
					0,
					100,
					100,
					0,
					-400,
					100,
					-400,
					-400,
					100,
				],
				[...QUAD, 4, 5, 6, 4, 6, 7],
			);
			build([mesh], shape(), 200, 300);
			walker.pos.z = 80;
			const heard = [];
			walker.onCollisionActive = (response) => {
				heard.push(response.grounded);
			};
			walk(120);
			heard.length = 0;
			// down the slope, pressing into the wall
			const seen = walk(100, 2, 1);
			expect(walker.pos.z).toBeCloseTo(90, 3);
			expect(seen.grounded).toBe(100);
			expect(heard).toHaveLength(100);
			expect(
				heard.every((floor) => {
					return floor === true;
				}),
			).toBe(true);
		});
	});
});

describe("a bank too steep to walk on", () => {
	/**
	 * A floor at y = 0 from x = -600 to 0, and from there a bank rising
	 * toward +x by `degrees`, 600 across. Placed at (1000, 1000, 0).
	 */
	const bank = (degrees) => {
		const rise = 600 * Math.tan((degrees * Math.PI) / 180);
		return new TriangleMesh3d(
			[
				-600,
				0,
				-300,
				0,
				0,
				-300,
				0,
				0,
				300,
				-600,
				0,
				300,
				600,
				-rise,
				-300,
				600,
				-rise,
				300,
			],
			[0, 1, 2, 0, 2, 3, 1, 4, 5, 1, 5, 2],
		);
	};

	let adapter;
	let world;
	let walker;
	let rest;

	/** the default gravity, and a walker at rest on the floor 150 from the bank */
	const build = (degrees, shape, foot) => {
		adapter = new BuiltinAdapter();
		world = new World(0, 0, 4000, 4000, adapter);
		world.sortOn = "depth";
		const level = new Renderable(0, 0, 10, 10);
		level.applyAnchorTransform = false;
		level.bodyDef = { type: "static", shapes: [bank(degrees)] };
		world.addChild(level, 0);
		level.pos.set(1000, 1000, 0);
		walker = new Renderable(0, 0, 10, 40);
		walker.applyAnchorTransform = false;
		walker.alwaysUpdate = true;
		walker.bodyDef = {
			type: "dynamic",
			shapes: [shape],
			maxVelocity: { x: 11, y: 34 },
		};
		world.addChild(walker, 0);
		walker.pos.set(850, 1000 - foot - 5, 0);
		for (let i = 0; i < 60; i++) {
			world.update(1000 / 60);
		}
		rest = walker.pos.y;
		expect(rest).toBeCloseTo(1000 - foot, 3);
	};

	/** walk toward the bank at 5.5 a step, and say what was seen */
	const push = (steps) => {
		const seen = { grounded: 0, highest: 0 };
		for (let i = 0; i < steps; i++) {
			walker.body.vel.x = 5.5;
			world.update(1000 / 60);
			if (adapter.isGrounded(walker)) {
				seen.grounded++;
			}
			seen.highest = Math.max(seen.highest, rest - walker.pos.y);
		}
		return seen;
	};

	describe.each([
		{ name: "a sphere", shape: ball, foot: 10 },
		{ name: "a capsule", shape: hero, foot: 30 },
	])("$name", ({ shape, foot }) => {
		it.each([46, 50, 60, 75])(
			"walking into a bank of %i° is stopped at its foot, on the ground",
			(degrees) => {
				build(degrees, shape(), foot);
				const seen = push(120);
				// not lifted by it at all, and on the floor every step
				expect(seen.highest).toBeCloseTo(0, 6);
				expect(seen.grounded).toBe(120);
				// at the foot: short of where the bank starts, within its radius
				const x = walker.pos.x;
				expect(x).toBeLessThan(1000);
				expect(x).toBeGreaterThan(1000 - 10);
				// and there it stays, however long it pushes
				push(120);
				expect(walker.pos.x).toBeCloseTo(x, 6);
				expect(walker.pos.y).toBeCloseTo(rest, 6);
			},
		);

		it("a jump at the bank gains nothing: it comes back down to the foot", () => {
			for (const degrees of [50, 60]) {
				build(degrees, shape(), foot);
				push(60);
				const x = walker.pos.x;
				// 14 up, against a gravity of 0.98: a jump of about 93
				walker.body.vel.y = -14;
				const seen = push(200);
				expect(seen.highest).toBeLessThan(95);
				expect(walker.pos.y).toBeCloseTo(rest, 3);
				expect(walker.pos.x).toBeCloseTo(x, 3);
				expect(adapter.isGrounded(walker)).toBe(true);
			}
		});

		it("dropped onto the bank, it is held by it and slides down to the floor", () => {
			build(60, shape(), foot);
			// over the bank, 100 in from its foot: the bank is 173 up there
			walker.pos.set(1100, 1000 - 173 - foot - 40, 0);
			walker.body.vel.set(0, 0);
			let lowest = -Infinity;
			let onBank = 0;
			// until it is on the floor (it slides on along it from there)
			for (let i = 0; i < 200; i++) {
				world.update(1000 / 60);
				lowest = Math.max(lowest, walker.pos.y);
				if (adapter.isGrounded(walker)) {
					break;
				}
				if (walker.pos.x > 1000) {
					onBank++;
				}
			}
			// it came down the bank, not through it: many steps on its face,
			// none of them lower than the floor
			expect(onBank).toBeGreaterThan(10);
			expect(lowest).toBeLessThan(rest + 0.001);
			expect(walker.pos.y).toBeCloseTo(rest, 3);
			expect(walker.pos.x).toBeLessThan(1000);
			expect(adapter.isGrounded(walker)).toBe(true);
		});

		it("set down on a slope of 44° it stands and is grounded; on one of 46° it slides, and is not", () => {
			/** dropped over the slope 100 in from its foot, then left alone */
			const settle = (degrees) => {
				build(degrees, shape(), foot);
				const rise = 100 * Math.tan((degrees * Math.PI) / 180);
				walker.pos.set(1100, 1000 - rise - foot - 30, 0);
				walker.body.vel.set(0, 0);
				// until it lands
				const landed = [];
				walker.onCollisionActive = (response) => {
					landed.push(response.grounded);
				};
				for (let i = 0; i < 60 && landed.length === 0; i++) {
					world.update(1000 / 60);
				}
				// on a floor at 44°, against a bank at 46°
				expect(landed).toEqual([degrees < 45]);
				const from = { x: walker.pos.x, y: walker.pos.y };
				// and the ten steps after, still over the slope
				let grounded = 0;
				for (let i = 0; i < 10; i++) {
					world.update(1000 / 60);
					if (adapter.isGrounded(walker)) {
						grounded++;
					}
				}
				return { from, grounded };
			};

			const walkable = settle(44);
			expect(walkable.grounded).toBe(10);
			// where it landed: gravity does not slide it down
			expect(walker.pos.x).toBe(walkable.from.x);
			expect(walker.pos.y).toBeCloseTo(walkable.from.y, 6);

			const steep = settle(46);
			expect(steep.grounded).toBe(0);
			// on its way down it, toward the floor
			expect(walker.pos.x).toBeLessThan(steep.from.x - 1);
			expect(walker.pos.y).toBeGreaterThan(steep.from.y + 1);
			expect(walker.pos.x).toBeGreaterThan(1000);
		});

		it("a slope under 45° is still walked up, at the speed it walks", () => {
			build(44, shape(), foot);
			const seen = push(100);
			expect(seen.grounded).toBe(100);
			// 150 to the bank, then 400 up it
			expect(walker.pos.x).toBeCloseTo(850 + 550, 3);
			expect(seen.highest).toBeGreaterThan(380);
		});
	});
});

describe("a level that is a body like any other", () => {
	/** a level at (500, 500, 0) and a ball above it, in a world with gravity */
	const scene = (levelDef) => {
		const adapter = new BuiltinAdapter({ gravity: new Vector2d(0, 1) });
		const world = new World(0, 0, 2000, 2000, adapter);
		world.sortOn = "depth";
		const level = new Renderable(0, 0, 10, 10);
		level.applyAnchorTransform = false;
		level.alwaysUpdate = true;
		level.bodyDef = levelDef;
		world.addChild(level, 0);
		level.pos.set(500, 500, 0);
		const walker = new Renderable(0, 0, 10, 40);
		walker.applyAnchorTransform = false;
		walker.alwaysUpdate = true;
		walker.bodyDef = {
			type: "dynamic",
			shapes: [ball()],
			maxVelocity: { x: 6, y: 12 },
		};
		world.addChild(walker, 0);
		walker.pos.set(500, 440, 0);
		return { adapter, world, level, walker };
	};

	it("a level that is not static is under the ball, and on no floor itself", () => {
		// a raft: it moves, weighs a thousand balls, and nothing pulls it down
		const { adapter, world, level, walker } = scene({
			type: "dynamic",
			shapes: [floor()],
			gravityScale: 0,
			density: 1000,
		});
		let onRaft = 0;
		let raftGrounded = 0;
		for (let i = 0; i < 120; i++) {
			world.update(1000 / 60);
			if (adapter.isGrounded(walker)) {
				onRaft++;
			}
			if (adapter.isGrounded(level) || level.body.onSurface) {
				raftGrounded++;
			}
		}
		// the ball landed on it and stayed
		expect(onRaft).toBeGreaterThan(60);
		expect(adapter.isGrounded(walker)).toBe(true);
		// the raft stands on nothing: the floor is what it is, to the ball
		expect(raftGrounded).toBe(0);
	});

	it("a handler reads the depth of a contact: normalZ, overlapNZ and overlapZ", () => {
		// a wall across the depth axis at z = 60, facing the viewer (-z)
		const wall = new TriangleMesh3d(
			[-200, 200, 60, -200, -200, 60, 200, -200, 60, 200, 200, 60],
			[0, 2, 1, 0, 3, 2],
		);
		const { world, walker } = scene({ type: "static", shapes: [wall] });
		world.adapter.gravity.set(0, 0);
		walker.pos.set(500, 500, 0);
		const heard = [];
		for (const name of ["onCollisionStart", "onCollisionActive"]) {
			walker[name] = (response) => {
				heard.push({
					name,
					normal: [response.normal.x, response.normal.y, response.normalZ],
					overlapN: [
						response.overlapN.x,
						response.overlapN.y,
						response.overlapNZ,
					],
					overlapZ: response.overlapZ,
					depth: response.depth,
				});
			};
		}
		const ended = [];
		walker.onCollisionEnd = (response) => {
			ended.push(response);
		};
		// away from the viewer, into the wall: 4 a step, radius 10
		for (let i = 0; i < 14 && heard.length === 0; i++) {
			walker.body.velZ = 4;
			world.update(1000 / 60);
		}
		expect(
			heard.map((contact) => {
				return contact.name;
			}),
		).toEqual(["onCollisionStart", "onCollisionActive"]);
		for (const contact of heard) {
			// the way out is toward the viewer, and nowhere across the screen
			expect(contact.normal[0]).toBeCloseTo(0, 9);
			expect(contact.normal[1]).toBeCloseTo(0, 9);
			expect(contact.normal[2]).toBeCloseTo(-1, 9);
			// the legacy pair of them: the other way, and by the depth
			expect(contact.overlapN[2]).toBeCloseTo(1, 9);
			expect(contact.depth).toBeGreaterThan(0);
			expect(contact.overlapZ).toBeCloseTo(contact.depth, 9);
		}
		// held a radius off the wall
		expect(walker.pos.z).toBeCloseTo(50, 6);
		// and when it leaves, there is no response to read them from
		walker.pos.set(500, 500, -200);
		walker.body.velZ = 0;
		world.update(1000 / 60);
		expect(ended).toEqual([undefined]);
	});

	it("both handlers of a contact read the floor and the stops, each from its own side", () => {
		// a floor at y = 500 and a wall at x = 600, in one mesh
		const { world, level, walker } = scene({
			type: "static",
			shapes: [corner()],
		});
		const heard = { walker: [], level: [] };
		for (const [object, name] of [
			[walker, "walker"],
			[level, "level"],
		]) {
			object.onCollisionActive = (response, other) => {
				heard[name].push({
					mine: response.a === object && response.b === other,
					grounded: response.grounded,
					normal: [response.normal.x, response.normal.y, response.normalZ],
					// copied: the list and its vectors are the engine's own
					stops: response.contactNormals.map((normal) => {
						return [normal.x, normal.y, normal.z];
					}),
				});
			};
		}
		for (let i = 0; i < 60; i++) {
			world.update(1000 / 60);
		}
		expect(walker.pos.y).toBeCloseTo(490, 3);
		// at rest on the floor: one stop, straight down from the ball to the
		// level, and straight up from the level to the ball
		for (const [view, way] of [
			[heard.walker.at(-1), 1],
			[heard.level.at(-1), -1],
		]) {
			expect(view.mine).toBe(true);
			expect(view.grounded).toBe(true);
			expect(view.stops).toEqual([[0, way, 0]]);
			// the way out, for the one that hears it: the other way
			expect(view.normal[0]).toBeCloseTo(0, 9);
			expect(view.normal[1]).toBeCloseTo(-way, 9);
			expect(view.normal[2]).toBeCloseTo(0, 9);
		}

		// into the wall, on the floor: the two of them, to both
		heard.walker.length = 0;
		heard.level.length = 0;
		for (let i = 0; i < 60; i++) {
			walker.body.vel.x = 2;
			world.update(1000 / 60);
		}
		expect(walker.pos.x).toBeCloseTo(590, 3);
		expect(heard.walker).toHaveLength(60);
		expect(heard.level).toHaveLength(60);
		const mine = heard.walker.at(-1);
		const its = heard.level.at(-1);
		for (const view of [mine, its]) {
			expect(view.mine).toBe(true);
			// the floor is said to the level too: it is what a falling
			// platform asks
			expect(view.grounded).toBe(true);
			expect(view.stops).toHaveLength(2);
		}
		// toward the level from the ball: the wall is to its right (+x) and
		// the floor under it (+y, Y being down), the deepest first
		expect(mine.stops[0][0]).toBeCloseTo(1, 9);
		expect(mine.stops[0][1]).toBeCloseTo(0, 9);
		expect(mine.stops[0][2]).toBeCloseTo(0, 9);
		expect(mine.stops[1]).toEqual([0, 1, 0]);
		// and each of them the other way from the level, with no -0 in it
		its.stops.forEach((stop, i) => {
			stop.forEach((value, k) => {
				expect(value).toBeCloseTo(-mine.stops[i][k], 9);
				expect(Object.is(value, -0)).toBe(false);
			});
		});
		// the one normal of the pair is between the two, and opposite for
		// the two of them: the ball leaves up and to the left
		expect(mine.normal[0]).toBeLessThan(-0.5);
		expect(mine.normal[1]).toBeLessThan(-0.2);
		for (let k = 0; k < 3; k++) {
			expect(its.normal[k]).toBeCloseTo(-mine.normal[k], 9);
		}
	});

	it("a contact of shapes that has ended says nothing of a floor", () => {
		const { world, level, walker } = scene({
			type: "static",
			shapes: [floor()],
		});
		const active = [];
		const ended = [];
		for (const [object, name] of [
			[walker, "walker"],
			[level, "level"],
		]) {
			object.onShapeCollisionActive = (contact) => {
				active.push({
					name,
					grounded: contact.grounded,
					count: contact.contactNormals.length,
				});
			};
			object.onShapeCollisionEnd = (contact) => {
				ended.push({
					name,
					grounded: contact.grounded,
					count: contact.contactNormals.length,
				});
			};
		}
		for (let i = 0; i < 60; i++) {
			world.update(1000 / 60);
		}
		// standing on it: both hear of the floor, and of one direction
		expect(active.at(-1)).toEqual(
			expect.objectContaining({ grounded: true, count: 1 }),
		);
		expect(ended).toEqual([]);
		// lifted off: the contact ends, with nothing left of what it was
		walker.pos.set(500, 100, 0);
		walker.body.vel.y = 0;
		world.update(1000 / 60);
		expect(ended).toEqual([
			{ name: "walker", grounded: false, count: 0 },
			{ name: "level", grounded: false, count: 0 },
		]);
	});

	it("a level of two meshes in one body: on the floor of one against the wall of the other", () => {
		// a wall at x = -100 facing +x, a mesh of its own
		const wall = () => {
			return new TriangleMesh3d(
				[-100, 0, -200, -100, -300, -200, -100, -300, 200, -100, 0, 200],
				[0, 2, 1, 0, 3, 2],
			);
		};
		// whichever of the two is listed first, and so found first
		for (const shapes of [
			[floor(), wall()],
			[wall(), floor()],
		]) {
			const { adapter, world, walker } = scene({ type: "static", shapes });
			for (let i = 0; i < 60; i++) {
				world.update(1000 / 60);
			}
			expect(walker.pos.y).toBeCloseTo(490, 3);
			let grounded = 0;
			for (let i = 0; i < 100; i++) {
				walker.body.vel.x = -2;
				world.update(1000 / 60);
				if (adapter.isGrounded(walker)) {
					grounded++;
				}
				// on the floor all the way: no hop off the wall
				expect(walker.pos.y).toBeCloseTo(490, 3);
			}
			// stopped by the wall, a radius off it
			expect(walker.pos.x).toBeCloseTo(410, 3);
			expect(grounded).toBe(100);
			expect(walker.body.vel.y).toBeCloseTo(0, 9);
		}
	});
});

describe("a body that travels further in a step than it is thick", () => {
	/**
	 * A floor at y = 0 cut into 20 × 20 squares, with a wall standing 400 on
	 * one side of it and a shelf 400 under it: a level with height to it, so
	 * that its triangles are sorted into cells of 20 a side, above and below
	 * the floor as well as across it.
	 */
	const cutFloor = () => {
		const vertices = [];
		const indices = [];
		const n = 20;
		for (let j = 0; j <= n; j++) {
			for (let i = 0; i <= n; i++) {
				vertices.push(-200 + i * 20, 0, -200 + j * 20);
			}
		}
		for (let j = 0; j < n; j++) {
			for (let i = 0; i < n; i++) {
				const a = j * (n + 1) + i;
				indices.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1);
			}
		}
		const w = vertices.length / 3;
		vertices.push(-200, 0, -200, -200, -400, -200, -200, -400, 200);
		vertices.push(-200, 0, 200, -200, 400, -200, 200, 400, -200, 200, 400, 200);
		indices.push(w, w + 2, w + 1, w, w + 3, w + 2, w + 4, w + 5, w + 6);
		return new TriangleMesh3d(vertices, indices);
	};

	/**
	 * Send a ball of radius 10 at a mesh at (500, 500, 0), `speed` a step
	 * along `axis` with no gravity, from 16 starts spread over one step's
	 * travel, and say where each ends.
	 */
	const send = (mesh, speed, axis, from) => {
		const ends = [];
		for (let k = 0; k < 16; k++) {
			const adapter = new BuiltinAdapter({ gravity: new Vector2d(0, 0) });
			const world = new World(0, 0, 4000, 4000, adapter);
			world.sortOn = "depth";
			const level = new Renderable(0, 0, 0, 0);
			level.applyAnchorTransform = false;
			level.bodyDef = { type: "static", shapes: [mesh] };
			world.addChild(level, 0);
			level.pos.set(500, 500, 0);
			const walker = new Renderable(0, 0, 0, 0);
			walker.applyAnchorTransform = false;
			walker.alwaysUpdate = true;
			walker.bodyDef = {
				type: "dynamic",
				shapes: [ball()],
				maxVelocity: { x: 500, y: 500 },
			};
			world.addChild(walker, 0);
			const start = from - 10 * speed - (k * speed) / 16 - 0.001;
			if (axis === "y") {
				walker.pos.set(530, start, 30);
			} else {
				walker.pos.set(start, 470, 30);
			}
			for (let i = 0; i < 30; i++) {
				// on its way until something stops it
				if (walker.pos[axis] < from - 20) {
					walker.body.vel[axis] = speed;
				}
				world.update(1000 / 60);
			}
			ends.push(walker.pos[axis]);
		}
		return ends;
	};

	it.each([25, 60, 150])(
		"lands on a finely cut floor at %i a step, from wherever in its step it meets it",
		(speed) => {
			// the floor is at y = 500: at rest on it, the ball's centre is at 490
			for (const end of send(cutFloor(), speed, "y", 500)) {
				expect(end).toBeCloseTo(490, 3);
			}
		},
	);

	it("lands on a floor that stops a body from both sides, and stays above it", () => {
		const sheet = floor();
		sheet.backFaceCollision = true;
		for (const speed of [12, 25, 60]) {
			for (const end of send(sheet, speed, "y", 500)) {
				expect(end).toBeCloseTo(490, 3);
			}
		}
	});

	it("is stopped by the back of a wall that stops both ways, on the side it came from", () => {
		// a wall at x = 500 whose front faces +x: the ball comes at its back
		const fence = new TriangleMesh3d(
			[0, 200, -200, 0, -200, -200, 0, -200, 200, 0, 200, 200],
			[0, 2, 1, 0, 3, 2],
		);
		fence.backFaceCollision = true;
		for (const speed of [12, 25, 60]) {
			for (const end of send(fence, speed, "x", 500)) {
				expect(end).toBeCloseTo(490, 3);
			}
		}
		// the same wall stopping from its front only lets it through
		const oneWay = fence.clone();
		oneWay.backFaceCollision = false;
		for (const end of send(oneWay, 25, "x", 500)) {
			expect(end).toBeGreaterThan(520);
		}
	});
});

describe("a ceiling in a mesh level", () => {
	/**
	 * A room in one mesh: a floor at y = 0 facing up and a ceiling `height`
	 * over it facing down, both 400 × 400. Placed at (500, 500, 0).
	 */
	const room = (height) => {
		return new TriangleMesh3d(
			[
				-200,
				0,
				-200,
				200,
				0,
				-200,
				200,
				0,
				200,
				-200,
				0,
				200,
				// the ceiling
				-200,
				-height,
				-200,
				200,
				-height,
				-200,
				200,
				-height,
				200,
				-200,
				-height,
				200,
			],
			// the ceiling's corners the other way round: its front is under it
			[...QUAD, 4, 6, 5, 4, 7, 6],
		);
	};

	it.each([
		{ name: "a sphere", shape: ball, foot: 10 },
		{ name: "a capsule", shape: hero, foot: 30 },
	])(
		"$name jumping into it is put back under it, its rise stopped, and is not grounded",
		({ shape, foot }) => {
			const adapter = new BuiltinAdapter({ gravity: new Vector2d(0, 1) });
			const world = new World(0, 0, 2000, 2000, adapter);
			world.sortOn = "depth";
			// 40 of headroom over the body at rest
			const height = 2 * foot + 40;
			const level = new Renderable(0, 0, 10, 10);
			level.applyAnchorTransform = false;
			level.bodyDef = { type: "static", shapes: [room(height)] };
			world.addChild(level, 0);
			level.pos.set(500, 500, 0);
			const walker = new Renderable(0, 0, 10, 40);
			walker.applyAnchorTransform = false;
			walker.alwaysUpdate = true;
			walker.bodyDef = {
				type: "dynamic",
				shapes: [shape()],
				maxVelocity: { x: 6, y: 12 },
			};
			world.addChild(walker, 0);
			walker.pos.set(500, 500 - foot - 5, 0);
			for (let i = 0; i < 60; i++) {
				world.update(1000 / 60);
			}
			expect(walker.pos.y).toBeCloseTo(500 - foot, 3);
			expect(adapter.isGrounded(walker)).toBe(true);

			const heard = [];
			walker.onCollisionActive = (response) => {
				heard.push({
					grounded: response.grounded,
					ny: response.normal.y,
					depth: response.depth,
					stops: stops(response),
				});
			};
			// a jump of 66 with nothing over it: 11, 10, 9... a step
			walker.body.vel.y = -12;
			walker.body.jumping = true;
			const under = 500 - height + foot;
			let highest = Infinity;
			let grounded = 0;
			let steps = 0;
			while (heard.length === 0 && steps < 12) {
				walker.body.vel.x = 2;
				world.update(1000 / 60);
				steps++;
				highest = Math.min(highest, walker.pos.y);
				if (adapter.isGrounded(walker)) {
					grounded++;
				}
			}
			// 11 + 10 + 9 + 8 + 7 is 45: into the ceiling on the fifth step
			expect(steps).toBe(5);
			expect(heard).toEqual([
				{
					// a ceiling is no floor: the way out is down, by the 5 it
					// went in, and what stopped it is over it (-Y is up)
					grounded: false,
					ny: 1,
					depth: expect.closeTo(5, 3),
					stops: [[0, -1, 0]],
				},
			]);
			// put back under it, and never through it
			expect(walker.pos.y).toBeCloseTo(under, 3);
			expect(highest).toBeCloseTo(under, 3);
			// its rise is stopped, and what it walks at is left to it
			expect(walker.body.vel.y).toBe(0);
			expect(walker.body.vel.x).toBe(2);
			expect(grounded).toBe(0);
			expect(walker.body.jumping).toBe(false);
			expect(walker.body.falling).toBe(true);

			// and it falls back to the floor, walking on
			let down = 0;
			for (let i = 0; i < 60; i++) {
				walker.body.vel.x = 2;
				world.update(1000 / 60);
				highest = Math.min(highest, walker.pos.y);
				if (adapter.isGrounded(walker)) {
					down++;
				}
			}
			expect(highest).toBeCloseTo(under, 3);
			expect(walker.pos.y).toBeCloseTo(500 - foot, 3);
			expect(walker.pos.x).toBeCloseTo(500 + 2 * 65, 3);
			expect(down).toBeGreaterThan(40);
		},
	);
});

describe("on a mesh level: a kerb, a ledge, a bounce, a ray, and a handler that says no", () => {
	/**
	 * A level at (1000, 1000, 0) and a walker put at a place, in a world of
	 * its own. `gravity` is the default (0.98 a step) when left out.
	 */
	const stage = (mesh, shape, x, y, def = {}, gravity = undefined) => {
		const adapter =
			gravity === undefined
				? new BuiltinAdapter()
				: new BuiltinAdapter({ gravity: new Vector2d(0, gravity) });
		const world = new World(0, 0, 4000, 4000, adapter);
		world.sortOn = "depth";
		const level = new Renderable(0, 0, 10, 10);
		level.applyAnchorTransform = false;
		level.bodyDef = { type: "static", shapes: [mesh] };
		world.addChild(level, 0);
		level.pos.set(1000, 1000, 0);
		const walker = new Renderable(0, 0, 10, 40);
		walker.applyAnchorTransform = false;
		walker.alwaysUpdate = true;
		walker.bodyDef = {
			type: "dynamic",
			shapes: [shape],
			maxVelocity: { x: 11, y: 12 },
			...def,
		};
		world.addChild(walker, 0);
		walker.pos.set(x, y, 0);
		return { adapter, world, level, walker };
	};

	const shapes = [
		{ name: "a sphere", shape: ball, foot: 10 },
		{ name: "a capsule", shape: hero, foot: 30 },
	];

	describe.each(shapes)("$name at a kerb", ({ shape, foot }) => {
		/**
		 * A floor at y = 0 up to x = 0, a riser there `height` high facing
		 * the walker, and a floor on from its top.
		 */
		const kerb = (height) => {
			return new TriangleMesh3d(
				[
					-300,
					0,
					-200,
					0,
					0,
					-200,
					0,
					0,
					200,
					-300,
					0,
					200,
					// the riser, from the ground up
					0,
					0,
					-200,
					0,
					-height,
					-200,
					0,
					-height,
					200,
					0,
					0,
					200,
					// the floor on top
					0,
					-height,
					-200,
					300,
					-height,
					-200,
					300,
					-height,
					200,
					0,
					-height,
					200,
				],
				[...QUAD, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11],
			);
		};

		/** at rest 100 before the kerb, then `steps` at a speed toward it */
		const walkAt = (height, speed, steps = 100) => {
			const { adapter, world, walker } = stage(
				kerb(height),
				shape(),
				900,
				1000 - foot - 5,
			);
			for (let i = 0; i < 60; i++) {
				world.update(1000 / 60);
			}
			expect(walker.pos.y).toBeCloseTo(1000 - foot, 3);
			let grounded = 0;
			let highest = 0;
			for (let i = 0; i < steps; i++) {
				walker.body.vel.x = speed;
				world.update(1000 / 60);
				if (adapter.isGrounded(walker)) {
					grounded++;
				}
				highest = Math.max(highest, 1000 - foot - walker.pos.y);
			}
			return {
				x: walker.pos.x,
				// how far over the lower floor it stands
				up: 1000 - foot - walker.pos.y,
				grounded,
				highest,
			};
		};

		// its radius is 10, and it walks at 3 a step

		it("rides over one a quarter of its radius high, without slowing", () => {
			const seen = walkAt(2.5, 3);
			expect(seen.x).toBeCloseTo(900 + 3 * 100, 3);
			expect(seen.up).toBeCloseTo(2.5, 3);
			expect(seen.highest).toBeCloseTo(2.5, 3);
			expect(seen.grounded).toBe(100);
		});

		it("rides over one half its radius high, a few steps the slower", () => {
			const seen = walkAt(5, 3);
			// on top and still walking: what it lost on the kerb is less than
			// three steps' worth
			expect(seen.up).toBeCloseTo(5, 3);
			expect(seen.x).toBeGreaterThan(900 + 3 * 97);
			expect(seen.x).toBeLessThan(900 + 3 * 100);
			// never thrown higher than the kerb is, and off the ground for a
			// step of it at most
			expect(seen.highest).toBeCloseTo(5, 3);
			expect(seen.grounded).toBeGreaterThanOrEqual(99);
		});

		it("is stopped by one taller than its radius, at its foot", () => {
			const seen = walkAt(12, 3);
			// a radius short of the riser, on the lower floor, never lifted
			expect(seen.x).toBeCloseTo(990, 3);
			expect(seen.up).toBeCloseTo(0, 6);
			expect(seen.highest).toBeCloseTo(0, 6);
			expect(seen.grounded).toBe(100);
		});

		it("at three quarters of its radius: stopped at a walk, over it at a run (measured)", () => {
			// A measurement of what the engine does today, not a setting:
			// nothing in it names this height. A rim the foot meets within
			// 45° of straight under it is a floor (up to about 0.3 of the
			// radius); above that the rim only pushes the foot back and up,
			// and whether that carries it over is a matter of its speed
			// against gravity. Move these numbers when the engine changes.
			const walking = walkAt(7.5, 3);
			expect(walking.up).toBeCloseTo(0, 6);
			expect(walking.highest).toBeCloseTo(0, 6);
			// held at the kerb, a hair nearer to it than at a taller one
			expect(walking.x).toBeGreaterThan(990);
			expect(walking.x).toBeLessThan(991);
			expect(walking.grounded).toBe(100);
			// at 5.5 a step, the speed the bank is pushed at above, it is over
			// within the 100 it has to the kerb and a few steps more
			const running = walkAt(7.5, 5.5, 30);
			expect(running.up).toBeCloseTo(7.5, 3);
			expect(running.x).toBeGreaterThan(1010);
		});
	});

	describe.each(shapes)("$name with a bounce", ({ shape, foot }) => {
		const RISE = 300 * Math.tan(Math.PI / 6);
		const meshes = {
			"a floor": {
				mesh: () => {
					return new TriangleMesh3d(
						[-300, 0, -200, 300, 0, -200, 300, 0, 200, -300, 0, 200],
						QUAD,
					);
				},
				// its centre at rest over the level's origin
				rest: 1000 - foot,
			},
			"a slope of 30°": {
				mesh: () => {
					return new TriangleMesh3d(
						[
							-300,
							RISE,
							-200,
							300,
							-RISE,
							-200,
							300,
							-RISE,
							200,
							-300,
							RISE,
							200,
						],
						QUAD,
					);
				},
				// a round foot stands off a slope by its radius along the
				// normal, which is further straight up
				rest: 1000 - 10 / Math.cos(Math.PI / 6) - (foot - 10),
			},
		};

		it.each(Object.keys(meshes))(
			"dropped on %s, it comes back up by half its speed, straight up, and settles",
			(name) => {
				const { mesh, rest } = meshes[name];
				// a gravity of 1 and a fall speed capped at 12: it arrives at 12
				const { adapter, world, walker } = stage(
					mesh(),
					shape(),
					1000,
					900 - foot,
					{ restitution: 0.5 },
					1,
				);
				expect(walker.body.bounce).toBe(0.5);
				const leaving = [];
				const peaks = [];
				let before = 0;
				let peak = Infinity;
				for (let i = 0; i < 80; i++) {
					world.update(1000 / 60);
					const now = walker.body.vel.y;
					if (before > 0 && now < 0) {
						// turned back this step: on the surface, going up
						expect(walker.pos.y).toBeCloseTo(rest, 3);
						// (how high the bounce before this one took it)
						if (leaving.length > 0) {
							peaks.push(rest - peak);
						}
						leaving.push(now);
						peak = Infinity;
					}
					peak = Math.min(peak, walker.pos.y);
					before = now;
					// straight up and down, on a slope as on a floor: a floor
					// stops a body straight down whatever its slope, and that
					// is the way it is sent back, not off the slope's normal
					expect(walker.pos.x).toBe(1000);
					expect(walker.body.vel.x).toBe(0);
					expect(walker.pos.z).toBe(0);
				}
				// each time by half of what it came down at
				expect(leaving.slice(0, 3)).toEqual([-6, -3, -1.5]);
				// and so less high each time: 5 + 4 + 3 + 2 + 1, then 2 + 1
				expect(peaks[0]).toBeCloseTo(15, 3);
				expect(peaks[1]).toBeCloseTo(3, 3);
				// at rest on it in the end, and on the ground
				expect(walker.pos.y).toBeCloseTo(rest, 3);
				expect(adapter.isGrounded(walker)).toBe(true);
				let grounded = 0;
				for (let i = 0; i < 20; i++) {
					world.update(1000 / 60);
					expect(walker.pos.y).toBeCloseTo(rest, 3);
					if (adapter.isGrounded(walker)) {
						grounded++;
					}
				}
				expect(grounded).toBe(20);
				// (what is left of its speed there is what gravity gives it in
				// a step, turned back: it is not 0, and it moves nothing)
				expect(Math.abs(walker.body.vel.y)).toBeLessThan(1);
			},
		);

		it("with no bounce it stays down where it lands", () => {
			const { mesh, rest } = meshes["a floor"];
			const { adapter, world, walker } = stage(
				mesh(),
				shape(),
				1000,
				900 - foot,
				{},
				1,
			);
			let landedAt = -1;
			for (let i = 0; i < 40; i++) {
				world.update(1000 / 60);
				if (landedAt < 0 && adapter.isGrounded(walker)) {
					landedAt = i;
				}
				if (landedAt >= 0) {
					expect(walker.pos.y).toBeCloseTo(rest, 3);
					expect(walker.body.vel.y).toBe(0);
				}
			}
			expect(landedAt).toBe(13);
		});
	});

	describe.each(shapes)("$name walking off a ledge", ({ shape, foot }) => {
		/** a floor at y = 0 up to x = 0, and another `drop` lower from there on */
		const ledge = (drop) => {
			return new TriangleMesh3d(
				[
					-300,
					0,
					-200,
					0,
					0,
					-200,
					0,
					0,
					200,
					-300,
					0,
					200,
					// the floor below
					0,
					drop,
					-200,
					300,
					drop,
					-200,
					300,
					drop,
					200,
					0,
					drop,
					200,
				],
				[...QUAD, 4, 5, 6, 4, 6, 7],
			);
		};

		/** at rest 40 before the edge, then 40 steps at 3 a step over it */
		const walkOff = (drop) => {
			const { adapter, world, walker } = stage(
				ledge(drop),
				shape(),
				960,
				1000 - foot - 5,
				{},
				1,
			);
			for (let i = 0; i < 60; i++) {
				world.update(1000 / 60);
			}
			const steps = [];
			let y = walker.pos.y;
			for (let i = 0; i < 40; i++) {
				walker.body.vel.x = 3;
				world.update(1000 / 60);
				steps.push({
					x: walker.pos.x,
					fell: walker.pos.y - y,
					speed: walker.body.vel.y,
					grounded: adapter.isGrounded(walker),
				});
				y = walker.pos.y;
			}
			return { steps, walker };
		};

		it("the floor further below than its stride: it is not set down, and falls to it", () => {
			// 40 down, and a stride of 3
			const { steps, walker } = walkOff(40);
			const air = steps.filter((step) => {
				return !step.grounded;
			});
			// on the ground up to the edge, in the air from there, and on the
			// ground again: one flight, with nothing in the middle of it
			const first = steps.findIndex((step) => {
				return !step.grounded;
			});
			expect(first).toBeGreaterThan(10);
			expect(
				steps.slice(first, first + air.length).every((step) => {
					return !step.grounded;
				}),
			).toBe(true);
			// off the edge by then, its centre past it
			expect(steps[first].x).toBeGreaterThan(1000);
			// a fall and nothing else: a step faster at each, moved by its
			// speed alone, never put anywhere
			expect(
				air.map((step) => {
					return step.speed;
				}),
			).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
			for (const step of air) {
				expect(step.fell).toBeCloseTo(step.speed, 6);
			}
			// and landed on the floor below, walking on
			expect(walker.pos.y).toBeCloseTo(1000 + 40 - foot, 3);
			expect(steps.at(-1).grounded).toBe(true);
			expect(walker.pos.x).toBeCloseTo(960 + 3 * 40, 6);
		});

		it("the floor within its stride below: down onto it, on the ground at every step", () => {
			// 2 down, and a stride of 3
			const { steps, walker } = walkOff(2);
			const air = steps.filter((step) => {
				return !step.grounded;
			});
			// Round the edge, set down on it, and on to the floor below. The
			// step past the edge used to be in the air: the lift of the edge
			// under the foot was worked out as for a face, came out just
			// over the stride, and that refused the whole set-down.
			expect(air).toEqual([]);
			// never falling faster than one step of gravity
			for (const step of steps) {
				expect(step.speed).toBeLessThanOrEqual(1);
			}
			expect(walker.pos.y).toBeCloseTo(1000 + 2 - foot, 3);
			expect(steps.at(-1).grounded).toBe(true);
		});
	});

	describe("a ray in depth and a level that is switched off, or gone", () => {
		/** a floor with a wall on it: the box around it is 300 tall */
		const walled = () => {
			return corner();
		};
		// along the x axis, 100 above the floor, toward the face of the wall,
		// which stands at x = 1100
		const cast = (world) => {
			return world.adapter.raycast3d(
				new Vector3d(600, 900, 0),
				new Vector3d(1400, 900, 0),
			);
		};

		it("raycast3d passes a mesh that is not active, and meets it again when it is", () => {
			const mesh = walled();
			const { world, level } = stage(mesh, ball(), 900, 400, {}, 0);
			world.update(16);
			const hit = cast(world);
			expect(hit).not.toBeNull();
			expect(hit.renderable).toBe(level);
			expect(hit.point.x).toBeCloseTo(1100, 3);

			mesh.isActive = false;
			expect(cast(world)).toBeNull();
			// through a step too
			world.update(16);
			expect(cast(world)).toBeNull();

			mesh.isActive = true;
			expect(cast(world)?.renderable).toBe(level);
		});

		it("raycast3d reads only the active shapes of a level made of several", () => {
			// the wall and floor above, and a second mesh further on that
			// alone is left active: another wall, at x = 1250
			const near = walled();
			const far = new TriangleMesh3d(
				[250, 0, -200, 250, -300, -200, 250, -300, 200, 250, 0, 200],
				QUAD,
			);
			const { world, level } = stage(near, ball(), 900, 400, {}, 0);
			level.body.addShape(far);
			world.update(16);
			expect(cast(world).point.x).toBeCloseTo(1100, 3);
			near.isActive = false;
			const hit = cast(world);
			expect(hit.renderable).toBe(level);
			expect(hit.point.x).toBeCloseTo(1250, 3);
		});

		it("raycast3d no longer meets a level taken out of the world", () => {
			const { world, level, walker } = stage(walled(), ball(), 900, 400, {}, 0);
			world.update(16);
			expect(cast(world)?.renderable).toBe(level);
			world.removeChildNow(level);
			// at once, and after the step that follows
			expect(cast(world)).toBeNull();
			world.update(16);
			expect(cast(world)).toBeNull();
			// and what is left is still found: the ball, by a ray at it
			const hit = world.adapter.raycast3d(
				new Vector3d(900, 400, -600),
				new Vector3d(900, 400, 600),
			);
			expect(hit?.renderable).toBe(walker);
		});
	});

	describe("the floor a walker is kept on, and a handler that says no to it", () => {
		const RISE = 300 * Math.tan(Math.PI / 6);
		/** a slope of 30° going down toward +x, through the level's origin */
		const downhill = () => {
			return new TriangleMesh3d(
				[-300, -RISE, -200, 300, RISE, -200, 300, RISE, 200, -300, -RISE, 200],
				QUAD,
			);
		};
		/** where a ball's centre is when it stands on the slope at `x` */
		const onSlope = (x) => {
			return (
				1000 + (x - 1000) * Math.tan(Math.PI / 6) - 10 / Math.cos(Math.PI / 6)
			);
		};

		/**
		 * A ball walking down the slope at 2 a step under a gravity of 1,
		 * with a legacy `onCollision` that answers `false` for the level from
		 * the sixth step on when `refuses` is true.
		 */
		const walkDown = (refuses) => {
			const { adapter, world, level, walker } = stage(
				downhill(),
				ball(),
				900,
				onSlope(900) - 20,
				{},
				1,
			);
			let no = false;
			let calls = [];
			walker.onCollision = (response, other) => {
				calls.push({ grounded: response.grounded, overlap: response.overlap });
				return !(no && other === level);
			};
			for (let i = 0; i < 60; i++) {
				world.update(1000 / 60);
			}
			const steps = [];
			for (let i = 0; i < 16; i++) {
				no = refuses && i >= 5;
				calls = [];
				walker.body.vel.x = 2;
				world.update(1000 / 60);
				steps.push({
					x: walker.pos.x,
					y: walker.pos.y,
					speed: walker.body.vel.y,
					grounded: adapter.isGrounded(walker),
					calls,
				});
			}
			return steps;
		};

		it("a level its handler says no to does not move it: asked of the floor, and left where it was", () => {
			// The floor pass has to put the body on the slope to measure the
			// level with it there, and its handler is asked then. An answer
			// of `false` declines the level, push-out and all: the body is
			// put back where it was, as for any contact it declines.
			const kept = walkDown(false);
			const refused = walkDown(true);
			// alike while the handler agrees: on the slope, on the ground
			for (let i = 0; i < 5; i++) {
				expect(refused[i].y).toBe(kept[i].y);
				expect(refused[i].y).toBeCloseTo(onSlope(refused[i].x), 3);
				expect(refused[i].grounded).toBe(true);
			}
			// The step it first says no: where it was, one step of gravity
			// lower, and nothing else. That is 2 × tan(30°) - 1, about 0.155,
			// above the slope, which has fallen away under its stride; the
			// walker that agrees is on the slope
			const turn = refused[5];
			expect(turn.y).toBe(refused[4].y + 1);
			expect(onSlope(turn.x) - turn.y).toBeCloseTo(
				2 * Math.tan(Math.PI / 6) - 1,
				4,
			);
			expect(kept[5].y).toBeCloseTo(onSlope(kept[5].x), 4);
			// its handler was asked once, about a floor it would only touch
			expect(turn.calls).toHaveLength(1);
			expect(turn.calls[0].grounded).toBe(true);
			expect(turn.calls[0].overlap).toBeCloseTo(0, 6);
			// and its answer is kept: no ground under it, its fall not stopped
			expect(turn.grounded).toBe(false);
			expect(turn.speed).toBe(1);
			expect(kept[5].grounded).toBe(true);
			expect(kept[5].speed).toBe(0);

			// from there it falls through the level as through nothing: never
			// set down again, a step faster each time
			for (let i = 6; i < 16; i++) {
				expect(refused[i].grounded).toBe(false);
				expect(refused[i].speed).toBe(i - 4);
				expect(refused[i].y - refused[i - 1].y).toBeCloseTo(i - 4, 6);
				expect(kept[i].grounded).toBe(true);
			}
			expect(refused[15].y).toBeGreaterThan(onSlope(refused[15].x) + 50);
			// told of the level while it is still in front of the surface,
			// and of nothing once its centre is behind it
			expect(refused[6].calls).toHaveLength(1);
			// (a fall of 2 on a slope that fell 2 × tan(30°), from 0.155 above)
			expect(refused[6].calls[0].overlap).toBeCloseTo(
				3 - 4 * Math.tan(Math.PI / 6),
				4,
			);
			expect(refused[15].calls).toEqual([]);
		});
	});
});

describe("a floor of boxes: 45° is the limit there too", () => {
	it("a sphere resting on the corner of a box is grounded while it is more on than off", () => {
		const settle = (offset) => {
			const adapter = new BuiltinAdapter({ gravity: new Vector2d(0, 0) });
			const world = new World(0, 0, 800, 600, adapter);
			world.sortOn = "depth";
			const block = new Renderable(0, 0, 100, 100);
			block.applyAnchorTransform = false;
			block.bodyDef = {
				type: "static",
				shapes: [new Box3d(0, 0, 0, 100, 100, 100)],
			};
			world.addChild(block, 0);
			block.pos.set(400, 400, 0);
			const sphere = new Renderable(0, 0, 20, 20);
			sphere.applyAnchorTransform = false;
			sphere.alwaysUpdate = true;
			sphere.bodyDef = { type: "dynamic", shapes: [new Sphere(0, 0, 0, 10)] };
			world.addChild(sphere, 0);
			// over the box's top edge at (450, 350), 9 from it along a line
			// leaning `offset` degrees out from straight up
			const a = (offset * Math.PI) / 180;
			sphere.pos.set(450 + Math.sin(a) * 9, 350 - Math.cos(a) * 9, 0);
			sphere.body.vel.y = 0.001;
			world.update(16);
			return adapter.isGrounded(sphere);
		};
		// the contact leans out with the sphere: 30° is a floor, 60° a wall
		expect(settle(30)).toBe(true);
		expect(settle(60)).toBe(false);
		// and the limit is at 45°, a degree either side of it
		expect(settle(44)).toBe(true);
		expect(settle(46)).toBe(false);
	});
});
