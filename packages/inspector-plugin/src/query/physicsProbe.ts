import {
	type Application,
	Camera3d,
	Rect,
	type Renderable,
	Vector2d,
	Vector3d,
} from "melonjs";
import { worldBoxOf } from "../geometry/bounds3d.ts";
import { collisionTypeNames } from "../scene/nodeKind.ts";
import { read } from "../util/read.ts";

/** the collision type and mask of a body, as a renderable carries it */
interface BodyMasks {
	collisionType: number;
	collisionMask: number;
}

/**
 * What a body collides as, and with what: the two bit masks, and the names
 * of the collision types in each.
 * @category Inspector
 */
export interface QueryBodyMasks {
	/** the body's `collisionType`, a bit mask */
	collisionType: number;
	/** the body's `collisionMask`, a bit mask */
	collisionMask: number;
	/** the types in `collisionType`, by their names in `collision.types` */
	type: string[];
	/** the types in `collisionMask`, by their names in `collision.types` */
	mask: string[];
}

/**
 * The body of a renderable, when it has one the masks can be read from.
 * @param target - the renderable
 * @returns its type and mask, or `null`
 */
export function bodyOf(target: Renderable): BodyMasks | null {
	const body = read(target, "body");
	const type = read(body as object, "collisionType");
	const mask = read(body as object, "collisionMask");
	return typeof type === "number" && typeof mask === "number"
		? { collisionType: type, collisionMask: mask }
		: null;
}

/**
 * A body's masks, with the names of the types in them.
 * @param body - the body
 * @returns them as a query sends them
 */
export function masksOf(body: BodyMasks): QueryBodyMasks {
	return {
		collisionType: body.collisionType,
		collisionMask: body.collisionMask,
		type: collisionTypeNames(body.collisionType),
		mask: collisionTypeNames(body.collisionMask),
	};
}

const hex = (bits: number): string =>
	`0x${(bits >>> 0).toString(16).toUpperCase()}`;

/**
 * Whether two bodies may collide, by the engine's rule: each one's mask
 * holds a type of the other.
 * @param a - one body
 * @param b - the other
 * @returns `null` when they may, or what stops them, in words
 */
export function whyNotColliding(a: BodyMasks, b: BodyMasks): string | null {
	if ((a.collisionMask & b.collisionType) === 0) {
		return `the first one's collisionMask (${hex(a.collisionMask)}) holds none of the second one's collisionType (${hex(b.collisionType)}: ${collisionTypeNames(b.collisionType).join(", ")})`;
	}
	if ((b.collisionMask & a.collisionType) === 0) {
		return `the second one's collisionMask (${hex(b.collisionMask)}) holds none of the first one's collisionType (${hex(a.collisionType)}: ${collisionTypeNames(a.collisionType).join(", ")})`;
	}
	return null;
}

/**
 * Whether two renderables' bounds overlap now: their 3D boxes under a
 * `Camera3d`, their 2D bounds otherwise.
 * @param app - the application
 * @param a - one renderable
 * @param b - the other
 * @returns whether they overlap
 */
export function boundsOverlap(
	app: Application,
	a: Renderable,
	b: Renderable,
): boolean {
	if (app.viewport instanceof Camera3d) {
		const boxA = worldBoxOf(a);
		const boxB = worldBoxOf(b);
		return (
			boxA !== null &&
			boxB !== null &&
			boxA.minX <= boxB.maxX &&
			boxB.minX <= boxA.maxX &&
			boxA.minY <= boxB.maxY &&
			boxB.minY <= boxA.maxY &&
			boxA.minZ <= boxB.maxZ &&
			boxB.minZ <= boxA.maxZ
		);
	}
	const boundsA = a.getBounds();
	const boundsB = b.getBounds();
	return boundsA.isFinite() && boundsB.isFinite() && boundsA.overlaps(boundsB);
}

/**
 * The bodies whose boxes overlap a renderable's bounds now, by the
 * physics' own region query, the renderable itself left out. That query looks
 * at x and y: under a `Camera3d`, what stands in front or behind is left out.
 * @param app - the application
 * @param target - the renderable
 * @returns the renderables found, each with a body
 */
