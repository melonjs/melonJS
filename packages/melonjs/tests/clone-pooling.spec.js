import { beforeAll, describe, expect, it } from "vitest";
import {
	Body,
	Box3d,
	boot,
	Capsule3d,
	ConvexHull3d,
	Ellipse,
	getPool,
	Line,
	Point,
	Polygon,
	Rect,
	Renderable,
	RoundRect,
	Sphere,
	TriangleMesh3d,
	Vector2d,
} from "../src/index.js";

/**
 * `clone()` on every shape: a copy that shares nothing with the original, and
 * for the shapes that have a pool, one that comes from it. A pooled copy has
 * been another shape before, so nothing of that one may show.
 */
const at = (...coordinates) => {
	return coordinates.map(([x, y]) => {
		return new Vector2d(x, y);
	});
};
const floats = (list) => {
	return Array.from(list, (n) => {
		return Math.round(n * 1000) / 1000;
	});
};
const flat = (shape) => {
	const bounds = shape.getBounds();
	return {
		pos: [shape.pos.x, shape.pos.y],
		points: shape.points.map(({ x, y }) => {
			return floats([x, y]);
		}),
		edges: shape.edges.map(({ x, y }) => {
			return floats([x, y]);
		}),
		normals: shape.edgeNormals.map(({ x, y }) => {
			return floats([x, y]);
		}),
		indices: [...shape.getIndices()],
		bounds: floats([bounds.left, bounds.top, bounds.right, bounds.bottom]),
	};
};
const solid = (shape) => {
	const bounds = shape.getBounds();
	return {
		pos: [shape.pos.x, shape.pos.y, shape.pos.z],
		bounds: floats([bounds.left, bounds.top, bounds.right, bounds.bottom]),
	};
};

/**
 * [name, its key in getPool(), one, another, all that describes one, a way to
 * deform one through its own methods]
 */
const POOLED = [
	[
		"Point",
		"point",
		() => {
			return new Point(3, 4);
		},
		() => {
			return new Point(-7, 90);
		},
		(p) => {
			return [p.x, p.y];
		},
		(p) => {
			p.set(50, 60);
		},
	],
	[
		"Line",
		"line",
		() => {
			return new Line(3, 4, at([0, 0], [28, 60]));
		},
		() => {
			return new Line(-5, 9, at([10, 0], [0, 7]));
		},
		flat,
		(line) => {
			line.rotate(1).scale(3, 2);
			line.shift(9, 9);
		},
	],
	[
		"Rect",
		"rectangle",
		() => {
			return new Rect(3, 4, 40, 20);
		},
		() => {
			return new Rect(-30, 7, 5, 90);
		},
		flat,
		(rect) => {
			rect.rotate(0.5);
			rect.shift(9, 9);
		},
	],
	[
		"RoundRect",
		"roundedRectangle",
		() => {
			return new RoundRect(3, 4, 40, 20, 5);
		},
		() => {
			return new RoundRect(-30, 7, 50, 90, 12);
		},
		(rect) => {
			return { ...flat(rect), radius: rect.radius };
		},
		(rect) => {
			rect.rotate(0.5);
			rect.radius = 1;
		},
	],
	[
		"Polygon",
		"polygon",
		() => {
			return new Polygon(3, 4, at([0, 0], [30, 0], [15, 25]));
		},
		() => {
			return new Polygon(-9, 1, at([0, 0], [9, 0], [9, 9], [4, 12], [0, 9]));
		},
		flat,
		(polygon) => {
			polygon.rotate(1).scale(2, 3);
			polygon.shift(9, 9);
		},
	],
	[
		"Ellipse",
		"ellipse",
		() => {
			return new Ellipse(3, 4, 40, 20);
		},
		() => {
			return new Ellipse(-30, 7, 5, 90);
		},
		(ellipse) => {
			const bounds = ellipse.getBounds();
			return {
				pos: [ellipse.pos.x, ellipse.pos.y],
				radius: [ellipse.radius, ellipse.radiusV.x, ellipse.radiusV.y],
				inside: ellipse.contains(20, 4),
				bounds: floats([bounds.left, bounds.top, bounds.right, bounds.bottom]),
			};
		},
		(ellipse) => {
			ellipse.rotate(1);
			ellipse.scale(2, 3);
		},
	],
	[
		"Sphere",
		"sphere",
		() => {
			return new Sphere(3, 4, 5, 10);
		},
		() => {
			return new Sphere(-3, 9, 50, 2);
		},
		(sphere) => {
			return { ...solid(sphere), radius: sphere.radius };
		},
		(sphere) => {
			sphere.pos.set(9, 9, 9);
			sphere.radius = 99;
		},
	],
	[
		"Box3d",
		"box3d",
		() => {
			return new Box3d(3, 4, 5, 10, 20, 30);
		},
		() => {
			return new Box3d(-3, 9, 50, 2, 3, 4);
		},
		(box) => {
			return { ...solid(box), size: [box.width, box.height, box.depth] };
		},
		(box) => {
			box.shift(9, 9, 9);
			box.width = 99;
		},
	],
	[
		"Capsule3d",
		"capsule3d",
		() => {
			return new Capsule3d(3, 4, 5, 10, 60);
		},
		() => {
			return new Capsule3d(-3, 9, 50, 2, 9);
		},
		(capsule) => {
			return {
				...solid(capsule),
				size: [capsule.radius, capsule.height, capsule.halfSegment],
			};
		},
		(capsule) => {
			capsule.shift(9, 9, 9);
			capsule.radius = 99;
		},
	],
];
const TETRAHEDRON = [0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10];
const UNPOOLED = [
	[
		"ConvexHull3d",
		null,
		() => {
			const hull = new ConvexHull3d(TETRAHEDRON);
			hull.pos.set(3, 4, 5);
			return hull;
		},
		null,
		(hull) => {
			return { ...solid(hull), points: floats(hull.points) };
		},
		(hull) => {
			hull.shift(9, 9, 9);
			hull.points[0] = 99;
		},
	],
	[
		"TriangleMesh3d",
		null,
		() => {
			const mesh = new TriangleMesh3d(TETRAHEDRON, [0, 1, 2, 0, 1, 3]);
			mesh.pos.set(3, 4, 5);
			mesh.backFaceCollision = true;
			return mesh;
		},
		null,
		(mesh) => {
			return {
				...solid(mesh),
				vertices: floats(mesh.vertices),
				indices: [...mesh.indices],
				backs: mesh.backFaceCollision,
			};
		},
		(mesh) => {
			mesh.shift(9, 9, 9);
			mesh.vertices[0] = 99;
		},
	],
];

