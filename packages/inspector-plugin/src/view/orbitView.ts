import {
	type Camera2d,
	type Camera3d,
	type Container,
	math,
	type Renderable,
	Vector2d,
	Vector3d,
} from "melonjs";
import { worldBoxOf } from "../geometry/bounds3d.ts";
import type { Axis, Orientation } from "../geometry/orientation.ts";
import type {
	ScreenFrustum,
	ScreenPoint,
	ScreenRect,
} from "../geometry/screenBounds.ts";
import { formatNumber, thousandths } from "../util/format.ts";
import type { ViewControl, ViewPlace } from "./viewControl.ts";

/** radians turned for each screen pixel dragged */
const ORBIT_SPEED = 0.005;
/** short of a quarter turn, where a yaw stops meaning anything */
const MAX_PITCH = 1.5;
/** how far away a framed renderable is put, in times what just fits */
const FRAME_MARGIN = 1.4;
/** how much one notch of a button or a key changes the distance */
const STEP = 1.25;

const right = new Vector3d();
const up = new Vector3d();
const forward = new Vector3d();
const screenPoint = new Vector2d();

/** a 3D camera as the game had it, to give back */
interface SavedCamera {
	x: number;
	y: number;
	z: number;
	yaw: number;
	pitch: number;
	roll: number;
	zoom: number;
	target: Vector2d | Vector3d | null;
	axis: number;
}

/**
 * The view of a 3D game: a drag turns the camera around a point, a drag
 * with the right button (or Shift) slides that point across the screen, and
 * the wheel goes closer to it or further. It is the camera's own `orbit`
 * that places it: this keeps the point, the two angles and the distance.
 */
export class OrbitView implements ViewControl {
	private readonly camera: Camera3d;
	/** the point the camera turns around */
	private readonly pivot = new Vector3d();
	private yaw: number;
	private pitch: number;
	private distance: number;
	/** the game's camera, as it was taken: its axes, and how far it looked */
	private readonly gameRight = new Vector3d();
	private readonly gameUp = new Vector3d();
	private readonly gameForward = new Vector3d();
	private gameDistance: number;
	/** whether the view has been moved away from the game's */
	private moved = false;
	private readonly world: Container;
	private saved: SavedCamera;

	/**
	 * @param camera - the camera to move: it stops following its target
	 * @param world - the root container, searched for what the camera looks at
	 */
	constructor(camera: Camera3d, world: Container) {
		this.camera = camera;
		this.world = world;
		this.yaw = camera.yaw;
		this.pitch = camera.pitch;
		this.distance = this.distanceAhead(world);
		this.gameDistance = this.distance;
		this.saved = this.take();
		this.placePivot();
	}

	get readout(): string {
		return this.camera.projection === "orthographic"
			? `${String(Math.round(this.camera.zoom * 100))}%`
			: `${formatNumber(Math.round(this.distance * 10) / 10)} away`;
	}

	place(): ViewPlace {
		const camera = this.camera;
		camera.getForward(forward);
		return {
			at: {
				x: thousandths(camera.pos.x),
				y: thousandths(camera.pos.y),
				z: thousandths(camera.depth),
			},
			looking: {
				x: thousandths(forward.x),
				y: thousandths(forward.y),
				z: thousandths(forward.z),
			},
		};
	}

	orientation(): Orientation {
		// each world axis, in the camera's own: `right` across the screen,
		// `up` (the camera's +Y) down it, `forward` into it
		this.camera.getBasis(right, up, forward);
		return {
			x: { x: right.x, y: up.x, depth: forward.x },
			y: { x: right.y, y: up.y, depth: forward.y },
			z: { x: right.z, y: up.z, depth: forward.z },
		};
	}

	lookAlong(axis: Axis, positive: boolean): void {
		// A yaw of 0 looks along +Z, and y is down: a negative pitch puts
		// the camera above the point. Standing on the end of an axis is
		// looking back along it.
		if (axis === "y") {
			this.pitch = positive ? MAX_PITCH : -MAX_PITCH;
		} else {
			this.pitch = 0;
			if (axis === "x") {
				this.yaw = positive ? -Math.PI / 2 : Math.PI / 2;
			} else {
				this.yaw = positive ? Math.PI : 0;
			}
		}
		this.apply();
	}

