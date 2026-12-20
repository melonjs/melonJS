import {
	type Camera2d,
	Camera3d,
	type Container,
	type Renderable,
	Vector2d,
	Vector3d,
} from "melonjs";
import { worldBoxOf } from "./bounds3d.ts";

/** a rectangle on the game's screen, in renderer pixels */
export interface ScreenRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** a point on the game's screen, in renderer pixels */
export interface ScreenPoint {
	x: number;
	y: number;
}

/** a camera drawn in a view: where it stands, and the four corners it sees */
export interface ScreenFrustum {
	apex: ScreenPoint;
	corners: ScreenPoint[];
}

const corner = new Vector2d();
const corners = Array.from({ length: 8 }, () => new Vector3d());
// how far in front of the near plane each corner is: negative behind it
const ahead = new Float64Array(8);
const crossing = new Vector3d();
const eye = new Vector3d();
const forward = new Vector3d();

// The box around the part of a renderable's 3D box a `Camera3d` draws: the
// box is cut at the camera's near plane, as the renderer cuts what it draws,
// and its corners in front and the points where its edges cross the plane
// are projected. A floor or a wall the camera stands over or beside is cut
// that way; a box wholly behind the plane has no place on the screen.
function projectedBounds(
	target: Renderable,
	camera: Camera3d,
): ScreenRect | null {
	const box = worldBoxOf(target);
	if (box === null) {
		return null;
	}
	camera.getForward(forward);
	eye.set(camera.pos.x, camera.pos.y, camera.depth);
	const near = camera.frustum.near;
	for (let i = 0; i < 8; i++) {
		const point = corners[i].set(
			(i & 1) === 0 ? box.minX : box.maxX,
			(i & 2) === 0 ? box.minY : box.maxY,
			(i & 4) === 0 ? box.minZ : box.maxZ,
		);
		ahead[i] =
			(point.x - eye.x) * forward.x +
			(point.y - eye.y) * forward.y +
			(point.z - eye.z) * forward.z -
			near;
	}
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	const take = (point: Vector3d): void => {
		if (camera.worldToScreen(point, corner) !== null) {
			minX = Math.min(minX, corner.x);
			minY = Math.min(minY, corner.y);
			maxX = Math.max(maxX, corner.x);
			maxY = Math.max(maxY, corner.y);
		}
	};
	for (let i = 0; i < 8; i++) {
		if (ahead[i] >= 0) {
			take(corners[i]);
		}
	}
	// the twelve edges, each joining two corners one axis apart
	for (const axis of [1, 2, 4]) {
		for (let i = 0; i < 8; i++) {
			const j = i | axis;
			if (i === j || ahead[i] >= 0 === ahead[j] >= 0) {
				continue;
			}
			const t = ahead[i] / (ahead[i] - ahead[j]);
			const a = corners[i];
			const b = corners[j];
			take(
				crossing.set(
					a.x + (b.x - a.x) * t,
					a.y + (b.y - a.y) * t,
					a.z + (b.z - a.z) * t,
				),
			);
		}
	}
	if (minX > maxX) {
		return null;
	}
	return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * Where a renderable's bounds are on the screen, as a camera draws them.
 * @param target - the renderable
 * @param camera - the camera it is seen through
 * @param world - the root container, whose own position bounds include
 * @returns the rectangle, or `null` when there is none to show: bounds
 * without a size (a container of nothing), or, under a `Camera3d`, a box
 * wholly behind the camera. A 3D box the camera is inside of, or beside,
 * is cut where the camera starts to draw.
 */
export function screenBoundsOf(
	target: Renderable,
	camera: Camera2d,
	world: Container,
): ScreenRect | null {
	if (camera instanceof Camera3d && !target.isFloating) {
		return projectedBounds(target, camera);
	}
	const bounds = target.getBounds();
	if (!bounds.isFinite()) {
		return null;
	}
	if (target.isFloating) {
		return {
			x: bounds.left,
			y: bounds.top,
			width: bounds.width,
			height: bounds.height,
		};
	}
	// the four corners, since a rolled camera turns the box
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (let i = 0; i < 4; i++) {
		const x = (i & 1) === 0 ? bounds.left : bounds.right;
		const y = (i & 2) === 0 ? bounds.top : bounds.bottom;
		camera.worldToLocal(x - world.pos.x, y - world.pos.y, corner);
		minX = Math.min(minX, corner.x);
		minY = Math.min(minY, corner.y);
		maxX = Math.max(maxX, corner.x);
		maxY = Math.max(maxY, corner.y);
	}
	return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
