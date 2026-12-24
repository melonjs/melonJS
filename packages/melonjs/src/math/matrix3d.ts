import { Point } from "../geometries/point.ts";
import { createPool } from "../system/pool.ts";
import { XYPoint } from "../utils/types.ts";
import { EPSILON } from "./math.ts";
import { Matrix2d } from "./matrix2d.ts";
import type { Quaternion } from "./quaternion.ts";
import { writeRotationScale } from "./rotation.ts";
import { Vector2d } from "./vector2d.ts";
import { Vector3d } from "./vector3d.ts";

// a quaternion's rotation, for `rotate(q)`
const _qRotation = new Float64Array(16);

type SixteenNumbers = [
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
];

type ConstructorArg = [Matrix3d] | SixteenNumbers | [undefined] | [];

const reset = (instance: Matrix3d, ...value: ConstructorArg) => {
	if (value[0] instanceof Matrix3d) {
		instance.copy(value[0]);
	} else if (typeof value[0] === "number") {
		instance.setTransform(...value);
	} else {
		instance.identity();
	}
};

/**
 * a 4x4 Matrix3d Object
 * @category Math
 */
export class Matrix3d {
	/**
	 * The matrix values
	 */
	val: Float32Array;

	/**
	 * Constructs a new Matrix3d object.
	 * @param value - The values to initialize the matrix with.
	 */
	constructor(...value: ConstructorArg) {
		this.val = new Float32Array(16);
		reset(this, ...value);
	}

	/**
	 * Gets the tx component of the matrix.
	 * @returns The tx component of the matrix.
	 */
	get tx() {
		return this.val[12];
	}

	/**
	 * Gets the ty component of the matrix.
	 * @returns The ty component of the matrix.
	 */
	get ty() {
		return this.val[13];
	}

	/**
	 * Gets the tz component of the matrix.
	 * @returns The tz component of the matrix.
	 */
	get tz() {
		return this.val[14];
	}

