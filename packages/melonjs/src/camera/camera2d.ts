import { game } from "../application/application.ts";
import { Rect } from "./../geometries/rectangle.ts";
import type { Color } from "../math/color.ts";
import { ColorMatrix } from "../math/color_matrix.ts";
import { clamp, toBeCloseTo } from "./../math/math.ts";
import { Matrix3d } from "../math/matrix3d.ts";
import { Vector2d, vector2dPool } from "../math/vector2d.ts";
import { Vector3d } from "../math/vector3d.ts";
import { Bounds, boundsPool } from "./../physics/bounds.ts";
import type Container from "./../renderable/container.js";
import Renderable from "./../renderable/renderable.js";
import state from "../state/state.ts";
import {
	CANVAS_ONRESIZE,
	emit,
	GAME_RESET,
	off,
	on,
	VIEWPORT_ONCHANGE,
	VIEWPORT_ONRESIZE,
} from "../system/event.ts";
import timer from "../system/timer.ts";
import ColorMatrixEffect from "./../video/effects/colorMatrix.js";
import type Renderer from "./../video/renderer.js";
import type CameraEffect from "./effects/camera_effect.ts";
import FadeEffect from "./effects/fade_effect.ts";
import ShakeEffect from "./effects/shake_effect.ts";
import type { Fog3dState } from "./fog.ts";
import type { Sky3dState } from "./sky.ts";

/**
 * @import Entity from "./../renderable/entity/entity.js";
 * @import Sprite from "./../renderable/sprite.js";
 * @import NineSliceSprite from "./../renderable/nineslicesprite.js";
 */

interface AxisEnum {
	readonly NONE: 0;
	readonly HORIZONTAL: 1;
	readonly VERTICAL: 2;
	readonly BOTH: 3;
}

const targetV = new Vector2d();

/**
 * a 2D orthographic camera
 * @category Camera
 * @example
 * // create a minimap camera in the top-right corner showing the full level
 * const minimap = new Camera2d(0, 0, 180, 100);
 * minimap.name = "minimap";
 * minimap.screenX = app.viewport.width - 190;
 * minimap.screenY = 10;
 * minimap.autoResize = false;
 * minimap.setBounds(0, 0, levelWidth, levelHeight);
 * minimap.zoom = Math.min(180 / levelWidth, 100 / levelHeight);
 *
 * // add the camera to the current stage
 * this.cameras.set("minimap", minimap);
 */
export default class Camera2d extends Renderable {
	/**
	 * Preferred `Container.sortOn` mode for this camera type. Read by
	 * `Application` (and `Stage`) at bootstrap to initialize the world
	 * container's sort. Camera2d uses `"z"` (painter's-algorithm 2D
	 * layering, higher pos.z draws on top); `Camera3d` overrides to
	 * `"depth"` (camera-distance sort required by perspective).
	 * Subclasses can override to declare their own preferred mode.
	 */
	static defaultSortOn: "x" | "y" | "z" | "depth" = "z";

	/**
	 * Axis definition
	 * NONE no axis
	 * HORIZONTAL horizontal axis only
	 * VERTICAL vertical axis only
	 * BOTH both axis
	 */
	AXIS: AxisEnum;

	/**
	 * Camera bounds
	 */
	bounds: Bounds;

	/**
	 * enable or disable damping
	 * @default true
	 */
	smoothFollow: boolean;

	/**
	 * Camera damping for smooth follow `[0 .. 1]`. `1` snaps the camera
	 * to the target every frame (no smoothing); lower values produce a
	 * trailing follow — `0.1` is a soft springy follow, `0.5` is snappy.
	 *
	 * **Frame-rate independent (since 19.7 / #1478).** The value is the
	 * fraction of the gap covered per frame at the engine's target
	 * framerate ({@link timer.maxfps}, default 60). The underlying
	 * implementation switched from `pos.lerp` to `pos.damp` with
	 * `lambda = -ln(1 - damping) * timer.maxfps`, so the legacy
	 * per-frame fraction is recovered exactly at the target rate AND
	 * the wall-clock convergence stays constant when the actual frame
	 * rate drifts (slow machine, throttled tab, high-refresh display).
	 * Existing `damping` tuning carries over with no changes.
	 * @default 1.0
	 */
	damping: number;

	/**
	 * The layers this camera draws, as bits: a renderable is drawn only if
	 * its {@link Renderable#visibilityLayer} shares a bit with this mask. All
	 * bits by default, so a camera draws everything. Leave a layer out to
	 * keep what is on it off this camera only, such as the particles off a
	 * minimap: `~layer` is every layer but that one.
	 * <br><br>
	 * It decides what this camera draws, and nothing else: what it leaves
	 * out still updates, collides and receives pointer events. A
	 * {@link Light2d} it leaves out, itself or a container it is in,
	 * neither glows, nor cuts its hole in the darkness, nor lights
	 * normal-mapped sprites in this camera. A mask of `0` draws nothing.
	 * @default -1 (all bits)
	 * @see Renderable#visibilityLayer
	 * @example
	 * // particles on their own layer, and a minimap that leaves it out
	 * const PARTICLES = 2;
	 * emitter.visibilityLayer = PARTICLES;
	 * minimap.cullMask = ~PARTICLES;
	 */
	cullMask: number;

	/**
	 * the closest point relative to the camera. Widened from `-1000` in
	 * 19.7 to accommodate sprites at large `depth` values now that
	 * `aVertex.z` participates in clip-space (PR A): the default
	 * `Container.autoDepth = true` assigns `pos.z = childCount` so any
	 * container with >1000 children would otherwise clip-cull, and the
	 * common Y-sort pattern `sprite.depth = sprite.pos.y` exceeds 1000
	 * on tall maps. Override per-camera if you need tighter z clipping.
	 * @default -1e6
	 */
	near: number;

	/**
	 * the furthest point relative to the camera. Widened from `1000` in
	 * 19.7 — see {@link Camera2d#near}.
	 * @default 1e6
	 */
	far: number;

	/**
	 * the x position on the screen where this camera viewport is rendered.
	 * @default 0
	 */
	screenX: number;

	/**
	 * the y position on the screen where this camera viewport is rendered.
	 * @default 0
	 */
	screenY: number;

	/**
	 * @ignore
	 * @internal
	 */
	_zoom: number;

	/** backing store for {@link Camera2d#roll} — see the accessor */
	_roll: number;

	/**
	 * the world-space projection matrix for non-default cameras (offset/zoomed).
	 * Maps world coordinates to the camera's screen viewport.
	 */
	worldProjection: Matrix3d;

	/**
	 * the screen-space projection matrix for non-default cameras.
	 * Maps coordinates so that (0,0) aligns with the camera's screenX/screenY position.
	 * Used for rendering floating elements (e.g. background layers) in the correct screen area.
	 */
	screenProjection: Matrix3d;

