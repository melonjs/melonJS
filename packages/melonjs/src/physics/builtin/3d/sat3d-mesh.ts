import type { Box3d } from "../../../geometries/box3d.ts";
import type { Capsule3d } from "../../../geometries/capsule3d.ts";
import type { Ellipse } from "../../../geometries/ellipse.ts";
import type { Polygon } from "../../../geometries/polygon.ts";
import type { Sphere } from "../../../geometries/sphere.ts";
import type { TriangleMesh3d } from "../../../geometries/trianglemesh3d.ts";
import { warnOnce } from "../../../lang/console.js";
import type Renderable from "../../../renderable/renderable.js";
import type ResponseObject from "../../response.js";
import { resolveRoundMesh } from "./resolve.ts";
import {
	testBox3dBox3d,
	testBox3dEllipse,
	testBox3dPolygon,
	testEllipseBox3d,
	testPolygonBox3d,
} from "./sat3d-box.ts";
import { mirrored } from "./shared.ts";

/**
 * The tests of a {@link TriangleMesh3d}: exactly against a {@link Sphere}
 * and a {@link Capsule3d} (see `resolve.ts`), and as its bounding box against
 * anything else. Every pair test of shapes with depth is exported from
 * `sat3d.ts`.
 */

/**
 * Check whether a {@link Sphere} touches a {@link TriangleMesh3d}.
 * @param a - a reference to the object A.
 * @param sphereA - a reference to the object A Sphere to be tested
 * @param b - a reference to the object B.
 * @param meshB - a reference to the object B mesh to be tested
 * @param [response] - Response object that will be populated if they intersect.
 * @returns true if they intersect, false if they don't.
 * @ignore
 * @internal
 */
export function testSphereTriangleMesh3d(
	a: Renderable,
	sphereA: Sphere,
	b: Renderable,
	meshB: TriangleMesh3d,
	response?: ResponseObject,
): boolean {
	return resolveRoundMesh(a, sphereA, 0, b, meshB, response);
}

/**
 * Mesh-first form of {@link testSphereTriangleMesh3d}.
 * @ignore
 * @internal
 */
export function testTriangleMesh3dSphere(
	a: Renderable,
	meshA: TriangleMesh3d,
	b: Renderable,
	sphereB: Sphere,
	response?: ResponseObject,
): boolean {
	return mirrored(testSphereTriangleMesh3d, a, meshA, b, sphereB, response);
}

/**
 * Check whether an upright {@link Capsule3d} touches a {@link TriangleMesh3d}.
 * @param a - a reference to the object A.
 * @param capsuleA - a reference to the object A Capsule3d to be tested
 * @param b - a reference to the object B.
 * @param meshB - a reference to the object B mesh to be tested
 * @param [response] - Response object that will be populated if they intersect.
 * @returns true if they intersect, false if they don't.
 * @ignore
 * @internal
 */
export function testCapsule3dTriangleMesh3d(
	a: Renderable,
	capsuleA: Capsule3d,
	b: Renderable,
	meshB: TriangleMesh3d,
	response?: ResponseObject,
): boolean {
	return resolveRoundMesh(
		a,
		capsuleA,
		capsuleA.halfSegment,
		b,
		meshB,
		response,
	);
}

/**
 * Mesh-first form of {@link testCapsule3dTriangleMesh3d}.
 * @ignore
 * @internal
 */
export function testTriangleMesh3dCapsule3d(
	a: Renderable,
	meshA: TriangleMesh3d,
	b: Renderable,
	capsuleB: Capsule3d,
	response?: ResponseObject,
): boolean {
	return mirrored(testCapsule3dTriangleMesh3d, a, meshA, b, capsuleB, response);
}

/**
 * the bounding box of each mesh, for the pairs that are not resolved exactly;
 * measured again for another `vertices` array or another `pos`, and, like the
 * grid, not for numbers written into the same array
 */
