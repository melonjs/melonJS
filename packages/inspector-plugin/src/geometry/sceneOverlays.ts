import {
	type Camera2d,
	Camera3d,
	Container,
	Quaternion,
	type Renderable,
	Vector2d,
	Vector3d,
} from "melonjs";
import { worldBoxOf } from "./bounds3d.ts";
import {
	type ScreenPoint,
	type ScreenRect,
	screenBoundsOf,
} from "./screenBounds.ts";

/** the overlays drawn over the whole scene, by name */
export type OverlayName = "bounds" | "shapes" | "velocity" | "lights";

/** a line on the screen through several points, closed back on itself or not */
export interface ScreenLine {
	points: ScreenPoint[];
	closed: boolean;
}

/** no more renderables than this are drawn over: past it, a blur of lines */
const MAX_ITEMS = 2000;
/** how many sides a round shape is drawn with */
const ROUND_SEGMENTS = 28;
/** the length of an arrow's head, in screen pixels */
const ARROW_HEAD = 6;

/** a collision shape, as far as this reads one, whatever its class */
interface Shape {
	type?: string;
	pos?: { x: number; y: number; z?: number };
	points?: { x: number; y: number }[];
	radiusV?: { x: number; y: number };
	radius?: number;
	halfExtents?: { x: number; y: number; z: number };
	halfSegment?: number;
	getBounds?: () => {
		left: number;
		top: number;
		width: number;
		height: number;
	};
	getBounds3d?: () => {
		min: { x: number; y: number; z: number };
		max: { x: number; y: number; z: number };
	};
}

/** the part of a physics adapter these overlays read */
interface BodySource {
	getBodyShapes?: (renderable: Renderable) => readonly unknown[];
	getVelocity?: (renderable: Renderable, out?: Vector2d) => Vector2d;
	getVelocity3d?: (renderable: Renderable, out?: Vector3d) => Vector3d;
	getRotation?: (renderable: Renderable, out?: Quaternion) => Quaternion;
}

const flat = new Vector2d();
const deep = new Vector3d();
const velocity2d = new Vector2d();
const velocity3d = new Vector3d();
const offset = new Vector3d();
const rotation = new Quaternion();

function adapterOf(world: Container): BodySource | undefined {
	return (world as unknown as { adapter?: BodySource }).adapter;
}

function hasBody(target: Renderable): boolean {
	return (target as unknown as { body?: unknown }).body !== undefined;
}

/**
 * Every renderable under a container that is not one itself (and every one
 * with a body of its own), up to a limit: a scene too big to draw over whole
 * is drawn over in part.
 * @param world - the container
 * @param visit - called for each
 * @param only - which to visit, and count toward the limit; all of them by
 * default
 * @param limit - how many at most
 */
export function leaves<T extends Renderable = Renderable>(
	world: Container,
	visit: (target: T) => void,
	only: (target: Renderable) => target is T = (
		_target: Renderable,
	): _target is T => true,
	limit = MAX_ITEMS,
): void {
	let count = 0;
	const take = (target: Renderable): void => {
		if (only(target)) {
			count++;
			visit(target);
		}
	};
	const walk = (container: Container): void => {
		for (const child of container.getChildren()) {
			if (count >= limit) {
				return;
			}
			if (child instanceof Container) {
				// a container can have a body of its own (a model, a hero)
				if (hasBody(child)) {
					take(child);
				}
				walk(child);
			} else {
				take(child);
			}
		}
	};
	walk(world);
}

/**
 * How a point of the world is put on the screen by a camera of either kind:
 * `null` for a point a 3D camera has behind it.
 */
export type Projector = (x: number, y: number, z: number) => ScreenPoint | null;

/**
 * The projector of a camera, of either kind.
 * @param camera - the camera
 * @param world - the root container, whose own position 2D bounds include
 * @returns the projector
 */
export function projector(camera: Camera2d, world: Container): Projector {
	if (camera instanceof Camera3d) {
		return (x, y, z) => {
			const at = camera.worldToScreen(deep.set(x, y, z), flat);
			return at === null ? null : { x: at.x, y: at.y };
		};
	}
	return (x, y) => {
		camera.worldToLocal(x - world.pos.x, y - world.pos.y, flat);
		return { x: flat.x, y: flat.y };
	};
}

// a line through points of the world, or nothing if one is behind the camera
function line(
	project: Projector,
	points: [number, number, number][],
	closed: boolean,
): ScreenLine[] {
	const projected: ScreenPoint[] = [];
	for (const [x, y, z] of points) {
		const point = project(x, y, z);
		if (point === null) {
			return [];
		}
		projected.push(point);
	}
	return [{ points: projected, closed }];
}