	/**
	 * Whether this camera should automatically resize when the canvas resizes.
	 * Set to false for non-default cameras with fixed dimensions
	 * (e.g. minimap, split-screen viewports).
	 * @default true
	 */
	autoResize: boolean;

	/**
	 * cached world view bounds
	 * @ignore
	 * @internal
	 */
	_worldView: Bounds;

	/**
	 * the default camera projection matrix
	 * (2d cameras use an orthographic projection by default).
	 */
	projectionMatrix: Matrix3d;

	/**
	 * the invert camera transform used to unproject points
	 * @ignore
	 * @internal
	 */
	invCurrentTransform: Matrix3d;

	/**
	 * Shifts the view without moving the camera, in world units: to look
	 * ahead of what the camera follows, or above it, or for a shake of
	 * your own. It is applied after following and the camera's bounds, so
	 * the view can show past them. Drawing, culling, the lights and the
	 * pointer (`localToWorld`, `worldToLocal`) all count it. The built-in
	 * {@link Camera2d#shake} adds its jitter to it and takes it back off
	 * when it ends, so a value set before or during a shake is kept.
	 * Cleared by {@link Camera2d#reset}.
	 * @default <0,0>
	 * @example
	 * // follow the hero, looking a little above his feet
	 * app.viewport.follow(hero, app.viewport.AXIS.BOTH, 0.1);
	 * app.viewport.offset.set(0, -70);
	 */
	offset: Vector2d;

	/** target to follow */
	target: Vector2d | Vector3d | null;

	/** default value follow */
	follow_axis: number;

	/**
	 * active camera effects (shake, fade, etc.)
	 */
	cameraEffects: CameraEffect[];

	/**
	 * A built-in color transformation matrix applied as the final post-processing pass.
	 * Provides convenient color grading (brightness, contrast, saturation, etc.)
	 * that is always applied after any effects added via {@link addPostEffect}.
	 * When set to identity (default), no effect is applied and there is zero overhead.
	 * @example
	 * // warm HDR-like color grading
	 * camera.colorMatrix.contrast(1.2).saturate(1.1);
	 * // reset to no color grading
	 * camera.colorMatrix.identity();
	 */
	colorMatrix: ColorMatrix;

	/**
	 * @ignore
	 * @internal
	 */
	_colorMatrixEffect: ColorMatrixEffect | null;

	/** the camera deadzone */
	deadzone: Rect;

	/**
	 * @param minX - start x offset
	 * @param minY - start y offset
	 * @param maxX - end x offset
	 * @param maxY - end y offset
	 */
	constructor(minX: number, minY: number, maxX: number, maxY: number) {
		super(minX, minY, maxX - minX, maxY - minY);

		this.AXIS = {
			NONE: 0,
			HORIZONTAL: 1,
			VERTICAL: 2,
			BOTH: 3,
		};

		this.bounds = boundsPool.get();

		this.smoothFollow = true;

		this.damping = 1.0;

		this.cullMask = -1;

		this.near = -1e6;

		this.far = 1e6;

		this.projectionMatrix = new Matrix3d();

		this.invCurrentTransform = new Matrix3d();

		// shifts the view, see the field's doc
		this.offset = new Vector2d();

		// target to follow
		this.target = null;

		// default value follow
		this.follow_axis = this.AXIS.NONE;

		// active camera effects
		this.cameraEffects = [];

		// default screen position (top-left of canvas)
		this.screenX = 0;
		this.screenY = 0;
		this.zoom = 1;
		this._roll = 0;
		this.worldProjection = new Matrix3d();
		this.screenProjection = new Matrix3d();
		this._worldView = new Bounds();
		this.autoResize = true;

		// default camera name
		this.name = "default";

		// set a default deadzone
		this.setDeadzone(this.width / 6, this.height / 6);

		// for backward "compatibility" (in terms of behavior)
		this.anchorPoint.set(0, 0);

		// enable event detection on the camera
		this.isKinematic = false;

		// camera manages its own FBO lifecycle in draw()
		/**
		 * @ignore
		 * @internal
		 */
		this._postEffectManaged = true;

		this.colorMatrix = new ColorMatrix();
		this._colorMatrixEffect = null;

		this.bounds.setMinMax(minX, minY, maxX, maxY);

		// update the projection matrix
		this._updateProjectionMatrix();

		// subscribe to the game reset event
		// eslint-disable-next-line @typescript-eslint/unbound-method
		on(GAME_RESET, this.reset, this);
		// subscribe to the canvas resize event
		// eslint-disable-next-line @typescript-eslint/unbound-method
		on(CANVAS_ONRESIZE, this.resize, this);
	}

	// -- some private function ---

	/**
	 * @ignore
	 * @internal
	 */
	// update the projection matrix based on the projection frame (a rectangle)
	_updateProjectionMatrix(): void {
		this.projectionMatrix.ortho(
			0,
			this.width,
			this.height,
			0,
			this.near,
			this.far,
		);
		// Mirror the screen ortho into `screenProjection` so default-
		// camera floating renderables can swap to it in `Container.draw`
		// without a no-op risk. Non-default cameras overwrite this in
		// `Camera2d.draw` (line ~946) with a screen-relative ortho;
		// Camera3d overrides this method and sets `screenProjection`
		// to a screen-space ortho separate from its perspective
		// `projectionMatrix`.
		this.screenProjection.copy(this.projectionMatrix);
	}

	/**
	 * @ignore
	 * @internal
	 */
	_followH(target: Vector2d | Vector3d): number {
		// the deadzone is in screen pixels, and a zoomed camera sees
		// `width / zoom` of the world: compare and clamp in world units
		const zoom = this.zoom;
		let targetX = this.pos.x;
		if ((target.x - this.pos.x) * zoom > this.deadzone.right) {
			// clamp against the bounds' right EDGE — `bounds.width` is
			// `right - left`, so using it as a max only worked for a
			// zero-origin world and cut `left` px off the far side
			targetX = Math.min(
				target.x - this.deadzone.right / zoom,
				this.bounds.right - this.width / zoom,
			);
		} else if ((target.x - this.pos.x) * zoom < this.deadzone.pos.x) {
			targetX = Math.max(
				target.x - this.deadzone.pos.x / zoom,
				this.bounds.left,
			);
		}
		return targetX;
	}

	/**
	 * @ignore
	 * @internal
	 */
	_followV(target: Vector2d | Vector3d): number {
		// in world units, as `_followH`
		const zoom = this.zoom;
		let targetY = this.pos.y;
		if ((target.y - this.pos.y) * zoom > this.deadzone.bottom) {
			targetY = Math.min(
				target.y - this.deadzone.bottom / zoom,
				this.bounds.bottom - this.height / zoom,
			);
		} else if ((target.y - this.pos.y) * zoom < this.deadzone.pos.y) {
			targetY = Math.max(
				target.y - this.deadzone.pos.y / zoom,
				this.bounds.top,
			);
		}
		return targetY;
	}