	/**
	 * reset the transformation matrix to the identity matrix (no transformation).<br>
	 * the identity matrix and parameters position : <br>
	 * <img src="images/identity-matrix_2x.png"/>
	 * @returns Reference to this object for method chaining
	 */
	identity() {
		return this.setTransform(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
	}

	/**
	 * Set the matrix to the specified value.
	 * @param values - The matrix components.
	 * @returns Reference to this object for method chaining
	 */
	setTransform(...values: SixteenNumbers) {
		const a = this.val;

		a[0] = values[0];
		a[1] = values[1];
		a[2] = values[2];
		a[3] = values[3];
		a[4] = values[4];
		a[5] = values[5];
		a[6] = values[6];
		a[7] = values[7];
		a[8] = values[8];
		a[9] = values[9];
		a[10] = values[10];
		a[11] = values[11];
		a[12] = values[12];
		a[13] = values[13];
		a[14] = values[14];
		a[15] = values[15];

		return this;
	}

	/**
	 * Copies over the values from another me.Matrix3d.
	 * @param m - the matrix object to copy from
	 * @returns Reference to this object for method chaining
	 */
	copy(m: Matrix3d) {
		// by element: `TypedArray#set` is a builtin call, about twice as slow
		// as sixteen stores, and this runs for every save/restore
		const a = this.val;
		const b = m.val;
		if (b.length !== 16) {
			// not a 4x4 (a Matrix2d passed from JavaScript): as before
			a.set(b);
			return this;
		}
		a[0] = b[0];
		a[1] = b[1];
		a[2] = b[2];
		a[3] = b[3];
		a[4] = b[4];
		a[5] = b[5];
		a[6] = b[6];
		a[7] = b[7];
		a[8] = b[8];
		a[9] = b[9];
		a[10] = b[10];
		a[11] = b[11];
		a[12] = b[12];
		a[13] = b[13];
		a[14] = b[14];
		a[15] = b[15];
		return this;
	}

	/**
	 * Copies over the upper-left 2x2 values from the given me.Matrix2d
	 * @param m - the matrix object to copy from
	 * @returns Reference to this object for method chaining
	 */
	fromMat2d(m: Matrix2d) {
		const b = m.val;
		return this.setTransform(
			b[0],
			b[3],
			b[6],
			0,
			b[1],
			b[4],
			b[7],
			0,
			b[2],
			b[5],
			b[8],
			0,
			0,
			0,
			0,
			1,
		);
	}

	/**
	 * multiply both matrix
	 * @param m - Other matrix (Matrix3d or Matrix2d)
	 * @returns Reference to this object for method chaining
	 */
	multiply(m: Matrix3d | Matrix2d) {
		const a = this.val;
		const b = m.val;

		// if the input is a Matrix2d (9 elements), promote to 4x4 layout inline
		// Matrix2d: [a,b,0, c,d,0, tx,ty,1] → 4x4: [a,b,0,0, c,d,0,0, 0,0,1,0, tx,ty,0,1]
		let b00: number, b01: number, b02: number, b03: number;
		let b10: number, b11: number, b12: number, b13: number;
		let b20: number, b21: number, b22: number, b23: number;
		let b30: number, b31: number, b32: number, b33: number;

		if (b.length === 9) {
			b00 = b[0];
			b01 = b[1];
			b02 = 0;
			b03 = 0;
			b10 = b[3];
			b11 = b[4];
			b12 = 0;
			b13 = 0;
			b20 = 0;
			b21 = 0;
			b22 = 1;
			b23 = 0;
			b30 = b[6];
			b31 = b[7];
			b32 = 0;
			b33 = 1;
		} else {
			b00 = b[0];
			b01 = b[1];
			b02 = b[2];
			b03 = b[3];
			b10 = b[4];
			b11 = b[5];
			b12 = b[6];
			b13 = b[7];
			b20 = b[8];
			b21 = b[9];
			b22 = b[10];
			b23 = b[11];
			b30 = b[12];
			b31 = b[13];
			b32 = b[14];
			b33 = b[15];
		}

		const a00 = a[0];
		const a01 = a[1];
		const a02 = a[2];
		const a03 = a[3];
		const a10 = a[4];
		const a11 = a[5];
		const a12 = a[6];
		const a13 = a[7];
		const a20 = a[8];
		const a21 = a[9];
		const a22 = a[10];
		const a23 = a[11];
		const a30 = a[12];
		const a31 = a[13];
		const a32 = a[14];
		const a33 = a[15];

		a[0] = b00 * a00 + b01 * a10 + b02 * a20 + b03 * a30;
		a[1] = b00 * a01 + b01 * a11 + b02 * a21 + b03 * a31;
		a[2] = b00 * a02 + b01 * a12 + b02 * a22 + b03 * a32;
		a[3] = b00 * a03 + b01 * a13 + b02 * a23 + b03 * a33;

		a[4] = b10 * a00 + b11 * a10 + b12 * a20 + b13 * a30;
		a[5] = b10 * a01 + b11 * a11 + b12 * a21 + b13 * a31;
		a[6] = b10 * a02 + b11 * a12 + b12 * a22 + b13 * a32;
		a[7] = b10 * a03 + b11 * a13 + b12 * a23 + b13 * a33;

		a[8] = b20 * a00 + b21 * a10 + b22 * a20 + b23 * a30;
		a[9] = b20 * a01 + b21 * a11 + b22 * a21 + b23 * a31;
		a[10] = b20 * a02 + b21 * a12 + b22 * a22 + b23 * a32;
		a[11] = b20 * a03 + b21 * a13 + b22 * a23 + b23 * a33;

		const b0 = b30;
		const b1 = b31;
		const b2 = b32;
		const b3 = b33;

		a[12] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
		a[13] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
		a[14] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
		a[15] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

		return this;
	}

	/**
	 * Multiplies the current transformation with a 2D affine matrix (a, b, c, d, e, f).
	 * The 2D matrix is promoted to 4x4 internally.
	 * @param a - a component (scale x / cos)
	 * @param b - b component (skew y / sin)
	 * @param c - c component (skew x / -sin)
	 * @param d - d component (scale y / cos)
	 * @param e - e component (translate x)
	 * @param f - f component (translate y)
	 * @returns Reference to this object for method chaining
	 */
	transform(
		a: number,
		b: number,
		c: number,
		d: number,
		e: number,
		f: number,
	): this;
	/**
	 * Multiplies the current transformation with a full 4x4 matrix specified as 16 individual values (column-major).
	 * @returns Reference to this object for method chaining
	 */
	transform(
		b00: number,
		b01: number,
		b02: number,
		b03: number,
		b10: number,
		b11: number,
		b12: number,
		b13: number,
		b20: number,
		b21: number,
		b22: number,
		b23: number,
		b30: number,
		b31: number,
		b32: number,
		b33: number,
	): this;
	transform(
		b00: number,
		b01: number,
		b02: number,
		b03: number,
		b10: number,
		b11: number,
		b12?: number,
		b13?: number,
		b20?: number,
		b21?: number,
		b22?: number,
		b23?: number,
		b30?: number,
		b31?: number,
		b32?: number,
		b33?: number,
	) {
		// resolve all 16 components (promote 2D affine if only 6 args)
		const argc = arguments.length;
		if (argc !== 6 && argc !== 16) {
			throw new Error(`transform() requires 6 or 16 arguments, got ${argc}`);
		}
		let c0: number, c1: number, c2: number, c3: number;
		let c4: number, c5: number, c6: number, c7: number;
		let c8: number, c9: number, c10: number, c11: number;
		let c12: number, c13: number, c14: number, c15: number;
		if (argc === 6) {
			// 2D affine (a, b, c, d, tx, ty) → 4x4
			c0 = b00;
			c1 = b01;
			c2 = 0;
			c3 = 0;
			c4 = b02;
			c5 = b03;
			c6 = 0;
			c7 = 0;
			c8 = 0;
			c9 = 0;
			c10 = 1;
			c11 = 0;
			c12 = b10;
			c13 = b11;
			c14 = 0;
			c15 = 1;
		} else {
			c0 = b00;
			c1 = b01;
			c2 = b02;
			c3 = b03;
			c4 = b10;
			c5 = b11;
			c6 = b12!;
			c7 = b13!;
			c8 = b20!;
			c9 = b21!;
			c10 = b22!;
			c11 = b23!;
			c12 = b30!;
			c13 = b31!;
			c14 = b32!;
			c15 = b33!;
		}
		const a = this.val;
		const a00 = a[0],
			a01 = a[1],
			a02 = a[2],
			a03 = a[3];
		const a10 = a[4],
			a11 = a[5],
			a12 = a[6],
			a13 = a[7];
		const a20 = a[8],
			a21 = a[9],
			a22 = a[10],
			a23 = a[11];
		const a30 = a[12],
			a31 = a[13],
			a32 = a[14],
			a33 = a[15];

		a[0] = c0 * a00 + c1 * a10 + c2 * a20 + c3 * a30;
		a[1] = c0 * a01 + c1 * a11 + c2 * a21 + c3 * a31;
		a[2] = c0 * a02 + c1 * a12 + c2 * a22 + c3 * a32;
		a[3] = c0 * a03 + c1 * a13 + c2 * a23 + c3 * a33;

		a[4] = c4 * a00 + c5 * a10 + c6 * a20 + c7 * a30;
		a[5] = c4 * a01 + c5 * a11 + c6 * a21 + c7 * a31;
		a[6] = c4 * a02 + c5 * a12 + c6 * a22 + c7 * a32;
		a[7] = c4 * a03 + c5 * a13 + c6 * a23 + c7 * a33;

		a[8] = c8 * a00 + c9 * a10 + c10 * a20 + c11 * a30;
		a[9] = c8 * a01 + c9 * a11 + c10 * a21 + c11 * a31;
		a[10] = c8 * a02 + c9 * a12 + c10 * a22 + c11 * a32;
		a[11] = c8 * a03 + c9 * a13 + c10 * a23 + c11 * a33;

		a[12] = c12 * a00 + c13 * a10 + c14 * a20 + c15 * a30;
		a[13] = c12 * a01 + c13 * a11 + c14 * a21 + c15 * a31;
		a[14] = c12 * a02 + c13 * a12 + c14 * a22 + c15 * a32;
		a[15] = c12 * a03 + c13 * a13 + c14 * a23 + c15 * a33;

		return this;
	}

	/**
	 * Transpose the value of this matrix.
	 * @returns Reference to this object for method chaining
	 */
	transpose() {
		const a = this.val;
		const a01 = a[1];
		const a02 = a[2];
		const a03 = a[3];
		const a12 = a[6];
		const a13 = a[7];
		const a23 = a[11];

		a[1] = a[4];
		a[2] = a[8];
		a[3] = a[12];
		a[4] = a01;
		a[6] = a[9];
		a[7] = a[13];
		a[8] = a02;
		a[9] = a12;
		a[11] = a[14];
		a[12] = a03;
		a[13] = a13;
		a[14] = a23;

		return this;
	}

	/**
	 * invert this matrix, causing it to apply the opposite transformation.
	 * A matrix that cannot be inverted (one that scales to 0) becomes the
	 * identity.
	 * @returns Reference to this object for method chaining
	 */
	invert() {
		const a = this.val;

		const a00 = a[0];
		const a01 = a[1];
		const a02 = a[2];
		const a03 = a[3];
		const a10 = a[4];
		const a11 = a[5];
		const a12 = a[6];
		const a13 = a[7];
		const a20 = a[8];
		const a21 = a[9];
		const a22 = a[10];
		const a23 = a[11];
		const a30 = a[12];
		const a31 = a[13];
		const a32 = a[14];
		const a33 = a[15];

		const b00 = a00 * a11 - a01 * a10;
		const b01 = a00 * a12 - a02 * a10;
		const b02 = a00 * a13 - a03 * a10;
		const b03 = a01 * a12 - a02 * a11;

		const b04 = a01 * a13 - a03 * a11;
		const b05 = a02 * a13 - a03 * a12;
		const b06 = a20 * a31 - a21 * a30;
		const b07 = a20 * a32 - a22 * a30;

		const b08 = a20 * a33 - a23 * a30;
		const b09 = a21 * a32 - a22 * a31;
		const b10 = a21 * a33 - a23 * a31;
		const b11 = a22 * a33 - a23 * a32;

		// Calculate the determinant
		let det =
			b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;

		if (!det) {
			return this.identity();
		}

		det = 1 / det;

		a[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
		a[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
		a[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
		a[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
		a[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
		a[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
		a[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
		a[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
		a[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
		a[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
		a[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
		a[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
		a[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
		a[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
		a[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
		a[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;

		return this;
	}

	/**
	 * The determinant of this matrix: how much it scales a volume, and
	 * whether it mirrors. `1` for a matrix that only turns or moves, the
	 * product of the three factors for a scale, negative for a transform
	 * that flips handedness (an odd number of negative scales), and `0` for
	 * one that flattens and so cannot be inverted.
	 *
	 * This matrix is left as it is.
	 * @returns the determinant
	 * @example
	 * new Matrix3d().scale(2, 3, 4).determinant(); // 24
	 * // a mesh flipped along X is drawn inside out unless its winding follows
	 * if (mesh.currentTransform.determinant() < 0) {
	 *     // the transform mirrors
	 * }
	 */
	determinant() {
		const a = this.val;
		const b00 = a[0] * a[5] - a[1] * a[4];
		const b01 = a[0] * a[6] - a[2] * a[4];
		const b02 = a[0] * a[7] - a[3] * a[4];
		const b03 = a[1] * a[6] - a[2] * a[5];
		const b04 = a[1] * a[7] - a[3] * a[5];
		const b05 = a[2] * a[7] - a[3] * a[6];
		const b06 = a[8] * a[13] - a[9] * a[12];
		const b07 = a[8] * a[14] - a[10] * a[12];
		const b08 = a[8] * a[15] - a[11] * a[12];
		const b09 = a[9] * a[14] - a[10] * a[13];
		const b10 = a[9] * a[15] - a[11] * a[13];
		const b11 = a[10] * a[15] - a[11] * a[14];
		return (
			b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06
		);
	}

	/**
	 * Put a point through this matrix, in place: the vector is left holding
	 * where the transform takes it, the matrix's translation included, and
	 * divided by `w` when the matrix is a projection.
	 *
	 * A direction (a light's, a normal, an axis) has to turn with the matrix
	 * without being moved by it. Give it a matrix that carries no translation,
	 * a rotation or a basis written into {@link Matrix3d#val}, or the
	 * translation is added to it as it is to a point.
	 *
	 * A {@link Vector2d} or a {@link Point} has no `z`: it goes through with
	 * a `z` of 1, and only its `x` and `y` are written.
	 * @param v - the vector or point to transform, changed in place
	 * @returns the same vector or point
	 * @example
	 * // where a point of a model is in the world
	 * mesh.currentTransform.apply(corner.set(10, 0, 0));
	 * @example
	 * // a direction, turned by a matrix that only rotates
	 * turn.identity().rotate(angle, axis).apply(light.direction.set(0, 1, 0));
	 * @see {@link Matrix3d#applyInverse} for the way back
	 */
	apply<T extends Vector3d | Vector2d | Point>(v: T): T {
		const a = this.val;
		const x = v.x;
		const y = v.y;
		const z = "z" in v ? v.z : 1;

		const w = a[3] * x + a[7] * y + a[11] * z + a[15] || 1.0;

		v.x = (a[0] * x + a[4] * y + a[8] * z + a[12]) / w;
		v.y = (a[1] * x + a[5] * y + a[9] * z + a[13]) / w;

		if ("z" in v) {
			v.z = (a[2] * x + a[6] * y + a[10] * z + a[14]) / w;
		}

		return v;
	}

	/**
	 * Put a point through the inverse of this matrix, in place: from where
	 * {@link Matrix3d#apply} takes a point, back to the point. The matrix
	 * itself is left as it is.
	 * @param v - the vector or point to transform, changed in place
	 * @returns the same vector or point
	 */
	applyInverse<T extends Vector3d | Vector2d>(v: T): T {
		// invert the current matrix
		const im = matrix3dPool.get(this).invert();
		// apply the inverted matrix
		im.apply(v);

		matrix3dPool.release(im);

		return v;
	}

	/**
	 * generate an orthogonal projection matrix, with the result replacing the current matrix
	 * <img src="images/glortho.gif"/><br>
	 * @param left - farthest left on the x-axis
	 * @param right - farthest right on the x-axis
	 * @param bottom - farthest down on the y-axis
	 * @param top - farthest up on the y-axis
	 * @param near - distance to the near clipping plane along the -Z axis
	 * @param far - distance to the far clipping plane along the -Z axis
	 * @returns Reference to this object for method chaining
	 */
	ortho(
		left: number,
		right: number,
		bottom: number,
		top: number,
		near: number,
		far: number,
	) {
		const a = this.val;
		const leftRight = 1.0 / (left - right);
		const bottomTop = 1.0 / (bottom - top);
		const nearFar = 1.0 / (near - far);

		a[0] = -2.0 * leftRight;
		a[1] = 0.0;
		a[2] = 0.0;
		a[3] = 0.0;
		a[4] = 0.0;
		a[5] = -2.0 * bottomTop;
		a[6] = 0.0;
		a[7] = 0.0;
		a[8] = 0.0;
		a[9] = 0.0;
		a[10] = 2.0 * nearFar;
		a[11] = 0.0;
		a[12] = (left + right) * leftRight;
		a[13] = (top + bottom) * bottomTop;
		a[14] = (far + near) * nearFar;
		a[15] = 1.0;

		return this;
	}

	/**
	 * generate a perspective projection matrix, with the result replacing the current matrix
	 * @param fov - vertical field of view in radians
	 * @param aspect - aspect ratio (width / height)
	 * @param near - distance to the near clipping plane along the -Z axis
	 * @param far - distance to the far clipping plane along the -Z axis
	 * @returns Reference to this object for method chaining
	 */
	perspective(fov: number, aspect: number, near: number, far: number) {
		const a = this.val;
		const f = 1.0 / Math.tan(fov / 2.0);
		const nf = 1.0 / (near - far);

		a[0] = f / aspect;
		a[1] = 0.0;
		a[2] = 0.0;
		a[3] = 0.0;
		a[4] = 0.0;
		a[5] = f;
		a[6] = 0.0;
		a[7] = 0.0;
		a[8] = 0.0;
		a[9] = 0.0;
		a[10] = (far + near) * nf;
		a[11] = -1.0;
		a[12] = 0.0;
		a[13] = 0.0;
		a[14] = 2.0 * far * near * nf;
		a[15] = 0.0;

		return this;
	}

	/**
	 * scale the matrix
	 * @param x - a number representing the abscissa of the scaling vector.
	 * @param [y] - a number representing the ordinate of the scaling vector.
	 * @param [z] - a number representing the depth vector
	 * @returns Reference to this object for method chaining
	 */
	scale(x: number, y = x, z = 1) {
		const a = this.val;

		a[0] = a[0] * x;
		a[1] = a[1] * x;
		a[2] = a[2] * x;
		a[3] = a[3] * x;

		a[4] = a[4] * y;
		a[5] = a[5] * y;
		a[6] = a[6] * y;
		a[7] = a[7] * y;

		a[8] = a[8] * z;
		a[9] = a[9] * z;
		a[10] = a[10] * z;
		a[11] = a[11] * z;

		return this;
	}

	/**
	 * adds a 2D scaling transformation.
	 * @param v - scaling vector
	 * @returns Reference to this object for method chaining
	 */
	scaleV(v: Vector3d) {
		return this.scale(v.x, v.y, v.z);
	}

	/**
	 * specifies a 2D scale operation using the [sx, 1] scaling vector
	 * @param x - x scaling vector
	 * @returns Reference to this object for method chaining
	 */
	scaleX(x: number) {
		return this.scale(x, 1);
	}

	/**
	 * specifies a 2D scale operation using the [1,sy] scaling vector
	 * @param y - y scaling vector
	 * @returns Reference to this object for method chaining
	 */
	scaleY(y: number) {
		return this.scale(1, y);
	}

	/**
	 * rotate this matrix (counter-clockwise) by the specified angle (in radians),
	 * or by the rotation a {@link Quaternion} holds.
	 * @param angle - Rotation angle in radians, or a quaternion. A quaternion
	 * need not be of unit length: its direction is the rotation. An angle, an
	 * axis or a quaternion that is not a finite number, or an axis or a
	 * quaternion of length 0, rotates nothing.
	 * @param [v] - the axis to rotate around (defaults to Z axis); not used with a quaternion
	 * @returns Reference to this object for method chaining
	 * @example
	 * // turn a mesh's model matrix to an orientation from a physics body
	 * mesh.currentTransform.identity().rotate(adapter.getRotation(mesh));
	 */
	rotate(angle: number, v?: Vector3d): this;
	rotate(q: Quaternion): this;
	rotate(angle: number | Quaternion, v?: Vector3d) {
		if (typeof angle === "object") {
			return this.rotateQuaternion(angle);
		}
		// an angle that is not a number turns nothing: it would fill the
		// whole matrix with NaN
		if (angle !== 0 && Number.isFinite(angle)) {
			const a = this.val;
			let x = v ? v.x : 0;
			let y = v ? v.y : 0;
			let z = v ? v.z : 1;

			let len = Math.sqrt(x * x + y * y + z * z);

			// too short to turn about, or not a number (`NaN < EPSILON` is false)
			if (!(len >= EPSILON) || !Number.isFinite(len)) {
				return this;
			}

			len = 1 / len;
			x *= len;
			y *= len;
			z *= len;

			const s = Math.sin(angle);
			const c = Math.cos(angle);
			const t = 1 - c;

			const a00 = a[0];
			const a01 = a[1];
			const a02 = a[2];
			const a03 = a[3];
			const a10 = a[4];
			const a11 = a[5];
			const a12 = a[6];
			const a13 = a[7];
			const a20 = a[8];
			const a21 = a[9];
			const a22 = a[10];
			const a23 = a[11];

			// Construct the elements of the rotation matrix
			const b00 = x * x * t + c;
			const b01 = y * x * t + z * s;
			const b02 = z * x * t - y * s;
			const b10 = x * y * t - z * s;
			const b11 = y * y * t + c;
			const b12 = z * y * t + x * s;
			const b20 = x * z * t + y * s;
			const b21 = y * z * t - x * s;
			const b22 = z * z * t + c;

			// Perform rotation-specific matrix multiplication
			a[0] = a00 * b00 + a10 * b01 + a20 * b02;
			a[1] = a01 * b00 + a11 * b01 + a21 * b02;
			a[2] = a02 * b00 + a12 * b01 + a22 * b02;
			a[3] = a03 * b00 + a13 * b01 + a23 * b02;
			a[4] = a00 * b10 + a10 * b11 + a20 * b12;
			a[5] = a01 * b10 + a11 * b11 + a21 * b12;
			a[6] = a02 * b10 + a12 * b11 + a22 * b12;
			a[7] = a03 * b10 + a13 * b11 + a23 * b12;
			a[8] = a00 * b20 + a10 * b21 + a20 * b22;
			a[9] = a01 * b20 + a11 * b21 + a21 * b22;
			a[10] = a02 * b20 + a12 * b21 + a22 * b22;
			a[11] = a03 * b20 + a13 * b21 + a23 * b22;
		}
		return this;
	}

	/**
	 * Post-multiply by a quaternion's rotation: `this = this × R(q)`, as
	 * {@link Matrix3d#rotate} does with an axis and an angle.
	 * @param q - the rotation; normalized, a zero one rotates nothing
	 * @returns Reference to this object for method chaining
	 * @ignore
	 */
	private rotateQuaternion(q: Quaternion) {
		const len = Math.hypot(q.x, q.y, q.z, q.w);
		if (!(len > 0) || !Number.isFinite(len)) {
			return this;
		}
		const r = _qRotation;
		writeRotationScale(r, q.x / len, q.y / len, q.z / len, q.w / len, 1, 1, 1);
		const a = this.val;
		const a00 = a[0];
		const a01 = a[1];
		const a02 = a[2];
		const a03 = a[3];
		const a10 = a[4];
		const a11 = a[5];
		const a12 = a[6];
		const a13 = a[7];
		const a20 = a[8];
		const a21 = a[9];
		const a22 = a[10];
		const a23 = a[11];
		for (let col = 0; col < 3; col++) {
			const o = col * 4;
			const b0 = r[o];
			const b1 = r[o + 1];
			const b2 = r[o + 2];
			a[o] = a00 * b0 + a10 * b1 + a20 * b2;
			a[o + 1] = a01 * b0 + a11 * b1 + a21 * b2;
			a[o + 2] = a02 * b0 + a12 * b1 + a22 * b2;
			a[o + 3] = a03 * b0 + a13 * b1 + a23 * b2;
		}
		return this;
	}

	/**
	 * Set this matrix to a translation, a rotation and a scale, applied to a
	 * point scale first, then rotation, then translation: `T · R · S`. The
	 * way a glTF node, or a physics body's pose, is turned into a matrix.
	 * @param translation - where the origin goes; a missing `z` is 0
	 * @param rotation - the orientation; normalized, a zero one is no turn
	 * @param [scale] - the scale along each axis; default 1, and a missing `z` is 1
	 * @returns Reference to this object for method chaining
	 * @example
	 * const m = new Matrix3d().compose(
	 *     new Vector3d(10, 0, -5),
	 *     new Quaternion().rotate(Math.PI / 2, new Vector3d(0, 1, 0)),
	 *     new Vector3d(2, 2, 2),
	 * );
	 */
	compose(
		translation: XYPoint & { z?: number },
		rotation: Quaternion,
		scale?: XYPoint & { z?: number },
	) {
		const len = Math.hypot(rotation.x, rotation.y, rotation.z, rotation.w);
		const unit = len > 0 && Number.isFinite(len);
		const a = this.val;
		writeRotationScale(
			a,
			unit ? rotation.x / len : 0,
			unit ? rotation.y / len : 0,
			unit ? rotation.z / len : 0,
			unit ? rotation.w / len : 1,
			scale ? scale.x : 1,
			scale ? scale.y : 1,
			scale ? (scale.z ?? 1) : 1,
		);
		a[12] = translation.x;
		a[13] = translation.y;
		a[14] = translation.z ?? 0;
		a[15] = 1;
		return this;
	}

	/**
	 * translate the matrix position using the given vector
	 * @param x - a number representing the abscissa of the vector, or a vector object
	 * @param [y] - a number representing the ordinate of the vector.
	 * @param [z] - a number representing the depth of the vector
	 * @returns Reference to this object for method chaining
	 */
	translate(x: number, y: number, z?: number): Matrix3d;
	translate(vector: XYPoint & { z?: number }): Matrix3d;
	translate(
		xOrVector: (XYPoint & { z?: number }) | number,
		y?: number,
		z?: number,
	) {
		const a = this.val;
		let _x: number;
		let _y: number;
		let _z: number;

		// any {x, y} or {x, y, z} point: Vector2d, Vector3d, Point, or
		// observable vectors (a 2D one translates by z = 0)
		if (typeof xOrVector === "object") {
			_x = xOrVector.x;
			_y = xOrVector.y;
			_z = xOrVector.z ?? 0;
		} else {
			_x = xOrVector;
			_y = y!;
			_z = z ?? 0;
		}

		a[12] = a[0] * _x + a[4] * _y + a[8] * _z + a[12];
		a[13] = a[1] * _x + a[5] * _y + a[9] * _z + a[13];
		a[14] = a[2] * _x + a[6] * _y + a[10] * _z + a[14];
		a[15] = a[3] * _x + a[7] * _y + a[11] * _z + a[15];

		return this;
	}

	/**
	 * Check if the matrix is an identity matrix.
	 * @returns true if the matrix is an identity matrix
	 */
	isIdentity() {
		const a = this.val;

		// check translation first (most commonly non-zero), then diagonal, then rest
		return (
			a[12] === 0 &&
			a[13] === 0 &&
			a[0] === 1 &&
			a[5] === 1 &&
			a[10] === 1 &&
			a[15] === 1 &&
			a[1] === 0 &&
			a[2] === 0 &&
			a[3] === 0 &&
			a[4] === 0 &&
			a[6] === 0 &&
			a[7] === 0 &&
			a[8] === 0 &&
			a[9] === 0 &&
			a[11] === 0 &&
			a[14] === 0
		);
	}

	/**
	 * return true if the two matrices are identical
	 * @param m - the other matrix
	 * @returns true if both are equals
	 */
	equals(m: Matrix3d) {
		const b = m.val;
		const a = this.val;

		return (
			a[0] === b[0] &&
			a[1] === b[1] &&
			a[2] === b[2] &&
			a[3] === b[3] &&
			a[4] === b[4] &&
			a[5] === b[5] &&
			a[6] === b[6] &&
			a[7] === b[7] &&
			a[8] === b[8] &&
			a[9] === b[9] &&
			a[10] === b[10] &&
			a[11] === b[11] &&
			a[12] === b[12] &&
			a[13] === b[13] &&
			a[14] === b[14] &&
			a[15] === b[15]
		);
	}

	/**
	 * return a Matrix2d projection of this Matrix3d
	 * @param [out] - an optional Matrix2d to reuse (avoids allocation)
	 * @returns a Matrix2d containing the upper-left 2D affine components
	 */
	toMatrix2d(out?: Matrix2d) {
		if (out) {
			return out.fromMat3d(this);
		}
		return new Matrix2d(this);
	}

	/**
	 * Clone the Matrix
	 * @returns a cloned matrix
	 */
	clone() {
		return matrix3dPool.get(this);
	}

	/**
	 * return an array representation of this Matrix
	 * @returns internal matrix values
	 */
	toArray() {
		return this.val;
	}

	/**
	 * convert the object to a string representation
	 * @returns stringified representation
	 */
	toString() {
		const a = this.val;

		return `Matrix3d(${a[0]}, ${a[1]}, ${a[2]}, ${a[3]}, ${a[4]}, ${a[5]}, ${
			a[6]
		}, ${a[7]}, ${a[8]}, ${a[9]}, ${a[10]}, ${a[11]}, ${a[12]}, ${a[13]}, ${
			a[14]
		}, ${a[15]})`;
	}
}

export const matrix3dPool = createPool<Matrix3d, ConstructorArg>(
	(...values) => {
		const instance = new Matrix3d(...values);

		return {
			instance,
			reset(...value) {
				reset(instance, ...value);
			},
		};
	},
);