// the twelve edges of a box: its two ends, and the four lines between them
function box(
	project: Projector,
	minX: number,
	minY: number,
	minZ: number,
	maxX: number,
	maxY: number,
	maxZ: number,
): ScreenLine[] {
	const end = (z: number): [number, number, number][] => [
		[minX, minY, z],
		[maxX, minY, z],
		[maxX, maxY, z],
		[minX, maxY, z],
	];
	if (minZ === maxZ) {
		return line(project, end(minZ), true);
	}
	const near = end(minZ);
	const far = end(maxZ);
	return [
		...line(project, near, true),
		...line(project, far, true),
		...near.flatMap((corner, i) => line(project, [corner, far[i]], false)),
	];
}

// a circle of the world, in the plane of two of its axes
function ring(
	project: Projector,
	centre: [number, number, number],
	radiusA: number,
	radiusB: number,
	axisA: 0 | 1 | 2,
	axisB: 0 | 1 | 2,
): ScreenLine[] {
	const points: [number, number, number][] = [];
	for (let i = 0; i < ROUND_SEGMENTS; i++) {
		const angle = (i / ROUND_SEGMENTS) * Math.PI * 2;
		const point: [number, number, number] = [...centre];
		point[axisA] += Math.cos(angle) * radiusA;
		point[axisB] += Math.sin(angle) * radiusB;
		points.push(point);
	}
	return line(project, points, true);
}

// a capsule standing on Y: a ring round each end of its straight part, and its
// outline seen from the front and from the side
function capsule(
	project: Projector,
	[x, y, z]: [number, number, number],
	radius: number,
	halfSegment: number,
): ScreenLine[] {
	const outline = (alongZ: boolean): [number, number, number][] => {
		const points: [number, number, number][] = [];
		// a half circle on each end: from one to the other, a straight side
		for (const end of [1, -1]) {
			for (let i = 0; i <= ROUND_SEGMENTS / 2; i++) {
				const angle = (i / ROUND_SEGMENTS) * Math.PI * 2;
				const aside = Math.cos(angle) * radius * end;
				points.push([
					alongZ ? x : x + aside,
					y + (halfSegment + Math.sin(angle) * radius) * end,
					alongZ ? z + aside : z,
				]);
			}
		}
		return points;
	};
	return [
		...ring(project, [x, y - halfSegment, z], radius, radius, 0, 2),
		...ring(project, [x, y + halfSegment, z], radius, radius, 0, 2),
		...line(project, outline(false), true),
		...line(project, outline(true), true),
	];
}

/**
 * The collision shapes of a renderable's body, as lines on the screen: what
 * it collides with, which is rarely what it looks like. They are asked of
 * the physics adapter, so this reads the same under any of them.
 *
 * A polygon and an ellipse are drawn as they are; a 3D box as its edges, a
 * sphere as three rings, a capsule as its outline, and any other shape with
 * depth as the box around it. All are turned as the body is.
 * @param target - the renderable
 * @param camera - the camera it is seen through
 * @param world - the root container, which holds the physics adapter
 * @returns the lines, in renderer pixels; none without a body
 */
export function shapeLines(
	target: Renderable,
	camera: Camera2d,
	world: Container,
): ScreenLine[] {
	const adapter = adapterOf(world);
	if (
		target.isFloating ||
		!hasBody(target) ||
		typeof adapter?.getBodyShapes !== "function"
	) {
		return [];
	}
	// shapes are given from the renderable's own position, and by an adapter
	// whose bodies turn in 3D, from the body before it turns
	const origin = target.getAbsolutePosition();
	const turn = adapter.getRotation?.(target, rotation);
	const onScreen = projector(camera, world);
	const project: Projector = (x, y, z) => {
		const at = offset.set(x, y, z);
		turn?.apply(at);
		return onScreen(origin.x + at.x, origin.y + at.y, origin.z + at.z);
	};
	const lines: ScreenLine[] = [];
	for (const shape of adapter.getBodyShapes(target) as readonly Shape[]) {
		const x = shape.pos?.x ?? 0;
		const y = shape.pos?.y ?? 0;
		const z = shape.pos?.z ?? 0;
		if (shape.halfExtents !== undefined) {
			const half = shape.halfExtents;
			lines.push(
				...box(
					project,
					x - half.x,
					y - half.y,
					z - half.z,
					x + half.x,
					y + half.y,
					z + half.z,
				),
			);
		} else if (shape.halfSegment !== undefined && shape.radius !== undefined) {
			lines.push(
				...capsule(
					project,
					[x, y, z],
					Math.abs(shape.radius),
					shape.halfSegment,
				),
			);
		} else if (shape.radiusV !== undefined) {
			lines.push(
				...ring(project, [x, y, z], shape.radiusV.x, shape.radiusV.y, 0, 1),
			);
		} else if (shape.radius !== undefined) {
			const r = Math.abs(shape.radius);
			lines.push(
				...ring(project, [x, y, z], r, r, 0, 1),
				...ring(project, [x, y, z], r, r, 0, 2),
				...ring(project, [x, y, z], r, r, 1, 2),
			);
		} else if (Array.isArray(shape.points) && shape.points.length > 1) {
			lines.push(
				...line(
					project,
					shape.points.map((p) => [x + p.x, y + p.y, z]),
					true,
				),
			);
		} else if (typeof shape.getBounds3d === "function") {
			const { min, max } = shape.getBounds3d();
			lines.push(...box(project, min.x, min.y, min.z, max.x, max.y, max.z));
		} else if (typeof shape.getBounds === "function") {
			const { left, top, width, height } = shape.getBounds();
			lines.push(...box(project, left, top, z, left + width, top + height, z));
		}
	}
	return lines;
}