const _boxes = new WeakMap();

/**
 * The bounding box of a mesh: what it collides as against anything but a
 * sphere or a capsule, which the built-in physics resolves exactly. Said once
 * in the console, with the adapter that resolves every pair.
 * @param mesh - the mesh
 * @returns its bounding box
 * @ignore
 */
export function boxOfMesh(mesh: TriangleMesh3d): Box3d {
	let cached = _boxes.get(mesh);
	if (
		cached === undefined ||
		cached.vertices !== mesh.vertices ||
		cached.x !== mesh.pos.x ||
		cached.y !== mesh.pos.y ||
		cached.z !== mesh.pos.z
	) {
		const box = mesh.toBox3d(cached?.box);
		cached = {
			box,
			vertices: mesh.vertices,
			x: mesh.pos.x,
			y: mesh.pos.y,
			z: mesh.pos.z,
		};
		_boxes.set(mesh, cached);
	}
	return cached.box;
}

/**
 * Say, once, that a pair with a mesh is resolved by the mesh's bounding box.
 * @ignore
 */
function warnBox(other: string) {
	warnOnce(
		`melonJS: the built-in physics resolves a TriangleMesh3d exactly against a Sphere and a Capsule3d only; against a ${other} it collides as its bounding Box3d. For every pair exact, use @melonjs/rapier3d-adapter.`,
	);
}

/** @ignore */
export function testBox3dTriangleMesh3d(
	a: Renderable,
	boxA: Box3d,
	b: Renderable,
	meshB: TriangleMesh3d,
	response?: ResponseObject,
): boolean {
	warnBox("Box3d");
	return testBox3dBox3d(a, boxA, b, boxOfMesh(meshB), response);
}

/** @ignore */
export function testTriangleMesh3dBox3d(
	a: Renderable,
	meshA: TriangleMesh3d,
	b: Renderable,
	boxB: Box3d,
	response?: ResponseObject,
): boolean {
	warnBox("Box3d");
	return testBox3dBox3d(a, boxOfMesh(meshA), b, boxB, response);
}

/** @ignore */
export function testTriangleMesh3dTriangleMesh3d(
	a: Renderable,
	meshA: TriangleMesh3d,
	b: Renderable,
	meshB: TriangleMesh3d,
	response?: ResponseObject,
): boolean {
	warnBox("TriangleMesh3d");
	return testBox3dBox3d(a, boxOfMesh(meshA), b, boxOfMesh(meshB), response);
}

/** @ignore */
export function testTriangleMesh3dPolygon(
	a: Renderable,
	meshA: TriangleMesh3d,
	b: Renderable,
	polyB: Polygon,
	response?: ResponseObject,
): boolean {
	warnBox("2D shape");
	return testBox3dPolygon(a, boxOfMesh(meshA), b, polyB, response);
}

/** @ignore */
export function testPolygonTriangleMesh3d(
	a: Renderable,
	polyA: Polygon,
	b: Renderable,
	meshB: TriangleMesh3d,
	response?: ResponseObject,
): boolean {
	warnBox("2D shape");
	return testPolygonBox3d(a, polyA, b, boxOfMesh(meshB), response);
}

/** @ignore */
export function testTriangleMesh3dEllipse(
	a: Renderable,
	meshA: TriangleMesh3d,
	b: Renderable,
	ellipseB: Ellipse,
	response?: ResponseObject,
): boolean {
	warnBox("2D shape");
	return testBox3dEllipse(a, boxOfMesh(meshA), b, ellipseB, response);
}

/** @ignore */
export function testEllipseTriangleMesh3d(
	a: Renderable,
	ellipseA: Ellipse,
	b: Renderable,
	meshB: TriangleMesh3d,
	response?: ResponseObject,
): boolean {
	warnBox("2D shape");
	return testEllipseBox3d(a, ellipseA, b, boxOfMesh(meshB), response);
}
