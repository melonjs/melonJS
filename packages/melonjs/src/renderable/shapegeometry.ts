import { Box3d } from "../geometries/box3d.ts";
import { Capsule3d } from "../geometries/capsule3d.ts";
import { Sphere } from "../geometries/sphere.ts";

/** how finely a sphere is cut: round it, and from its top to its bottom */
const SEGMENTS = 32;
const RINGS = 16;

/**
 * The faces of a box, seen from outside: which way is right on it, and which
 * way is up. Mesh geometry is Y-up, with +Z toward the viewer.
 */
const FACES = [
	[
		[1, 0, 0],
		[0, 1, 0],
	],
	[
		[-1, 0, 0],
		[0, 1, 0],
	],
	[
		[0, 0, -1],
		[0, 1, 0],
	],
	[
		[0, 0, 1],
		[0, 1, 0],
	],
	[
		[1, 0, 0],
		[0, 0, -1],
	],
	[
		[1, 0, 0],
		[0, 0, 1],
	],
];

/** a shape a `Mesh` can be made from */
export type MeshShape = Box3d | Sphere | Capsule3d;

class Geometry {
	readonly vertices: number[] = [];
	readonly normals: number[] = [];
	readonly uvs: number[] = [];
	readonly indices: number[] = [];

	// `shape` is placed in the geometry's own axes
	constructor(private readonly shape: MeshShape) {}

	vertex(position: number[], normal: number[], u: number, v: number) {
		const { x, y, z } = this.shape.pos;
		this.vertices.push(position[0] + x, position[1] - y, position[2] - z);
		this.normals.push(...normal);
		this.uvs.push(u, v);
	}

	// Two triangles, from the corners as seen from outside.
	quad(topLeft: number, topRight: number, left: number, right: number) {
		this.indices.push(topLeft, left, right, topLeft, right, topRight);
	}
}

const addBox = (geometry: Geometry, { halfExtents }: Box3d) => {
	const half = [halfExtents.x, halfExtents.y, halfExtents.z];
	FACES.forEach(([right, up], face) => {
		const normal = [
			right[1] * up[2] - right[2] * up[1],
			right[2] * up[0] - right[0] * up[2],
			right[0] * up[1] - right[1] * up[0],
		];
		for (const [u, v] of [
			[0, 0],
			[1, 0],
			[0, 1],
			[1, 1],
		]) {
			const position = half.map((size, axis) => {
				return (
					size *
					(normal[axis] + right[axis] * (2 * u - 1) - up[axis] * (2 * v - 1))
				);
			});
			geometry.vertex(position, normal, u, v);
		}
		const first = face * 4;
		geometry.quad(first, first + 1, first + 2, first + 3);
	});
};

// A sphere, or two halves of one with `straight` between them.
const addRound = (geometry: Geometry, radius: number, straight: number) => {
	const around = Math.PI * radius;
	const rings: [number, number, number][] = [];
	for (let ring = 0; ring <= RINGS; ring++) {
		const angle = (ring / RINGS) * Math.PI;
		const down = angle * radius;
		if (ring <= RINGS / 2) {
			rings.push([angle, straight / 2, down]);
		}
		// the middle one twice: at the top of the cylinder, and at its bottom
		if (ring > RINGS / 2 || (straight > 0 && ring === RINGS / 2)) {
			rings.push([angle, -straight / 2, down + straight]);
		}
	}
	rings.forEach(([angle, lift, down], ring) => {
		for (let i = 0; i <= SEGMENTS; i++) {
			const turn = (i / SEGMENTS) * 2 * Math.PI;
			const normal = [
				Math.sin(angle) * Math.sin(turn),
				Math.cos(angle),
				Math.sin(angle) * Math.cos(turn),
			];
			geometry.vertex(
				[normal[0] * radius, normal[1] * radius + lift, normal[2] * radius],
				normal,
				i / SEGMENTS,
				down / (around + straight),
			);
			if (ring > 0 && i > 0) {
				const right = ring * (SEGMENTS + 1) + i;
				const topRight = right - SEGMENTS - 1;
				geometry.quad(topRight - 1, topRight, right - 1, right);
			}
		}
	});
};

/**
 * What a `Mesh` needs to draw a shape: its geometry, at its own size and
 * place, with normals and texture coordinates.
 * @param shape - a box, a sphere or a capsule
 * @returns the mesh settings
 * @ignore
 */
export function shapeMeshSettings(shape: MeshShape) {
	const geometry = new Geometry(shape);
	if (shape instanceof Box3d) {
		addBox(geometry, shape);
	} else if (shape instanceof Sphere) {
		addRound(geometry, shape.radius, 0);
	} else if (shape instanceof Capsule3d) {
		addRound(geometry, shape.radius, shape.height - 2 * shape.radius);
	} else {
		throw new Error("Mesh: `shape` takes a Box3d, a Sphere or a Capsule3d");
	}
	return {
		vertices: new Float32Array(geometry.vertices),
		normals: new Float32Array(geometry.normals),
		uvs: new Float32Array(geometry.uvs),
		indices: new Uint16Array(geometry.indices),
		normalize: false,
		scale: 1,
		rightHanded: true,
	};
}
