/**
 * Bodies sliding over a `TriangleMesh3d`: the edges its triangles share are
 * part of the surface, and nothing may catch on them.
 */
import {
	Application,
	type BodyShape,
	Box3d,
	boot,
	Renderable,
	Sphere,
	TriangleMesh3d,
	Vector3d,
	video,
	World,
} from "melonjs";
import { beforeAll, describe, expect, it } from "vitest";
import { Rapier3dAdapter } from "../src/index";

const STRIPS = 40;
const LENGTH = 32;
const SPEED = 400;

beforeAll(async () => {
	await Rapier3dAdapter.load();
	boot();
	const app = new Application(800, 600, {
		parent: "screen",
		renderer: video.CANVAS,
	});
	await app.init();
});

/**
 * A floor in strips across the way, each with corners of its own, as a glTF
 * has them.
 * @param wall - where a wall along the right of each strip goes, if there is
 * one: the `x` and the `z` of its corners
 * @param inside - whether the triangles face the other way
 * @returns the mesh
 */
const road = (wall?: (strip: number) => number[], inside = false) => {
	const vertices: number[] = [];
	const indices: number[] = [];
	const quad = (...corners: number[]) => {
		const n = vertices.length / 3;
		vertices.push(...corners);
		const faces = [n, n + 1, n + 2, n + 1, n + 3, n + 2];
		indices.push(...(inside ? faces.reverse() : faces));
	};
	for (let i = 0; i < STRIPS; i++) {
		const z = i * LENGTH;
		const end = z + LENGTH;
		quad(-600, 0, z, 600, 0, z, -600, 0, end, 600, 0, end);
		if (wall) {
			const [x1, z1] = wall(i);
			const [x2, z2] = wall(i + 1);
			quad(x1, -60, z1, x1, 0, z1, x2, -60, z2, x2, 0, z2);
		}
	}
	return new TriangleMesh3d(vertices, indices);
};

/**
 * Slide something without friction along a road.
 * @param mesh - the road
 * @param shape - what slides
 * @returns how fast it went at its slowest, how fast it ever went up, and
 * the `x` it ended at
 */
const slide = (mesh: TriangleMesh3d, shape: BodyShape) => {
	const adapter = new Rapier3dAdapter({
		gravity: { x: 0, y: 980, z: 0 },
		pixelsPerMeter: 64,
	});
	const world = new World(0, 0, 800, 600, adapter);
	const add = (type: "static" | "dynamic", s: BodyShape, y = 0, z = 0) => {
		const r = new Renderable(0, y, 10, 10);
		r.alwaysUpdate = true;
		r.bodyDef = { type, shapes: [s], friction: 0, restitution: 0 };
		world.addChild(r, z);
		return r;
	};
	add("static", mesh);
	const mover = add("dynamic", shape, -17, 40);
	const run = (frames: number, each = () => {}) => {
		for (let i = 0; i < frames; i++) {
			world.update(1000 / 60);
			each();
		}
	};
	run(20);
	adapter.setVelocity(mover, new Vector3d(0, 0, SPEED));
	let slowest = SPEED;
	let up = 0;
	run(90, () => {
		const { x, y, z } = adapter.getVelocity3d(mover);
		slowest = Math.min(slowest, Math.hypot(x, z));
		up = Math.max(up, -y);
	});
	return { slowest, up, x: mover.pos.x };
};

const MOVERS: [string, BodyShape][] = [
	["ball", new Sphere(0, 0, 0, 16)],
	["box", new Box3d(0, 0, 0, 30, 30, 30)],
];

describe("TriangleMesh3d", () => {
	it("is as smooth as a floor in one piece", () => {
		for (const inside of [false, true]) {
			for (const [name, shape] of MOVERS) {
				const { slowest, up } = slide(road(undefined, inside), shape);
				expect(slowest, name).toBeGreaterThan(SPEED * 0.99);
				expect(up, name).toBeLessThan(1);
			}
		}
	});

	it("leads round a bend without a stop at each of its sides", () => {
		const bend = (strip: number) => {
			const angle = (strip / STRIPS) * Math.PI;
			return [350 * Math.cos(angle) - 320, 350 * Math.sin(angle)];
		};
		for (const inside of [false, true]) {
			for (const [name, shape] of MOVERS) {
				const { slowest, up, x } = slide(road(bend, inside), shape);
				// turned a little at each side, it loses a little there
				expect(slowest, name).toBeGreaterThan(SPEED * 0.85);
				expect(up, name).toBeLessThan(5);
				// and it did go round, not through
				expect(x, name).toBeLessThan(-250);
			}
		}
	});
});