	// -- public function ---

	/**
	 * Roll this camera in the screen plane, in radians — the 2D spelling of
	 * {@link Camera3d#roll}, so a helper that banks "a camera" works on either.
	 *
	 * Absolute and idempotent: assigning the same angle twice leaves the view
	 * where it was. It is a thin accessor over the camera's own
	 * `currentTransform`, which is what {@link Renderable#rotate} writes and
	 * what `worldToLocal` / `localToWorld` already undo — so picking under a
	 * rolled 2D camera stays correct for free.
	 *
	 * A 2D camera has no pitch or yaw, so a screen-plane rotation is its only
	 * rotation; on a `Camera3d` the roll is a real view angle instead, because
	 * a 3D view is built from its three angles and never reads
	 * `currentTransform`.
	 *
	 * This OWNS the camera's `currentTransform`: the setter rebuilds it rather
	 * than composing onto it, so assigning every frame cannot drift and
	 * `roll = 0` lands back on an exact identity. (A delta-based version does
	 * neither — a banking camera would accumulate float error across thousands
	 * of frames.) The cost is that a manual `rotate()` / `scale()` on the
	 * camera itself is discarded by the next assignment; a camera has `zoom`
	 * and `shake` for those jobs, and neither touches this matrix.
	 * @default 0
	 * @example
	 * camera.roll = Math.PI / 32; // a slight dutch angle
	 */
	get roll(): number {
		return this._roll;
	}

	/**
	 * The translation columns {@link Camera2d#_saveContainerTransform} kept,
	 * four numbers a container, innermost last.
	 * @ignore
	 */
	private readonly _savedColumns: number[] = [];
	/**
	 * How many containers have the view on them, one inside the other.
	 * @ignore
	 */
	protected _savedDepth = 0;

	set roll(value: number) {
		if (value === this._roll) {
			return;
		}
		this._roll = value;
		// Rebuilt, not composed — see the note above on drift.
		this.currentTransform.identity();
		if (value !== 0) {
			this.currentTransform.rotate(value);
		}
		// `worldToLocal` reads this cached inverse, and `update()` only
		// refreshes it once a frame — refresh it here so a pick taken straight
		// after assigning the roll is already correct.
		this.invCurrentTransform.copy(this.currentTransform).invert();
		this.updateBounds();
		this.isDirty = true;
	}

	/**
	 * the zoom level of this camera.
	 * Values less than 1 zoom out (show more of the world),
	 * values greater than 1 zoom in (show less of the world).
	 * A value of 0 or less is taken as 1.
	 * @default 1
	 * @example
	 * // zoom out to show the full level in a 180x100 minimap
	 * camera.zoom = Math.min(180 / levelWidth, 100 / levelHeight);
	 */
	get zoom(): number {
		return this._zoom;
	}

	set zoom(value: number) {
		this._zoom = value > 0 ? value : 1;
	}

	/**
	 * Whether this camera is using default settings (no screen offset, no zoom).
	 * Non-default cameras use custom projections for viewport positioning and scaling.
	 * @returns true if this camera has no screen offset and zoom is 1
	 */
	get isDefault(): boolean {
		return this.screenX === 0 && this.screenY === 0 && this.zoom === 1;
	}

	/**
	 * Whether this camera draws the floating renderables that are not
	 * `visibleInAllCameras` (a HUD, a `ColorLayer`). A camera with default
	 * settings does, and so does the stage's main camera when it is zoomed:
	 * zoom does not make it a minimap. Any other camera (a minimap, a
	 * split-screen view) leaves them to the main camera.
	 * @ignore
	 * @internal
	 */
	get drawsFloating(): boolean {
		if (this.isDefault) {
			return true;
		}
		return (
			this.screenX === 0 &&
			this.screenY === 0 &&
			state.current()?.cameras.get("default") === this
		);
	}

	/**
	 * Where the view starts on one axis, given the camera's position shifted
	 * by its offset: on a whole pixel (in world units) unless `subPixel` is
	 * set. The world is drawn from it, culled against it ({@link worldView})
	 * and the pointer is read from it ({@link localToWorld}), so a click lands
	 * on what is drawn under it. The position itself keeps its fraction, so a
	 * damped follow still converges.
	 *
	 * Rounding the view once, rather than leaving its fraction to every draw,
	 * is what keeps things still against each other while the view scrolls: a
	 * hero at x = 100.5 next to a tile at 96 stays 5 pixels from it, where a
	 * view at x = 0.2 then 0.6 would draw them 4 then 5 pixels apart.
	 * @param value - the position plus the offset, on one axis
	 * @returns where the view starts on that axis
	 * @ignore
	 */
	_viewOrigin(value: number): number {
		return this._snapView ? Math.round(value) : value;
	}

	/**
	 * Whether the view starts on a whole pixel ({@link _viewOrigin}): taken
	 * from the `subPixel` setting of the renderer that draws this camera, at
	 * the start of each {@link draw}, so a camera follows its own application
	 * rather than whichever one was created last. `true` until the first
	 * draw, which is `subPixel`'s default.
	 * @ignore
	 */
	_snapView = true;

	/**
	 * The world-space bounds currently visible through this camera,
	 * taking into account position, {@link Camera2d#offset} and zoom level.
	 * @returns the visible world area
	 */
	get worldView(): Bounds {
		const x = this._viewOrigin(this.pos.x + this.offset.x);
		const y = this._viewOrigin(this.pos.y + this.offset.y);
		this._worldView.setMinMax(
			x,
			y,
			x + this.width / this.zoom,
			y + this.height / this.zoom,
		);
		return this._worldView;
	}

	/**
	 * Set the camera screen position and size in a single call.
	 * @param x - x position on screen
	 * @param y - y position on screen
	 * @param [w] - width (defaults to current width)
	 * @param [h] - height (defaults to current height)
	 * @returns this camera for chaining
	 */
	setViewport(x: number, y: number, w?: number, h?: number): this {
		this.screenX = x;
		this.screenY = y;
		if (typeof w !== "undefined" && typeof h !== "undefined") {
			super.resize(w, h);
			this._updateProjectionMatrix();
		}
		return this;
	}

