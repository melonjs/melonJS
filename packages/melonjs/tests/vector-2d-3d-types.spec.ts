/**
 * The 2D and 3D vectors as TypeScript sees them, checked by the compiler
 * (`pnpm -F melonjs test:types` type-checks this file): a 3D vector is
 * accepted where a 2D one is asked for, a renderable's `pos` is the
 * `ObservableVector3d` it holds, and what is 2D stays 2D.
 */

import { describe, expect, expectTypeOf, it } from "vitest";
import {
	type Camera2d,
	type Camera3d,
	type Ellipse,
	type Line,
	Matrix2d,
	Matrix3d,
	ObservableVector2d,
	ObservableVector3d,
	type Polygon,
	Rect,
	Renderable,
	type Sprite,
	Vector2d,
	Vector3d,
} from "../src/index.js";

describe("2D and 3D vector types", () => {
	it("accepts a 3D vector where a 2D one is asked for", () => {
		const plain: Vector2d = new Vector3d(1, 2, 3);
		const observable: ObservableVector2d = new ObservableVector3d(1, 2, 3);
		const mixed: Vector2d = new ObservableVector3d(1, 2, 3);
		expect(plain.x + observable.x + mixed.x).toEqual(3);

		expectTypeOf<Vector3d>().toExtend<Vector2d>();
		expectTypeOf<ObservableVector3d>().toExtend<ObservableVector2d>();
		expectTypeOf<ObservableVector3d>().toExtend<Vector2d>();
		expectTypeOf<Renderable>().toExtend<Rect>();
		// and not the other way round
		expectTypeOf<Vector2d>().not.toExtend<Vector3d>();
		expectTypeOf<ObservableVector2d>().not.toExtend<ObservableVector3d>();
	});

	it("types a renderable's pos as the 3D vector it holds", () => {
		const r = new Renderable(0, 0, 8, 8);
		expectTypeOf(r.pos).toEqualTypeOf<ObservableVector3d>();
		expectTypeOf<Camera2d["pos"]>().toEqualTypeOf<ObservableVector3d>();
		expectTypeOf<Camera3d["pos"]>().toEqualTypeOf<ObservableVector3d>();
		expectTypeOf<Sprite["pos"]>().toEqualTypeOf<ObservableVector3d>();

		expectTypeOf(r.pos.set(1, 2, 3)).toEqualTypeOf<ObservableVector3d>();
		expect(r.pos.z).toEqual(3);
		expect(r.depth).toEqual(3);
		r.pos.setMuted(4, 5, 6);
		expect(r.pos.z).toEqual(6);
		r.pos.setCallback(undefined);

		// still usable by 2D code
		const v = new Vector2d();
		expect(v.copy(r.pos).x).toEqual(4);
		// @ts-expect-error a 2D vector has no z to interpolate towards
		r.pos.lerp(v, 0);
	});

	it("scales by a 2D vector and leaves z as it is", () => {
		const by = new Vector2d(2, 3);
		const r = new Renderable(1, 2, 8, 8);
		r.pos.set(1, 2, 5);
		r.pos.scaleV(by);
		expect([r.pos.x, r.pos.y, r.pos.z]).toEqual([2, 6, 5]);

		const w = new Vector3d(1, 2, 5).scaleV(by);
		expect([w.x, w.y, w.z]).toEqual([2, 6, 5]);
		w.scaleV(new Vector3d(1, 1, 2));
		expect(w.z).toEqual(10);
	});

	it("keeps 2D types 2D", () => {
		expectTypeOf<Rect["pos"]>().toEqualTypeOf<Vector2d>();
		expectTypeOf<Polygon["pos"]>().toEqualTypeOf<Vector2d>();
		expectTypeOf<Line["pos"]>().toEqualTypeOf<Vector2d>();
		expectTypeOf<Ellipse["pos"]>().toEqualTypeOf<Vector2d>();

		const v = new Vector2d(1, 2);
		const o = new ObservableVector2d(1, 2);
		expectTypeOf(v.clone()).toEqualTypeOf<Vector2d>();
		expectTypeOf(v.set(1, 2)).toEqualTypeOf<Vector2d>();
		expectTypeOf(v.cross(v)).toEqualTypeOf<number>();
		expectTypeOf(o.clone()).toEqualTypeOf<ObservableVector2d>();
		expectTypeOf(o.cross(v)).toEqualTypeOf<number>();
		expectTypeOf(new Matrix2d().apply(v)).toEqualTypeOf<Vector2d>();
		expectTypeOf(new Matrix3d().apply(v)).toEqualTypeOf<Vector2d>();
		expectTypeOf(
			new Matrix3d().apply(new Vector3d()),
		).toEqualTypeOf<Vector3d>();

		// @ts-expect-error a 2D vector takes no z
		v.set(1, 2, 3);
		// @ts-expect-error nor does an observable one
		o.set(1, 2, 3);
		// @ts-expect-error and a shape's pos has none
		expect(new Rect(0, 0, 1, 1).pos.z).toBeUndefined();
		// @ts-expect-error a 2D vector is not a 3D one
		const back: Vector3d = v;
		expect(back).toBe(v);
	});

	it("keeps the 3D cross a 3D-only call", () => {
		const w = new Vector3d(1, 0, 0);
		expectTypeOf(w.cross(w)).toEqualTypeOf<Vector3d>();
		const o = new ObservableVector3d(1, 0, 0);
		expectTypeOf(o.cross(w)).toEqualTypeOf<ObservableVector3d>();
		// @ts-expect-error the 3D cross takes no 2D vector
		w.cross(new Vector2d());
	});

	it("still tells a 2D vector from a 3D one", () => {
		const narrow = (p: Vector2d | Vector3d) => {
			if ("z" in p) {
				expectTypeOf(p).toEqualTypeOf<Vector3d>();
			} else {
				expectTypeOf(p).toEqualTypeOf<Vector2d>();
			}
			if (p instanceof Vector3d) {
				expectTypeOf(p).toEqualTypeOf<Vector3d>();
				return 3;
			}
			expectTypeOf(p).toEqualTypeOf<Vector2d>();
			return 2;
		};
		expect(narrow(new Vector2d())).toEqual(2);
		expect(narrow(new Vector3d())).toEqual(3);
	});
});