	step(closer: boolean): void {
		this.zoomAt(closer ? STEP : 1 / STEP);
	}

	gameFrame(): ScreenRect | null {
		return null;
	}

	gameCamera(): ScreenFrustum | null {
		// seen from where it stands, there is nothing to draw
		if (!this.moved) {
			return null;
		}
		const camera = this.camera;
		const saved = this.saved;
		const apex = this.project(saved.x, saved.y, saved.z);
		if (apex === null) {
			return null;
		}
		// what the game's camera saw, at the distance it looked: half its
		// height from the field of view, half its width from the screen's
		const halfHeight =
			camera.projection === "orthographic"
				? camera.orthoHeight / saved.zoom / 2
				: this.gameDistance * Math.tan(camera.fov / 2);
		const halfWidth = (halfHeight * camera.width) / Math.max(camera.height, 1);
		const { gameRight: r, gameUp: u, gameForward: f } = this;
		const corners: ScreenPoint[] = [];
		for (const [sx, sy] of [
			[-1, -1],
			[1, -1],
			[1, 1],
			[-1, 1],
		]) {
			const corner = this.project(
				saved.x +
					f.x * this.gameDistance +
					(r.x * sx * halfWidth + u.x * sy * halfHeight),
				saved.y +
					f.y * this.gameDistance +
					(r.y * sx * halfWidth + u.y * sy * halfHeight),
				saved.z +
					f.z * this.gameDistance +
					(r.z * sx * halfWidth + u.z * sy * halfHeight),
			);
			if (corner === null) {
				return null;
			}
			corners.push(corner);
		}
		return { apex, corners };
	}

	drag(dx: number, dy: number, secondary: boolean): void {
		if (secondary) {
			// slide the point with the pointer: `up` is the camera's own +Y,
			// which points down the screen
			const scale = this.worldPerPixel();
			this.camera.getBasis(right, up, forward);
			this.pivot.x -= (right.x * dx + up.x * dy) * scale;
			this.pivot.y -= (right.y * dx + up.y * dy) * scale;
			this.pivot.z -= (right.z * dx + up.z * dy) * scale;
		} else {
			this.yaw += dx * ORBIT_SPEED;
			this.pitch = math.clamp(
				this.pitch - dy * ORBIT_SPEED,
				-MAX_PITCH,
				MAX_PITCH,
			);
		}
		this.apply();
	}

	zoomAt(factor: number): void {
		const camera = this.camera;
		if (camera.projection === "orthographic") {
			// distance changes nothing without perspective: the zoom does
			camera.zoom = math.clamp(camera.zoom * factor, 0.05, 32);
		} else {
			const { near, far } = camera.frustum;
			this.distance = math.clamp(this.distance / factor, near * 2, far * 0.9);
		}
		this.apply();
	}

	frame(target: Renderable): void {
		const box = target.isFloating ? null : worldBoxOf(target);
		if (box === null) {
			return;
		}
		this.pivot.set(
			(box.minX + box.maxX) / 2,
			(box.minY + box.maxY) / 2,
			(box.minZ + box.maxZ) / 2,
		);
		const camera = this.camera;
		if (camera.projection !== "orthographic") {
			const radius =
				Math.hypot(
					box.maxX - box.minX,
					box.maxY - box.minY,
					box.maxZ - box.minZ,
				) / 2;
			const { near, far } = camera.frustum;
			this.distance = math.clamp(
				(Math.max(radius, near) / Math.sin(camera.fov / 2)) * FRAME_MARGIN,
				near * 2,
				far * 0.9,
			);
		}
		this.apply();
	}