	/**
	 * reset the camera position to specified coordinates
	 * @param [x=0] - initial position of the camera on the x axis
	 * @param [y=0] - initial position of the camera on the y axis
	 */
	reset(x: number = 0, y: number = 0): void {
		// reset the initial camera position to 0,0. No z: a `Camera3d`
		// override sets its own depth after this has run.
		this.setPosition(x, y);

		// reset the target, and the view's offset from it
		this.unfollow();
		this.offset.setZero();

		// damping default value
		this.smoothFollow = true;
		this.damping = 1.0;

		// reset the transformation matrix
		this.currentTransform.identity();
		// the roll lives IN that matrix, so clearing one clears the other
		this._roll = 0;
		this.invCurrentTransform.identity().invert();

		// reset the projection matrices
		this.worldProjection.identity();
		this.screenProjection.identity();

		// update the projection matrix
		this._updateProjectionMatrix();

		// remove non-persistent camera effects (persistent ones survive state changes)
		for (let i = this.cameraEffects.length - 1; i >= 0; i--) {
			if (!this.cameraEffects[i].isPersistent) {
				this.cameraEffects[i].destroy();
				this.cameraEffects.splice(i, 1);
			}
		}
	}

	/**
	 * change the deadzone settings.
	 * the "deadzone" defines an area within the current camera in which
	 * the followed renderable can move without scrolling the camera.
	 * Its edges are on whole pixels: the size is rounded to the nearest one.
	 * @see {@link follow}
	 * @param w - deadzone width
	 * @param h - deadzone height
	 * @example
	 * // the hero moves 200 x 120 pixels around the middle before the camera follows
	 * app.viewport.follow(hero, app.viewport.AXIS.BOTH);
	 * app.viewport.setDeadzone(200, 120);
	 */
	setDeadzone(w: number, h: number): void {
		if (typeof this.deadzone === "undefined") {
			this.deadzone = new Rect(0, 0, 0, 0);
		}

		// whole pixels on every side, so a camera following a target that is
		// on a whole pixel comes to rest on one (the default, a sixth of the
		// view, is a fraction for most sizes)
		const width = Math.round(w);
		const height = Math.round(h);
		this.deadzone.pos.set(
			~~((this.width - width) / 2),
			~~((this.height - height) / 2 - height * 0.25),
		);
		this.deadzone.resize(width, height);

		this.smoothFollow = false;

		// force a camera update
		this.updateTarget();

		this.smoothFollow = true;
	}

	/**
	 * resize the camera
	 * @param w - new width of the camera
	 * @param h - new height of the camera
	 * @returns this camera
	 */
	override resize(w: number, h: number): this {
		// skip resize for non-auto-resize cameras (e.g. minimap, split-screen)
		if (!this.autoResize) {
			return this;
		}

		// where it looks now: the bounds are reset to the new size below,
		// which pulls the camera to the top left corner, before a level sets
		// its own bounds back (on VIEWPORT_ONRESIZE)
		const x = this.pos.x;
		const y = this.pos.y;

		// parent constructor, resize camera rect
		super.resize(w, h);

		// disable damping while resizing
		this.smoothFollow = false;

		// reset everything
		this.setBounds(0, 0, w, h);
		this.setDeadzone(w / 6, h / 6);
		this.update();
		this.smoothFollow = true;

		// update the projection matrix
		this._updateProjectionMatrix();

		// publish the viewport resize event
		emit(VIEWPORT_ONRESIZE, this.width, this.height);

		// back where it looked, within the bounds as they are now: a camera
		// that follows nothing (a paused game, one placed by code) would
		// otherwise be left in the corner; one that follows is moved on to
		// its target by its next update, as before
		this.moveTo(x, y);

		return this;
	}

	/**
	 * set the camera boundaries (set to the world limit by default).
	 * the camera is bound to the given coordinates and cannot move/be scrolled outside of it.
	 * @param x - world left limit
	 * @param y - world top limit
	 * @param w - world width limit
	 * @param h - world height limit
	 */
	setBounds(x: number, y: number, w: number, h: number): void {
		this.smoothFollow = false;
		this.bounds.setMinMax(x, y, w + x, h + y);
		this.moveTo(this.pos.x, this.pos.y);
		this.update();
		this.smoothFollow = true;
	}

	/**
	 * set the camera to follow the specified renderable. <br>
	 * (this will put the camera center around the given target)
	 * @param target - renderable or position vector to follow
	 * @param [axis=app.viewport.AXIS.BOTH] - Which axis to follow (see {@link Camera2d.AXIS})
	 * @param [damping=1] - default damping value
	 * @example
	 * // set the camera to follow this renderable on both axis, and enable damping
	 * app.viewport.follow(this, app.viewport.AXIS.BOTH, 0.1);
	 */
	follow(
		target: Renderable | Vector2d | Vector3d,
		axis?: number,
		damping?: number,
	): void {
		if (target instanceof Renderable) {
			this.target = target.pos;
		} else if (target instanceof Vector2d || target instanceof Vector3d) {
			this.target = target;
		} else {
			throw new Error("invalid target for me.Camera2d.follow");
		}
		// if axis is null, camera is moved on target center
		this.follow_axis = typeof axis === "undefined" ? this.AXIS.BOTH : axis;

		this.smoothFollow = false;

		if (typeof damping !== "number") {
			this.damping = 1;
		} else {
			this.damping = clamp(damping, 0.0, 1.0);
		}

		// force a camera update
		this.updateTarget();

		this.smoothFollow = true;
	}

	/**
	 * unfollow the current target
	 */
	unfollow(): void {
		this.target = null;
		this.follow_axis = this.AXIS.NONE;
	}

	/**
	 * move the camera upper-left position by the specified offset.
	 * @see {@link focusOn}
	 * @param x - horizontal offset
	 * @param y - vertical offset
	 * @example
	 * // Move the camera up by four pixels
	 * app.viewport.move(0, -4);
	 */
	move(x: number, y: number): void {
		this.moveTo(this.pos.x + x, this.pos.y + y);
	}

	/**
	 * move the camera upper-left position to the specified coordinates
	 * @see {@link focusOn}
	 * @param x - horizontal position
	 * @param y - vertical position
	 */
	moveTo(x: number, y: number): void {
		const _x = this.pos.x;
		const _y = this.pos.y;

		// clamp against the bounds' far edges — `bounds.width/height` are
		// extents (`right - left`), correct as a max only for a zero origin.
		// A zoomed camera sees `width / zoom` of the world
		this.pos.x = clamp(
			x,
			this.bounds.left,
			this.bounds.right - this.width / this.zoom,
		);
		this.pos.y = clamp(
			y,
			this.bounds.top,
			this.bounds.bottom - this.height / this.zoom,
		);

		//publish the VIEWPORT_ONCHANGE event if necessary
		if (_x !== this.pos.x || _y !== this.pos.y) {
			this.isDirty = true;
		}
	}

	/**
	 * @ignore
	 * @internal
	 */