/**
 * The collision shapes of every body in the world.
 * @param world - the root container
 * @param camera - the camera they are seen through
 * @returns the lines, in renderer pixels
 */
export function allShapes(world: Container, camera: Camera2d): ScreenLine[] {
	const lines: ScreenLine[] = [];
	leaves(world, (target) => {
		if (hasBody(target)) {
			lines.push(...shapeLines(target, camera, world));
		}
	});
	return lines;
}

/**
 * The bounding box of everything a camera shows, as rectangles on the
 * screen. Those off the screen, or with no size, are left out.
 * @param world - the root container
 * @param camera - the camera they are seen through
 * @param width - the width of the screen, in renderer pixels
 * @param height - the height of the screen, in renderer pixels
 * @returns the rectangles, in renderer pixels
 */
export function allBounds(
	world: Container,
	camera: Camera2d,
	width: number,
	height: number,
): ScreenRect[] {
	const boxes: ScreenRect[] = [];
	leaves(world, (target) => {
		if (target instanceof Container) {
			return;
		}
		const rect = screenBoundsOf(target, camera, world);
		if (
			rect !== null &&
			rect.x < width &&
			rect.y < height &&
			rect.x + rect.width > 0 &&
			rect.y + rect.height > 0
		) {
			boxes.push(rect);
		}
	});
	return boxes;
}

/**
 * An arrow on every moving body, from its middle along its velocity. Its
 * length is the velocity times half the body's size, as the debug panel
 * draws it: a fast small thing and a slow large one both show.
 * @param world - the root container, which holds the physics adapter
 * @param camera - the camera they are seen through
 * @returns the arrows, shaft and head, in renderer pixels
 */
export function allVelocities(
	world: Container,
	camera: Camera2d,
): ScreenLine[] {
	const adapter = adapterOf(world);
	if (typeof adapter?.getVelocity !== "function") {
		return [];
	}
	const project = projector(camera, world);
	const in3d = camera instanceof Camera3d;
	const lines: ScreenLine[] = [];
	leaves(world, (target) => {
		if (!hasBody(target) || target.isFloating) {
			return;
		}
		const size = worldBoxOf(target);
		if (size === null) {
			return;
		}
		let vx: number;
		let vy: number;
		let vz = 0;
		if (in3d && typeof adapter.getVelocity3d === "function") {
			const v = adapter.getVelocity3d(target, velocity3d);
			vx = v.x;
			vy = v.y;
			vz = v.z;
		} else {
			const v = adapter.getVelocity?.(target, velocity2d);
			vx = v?.x ?? 0;
			vy = v?.y ?? 0;
		}
		if (vx === 0 && vy === 0 && vz === 0) {
			return;
		}
		const cx = (size.minX + size.maxX) / 2;
		const cy = (size.minY + size.maxY) / 2;
		const cz = (size.minZ + size.maxZ) / 2;
		const halfX = (size.maxX - size.minX) / 2;
		const halfY = (size.maxY - size.minY) / 2;
		// a flat thing has no depth to scale by: its width stands in
		const halfZ = (size.maxZ - size.minZ) / 2 || halfX;
		const from = project(cx, cy, cz);
		const to = project(cx + vx * halfX, cy + vy * halfY, cz + vz * halfZ);
		if (from === null || to === null) {
			return;
		}
		lines.push({ points: [from, to], closed: false });
		// the head, turned back from the tip on each side of the shaft
		const length = Math.hypot(to.x - from.x, to.y - from.y);
		if (length > ARROW_HEAD) {
			const ux = (to.x - from.x) / length;
			const uy = (to.y - from.y) / length;
			const back = { x: to.x - ux * ARROW_HEAD, y: to.y - uy * ARROW_HEAD };
			lines.push({
				points: [
					{
						x: back.x - uy * ARROW_HEAD * 0.5,
						y: back.y + ux * ARROW_HEAD * 0.5,
					},
					to,
					{
						x: back.x + uy * ARROW_HEAD * 0.5,
						y: back.y - ux * ARROW_HEAD * 0.5,
					},
				],
				closed: false,
			});
		}
	});
	return lines;
}

/**
 * How many renderables there are in the world, and how many a camera shows.
 * @param world - the root container
 * @returns the two counts
 */
export function countScene(world: Container): {
	objects: number;
	drawn: number;
} {
	let objects = 0;
	let drawn = 0;
	const walk = (container: Container): void => {
		for (const child of container.getChildren()) {
			objects++;
			if (child.inViewport || child.isFloating) {
				drawn++;
			}
			if (child instanceof Container) {
				walk(child);
			}
		}
	};
	walk(world);
	return { objects, drawn };
}
