import {
	type Camera2d,
	type Container,
	math,
	type Renderable,
	Vector2d,
	type Vector3d,
} from "melonjs";
import type { ScreenRect } from "../geometry/screenBounds.ts";
import { thousandths } from "../util/format.ts";
import type { ViewControl, ViewPlace } from "./viewControl.ts";

/** the furthest out and the closest in the view goes */
const MIN_ZOOM = 0.05;
const MAX_ZOOM = 32;
/** how much of the view a framed renderable fills */
const FRAME_FILL = 0.6;
/** how much one notch of a button or a key zooms */
const STEP = 1.25;

const before = new Vector2d();
const after = new Vector2d();

/**
 * The view of a 2D game: a drag slides it, the wheel zooms it around the
 * pointer.
 *
 * The position is written directly rather than through `moveTo`, which keeps
 * a camera inside its bounds: the inspector's view goes past the level's
 * edges, and the bounds themselves are left alone, since other things read
 * them (a parallax layer, for one).
 */
export class PanZoomView implements ViewControl {
	private readonly camera: Camera2d;
	private readonly world: Container;
	private savedX = 0;
	private savedY = 0;
	private savedZoom = 1;
	private savedTarget: Vector2d | Vector3d | null = null;
	private savedAxis = 0;

	/**
	 * @param camera - the camera to move: it stops following its target
	 * @param world - the root container, whose own position bounds include
	 */
	constructor(camera: Camera2d, world: Container) {
		this.camera = camera;
		this.world = world;
		this.take();
	}

	get readout(): string {
		return `${String(Math.round(this.camera.zoom * 100))}%`;
	}

	place(): ViewPlace {
		const shown = this.camera.worldView;
		return {
			at: { x: thousandths(shown.centerX), y: thousandths(shown.centerY) },
			looking: null,
		};
	}

	gameCamera(): null {
		return null;
	}

	orientation(): null {
		return null;
	}

	lookAlong(): void {
		// a 2D view looks one way only
	}

	step(closer: boolean): void {
		this.zoomAt(
			closer ? STEP : 1 / STEP,
			this.camera.width / 2,
			this.camera.height / 2,
		);
	}

	gameFrame(): ScreenRect | null {
		const camera = this.camera;
		// the corners of the view the game had, where this view shows them
		const topLeft = camera.worldToLocal(this.savedX, this.savedY, before);
		const x = topLeft.x;
		const y = topLeft.y;
		const bottomRight = camera.worldToLocal(
			this.savedX + camera.width / this.savedZoom,
			this.savedY + camera.height / this.savedZoom,
			after,
		);
		return { x, y, width: bottomRight.x - x, height: bottomRight.y - y };
	}

	drag(dx: number, dy: number): void {
		const camera = this.camera;
		this.moveTo(
			camera.pos.x - dx / camera.zoom,
			camera.pos.y - dy / camera.zoom,
		);
	}

	zoomAt(factor: number, screenX: number, screenY: number): void {
		const camera = this.camera;
		// the world point under the pointer stays under it
		camera.localToWorld(screenX, screenY, before);
		camera.zoom = math.clamp(camera.zoom * factor, MIN_ZOOM, MAX_ZOOM);
		camera.localToWorld(screenX, screenY, after);
		this.moveTo(
			camera.pos.x + before.x - after.x,
			camera.pos.y + before.y - after.y,
		);
	}

	frame(target: Renderable): void {
		const bounds = target.getBounds();
		if (!bounds.isFinite() || target.isFloating) {
			return;
		}
		const camera = this.camera;
		const fit = Math.min(
			(camera.width * FRAME_FILL) / Math.max(bounds.width, 1),
			(camera.height * FRAME_FILL) / Math.max(bounds.height, 1),
		);
		// never closer than the game shows it: a small sprite is not blown up
		camera.zoom = math.clamp(
			Math.min(fit, Math.max(this.savedZoom, 1)),
			MIN_ZOOM,
			MAX_ZOOM,
		);
		this.moveTo(
			bounds.centerX -
				this.world.pos.x -
				camera.width / camera.zoom / 2 -
				camera.offset.x,
			bounds.centerY -
				this.world.pos.y -
				camera.height / camera.zoom / 2 -
				camera.offset.y,
		);
	}

	reset(): void {
		this.camera.zoom = this.savedZoom;
		this.moveTo(this.savedX, this.savedY);
	}

	release(): void {
		this.reset();
		this.camera.target = this.savedTarget;
		this.camera.follow_axis = this.savedAxis;
	}

	lend(run: () => void): void {
		const camera = this.camera;
		const x = camera.pos.x;
		const y = camera.pos.y;
		const zoom = camera.zoom;
		const moved =
			x !== this.savedX || y !== this.savedY || zoom !== this.savedZoom;
		this.release();
		try {
			run();
		} finally {
			this.take();
			if (moved) {
				camera.zoom = zoom;
				this.moveTo(x, y);
			}
		}
	}

	abandon(next: Camera2d): void {
		// a reset puts the position and the target back, and keeps the zoom
		if (next === this.camera) {
			this.camera.zoom = this.savedZoom;
		}
	}

	// keep the camera as the game has it, and stop it following its target
	private take(): void {
		const camera = this.camera;
		this.savedX = camera.pos.x;
		this.savedY = camera.pos.y;
		this.savedZoom = camera.zoom;
		this.savedTarget = camera.target;
		this.savedAxis = camera.follow_axis;
		camera.unfollow();
	}

	private moveTo(x: number, y: number): void {
		this.camera.pos.x = x;
		this.camera.pos.y = y;
		this.camera.isDirty = true;
	}
}