describe.each([...POOLED, ...UNPOOLED])(
	"%s#clone",
	(_name, _key, make, _other, describeShape, deform) => {
		it("is the same shape, of the same class", () => {
			const shape = make();
			const copy = shape.clone();
			expect(copy).not.toBe(shape);
			expect(copy.constructor).toBe(shape.constructor);
			expect(describeShape(copy)).toEqual(describeShape(shape));
			expect(describeShape(copy)).toEqual(describeShape(make()));
		});

		it("shares nothing with the original, either way", () => {
			const shape = make();
			const copy = shape.clone();
			deform(copy);
			expect(describeShape(shape)).toEqual(describeShape(make()));
			const second = make();
			const kept = second.clone();
			deform(second);
			expect(describeShape(kept)).toEqual(describeShape(make()));
		});
	},
);

describe.each(POOLED)(
	"%s#clone and its pool",
	(_name, key, make, other, describeShape, deform) => {
		it("has a pool a game can reach, which makes the same shape", () => {
			expect(getPool(key)).toBeDefined();
			const pool = getPool(key);
			expect(make().clone().poolable.pool).toBe(pool);
		});

		it("takes the shape given back last, and all of it is the copy's", () => {
			const pool = getPool(key);
			pool.purge();
			for (const spoil of [
				() => {},
				deform,
				(shape) => {
					deform(shape);
					deform(shape);
				},
			]) {
				const first = other().clone();
				spoil(first);
				describeShape(first);
				pool.release(first);
				expect(pool.size()).toBe(1);
				const again = make().clone();
				expect(again).toBe(first);
				expect(pool.size()).toBe(0);
				expect(describeShape(again)).toEqual(describeShape(make()));
			}
		});

		it("never lends the same shape twice, nor the original", () => {
			const pool = getPool(key);
			pool.purge();
			const shape = make();
			const copies = Array.from({ length: 5 }, () => {
				return shape.clone();
			});
			expect(new Set([shape, ...copies]).size).toBe(6);
			for (const copy of copies) {
				pool.release(copy);
			}
			// not made by the pool: giving it back changes nothing
			pool.release(shape);
			expect(pool.size()).toBe(5);
		});

		it("stays a copy when the original is itself from the pool", () => {
			const pool = getPool(key);
			pool.purge();
			const shape = make().clone();
			const copy = shape.clone();
			pool.release(shape);
			const next = other().clone();
			expect(next).toBe(shape);
			expect(describeShape(copy)).toEqual(describeShape(make()));
		});
	},
);