	updateTarget(dt?: number): void {
		if (this.target) {
			targetV.setV(this.pos);

			switch (this.follow_axis) {
				case this.AXIS.NONE:
					//this.focusOn(this.target);
					break;

				case this.AXIS.HORIZONTAL:
					targetV.x = this._followH(this.target);
					break;

				case this.AXIS.VERTICAL:
					targetV.y = this._followV(this.target);
					break;

				case this.AXIS.BOTH:
					targetV.x = this._followH(this.target);
					targetV.y = this._followV(this.target);
					break;

				default:
					break;
			}

			if (!this.pos.equals(targetV)) {
				// update the camera position
				if (this.smoothFollow && this.damping < 1.0) {
					// account for floating precision and check if we are close "enough"
					if (
						toBeCloseTo(targetV.x, this.pos.x, 2) &&
						toBeCloseTo(targetV.y, this.pos.y, 2)
					) {
						this.pos.setV(targetV);
						return;
					} else {
						// Frame-rate independent follow: re-anchor the parametric
						// `damping` to a damp lambda at the engine's target rate.
						const lambda = -Math.log(1 - this.damping) * timer.maxfps;
						const dts = (dt ?? timer.step) / 1000;
						this.pos.damp(targetV, lambda, dts);
					}
				} else {
					this.pos.setV(targetV);
				}
				this.isDirty = true;
			}
		}
	}

	/**
	 * @ignore
	 * @internal
	 */
	override update(dt?: number): boolean {
		// update the camera position
		this.updateTarget(dt);

		// update all active camera effects
		if (this.cameraEffects.length > 0) {
			for (const fx of this.cameraEffects) {
				fx.update(dt ?? 0);
			}
			// Remove completed effects, EXCEPT the persistent ones, which
			// `reset()` already spares for the same reason: a persistent
			// effect is one whose owner means to keep it across a state
			// change and will take it away itself.
			//
			// A state transition is exactly that. Its "hide" half completes
			// one frame and only DEFERS the switch, so dropping it here left
			// the outgoing scene drawing with nothing over it until the
			// switch landed: the closed iris flashed the screen it had just
			// covered. A completed hide still fills, which is what holds the
			// screen through the gap.
			for (let i = this.cameraEffects.length - 1; i >= 0; i--) {
				const fx = this.cameraEffects[i];
				if (fx.isComplete && !fx.isPersistent) {
					fx.destroy();
					this.cameraEffects.splice(i, 1);
				}
			}
			this.isDirty = true;
		}

		if (this.isDirty) {
			//publish the corresponding message
			emit(VIEWPORT_ONCHANGE, this.pos);
		}

		if (!this.currentTransform.isIdentity()) {
			this.invCurrentTransform.copy(this.currentTransform).invert();
		} else {
			// reset to default
			this.invCurrentTransform.identity();
		}

		return super.update(dt ?? 0);
	}

	/**
	 * shake the camera
	 * @param intensity - maximum offset that the screen can be moved
	 * while shaking
	 * @param duration - expressed in milliseconds
	 * @param [axis=app.viewport.AXIS.BOTH] - specify on which axis to apply the shake effect (see {@link Camera2d.AXIS})
	 * @param [onComplete] - callback once shaking effect is over
	 * @param [force] - if true this will override the current effect
	 * @example
	 * // shake it baby !
	 * app.viewport.shake(10, 500, app.viewport.AXIS.BOTH);
	 */
	shake(
		intensity: number,
		duration: number,
		axis?: number,
		onComplete?: () => void,
		force?: boolean,
	): void {
		// check if a shake is already running
		const existing = this.getCameraEffect(ShakeEffect);
		if (existing && force !== true) {
			return;
		}
		if (existing) {
			this.removeCameraEffect(existing);
		}
		this.addCameraEffect(
			new ShakeEffect(this, {
				intensity,
				duration,
				axis: axis || this.AXIS.BOTH,
				onComplete,
			}),
		);
	}

	/**
	 * fadeOut(flash) effect<p>
	 * screen is filled with the specified color and slowly goes back to normal
	 * @param color - a CSS color value
	 * @param [duration=1000] - expressed in milliseconds
	 * @param [onComplete] - callback once effect is over
	 * @example
	 * // fade the camera to white upon dying, reload the level, and then fade out back
	 * app.viewport.fadeIn("#fff", 150, function() {
	 *     me.audio.play("die", false);
	 *     me.level.reload();
	 *     app.viewport.fadeOut("#fff", 150);
	 * });
	 */
	fadeOut(
		color: Color | string,
		duration: number = 1000,
		onComplete?: () => void,
	): void {
		this.addCameraEffect(
			new FadeEffect(this, {
				color,
				duration,
				direction: "out",
				onComplete,
			}),
		);
	}

	/**
	 * fadeIn effect <p>
	 * fade to the specified color
	 * @param color - a CSS color value
	 * @param [duration=1000] - expressed in milliseconds
	 * @param [onComplete] - callback once effect is over
	 * @example
	 * // flash the camera to white for 75ms
	 * app.viewport.fadeIn("#FFFFFF", 75);
	 */
	fadeIn(
		color: Color | string,
		duration: number = 1000,
		onComplete?: () => void,
	): void {
		this.addCameraEffect(
			new FadeEffect(this, {
				color,
				duration,
				direction: "in",
				onComplete,
			}),
		);
	}

	/**
	 * Add a camera effect to this camera.
	 * @param effect - the camera effect to add
	 * @returns the added effect
	 * @example
	 * camera.addCameraEffect(new ShakeEffect(camera, { intensity: 10, duration: 500 }));
	 */
	addCameraEffect<T extends CameraEffect>(effect: T): T {
		this.cameraEffects.push(effect);
		return effect;
	}

	/**
	 * Get the first camera effect matching the given class.
	 * @param effectClass - the effect class to search for
	 * @returns the first matching effect, or undefined
	 * @example
	 * const shake = camera.getCameraEffect(ShakeEffect);
	 */
	getCameraEffect<T extends CameraEffect>(
		effectClass: new (...args: any[]) => T,
	): T | undefined {
		return this.cameraEffects.find((fx) => fx instanceof effectClass) as
			| T
			| undefined;
	}

	/**
	 * Remove a specific camera effect instance.
	 * @param effect - the effect to remove
	 * @example
	 * const fade = camera.getCameraEffect(FadeEffect);
	 * if (fade) camera.removeCameraEffect(fade);
	 */
	removeCameraEffect(effect: CameraEffect): void {
		const idx = this.cameraEffects.indexOf(effect);
		if (idx !== -1) {
			effect.destroy();
			this.cameraEffects.splice(idx, 1);
		}
	}

	/**
	 * set the camera position around the specified object
	 * @param target - the renderable to focus the camera on
	 */
	focusOn(target: Renderable): void {
		const bounds = target.getBounds();
		this.moveTo(
			bounds.left + bounds.width / 2 - this.width / this.zoom / 2,
			bounds.top + bounds.height / 2 - this.height / this.zoom / 2,
		);
	}