export function overlapping(
	app: Application,
	target: Renderable,
): Renderable[] {
	const bounds = target.getBounds();
	if (!bounds.isFinite()) {
		return [];
	}
	const region = new Rect(bounds.left, bounds.top, bounds.width, bounds.height);
	return app.world.adapter
		.queryAABB(region)
		.filter(
			(other) =>
				other !== target &&
				bodyOf(other) !== null &&
				(!(app.viewport instanceof Camera3d) ||
					boundsOverlap(app, target, other)),
		);
}

/** what a ray met: {@link InspectorQuery.ray} */
export interface RayHit {
	/** what it met first, or `null` for nothing */
	renderable: Renderable | null;
	/** where, in world units; `null` for nothing */
	point: { x: number; y: number; z?: number } | null;
	/** how far along the ray, 0 at its start, 1 at its end */
	fraction: number | null;
}

// the middle of a renderable, in world units: of its 3D box, or its bounds
function middleOf(target: Renderable, threeD: boolean): Vector3d | null {
	if (threeD) {
		const box = worldBoxOf(target);
		return box === null
			? null
			: new Vector3d(
					(box.minX + box.maxX) / 2,
					(box.minY + box.maxY) / 2,
					(box.minZ + box.maxZ) / 2,
				);
	}
	const bounds = target.getBounds();
	return bounds.isFinite()
		? new Vector3d(bounds.centerX, bounds.centerY, 0)
		: null;
}

// how far along a segment it leaves a rectangle it starts inside, from 0 to 1
function exitOf(
	from: Vector3d,
	to: Vector3d,
	left: number,
	top: number,
	right: number,
	bottom: number,
): number {
	let exit = 1;
	for (const [start, delta, low, high] of [
		[from.x, to.x - from.x, left, right],
		[from.y, to.y - from.y, top, bottom],
	] as const) {
		if (delta > 0) {
			exit = Math.min(exit, (high - start) / delta);
		} else if (delta < 0) {
			exit = Math.min(exit, (low - start) / delta);
		}
	}
	return Math.max(0, exit);
}

/**
 * Cast a ray from the middle of one renderable to the middle of another,
 * through the physics, and say what it meets first. The renderable it
 * starts from is not met. `null` when the physics casts no rays, or either
 * renderable has no place to start or end at.
 * @param app - the application
 * @param from - where it starts
 * @param to - where it goes
 * @returns what it met
 */
export function castRay(
	app: Application,
	from: Renderable,
	to: Renderable,
): RayHit | null {
	const adapter = app.world.adapter;
	const threeD =
		app.viewport instanceof Camera3d && typeof adapter.raycast3d === "function";
	const start = middleOf(from, threeD);
	const end = middleOf(to, threeD);
	if (start === null || end === null) {
		return null;
	}
	if (threeD) {
		const hit = adapter.raycast3d?.(start, end, { exclude: from }) ?? null;
		return hit === null
			? { renderable: null, point: null, fraction: null }
			: {
					renderable: hit.renderable,
					point: { x: hit.point.x, y: hit.point.y, z: hit.point.z },
					fraction: hit.fraction,
				};
	}
	if (typeof adapter.raycast !== "function") {
		return null;
	}
	// a 2D ray meets what it starts in: it starts where it leaves `from`
	const bounds = from.getBounds();
	const leave = exitOf(
		start,
		end,
		bounds.left,
		bounds.top,
		bounds.right,
		bounds.bottom,
	);
	const along = Math.min(1, leave + 1e-4);
	const origin = new Vector2d(
		start.x + (end.x - start.x) * along,
		start.y + (end.y - start.y) * along,
	);
	const hit = adapter.raycast(origin, new Vector2d(end.x, end.y));
	if (hit === null) {
		return { renderable: null, point: null, fraction: null };
	}
	return {
		renderable: hit.renderable,
		point: { x: hit.point.x, y: hit.point.y },
		// along the whole ray, from the middle of `from`
		fraction: along + hit.fraction * (1 - along),
	};
}
