import { Container, Matrix3d, Renderable, Vector3d } from "melonjs";
import { describe, expect, it } from "vitest";
import {
	decompose,
	describeTurn,
	TRANSFORM,
} from "../../src/properties/transform.ts";

const degrees = (radians: number): number =>
	Math.round(((radians * 180) / Math.PI) * 1000) / 1000;

// the value of a row of the section, for a renderable
const row = (target: Renderable, label: string): unknown =>
	TRANSFORM.find((property) => property.label === label)?.get(target);

describe("taking a transform apart", () => {
	it("finds nothing in one that changes nothing", () => {
		const parts = decompose(new Matrix3d().val);
		expect(parts.identity).toBe(true);
		expect(parts.flat).toBe(true);
		expect(parts.rotation).toBe(0);
		expect(parts.scale).toEqual({ x: 1, y: 1 });
		expect(parts.skew).toBe(0);
		expect(parts.translation).toEqual({ x: 0, y: 0, z: 0 });
	});

	it("reads a turn and a scale in the screen's plane", () => {
		const matrix = new Matrix3d();
		matrix.rotate(Math.PI / 6);
		matrix.scale(2, 3);
		const parts = decompose(matrix.val);
		expect(parts.flat).toBe(true);
		expect(degrees(parts.rotation)).toBe(30);
		expect(parts.scale.x).toBeCloseTo(2);
		expect(parts.scale.y).toBeCloseTo(3);
		expect(parts.skew).toBeCloseTo(0);
		expect(parts.identity).toBe(false);
	});

	it("shows a mirror as a negative scale, which a length alone would hide", () => {
		const matrix = new Matrix3d();
		matrix.scale(1, -1);
		const { scale } = decompose(matrix.val);
		expect(scale.x).toBeCloseTo(1);
		expect(scale.y).toBeCloseTo(-1);
	});

	it("reads the move the matrix holds", () => {
		const matrix = new Matrix3d();
		matrix.translate(12, -5, 0);
		expect(decompose(matrix.val).translation).toEqual({ x: 12, y: -5, z: 0 });
	});

	it("measures a shear", () => {
		// the second axis leaning 45° towards the first
		const sheared = [1, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
		const parts = decompose(sheared);
		expect(parts.flat).toBe(true);
		expect(degrees(parts.skew)).toBe(45);
	});

	it("reads a turn out of the screen's plane as an angle about an axis", () => {
		const yaw = new Matrix3d();
		yaw.rotate(Math.PI / 2, new Vector3d(0, 1, 0));
		const parts = decompose(yaw.val);
		expect(parts.flat).toBe(false);
		expect(degrees(parts.turn?.angle ?? 0)).toBe(90);
		expect(parts.turn?.axis.map((part) => Math.round(part))).toEqual([0, 1, 0]);
		expect(describeTurn(parts.turn as NonNullable<typeof parts.turn>)).toBe(
			"90° about Y",
		);
	});

	it("keeps a 3D turn apart from a 3D scale", () => {
		const matrix = new Matrix3d();
		matrix.rotate(Math.PI / 3, new Vector3d(1, 0, 0));
		matrix.scale(2, 3, 4);
		const parts = decompose(matrix.val);
		expect(degrees(parts.turn?.angle ?? 0)).toBe(60);
		expect(parts.scale.x).toBeCloseTo(2);
		expect(parts.scale.y).toBeCloseTo(3);
		expect(parts.scale.z).toBeCloseTo(4);
	});

	it("names a turn about no axis of the world by its axis", () => {
		const axis = new Vector3d(1, 1, 0).normalize();
		const matrix = new Matrix3d();
		matrix.rotate(Math.PI / 4, axis);
		const parts = decompose(matrix.val);
		expect(describeTurn(parts.turn as NonNullable<typeof parts.turn>)).toBe(
			"45° about 0.71, 0.71, 0",
		);
		// the sign goes to the angle, about an axis of the world
		expect(describeTurn({ angle: Math.PI / 2, axis: [0, -1, 0] })).toBe(
			"-90° about Y",
		);
		expect(describeTurn({ angle: 0, axis: [0, 0, 1] })).toBe("0°");
	});
});

describe("the Transform section", () => {
	it("says nothing of a transform that was never touched", () => {
		const plain = new Renderable(10, 20, 30, 40);
		expect(row(plain, "Rotation")).toBe("0°");
		expect(row(plain, "Scale")).toEqual({ x: 1, y: 1 });
		for (const label of [
			"World position",
			"Skew",
			"Flipped",
			"Moved by transform",
			"Matrix",
		]) {
			expect(row(plain, label)).toBeUndefined();
		}
	});

	it("gives where a child ends up, once its containers have moved it", () => {
		const outer = new Container(100, 50, 400, 300);
		const inner = new Container(20, 10, 200, 100);
		const child = new Renderable(5, 5, 10, 10);
		outer.addChild(inner);
		inner.addChild(child);
		expect(row(child, "World position")).toMatchObject({ x: 125, y: 65 });
		// a copy: reading it again does not change what was read
		const first = row(child, "World position") as { x: number };
		outer.pos.x = 0;
		expect(first.x).toBe(125);
		expect(row(child, "World position")).toMatchObject({ x: 25, y: 65 });
	});

	it("shows what was done to the transform: a turn, a mirror, a move, a flip", () => {
		const sprite = new Renderable(0, 0, 16, 16);
		sprite.rotate(Math.PI / 2);
		expect(row(sprite, "Rotation")).toBe("90°");
		sprite.currentTransform.translate(8, 0, 0);
		expect(row(sprite, "Moved by transform")).toBeDefined();
		expect(row(sprite, "Matrix")).toMatch(/^-?[\d.]+(, -?[\d.]+){5}$/);
		sprite.flipX(true);
		expect(row(sprite, "Flipped")).toBe("across (X)");
		sprite.flipY(true);
		expect(row(sprite, "Flipped")).toBe("across and down");
	});

	it("gives a mesh's turn in space, and all sixteen values of its matrix", () => {
		const tilted = new Renderable(0, 0, 16, 16);
		tilted.rotate(Math.PI / 2, new Vector3d(0, 1, 0));
		expect(row(tilted, "Rotation")).toBe("90° about Y");
		expect(String(row(tilted, "Matrix")).split(", ")).toHaveLength(16);
		expect(row(tilted, "Scale")).toMatchObject({
			z: expect.closeTo(1) as number,
		});
	});
});
