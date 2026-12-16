/**
 * A mirrored Ellipse is the same ellipse.
 *
 * `scale(-1, 1)`, which mirrors a polygon, gave an ellipse a negative radius:
 * its bounds had their left edge right of their right one, so they overlapped
 * nothing. A ray no longer found the shape, and its body only collided where
 * the bounds of its renderable stood in for it.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	Body,
	boot,
	collision,
	Ellipse,
	Rect,
	Renderable,
	Vector2d,
	video,
	World,
} from "../src/index.js";

const boundsOf = (shape) => {
	const { left, top, right, bottom } = shape.getBounds();
	return { left, top, right, bottom };
};

describe("Shape : mirrored Ellipse", () => {
	for (const [x, y] of [
		[-1, 1],
		[1, -1],
		[-1, -1],
	]) {
		it(`scale(${x}, ${y}) keeps the radii and the bounds`, () => {
			const e = new Ellipse(10, 20, 100, 50).scale(x, y);
			expect(e.radius).toBe(50);
			expect(e.radiusV.x).toBe(50);
			expect(e.radiusV.y).toBe(25);
			expect(boundsOf(e)).toEqual({
				left: -40,
				top: -5,
				right: 60,
				bottom: 45,
			});
		});
	}

	it("scales and mirrors in one call", () => {
		const e = new Ellipse(0, 0, 100, 50).scale(-2, 1);
		expect(boundsOf(e)).toEqual({
			left: -100,
			top: -25,
			right: 100,
			bottom: 25,
		});
	});

	it("keeps the angle of a rotated ellipse", () => {
		const e = new Ellipse(0, 0, 100, 50).rotate(0.7);
		const before = boundsOf(e);
		e.scale(-1, 1);
		expect(e.angle).toBeCloseTo(0.7);
		expect(boundsOf(e)).toEqual(before);
	});

	it("takes a negative size", () => {
		const e = new Ellipse(0, 0, -100, 50);
		expect(boundsOf(e)).toEqual({ left: -50, top: -25, right: 50, bottom: 25 });
		expect(e.contains(40, 0)).toBe(true);
	});

	describe("in a world", () => {
		let app;
		beforeAll(async () => {
			boot();
			app = new Application(128, 128, {
				parent: "screen",
				scale: "auto",
				renderer: video.CANVAS,
			});
			await app.init();
		});
		afterAll(() => {
			app?.destroy();
		});

		const bodyOn = (world, x, y, size, shape) => {
			const r = new Renderable(x, y, size, size);
			r.anchorPoint.set(0, 0);
			r.isKinematic = false;
			r.alwaysUpdate = true;
			r.body = new Body(r, shape);
			world.addChild(r);
			return r;
		};

		// a ball of radius 20 in a renderable of the given size, overlapping a
		// wall by 10 pixels: where the wall pushes it, and what a ray coming
		// down on it meets
		const run = (size, ...mirror) => {
			const world = new World(0, 0, 800, 600);
			world.adapter.gravity.set(0, 0);
			const wall = bodyOn(world, 100, 100, 40, new Rect(0, 0, 40, 40));
			wall.body.collisionType = collision.types.WORLD_SHAPE;
			wall.body.isStatic = true;
			const ball = bodyOn(
				world,
				70,
				100,
				size,
				new Ellipse(20, 20, 40, 40).scale(...mirror),
			);
			let hits = 0;
			ball.onCollision = () => {
				hits++;
				return true;
			};
			world.update(16);
			const ray = world.adapter.raycast(
				new Vector2d(ball.pos.x + 20, 0),
				new Vector2d(ball.pos.x + 20, 115),
			);
			const result = {
				hits,
				x: ball.pos.x,
				ray: ray?.renderable === ball ? ray.point.y : null,
			};
			world.destroy();
			return result;
		};

		for (const mirror of [[1, 1], [-1, 1], [1, -1], [-1]]) {
			it(`scale(${mirror.join(", ")}): the ball is pushed out, and a ray meets it`, () => {
				expect(run(40, ...mirror)).toEqual({ hits: 1, x: 60, ray: 100 });
			});

			it(`scale(${mirror.join(", ")}): the same with a shape larger than its renderable`, () => {
				const { hits, x } = run(0, ...mirror);
				expect({ hits, x }).toEqual({ hits: 1, x: 60 });
			});
		}
	});
});