	reset(): void {
		const camera = this.camera;
		const saved = this.saved;
		camera.zoom = saved.zoom;
		camera.yaw = this.yaw = saved.yaw;
		camera.pitch = this.pitch = saved.pitch;
		camera.roll = saved.roll;
		camera.setPosition(saved.x, saved.y, saved.z);
		camera.isDirty = true;
		this.moved = false;
		this.placePivot();
	}

	release(): void {
		this.reset();
		this.camera.target = this.saved.target;
		this.camera.follow_axis = this.saved.axis;
	}

	lend(run: () => void): void {
		const camera = this.camera;
		const moved = this.moved;
		const zoom = camera.zoom;
		const { yaw, pitch, distance } = this;
		const { x, y, z } = this.pivot;
		this.release();
		try {
			run();
		} finally {
			this.gameDistance = this.distanceAhead(this.world);
			this.saved = this.take();
			if (moved) {
				// where it was: the same point, from the same side
				this.yaw = yaw;
				this.pitch = pitch;
				this.distance = distance;
				this.pivot.set(x, y, z);
				camera.zoom = zoom;
				this.apply();
			} else {
				// the game's own view, wherever the game took it
				this.yaw = camera.yaw;
				this.pitch = camera.pitch;
				this.distance = this.gameDistance;
				this.placePivot();
			}
		}
	}

	abandon(next: Camera2d): void {
		// a reset puts the position and the target back, and keeps the rest
		if (next === this.camera) {
			this.camera.zoom = this.saved.zoom;
		}
	}

	// keep the camera as the game has it, and stop it following its target
	private take(): SavedCamera {
		const camera = this.camera;
		const saved: SavedCamera = {
			x: camera.pos.x,
			y: camera.pos.y,
			z: camera.depth,
			yaw: camera.yaw,
			pitch: camera.pitch,
			roll: camera.roll,
			zoom: camera.zoom,
			target: camera.target,
			axis: camera.follow_axis,
		};
		camera.getBasis(this.gameRight, this.gameUp, this.gameForward);
		// a followed target would put the camera back on each update
		camera.unfollow();
		return saved;
	}

	// a point of the world on the screen, or `null` behind the camera
	private project(x: number, y: number, z: number): ScreenPoint | null {
		const at = this.camera.worldToScreen(forward.set(x, y, z), screenPoint);
		return at === null ? null : { x: at.x, y: at.y };
	}

	// the point the camera turns around: straight ahead, at the distance kept
	private placePivot(): void {
		const camera = this.camera;
		camera.getForward(forward);
		this.pivot.set(
			camera.pos.x + forward.x * this.distance,
			camera.pos.y + forward.y * this.distance,
			camera.depth + forward.z * this.distance,
		);
	}

	// How far ahead the camera is looking: to the mesh in the middle of the
	// screen, else to what it follows, else a guess from its clip planes.
	private distanceAhead(world: Container): number {
		const camera = this.camera;
		const { near, far } = camera.frustum;
		const hit = camera.pick(camera.width / 2, camera.height / 2, world);
		let distance = math.clamp(far * 0.1, near * 10, far * 0.9);
		if (hit !== null) {
			distance = Math.hypot(
				hit.point.x - camera.pos.x,
				hit.point.y - camera.pos.y,
				hit.point.z - camera.depth,
			);
		} else if (camera.target !== null) {
			const target = camera.target as { x: number; y: number; z?: number };
			distance = Math.hypot(
				target.x - camera.pos.x,
				target.y - camera.pos.y,
				(target.z ?? 0) - camera.depth,
			);
		}
		return math.clamp(distance, near * 2, far * 0.9);
	}

	// world units covered by one screen pixel, at the point turned around
	private worldPerPixel(): number {
		const camera = this.camera;
		const height = Math.max(camera.height, 1);
		return camera.projection === "orthographic"
			? camera.orthoHeight / camera.zoom / height
			: (2 * this.distance * Math.tan(camera.fov / 2)) / height;
	}

	private apply(): void {
		this.moved = true;
		this.camera.orbit(this.pivot, this.yaw, this.pitch, this.distance);
		this.camera.isDirty = true;
	}
}