	/**
	 * check if the specified renderable is in the camera
	 * @param obj - to be checked against
	 * @param [floating = obj.floating] - if visibility check should be done against screen coordinates
	 * @returns true if within the viewport
	 */
	isVisible(obj: Renderable, floating: boolean = obj.floating): boolean {
		if (floating || obj.floating) {
			// floating objects use screen coordinates, check against the
			// camera viewport area (0, 0, camera.width, camera.height)
			const objBounds = obj.getBounds();
			if (
				objBounds.left === Infinity &&
				objBounds.top === Infinity &&
				objBounds.right === -Infinity &&
				objBounds.bottom === -Infinity
			) {
				// containers with no explicit size (cleared Infinity bounds) are always visible
				return true;
			}
			return (
				objBounds.left <= this.width &&
				objBounds.right >= 0 &&
				objBounds.top <= this.height &&
				objBounds.bottom >= 0
			);
		}
		// non-floating objects use world coordinates, check against
		// the camera's visible world area (accounts for position and zoom).
		// What a renderable draws can reach past its bounds (a tile layer's
		// tiles, taller than their cell, stand above its grid): it says so
		// with `getDrawBounds`
		// (and a layer with a parallax, in another place for each camera)
		const drawn = (
			obj as Renderable & {
				getDrawBounds?: (camera: Camera2d) => Bounds | undefined;
			}
		).getDrawBounds?.(this);
		return (drawn ?? obj.getBounds()).overlaps(this.worldView);
	}

	/**
	 * The offset of the world container (`world.pos`, set when a level smaller
	 * than the view is centred) as this camera draws it: a camera with default
	 * settings draws the world shifted by it, and any other one (a minimap, a
	 * zoomed view) cancels it in {@link Camera2d#draw}. The coordinate
	 * conversions follow the same rule, so they agree with what is drawn.
	 * @param axis - "x" or "y"
	 * @returns the offset this camera draws the world container at
	 * @ignore
	 */
	_worldOffset(axis: "x" | "y"): number {
		return this.isDefault ? game.world.pos[axis] : 0;
	}

	/**
	 * convert the given "local" (screen) coordinates into world coordinates.
	 * Screen coordinates are in canvas pixels: on a zoomed camera, or one
	 * drawn in a corner of the screen (see {@link screenX}), they are
	 * measured from where the camera is drawn, and scaled by its zoom.
	 * The world coordinates are those of the world's children, where this
	 * camera draws them: the inverse of {@link Camera2d#worldToLocal}.
	 * @param x - the x coordinate of the local point to be converted
	 * @param y - the y coordinate of the local point to be converted
	 * @param [v] - an optional vector object where to set the converted value
	 * @returns the converted world coordinates as a Vector2d
	 */
	localToWorld(x: number, y: number, v?: Vector2d): Vector2d {
		v = v || vector2dPool.get();
		v.set(
			(x - this.screenX) / this.zoom +
				this._viewOrigin(this.pos.x + this.offset.x) -
				this._worldOffset("x"),
			(y - this.screenY) / this.zoom +
				this._viewOrigin(this.pos.y + this.offset.y) -
				this._worldOffset("y"),
		);
		if (!this.currentTransform.isIdentity()) {
			this.invCurrentTransform.apply(v);
		}
		return v;
	}

	/**
	 * convert the given world coordinates into "local" (screen) coordinates,
	 * in canvas pixels: where this camera draws the given point
	 * @param x - the x world coordinate to be converted
	 * @param y - the y world coordinate to be converted
	 * @param [v] - an optional vector object where to set the converted value
	 * @returns a vector with the converted local coordinates
	 */
	worldToLocal(x: number, y: number, v?: Vector2d): Vector2d {
		v = v || vector2dPool.get();
		v.set(x, y);
		if (!this.currentTransform.isIdentity()) {
			this.currentTransform.apply(v);
		}
		v.x += this._worldOffset("x");
		v.y += this._worldOffset("y");
		return v.set(
			(v.x - this._viewOrigin(this.pos.x + this.offset.x)) * this.zoom +
				this.screenX,
			(v.y - this._viewOrigin(this.pos.y + this.offset.y)) * this.zoom +
				this.screenY,
		);
	}

	/**
	 * Resolve this camera's distance fog for one frame.
	 *
	 * A 2D camera has none, so this returns `null` and `draw` uses that to
	 * CLEAR any fog a previously drawn camera installed. {@link Camera3d}
	 * overrides it.
	 * @param _renderer - the renderer about to draw with this camera
	 * @param _translateY - the world Y the view maps to its origin
	 * @returns fog state, or null for no fog
	 * @ignore
	 * @internal
	 */
	_fog3dState(_renderer: Renderer, _translateY?: number): Fog3dState | null {
		return null;
	}

	/**
	 * The sky this camera draws and its surfaces reflect, for one frame, or
	 * `null` for none. A 2D camera has none; a `Camera3d` overrides this.
	 * Returning `null` here is what makes a 2D camera (a minimap) clear the
	 * sky rather than inherit whatever the previous camera left installed.
	 * @param _renderer - the renderer about to draw with this camera
	 * @returns the sky, or null for none
	 * @ignore
	 * @internal
	 */
	_sky3dState(_renderer: Renderer): Sky3dState | null {
		return null;
	}

	/**
	 * Draw this camera's sky behind the world, under the world's view. A 2D
	 * camera has none; a `Camera3d` overrides this.
	 * @param _renderer - the renderer drawing this camera
	 * @ignore
	 * @internal
	 */
	_drawSky(_renderer: Renderer): void {}

	/**
	 * Build and install the world + screen projections used when this
	 * camera is non-default (split-screen, picture-in-picture, etc.).
	 * Default behavior is a shifted ortho that places the camera's
	 * world view at the camera's screen-rect within the full renderer
	 * viewport. Subclasses (e.g. Camera3d) override this to install a
	 * perspective `worldProjection` instead.
	 * @ignore
	 * @internal
	 */
	_setupNonDefaultProjection(renderer: Renderer): void {
		const left = -this.screenX / this.zoom;
		const top = -this.screenY / this.zoom;
		const rw = renderer.width / this.zoom;
		const rh = renderer.height / this.zoom;

		this.worldProjection.ortho(
			left,
			left + rw,
			top + rh,
			top,
			this.near,
			this.far,
		);
		renderer.setProjection(this.worldProjection);

		this.screenProjection.ortho(
			-this.screenX,
			-this.screenX + renderer.width,
			-this.screenY + renderer.height,
			-this.screenY,
			this.near,
			this.far,
		);
	}

	/**
	 * render the camera effects
	 * @ignore
	 * @internal
	 */
	drawFX(renderer: Renderer): void {
		for (const fx of this.cameraEffects) {
			fx.draw(renderer, this.width, this.height);
		}
	}