describe("getPool() makes the 3D shapes", () => {
	it("from the arguments of their constructors", () => {
		const sphere = getPool("sphere").get(1, 2, 3, 4);
		expect(sphere).toBeInstanceOf(Sphere);
		expect([sphere.pos.x, sphere.pos.y, sphere.pos.z]).toEqual([1, 2, 3]);
		expect(sphere.radius).toBe(4);
		const box = getPool("box3d").get(1, 2, 3, 4, 5, 6);
		expect(box).toBeInstanceOf(Box3d);
		expect([box.width, box.height, box.depth]).toEqual([4, 5, 6]);
		const capsule = getPool("capsule3d").get(1, 2, 3, 4, 50);
		expect(capsule).toBeInstanceOf(Capsule3d);
		expect([capsule.radius, capsule.height]).toEqual([4, 50]);
		for (const [key, shape] of [
			["sphere", sphere],
			["box3d", box],
			["capsule3d", capsule],
		]) {
			getPool(key).release(shape);
		}
	});

	it("with nothing of the last one, when an argument is left out", () => {
		for (const [key, full] of [
			["box3d", [1, 2, 3, 4, 5, 6]],
			["capsule3d", [1, 2, 3, 4, 50]],
		]) {
			const pool = getPool(key);
			pool.purge();
			pool.release(pool.get(...full));
			const recycled = pool.get();
			expect([recycled.pos.x, recycled.pos.y, recycled.pos.z]).toEqual([
				0, 0, 0,
			]);
			expect([recycled.width ?? recycled.radius, recycled.height]).toEqual([
				0, 0,
			]);
			pool.release(recycled);
		}
	});
});

// a Rect joins a body as a Polygon
const HELD = POOLED.filter(([name]) => {
	return name !== "Rect";
});

describe.each(HELD)(
	"a %s clone in a body",
	(_name, key, make, _other, describeShape) => {
		beforeAll(() => {
			boot();
		});
		const bodyWith = (shape) => {
			return new Body(new Renderable(0, 0, 32, 32), [shape]);
		};

		it("goes back to its pool with the body", () => {
			const pool = getPool(key);
			const shape = make().clone();
			const body = bodyWith(shape);
			expect(body.shapes[0]).toBe(shape);
			pool.purge();
			body.destroy();
			expect(pool.size()).toBe(1);
			expect(make().clone()).toBe(shape);
		});

		it("stays with a second body that has it too", () => {
			const pool = getPool(key);
			const shape = make().clone();
			shape.isTrigger = true;
			const one = bodyWith(shape);
			const two = bodyWith(shape);
			pool.purge();
			one.destroy();
			expect(pool.size()).toBe(0);
			expect(two.shapes[0]).toBe(shape);
			expect(shape.isTrigger).toBe(true);
			expect(describeShape(shape)).toEqual(describeShape(make()));
			two.destroy();
			expect(pool.size()).toBe(1);
		});

		it("is its owner's again once a body no longer has it", () => {
			const pool = getPool(key);
			const shape = make().clone();
			const body = bodyWith(shape);
			body.removeShape(shape);
			pool.purge();
			body.destroy();
			expect(pool.size()).toBe(0);
			// and goes back with the next body it is given to
			bodyWith(shape).destroy();
			expect(pool.size()).toBe(1);
		});
	},
);

describe("a shape two bodies share, which no pool made", () => {
	beforeAll(() => {
		boot();
	});

	it("keeps its settings when one of them is destroyed", () => {
		// what every enemy built from one `bodyDef` does
		const shape = new Ellipse(0, 0, 20, 20);
		shape.isTrigger = true;
		const [one, two] = [0, 1].map(() => {
			return new Body(new Renderable(0, 0, 32, 32), [shape]);
		});
		const mask = shape.collisionMask;
		one.destroy();
		expect(two.shapes[0].isTrigger).toBe(true);
		expect(two.shapes[0].collisionMask).toBe(mask);
		two.destroy();
		expect(shape.isTrigger).toBe(false);
	});

	it("is replaced in the one whose vertices are set, and kept by the other", () => {
		const shape = new Ellipse(0, 0, 20, 20).clone();
		const [one, two] = [0, 1].map(() => {
			return new Body(new Renderable(0, 0, 32, 32), [shape]);
		});
		const pool = getPool("ellipse");
		pool.purge();
		one.setVertices(at([0, 0], [9, 0], [9, 9]));
		one.destroy();
		expect(pool.size()).toBe(0);
		expect(two.shapes[0]).toBe(shape);
		two.destroy();
		expect(pool.size()).toBe(1);
	});
});
