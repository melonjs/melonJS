import { describe, expect, it } from "vitest";
import { Matrix2d, Matrix3d, Vector2d, Vector3d } from "../src/index.js";

describe("Matrix3d", () => {
	it("should be initialized to a 4x4 identity matrix", () => {
		const matA = new Matrix3d();
		const result = "Matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)";

		expect(matA.toString() === result).toEqual(true);
	});

	it("should be initialized to a 4x4 accordingly to given parameters", () => {
		const matA = new Matrix3d(
			0,
			1,
			2,
			3,
			4,
			5,
			6,
			7,
			8,
			9,
			10,
			11,
			12,
			13,
			14,
			15,
		);
		const result =
			"Matrix3d(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15)";

		expect(matA.toString() === result).toEqual(true);
	});

	it("should multiply all values properly", () => {
		const matA = new Matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1);
		const matB = new Matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 4, 5, 6, 1);
		const result = "Matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 7, 9, 1)";

		matA.multiply(matB);

		expect(matA.toString() === result).toEqual(true);
	});

	it("should copy all values properly", () => {
		const matA = new Matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1);
		const matB = new Matrix3d();

		matA.copy(matB);

		expect(matA.equals(matB)).toEqual(true);
	});

	it("should reset to an identity matrix", () => {
		const matA = new Matrix3d(
			1,
			2,
			3,
			4,
			5,
			6,
			7,
			8,
			9,
			10,
			11,
			12,
			13,
			14,
			15,
			16,
		);

		matA.identity();

		expect(matA.isIdentity()).toEqual(true);
	});

	it("should rotate all values properly", () => {
		const matA = new Matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1);
		const angle = Math.PI * 0.5;
		const axis = new Vector3d(1, 0, 0);
		const result = new Matrix3d(
			1,
			0,
			0,
			0,
			0,
			Math.cos(angle),
			Math.sin(angle),
			0,
			0,
			-Math.sin(angle),
			Math.cos(angle),
			0,
			1,
			2,
			3,
			1,
		);

		matA.rotate(angle, axis);

		expect(matA.equals(result)).toEqual(true);
	});

	it("should scale all values properly", () => {
		const matA = new Matrix3d().setTransform(
			1,
			0,
			0,
			0,
			0,
			1,
			0,
			0,
			0,
			0,
			1,
			0,
			1,
			2,
			3,
			1,
		);
		const result = "Matrix3d(4, 0, 0, 0, 0, 5, 0, 0, 0, 0, 6, 0, 1, 2, 3, 1)";

		matA.scale(4, 5, 6);

		expect(matA.toString() === result).toEqual(true);
	});

	it("should translate all values properly", () => {
		const matA = new Matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1);
		const result = "Matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 4, 6, 1)";

		matA.translate(1, 2, 3);

		expect(matA.toString() === result).toEqual(true);
		expect(matA.tx === 2).toEqual(true);
		expect(matA.ty === 4).toEqual(true);
		expect(matA.tz === 6).toEqual(true);
	});

	it("a 2d vector should translate all values properly", () => {
		const matA = new Matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1);
		const result = "Matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 4, 3, 1)";
		const vecA = new Vector2d(1, 2);

		matA.translate(vecA);

		expect(matA.toString() === result).toEqual(true);
		expect(matA.tx === 2).toEqual(true);
		expect(matA.ty === 4).toEqual(true);
		expect(matA.tz === 3).toEqual(true); // did not change
	});

	it("should transpose the matrix properly", () => {
		const matA = new Matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1);
		const result = "Matrix3d(1, 0, 0, 1, 0, 1, 0, 2, 0, 0, 1, 3, 0, 0, 0, 1)";

		matA.transpose();

		expect(matA.toString() === result).toEqual(true);
	});

	it("should invert the matrix properly", () => {
		const matA = new Matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1);
		const result =
			"Matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -1, -2, -3, 1)";

		matA.invert();

		expect(matA.toString() === result).toEqual(true);
	});

	it("should multiply a 2d vector properly", () => {
		const matA = new Matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
		const vecA = new Vector2d(1, 2);

		matA.apply(vecA);
		//multiply back with the inverted matrix
		matA.applyInverse(vecA);

		// and we should have back the original vector values
		expect(vecA.toString()).toEqual("x:1,y:2");
	});

	it("should multiply a 3d vector properly with the inverted matrix", () => {
		const matA = new Matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1);
		const vecA = new Vector3d(3, 7, 1);
		matA.apply(vecA);
		// multiply back with the inverted matrix
		matA.applyInverse(vecA);
		// and we should have back the original vector values
		expect(vecA.toString()).toEqual("x:3,y:7,z:1");
	});

	it("apply moves a point by the translation, in place", () => {
		const m = new Matrix3d().identity().translate(10, 20, 30);
		const point = new Vector3d(1, 2, 3);
		expect(m.apply(point)).toBe(point);
		expect([point.x, point.y, point.z]).toEqual([11, 22, 33]);
	});

	it("apply turns a direction when the matrix carries no translation", () => {
		// a quarter turn about Y takes +X to -Z, and leaves the length alone
		const turn = new Matrix3d()
			.identity()
			.rotate(Math.PI / 2, new Vector3d(0, 1, 0));
		const direction = new Vector3d(1, 0, 0);
		turn.apply(direction);
		expect(direction.x).toBeCloseTo(0, 6);
		expect(direction.y).toBeCloseTo(0, 6);
		expect(direction.z).toBeCloseTo(-1, 6);

		// the same turn with a translation moves it as it would a point
		const moved = new Matrix3d()
			.identity()
			.translate(5, 0, 0)
			.rotate(Math.PI / 2, new Vector3d(0, 1, 0));
		const other = new Vector3d(1, 0, 0);
		moved.apply(other);
		expect(other.x).toBeCloseTo(5, 6);
		expect(other.z).toBeCloseTo(-1, 6);
	});

	it("apply gives the same numbers as the columns of `val` written out", () => {
		// an orthonormal basis and no translation, as a view matrix is built
		const m = new Matrix3d();
		m.val.set([0.6, 0, 0.8, 0, 0, -1, 0, 0, 0.8, 0, -0.6, 0, 0, 0, 0, 1]);
		const [x, y, z] = [-0.75, 0.57, 0.33];
		const a = m.val;
		const byHand = [
			a[0] * x + a[4] * y + a[8] * z,
			a[1] * x + a[5] * y + a[9] * z,
			a[2] * x + a[6] * y + a[10] * z,
		];
		const v = new Vector3d(x, y, z);
		m.apply(v);
		expect([v.x, v.y, v.z]).toEqual(byHand);
	});

	it("apply divides by w under a projection", () => {
		const m = new Matrix3d();
		// w takes the value of z
		m.val.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0]);
		const v = new Vector3d(8, 4, 2);
		m.apply(v);
		expect([v.x, v.y, v.z]).toEqual([4, 2, 1]);
	});

	it("apply puts a 2d vector through with a z of 1, and writes x and y", () => {
		const m = new Matrix3d();
		m.val.set([1, 0, 0, 0, 0, 1, 0, 0, 7, 9, 1, 0, 100, 200, 300, 1]);
		const flat = m.apply(new Vector2d(1, 2));
		expect([flat.x, flat.y]).toEqual([108, 211]);
		expect("z" in flat).toBe(false);
	});

	it("applyInverse takes a point back, and leaves the matrix as it is", () => {
		const m = new Matrix3d()
			.identity()
			.translate(3, -4, 5)
			.rotate(0.7, new Vector3d(0, 0, 1));
		const before = Array.from(m.val);
		const point = new Vector3d(2, 9, -1);
		m.apply(point);
		m.applyInverse(point);
		expect(point.x).toBeCloseTo(2, 4);
		expect(point.y).toBeCloseTo(9, 4);
		expect(point.z).toBeCloseTo(-1, 4);
		expect(Array.from(m.val)).toEqual(before);
	});

	it("should be clonable", () => {
		const matA = new Matrix3d(
			0,
			1,
			2,
			3,
			4,
			5,
			6,
			7,
			8,
			9,
			10,
			11,
			12,
			13,
			14,
			15,
		);
		const matB = matA.clone();

		// and we should have back the original vector values
		expect(matA.equals(matB)).toEqual(true);
	});

	it("should be copiable", () => {
		const matA = new Matrix3d(
			0,
			1,
			2,
			3,
			4,
			5,
			6,
			7,
			8,
			9,
			10,
			11,
			12,
			13,
			14,
			15,
		);
		const matB = new Matrix3d().copy(matA);

		// and we should have back the original vector values
		expect(matA.equals(matB)).toEqual(true);
	});

	it("copy, given a 3x3 Matrix2d from JavaScript, takes its nine values", () => {
		// typed to take a Matrix3d, but plain JavaScript can pass anything: a
		// Matrix2d fills the first nine entries and leaves the other seven
		const mat2 = new Matrix2d();
		for (let i = 0; i < 9; i++) {
			mat2.val[i] = i + 2;
		}
		// @ts-expect-error a Matrix2d is not a Matrix3d
		const matB = new Matrix3d().copy(mat2);

		expect(Array.from(matB.val)).toEqual([
			2, 3, 4, 5, 6, 7, 8, 9, 10, 0, 1, 0, 0, 0, 0, 1,
		]);
	});
});