	/**
	 * The built-in {@link Camera2d#colorMatrix} as the effect that applies it,
	 * made on first need and kept, and set to the current matrix.
	 *
	 * `draw` appends it last in the camera's chain for the frame. The
	 * renderer's warm-up calls this too, once a stage has been built, so the
	 * effect exists, and is warmed where `draw` will run it, before the frame
	 * that first needs it rather than inside that frame.
	 * @param renderer - the renderer the camera draws with
	 * @returns the effect, or null while the matrix is identity
	 * @ignore
	 * @internal
	 */
	_syncColorMatrixEffect(renderer: Renderer): ColorMatrixEffect | null {
		if (this.colorMatrix.isIdentity()) {
			return null;
		}
		if (!this._colorMatrixEffect) {
			this._colorMatrixEffect = new ColorMatrixEffect(renderer);
		}
		this._colorMatrixEffect.reset().multiply(this.colorMatrix);
		return this._colorMatrixEffect;
	}

	/**
	 * draw all objects visible in this viewport
	 * @ignore
	 * @internal
	 */
	override draw(renderer: Renderer, container?: Container): void {
		// Optional because the `draw` this overrides declares its second
		// argument optional, and an override that demands one is not
		// substitutable for it -- which is what stopped `Camera2d` being
		// assignable to `Renderable` at all, and cascaded into every
		// signature that mentions either. Every real caller passes the world
		// container; there is nothing to draw without one.
		if (container === undefined) {
			return;
		}
		// cast to any to access canvas/webgl renderer-specific methods not on base Renderer
		const r = renderer as any;
		// before anything below culls or translates by the view's origin
		// (`settings` is typed as a bare object on the base Renderer)
		this._snapView = r.settings.subPixel === false;
		const isNonDefault = !this.isDefault;
		// for non-default cameras, compensate for the world container's
		// centering offset (applied inside container.draw via renderer.translate)
		const containerOffsetX = isNonDefault ? container.pos.x : 0;
		const containerOffsetY = isNonDefault ? container.pos.y : 0;
		const translateX =
			this._viewOrigin(this.pos.x + this.offset.x) + containerOffsetX;
		const translateY =
			this._viewOrigin(this.pos.y + this.offset.y) + containerOffsetY;

		// sync the built-in colorMatrix: append as final pass if non-identity
		const colorMatrixEffect = this._syncColorMatrixEffect(renderer);
		if (colorMatrixEffect !== null) {
			this.postEffects.push(colorMatrixEffect);
		}

		// post-effect: bind FBO if shader effects are set (WebGL only). On a
		// camera drawn after another one (`_postEffectOver`, set by
		// `Stage#draw`) the pass goes OVER what that one drew, see there
		const usePostEffect = r.beginPostEffect(this);

		// tell the tree whether this view is a 3D world drawn without a
		// perspective term (an orthographic Camera3d): containers still give
		// it depth, which they read off the projection otherwise
		r._orthographic3d = this._isOrthographic3d();

		// apply the world-to-camera-view transform on the container.
		// Camera2d translates by -camera.pos; Camera3d overrides this
		// hook to additionally apply the camera's rotation (pitch / yaw)
		// in the correct order (R⁻¹ ∘ T(-pos), via post-multiplication).
		this._applyContainerViewTransform(container, translateX, translateY);

		this.preDraw(r);

		// clip to camera viewport on screen (skip when rendering to FBO —
		// the FBO itself defines the render area)
		if (!usePostEffect) {
			r.clipRect(this.screenX, this.screenY, this.width, this.height);
		}

		// set camera projection for non-default cameras
		if (isNonDefault) {
			this._setupNonDefaultProjection(renderer);
		} else {
			renderer.setProjection(this.projectionMatrix);
		}

		// Distance fog, per camera. Pushed alongside the projection because it
		// is a property of THIS view: a `Camera3d` resolves its own settings
		// here, and every other camera resolves `null` — so a 2D minimap
		// sharing a stage with a fogged 3D camera renders clean instead of
		// inheriting whatever the previous camera left installed.
		// `translateY` and not `pos.y`: the height integral is measured from
		// wherever the view puts its origin, and that includes `offset` (a
		// camera shake) and a non-default camera's container offset. Anchoring
		// the two ends of the integral differently makes a shake modulate the
		// whole scene's fog thickness.
		renderer.setFog(this._fog3dState(renderer, translateY));
		// and the sky (Camera3d#setSky), per camera for the same reason
		renderer.setSky(this._sky3dState(renderer));

		// Upload active Light2d instances for the lit sprite pipeline.
		// Done here — after `setProjection()` (which can flush the
		// current batch) and before `container.draw()` walks the world
		// tree — so the lights are guaranteed to apply to every lit quad
		// pushed by the upcoming draw walk. Stage stays renderer-agnostic
		// (just exposes the raw lights set + ambient color); the renderer
		// decides how to encode them. Canvas's `setLightUniforms` is a
		// no-op.
		const stage = state.current();
		renderer.setLightUniforms(
			stage?._lightsFor(this),
			stage?.ambientLightingColor,
			translateX,
			translateY,
		);

		container.preDraw(r);

		// the sky first, under the world's view: everything else is in front
		this._drawSky(r);

		// for non-default cameras, temporarily expand the camera rect to the
		// visible world area so TMXLayer draws all tiles within the zoomed view.
		// When zoom is 1, worldView matches camera size — no visible effect.
		// the world itself obeys the mask, as every container in it does: on
		// no layer this camera draws, nothing of it is drawn
		if ((container.visibilityLayer & this.cullMask) !== 0) {
			if (isNonDefault) {
				const view = this.worldView;
				const savedWidth = this.width;
				const savedHeight = this.height;
				this.width = view.width;
				this.height = view.height;
				container.draw(r, this);
				this.width = savedWidth;
				this.height = savedHeight;
			} else {
				container.draw(r, this);
			}
		}

		// Ground shadows (#1515) are held back until every opaque mesh in the
		// world is down, and this is where that is true — still inside the
		// camera's FBO/post-effect bracket, so they land in the frame the
		// camera is about to resolve rather than after it has been composited.
		renderer.flushTransparent();

		// Draw the viewport/camera effects in SCREEN space.
		//
		// A camera effect is a full-viewport overlay — `FadeEffect` fills the
		// rect, `MaskEffect` cuts a hole in one — so it has to be rasterized
		// against the screen, not against whatever the camera is looking
		// through. On a `Camera2d` that distinction is invisible, because
		// `screenProjection` is a copy of `projectionMatrix` (see
		// `_updateProjectionMatrix`), and the overlay happened to land right.
		// A `Camera3d` binds a PERSPECTIVE `projectionMatrix` before walking
		// the world, so the same quad went through the frustum as geometry at
		// z = 0 and was clipped away entirely: every camera effect silently
		// did nothing, which took `state.transition()` — a fade is a camera
		// effect — with it for the whole 3D tier.
		const hasCameraEffects = this.cameraEffects.length > 0;
		if (hasCameraEffects) {
			renderer.setProjection(this.screenProjection);
		}
		this.drawFX(renderer);
		if (hasCameraEffects) {
			// put back whatever this camera bound for the world walk, so the
			// passes that follow (postDraw, the lighting overlay) are
			// unaffected by the detour
			renderer.setProjection(
				isNonDefault ? this.worldProjection : this.projectionMatrix,
			);
		}

		container.postDraw(r);

		this.postDraw(r);

		// stage-level lighting overlay — lights themselves render through the
		// world tree as Renderables; the Stage paints the ambient fill with
		// per-light cutouts here. Done inside the FBO bracket so any post-
		// effect on this camera (vignette, ColorMatrix, …) wraps the lighting.
		// duck-type rather than `instanceof Stage` to avoid a circular runtime
		// import between camera2d.ts and stage.ts. Pass the same
		// translateX/translateY the world container was rendered with so
		// non-default cameras (minimap/splitscreen) line up correctly —
		// `camera.pos + camera.offset` alone misses `containerOffsetX/Y`.
		if (stage) {
			// the projection the world was drawn through, bound again: the
			// Canvas renderer keeps it in the context transform, which the
			// world's restore has undone by now, so the darkness of a zoomed
			// or offset camera was cut where the lights would be unzoomed.
			// Within its own save, so nothing drawn after inherits it
			renderer.save();
			renderer.setProjection(
				isNonDefault ? this.worldProjection : this.projectionMatrix,
			);
			stage.drawLighting(renderer, this, translateX, translateY);
			renderer.restore();
		}

		// post-effect: unbind FBO and blit to screen through shader effect
		r.endPostEffect(this);

		// Restore the full-canvas viewport for any non-default camera.
		// Camera2d's non-default path never changes it (the sub-rect
		// is handled via the ortho left/right/top/bottom shift +
		// `clipRect`), so this is a no-op. Camera3d's non-default
		// path DOES change it inside `_setupNonDefaultProjection` to
		// remap NDC into the sub-rect — without this restore, the
		// next camera in the stage's render order would inherit the
		// shrunken WebGL viewport. `endPostEffect` already does this
		// for cameras with post-effects (FBO bracket), but non-FBO
		// non-default Camera3d cameras would otherwise leak.
		if (isNonDefault) {
			renderer.setViewport(0, 0, renderer.width, renderer.height);
		}

		// remove the transient colorMatrix effect so it doesn't persist between frames
		if (this._colorMatrixEffect) {
			const idx = this.postEffects.indexOf(this._colorMatrixEffect);
			if (idx !== -1) {
				this.postEffects.splice(idx, 1);
			}
		}

		// revert the world-to-camera-view transform applied above
		this._revertContainerViewTransform(container, translateX, translateY);
		r._orthographic3d = false;
	}

