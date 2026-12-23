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
 * pointer. A camera that is turned, or leans back, stays so: places are read
 * through its own conversions, which count its roll, its pitch and its offset.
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
	/** what the corners of the game's view show of the world */
	private readonly savedCorners = [0, 1, 2, 3].map(() => new Vector2d());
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
		this.middle(before);
		return {
			at: {
				x: thousandths(before.x + this.world.pos.x),
				y: thousandths(before.y + this.world.pos.y),
			},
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
		// the view the game had, turned as this one is, where this one shows
		// it: a rectangle, or the box around it when the camera leans
		const corners = this.savedCorners.map(({ x, y }) => {
			return this.camera.worldToLocal(x, y, new Vector2d());
		});
		const across = corners.map(({ x }) => x);
		const down = corners.map(({ y }) => y);
		const x = Math.min(...across);
		const y = Math.min(...down);
		return {
			x,
			y,
			width: Math.max(...across) - x,
			height: Math.max(...down) - y,
		};
	}

	drag(dx: number, dy: number): void {
		// measured in the middle: a camera that leans shows more at the top
		this.middle(before);
		this.middle(after, dx, dy);
		this.slide(before.x - after.x, before.y - after.y);
	}

	zoomAt(factor: number, screenX: number, screenY: number): void {
		const camera = this.camera;
		// the world point under the pointer stays under it
		camera.localToWorld(screenX, screenY, before);
		camera.zoom = math.clamp(camera.zoom * factor, MIN_ZOOM, MAX_ZOOM);
		camera.localToWorld(screenX, screenY, after);
		this.slide(before.x - after.x, before.y - after.y);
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
		this.middle(before);
		this.slide(
			bounds.centerX - this.world.pos.x - before.x,
			bounds.centerY - this.world.pos.y - before.y,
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
		const { width, height } = camera;
		this.savedCorners.forEach((corner, i) => {
			const right = (i & 1) === 0 ? -width / 2 : width / 2;
			const down = (i & 2) === 0 ? -height / 2 : height / 2;
			this.middle(corner, right, down);
		});
		camera.unfollow();
	}

	// the point of the world in the middle of the view, or so many screen
	// pixels to its right and below
	private middle(out: Vector2d, right = 0, down = 0): void {
		const { screenX, screenY, width, height } = this.camera;
		this.camera.localToWorld(
			screenX + width / 2 + right,
			screenY + height / 2 + down,
			out,
		);
	}

	private slide(x: number, y: number): void {
		this.moveTo(this.camera.pos.x + x, this.camera.pos.y + y);
	}

	private moveTo(x: number, y: number): void {
		this.camera.pos.x = x;
		this.camera.pos.y = y;
		this.camera.isDirty = true;
	}
}
