import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
	Application,
	Body,
	boot,
	collision,
	Ellipse,
	Line,
	Rect,
	Renderable,
	video,
	World,
} from "../src/index.js";

describe("Collision detection (built-in)", () => {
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
		world = new World(0, 0, 800, 600);
	});

	describe("Collision Detector (SAT lookup)", () => {
		it("should detect collision between two overlapping Polygon-shaped bodies", () => {
			const r1 = new Renderable(0, 0, 32, 32);
			r1.anchorPoint.set(0, 0);
			world.addChild(r1);
			const body1 = new Body(r1, new Rect(0, 0, 32, 32));

			const r2 = new Renderable(16, 16, 32, 32);
			r2.anchorPoint.set(0, 0);
			world.addChild(r2);
			const body2 = new Body(r2, new Rect(0, 0, 32, 32));

			// Rect shapes are converted to Polygon, so this tests PolygonPolygon
			const result = world.detector.collides(body1, body2);
			expect(result).toEqual(true);
		});

		it("should not detect collision between two non-overlapping bodies", () => {
			const r1 = new Renderable(0, 0, 32, 32);
			r1.anchorPoint.set(0, 0);
			world.addChild(r1);
			const body1 = new Body(r1, new Rect(0, 0, 32, 32));

			const r2 = new Renderable(200, 200, 32, 32);
			r2.anchorPoint.set(0, 0);
			world.addChild(r2);
			const body2 = new Body(r2, new Rect(0, 0, 32, 32));

			const result = world.detector.collides(body1, body2);
			expect(result).toEqual(false);
		});

		it("should detect collision between Ellipse-shaped bodies", () => {
			const r1 = new Renderable(0, 0, 32, 32);
			r1.anchorPoint.set(0, 0);
			world.addChild(r1);
			const body1 = new Body(r1, new Ellipse(16, 16, 32, 32));

			const r2 = new Renderable(10, 10, 32, 32);
			r2.anchorPoint.set(0, 0);
			world.addChild(r2);
			const body2 = new Body(r2, new Ellipse(16, 16, 32, 32));

			// This tests EllipseEllipse
			const result = world.detector.collides(body1, body2);
			expect(result).toEqual(true);
		});

		it("an Ellipse with no size only meets what covers its place", () => {
			const makeBody = (x, shape) => {
				const renderable = new Renderable(x, 100, 32, 32);
				renderable.anchorPoint.set(0, 0);
				world.addChild(renderable);
				return new Body(renderable, shape);
			};
			const point = makeBody(100, new Ellipse(16, 16, 0, 0));
			for (const shape of [
				new Ellipse(16, 16, 32, 32),
				new Rect(0, 0, 32, 32),
			]) {
				const here = makeBody(100, shape);
				const elsewhere = makeBody(600, shape.clone());
				expect(world.detector.collides(point, here)).toEqual(true);
				expect(world.detector.collides(here, point)).toEqual(true);
				expect(world.detector.collides(point, elsewhere)).toEqual(false);
				expect(world.detector.collides(elsewhere, point)).toEqual(false);
			}
		});

		it("should detect collision between Polygon and Ellipse bodies", () => {
			const r1 = new Renderable(0, 0, 32, 32);
			r1.anchorPoint.set(0, 0);
			world.addChild(r1);
			const body1 = new Body(r1, new Rect(0, 0, 32, 32));

			const r2 = new Renderable(10, 10, 32, 32);
			r2.anchorPoint.set(0, 0);
			world.addChild(r2);
			const body2 = new Body(r2, new Ellipse(16, 16, 32, 32));

			// This tests PolygonEllipse
			const result = world.detector.collides(body1, body2);
			expect(result).toEqual(true);
		});

		it("should detect collision between Ellipse and Polygon bodies", () => {
			const r1 = new Renderable(0, 0, 32, 32);
			r1.anchorPoint.set(0, 0);
			world.addChild(r1);
			const body1 = new Body(r1, new Ellipse(16, 16, 32, 32));

			const r2 = new Renderable(10, 10, 32, 32);
			r2.anchorPoint.set(0, 0);
			world.addChild(r2);
			const body2 = new Body(r2, new Rect(0, 0, 32, 32));

			// This tests EllipsePolygon
			const result = world.detector.collides(body1, body2);
			expect(result).toEqual(true);
		});

		it("should set correct shape indices on collision response", () => {
			const r1 = new Renderable(0, 0, 32, 32);
			r1.anchorPoint.set(0, 0);
			world.addChild(r1);
			const body1 = new Body(r1, new Rect(0, 0, 32, 32));

			const r2 = new Renderable(16, 16, 32, 32);
			r2.anchorPoint.set(0, 0);
			world.addChild(r2);
			const body2 = new Body(r2, new Rect(0, 0, 32, 32));

			world.detector.collides(body1, body2);
			expect(world.detector.response.indexShapeA).toEqual(0);
			expect(world.detector.response.indexShapeB).toEqual(0);
		});
	});

	describe("Detector shouldCollide", () => {
		it("should return true for two valid collidable objects", () => {
			const r1 = new Renderable(0, 0, 32, 32);
			const body1 = new Body(r1, new Rect(0, 0, 32, 32));
			r1.body = body1;

			const r2 = new Renderable(10, 10, 32, 32);
			const body2 = new Body(r2, new Rect(0, 0, 32, 32));
			r2.body = body2;

			expect(world.detector.shouldCollide(r1, r2)).toEqual(true);
		});

		it("should return false for the same object", () => {
			const r1 = new Renderable(0, 0, 32, 32);
			const body1 = new Body(r1, new Rect(0, 0, 32, 32));
			r1.body = body1;

			expect(world.detector.shouldCollide(r1, r1)).toEqual(false);
		});

		it("should return false for kinematic objects", () => {
			const r1 = new Renderable(0, 0, 32, 32);
			const body1 = new Body(r1, new Rect(0, 0, 32, 32));
			r1.body = body1;

			const r2 = new Renderable(10, 10, 32, 32);
			const body2 = new Body(r2, new Rect(0, 0, 32, 32));
			r2.body = body2;
			r2.isKinematic = true;

			expect(world.detector.shouldCollide(r1, r2)).toEqual(false);
		});

		it("should return false when both bodies are static", () => {
			const r1 = new Renderable(0, 0, 32, 32);
			const body1 = new Body(r1, new Rect(0, 0, 32, 32));
			body1.setStatic(true);
			r1.body = body1;

			const r2 = new Renderable(10, 10, 32, 32);
			const body2 = new Body(r2, new Rect(0, 0, 32, 32));
			body2.setStatic(true);
			r2.body = body2;

			expect(world.detector.shouldCollide(r1, r2)).toEqual(false);
		});

		it("should respect collision masks", () => {
			const r1 = new Renderable(0, 0, 32, 32);
			const body1 = new Body(r1, new Rect(0, 0, 32, 32));
			body1.setCollisionMask(collision.types.PLAYER_OBJECT);
			body1.collisionType = collision.types.ENEMY_OBJECT;
			r1.body = body1;

			const r2 = new Renderable(10, 10, 32, 32);
			const body2 = new Body(r2, new Rect(0, 0, 32, 32));
			body2.collisionType = collision.types.WORLD_SHAPE;
			r2.body = body2;

			// r1 only collides with PLAYER_OBJECT, r2 is WORLD_SHAPE
			expect(world.detector.shouldCollide(r1, r2)).toEqual(false);
		});
	});

	describe("Detector multi-shape collision resolution", () => {
		it("should resolve collisions with multi-shape bodies (polyline junctions)", () => {
			// body with two line segments forming an L-shape junction
			const wall = new Renderable(0, 0, 200, 200);
			wall.anchorPoint.set(0, 0);
			world.addChild(wall);
			const wallBody = new Body(wall);
			// horizontal segment
			wallBody.addShape(
				new Line(0, 0, [
					{ x: 0, y: 100 },
					{ x: 100, y: 100 },
				]),
			);
			// vertical segment
			wallBody.addShape(
				new Line(0, 0, [
					{ x: 100, y: 0 },
					{ x: 100, y: 100 },
				]),
			);
			wallBody.setStatic(true);
			wall.body = wallBody;

			// object overlapping the junction corner
			const obj = new Renderable(90, 90, 20, 20);
			obj.anchorPoint.set(0, 0);
			world.addChild(obj);
			const objBody = new Body(obj, new Rect(0, 0, 20, 20));
			obj.body = objBody;

			const result = world.detector.collides(objBody, wallBody);
			expect(result).toEqual(true);
		});

		it("should not enter extra passes for single-shape bodies", () => {
			const r1 = new Renderable(0, 0, 32, 32);
			r1.anchorPoint.set(0, 0);
			world.addChild(r1);
			const body1 = new Body(r1, new Rect(0, 0, 32, 32));

			const r2 = new Renderable(16, 16, 32, 32);
			r2.anchorPoint.set(0, 0);
			world.addChild(r2);
			const body2 = new Body(r2, new Rect(0, 0, 32, 32));
			body2.setStatic(true);

			// single-shape collision should work normally
			const result = world.detector.collides(body1, body2);
			expect(result).toEqual(true);
		});

		it("collisions() should resolve overlap with a multi-shape static body", () => {
			const wall = new Renderable(0, 0, 200, 200);
			wall.anchorPoint.set(0, 0);
			world.addChild(wall);
			const wallBody = new Body(wall);
			wallBody.addShape(
				new Line(0, 0, [
					{ x: 0, y: 100 },
					{ x: 100, y: 100 },
				]),
			);
			wallBody.addShape(
				new Line(0, 0, [
					{ x: 100, y: 0 },
					{ x: 100, y: 100 },
				]),
			);
			wallBody.setStatic(true);
			wall.body = wallBody;

			const obj = new Renderable(90, 90, 20, 20);
			obj.anchorPoint.set(0, 0);
			world.addChild(obj);
			const objBody = new Body(obj, new Rect(0, 0, 20, 20));
			obj.body = objBody;

			// insert into broadphase
			world.broadphase.insert(wall);
			world.broadphase.insert(obj);

			const hadCollision = world.detector.collisions(obj);
			expect(hadCollision).toEqual(true);
		});
	});

	describe("World.step with for...of", () => {
		it("should skip static bodies", () => {
			const r = new Renderable(0, 0, 32, 32);
			r.alwaysUpdate = true;
			const body = new Body(r, new Rect(0, 0, 32, 32));
			body.setStatic(true);
			body.force.set(0, 0);
			r.body = body;

			world.addBody(body);
			world.step(16);
			// static body should not have force applied
			expect(body.force.x).toEqual(0);
			expect(body.force.y).toEqual(0);
		});

		it("should skip bodies with no ancestor", () => {
			const r = new Renderable(0, 0, 32, 32);
			const body = new Body(r, new Rect(0, 0, 32, 32));
			world.addBody(body);

			// remove ancestor to simulate destroyed object
			body.ancestor = undefined;

			// should not crash
			expect(() => {
				return world.step(16);
			}).not.toThrow();
		});
	});
});