	/**
	 * Whether this camera draws a 3D world through an orthographic
	 * projection. Never for a 2D camera; see {@link Camera3d}.
	 * @returns false
	 * @ignore
	 * @internal
	 */
	_isOrthographic3d(): boolean {
		return false;
	}

	/**
	 * Apply the world-to-camera-view transform to the container before
	 * its draw walk. Camera2d translates by `-camera.pos` (plus shake
	 * offset); Camera3d overrides this to additionally rotate by
	 * `-camera.pitch` / `-camera.yaw` in the correct order.
	 * @ignore
	 * @internal
	 */
	_applyContainerViewTransform(
		container: Container,
		translateX: number,
		translateY: number,
	): void {
		this._saveContainerTransform(container);
		container.translate(-translateX, -translateY);
	}

	/**
	 * Revert the transform applied by {@link Camera2d#_applyContainerViewTransform}.
	 * Must undo each mutation in reverse order. Subclasses overriding
	 * `_applyContainerViewTransform` should override this too.
	 * @ignore
	 * @internal
	 */
	_revertContainerViewTransform(
		container: Container,
		translateX: number,
		translateY: number,
	): void {
		if (this._restoreContainerTransform(container)) {
			return;
		}
		// a revert with no apply before it: undo by the opposite move
		container.translate(translateX, translateY);
	}

	/**
	 * Keep what the view is about to change in a container's transform, for
	 * {@link Camera2d#_restoreContainerTransform}. Moving it back by the
	 * opposite offset left a rounding error in it every frame, in 32-bit
	 * floats, growing with the camera's distance from the origin; putting
	 * back what was there is exact. The 2D view is a move, which changes
	 * only the translation column, so that is all that is kept. A stack, for
	 * a container drawn inside another.
	 * @param container - the container about to get the view
	 * @ignore
	 * @internal
	 */
	_saveContainerTransform(container: Container): void {
		const v = container.currentTransform.val;
		const saved = this._savedColumns;
		const o = this._savedDepth++ * 4;
		saved[o] = v[12];
		saved[o + 1] = v[13];
		saved[o + 2] = v[14];
		saved[o + 3] = v[15];
	}

	/**
	 * Put back what {@link Camera2d#_saveContainerTransform} kept, exactly,
	 * and the bounds and the redraw that come with it.
	 * @param container - the container the view is taken off
	 * @returns false when nothing was kept, for the caller to undo by hand
	 * @ignore
	 * @internal
	 */
	_restoreContainerTransform(container: Container): boolean {
		if (this._savedDepth === 0) {
			return false;
		}
		const v = container.currentTransform.val;
		const saved = this._savedColumns;
		const o = --this._savedDepth * 4;
		v[12] = saved[o];
		v[13] = saved[o + 1];
		v[14] = saved[o + 2];
		v[15] = saved[o + 3];
		this._containerMoved(container);
		return true;
	}

	/**
	 * What a change to a container's transform brings with it: its bounds
	 * follow, and it redraws.
	 * @param container - the container whose transform changed
	 * @ignore
	 */
	protected _containerMoved(container: Container): void {
		container.updateBounds();
		container.isDirty = true;
	}

	/**
	 * @ignore
	 * @internal
	 */
	override destroy(): void {
		// unsubscribe the constructor-registered global listeners — without
		// this a destroyed camera stays reachable forever and keeps reacting
		// to GAME_RESET (TypeError on freed state) and CANVAS_ONRESIZE
		// (duplicate VIEWPORT_ONRESIZE emits from zombie cameras)
		/* eslint-disable @typescript-eslint/unbound-method -- listener identity must match the `on(...)` registration */
		off(GAME_RESET, this.reset, this);
		off(CANVAS_ONRESIZE, this.resize, this);
		/* eslint-enable @typescript-eslint/unbound-method */
		// clean up the internal colorMatrix effect (may not be in postEffects if identity)
		if (this._colorMatrixEffect) {
			if (typeof this._colorMatrixEffect.destroy === "function") {
				this._colorMatrixEffect.destroy();
			}
			this._colorMatrixEffect = null;
		}
		super.destroy();
	}
}
