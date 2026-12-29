/**
 * an event system based on nodeJS EventEmitter interface
 */

import type Application from "../application/application.ts";
import Pointer from "../input/pointer.ts";
import { Vector2d } from "../math/vector2d.ts";
import { Draggable } from "../renderable/draggable.ts";
import type Stage from "../state/stage.ts";
import Renderer from "../video/renderer.js";
import type { Texture2dSource } from "../video/texture/texture2d.ts";
import { EventEmitter } from "./eventEmitter.js";

/**
 * event when the DOM is Ready is booting
 * @see event.on
 */
export const DOM_READY = "dom_ready";

/**
 * event when the system is booting
 * @see event.on
 */
export const BOOT = "me.boot";

/**
 * event generated when the system update the engine and the renderer by one step
 * @see event.on
 */
export const TICK = "me.tick";

/**
 * event generated when the main browser or window is losing focus
 * @see event.on
 */
export const BLUR = "me.blur";

/**
 * event generated when the main browser or window is gaining back focus
 * @see event.on
 */
export const FOCUS = "me.focus";

/**
 * event when the game is paused <br>
 * Data passed : none <br>
 * @see event.on
 */
export const STATE_PAUSE = "me.state.onPause";

/**
 * event for when the game is resumed <br>
 * Data passed : {number} time in ms the game was paused
 * @see event.on
 */
export const STATE_RESUME = "me.state.onResume";

/**
 * event when the game is stopped <br>
 * Data passed : none <br>
 * @see event.on
 */
export const STATE_STOP = "me.state.onStop";

/**
 * event for when the game is restarted <br>
 * Data passed : {number} time in ms the game was stopped
 * @see event.on
 */
export const STATE_RESTART = "me.state.onRestart";

/**
 * event for each frame {@link state.step} runs, once it is updated and
 * drawn; the game is still paused. Tweens advance on it, and it tells a
 * stepped frame from one of the running game. <br>
 * Data passed : {number} the frame's length in ms
 * @see event.on
 */
export const STATE_STEP = "me.state.onStep";

/**
 * event for when the changing to a different stage
 * @see event.on
 */
export const STATE_CHANGE = "me.state.onChange";

/**
 * event for when a stage is resetted
 * @see event.on
 */
export const STAGE_RESET = "me.stage.onReset";

/**
 * event for when the video is initialized<br>
 * Data passed : {Renderer} the renderer instance created
 * @see video.init
 * @see event.on
 */
export const VIDEO_INIT = "me.video.onInit";

/**
 * event for when the game manager is initialized <br>
 * Data passed : none <br>
 * @see event.on
 */
export const GAME_INIT = "me.game.onInit";

/**
 * event for when the game manager is resetted <br>
 * Data passed : none <br>
 * @see event.on
 */
export const GAME_RESET = "me.game.onReset";

/**
 * event for when the engine is about to start a new game loop
 * Data passed : {number} time the current time stamp
 * @see event.on
 */
export const GAME_BEFORE_UPDATE = "me.game.beforeUpdate";

/**
 * event for the end of the update loop
 * Data passed : {number} time the current time stamp
 * @see event.on
 */
export const GAME_AFTER_UPDATE = "me.game.afterUpdate";

/**
 * Event for when the game is updated (will be impacted by frame skip, frame interpolation and pause/resume state) <br>
 * Data passed : {number} time the current time stamp
 * @see event.on
 */
export const GAME_UPDATE = "me.game.onUpdate";

/**
 * Event for the start of the draw loop, which follows every update
 * Data passed : {number} time the current time stamp
 * @see event.on
 */
export const GAME_BEFORE_DRAW = "me.game.beforeDraw";

/**
 * Event for the end of the draw loop
 * Data passed : {number} time the current time stamp
 * @see event.on
 */
export const GAME_AFTER_DRAW = "me.game.afterDraw";

/**
 * Event for when the physic world is updated
 * Data passed : {number} time the current time stamp
 * @see event.on
 */
export const WORLD_STEP = "me.world.step";

/**
 * Event for when a level is loaded <br>
 * Data passed : {string} Level Name
 * @see event.on
 */
export const LEVEL_LOADED = "me.game.onLevelLoaded";

/**
 * Event for when everything has loaded <br>
 * Data passed : none <br>
 * @see event.on
 */
export const LOADER_COMPLETE = "me.loader.onload";

/**
 * Event for displaying a load progress indicator <br>
 * Data passed : {number} [0 .. 1], {Resource} resource object<br>
 * The progress covers the files and the shaders compiled with them: 1 is
 * sent once both are done, just before {@link LOADER_COMPLETE}. The resource
 * is the last one that loaded, for a shader's step as well.
 * @see event.on
 */
export const LOADER_PROGRESS = "me.loader.onProgress";

/**
 * Event for when an error occur during preloading <br>
 * Data passed : {Resource} resource object<br>
 * @see event.on
 */
export const LOADER_ERROR = "me.loader.onError";

/**
 * Event for pressing a binded key <br>
 * Data passed : {string} user-defined action, {number} keyCode,
 * {boolean} edge state <br>
 * Edge-state is for detecting "locked" key bindings. When a locked key
 * is pressed and held, the first event will have the third argument
 * set true. Subsequent events will continue firing with the third
 * argument set false.
 * @see event.on
 * @example
 * me.input.bindKey(me.input.KEY.X, "jump", true); // Edge-triggered
 * me.input.bindKey(me.input.KEY.Z, "shoot"); // Level-triggered
 * me.event.on(me.event.KEYDOWN, (action, keyCode, edge) => {
 *   // Checking bound keys
 *   if (action === "jump") {
 *       if (edge) {
 *           this.doJump();
 *       }
 *
 *       // Make character fall slower when holding the jump key
 *       this.vel.y = this.body.gravity;
 *   }
 * });
 */
export const KEYDOWN = "me.input.keydown";

/**
 * Event for releasing a binded key <br>
 * Data passed : {string} user-defined action, {number} keyCode
 * @see event.on
 * @example
 * me.event.on(me.event.KEYUP, (action, keyCode) => {
 *   // Checking unbound keys
 *   if (keyCode == me.input.KEY.ESC) {
 *       if (me.state.isPaused()) {
 *           me.state.resume();
 *       }
 *       else {
 *           me.state.pause();
 *       }
 *   }
 * });
 */
export const KEYUP = "me.input.keyup";

/**
 * Event for when a gamepad is connected <br>
 * Data passed : {object} gamepad object
 * @see event.on
 */
export const GAMEPAD_CONNECTED = "gamepad.connected";

/**
 * Event for when a gamepad is disconnected <br>
 * Data passed : {object} gamepad object
 * @see event.on
 */
export const GAMEPAD_DISCONNECTED = "gamepad.disconnected";

/**
 * Event for when gamepad button/axis state is updated <br>
 * Data passed : {number} index <br>
 * Data passed : {string} type : "axes" or "buttons" <br>
 * Data passed : {number} button <br>
 * Data passed : {number} current.value <br>
 * Data passed : {boolean} current.pressed
 * @see event.on
 */
export const GAMEPAD_UPDATE = "gamepad.update";

/**
 * Event for pointermove events on the screen area <br>
 * Data passed : {me.Pointer} a Pointer object
 * @see event.on
 */
export const POINTERMOVE = "me.event.pointermove";

/**
 * Event for a pointer released anywhere: over a region or not, over the
 * canvas or not, even outside the browser window while it was held. The
 * end of a drag, wherever the player lets go. A region's own `"pointerup"`
 * only fires when the release lands on it. <br>
 * Data passed : {me.Pointer} a Pointer object, in screen coordinates
 * (`gameScreenX` / `gameScreenY`, outside the canvas when the release was)
 * @see event.on
 * @example
 * import { event } from "melonjs";
 * event.on(event.POINTERUP, (pointer) => {
 *     launch(pointer.gameScreenX, pointer.gameScreenY);
 * });
 */
export const POINTERUP = "me.event.pointerup";

/**
 * Event for a pointer the browser took away mid-press: a touch that became a
 * scroll or a pinch, a pen lifted out of range, a system gesture. A drag
 * that listens for {@link POINTERUP} should end on this too, or it stays
 * stuck. <br>
 * Data passed : {me.Pointer} a Pointer object, in screen coordinates
 * @see event.on
 * @example
 * import { event, input } from "melonjs";
 * // a drag that ends wherever the pointer comes up, and is dropped, not
 * // acted on, when the browser takes the pointer away
 * input.registerPointerEvent("pointerdown", ball, () => { dragging = true; });
 * event.on(event.POINTERMOVE, (pointer) => { if (dragging) aimAt(pointer); });
 * event.on(event.POINTERUP, () => { if (dragging) shoot(); dragging = false; });
 * event.on(event.POINTERCANCEL, () => { dragging = false; });
 */
export const POINTERCANCEL = "me.event.pointercancel";

/**
 * Event for onPointerLockChange event <br>
 * Data passed : {boolean} pointer lock status (true/false)
 * @see event.on
 */
export const POINTERLOCKCHANGE = "me.event.pointerlockChange";

/**
 * Event for dragstart events on a Draggable entity <br>
 * Data passed:
 * {object} the drag event <br>
 * {object} the Draggable entity
 * @see event.on
 */
export const DRAGSTART = "me.game.dragstart";

/**
 * Event for dragend events on a Draggable entity <br>
 * Data passed:
 * {object} the drag event <br>
 * {object} the Draggable entity
 * @see event.on
 */
export const DRAGEND = "me.game.dragend";

/**
 * Event for when the (browser) window is resized <br>
 * Data passed : {Event} Event object
 * @see event.on
 */
export const WINDOW_ONRESIZE = "globalThis.onresize";

/**
 * Event for when the canvas is resized <br>
 * (this usually follows a WINDOW_ONRESIZE event).<br>
 * Data passed : {number} canvas width <br>
 * Data passed : {number} canvas height
 * @see event.on
 */
export const CANVAS_ONRESIZE = "canvas.onresize";

/**
 * Event for when the viewport is resized <br>
 * (this usually follows a WINDOW_ONRESIZE event, when using the `flex` scaling mode is used and after the viewport was updated).<br>
 * Data passed : {number} viewport width <br>
 * Data passed : {number} viewport height <br>
 * Data passed : {Camera2d} a reference to the camera viewport being resized
 * @see event.on
 */
export const VIEWPORT_ONRESIZE = "viewport.onresize";

/**
 * Event for when the device is rotated <br>
 * Data passed : {Event} Event object <br>
 * @see event.on
 */
export const WINDOW_ONORIENTATION_CHANGE = "globalThis.orientationchange";

/**
 * Event for when the (browser) window is scrolled <br>
 * Data passed : {Event} Event object
 * @see event.on
 */
export const WINDOW_ONSCROLL = "globalThis.onscroll";

/**
 * Event for when the viewport position is updated <br>
 * Data passed : {me.Vector2d} viewport position vector
 * @see event.on
 */
export const VIEWPORT_ONCHANGE = "viewport.onchange";

/**
 * Event for when the current context is lost <br>
 * Data passed : {me.Renderer} the current renderer instance
 * @see event.on
 */
export const ONCONTEXT_LOST = "renderer.contextlost";

/**
 * Event for when the current context is restored <br>
 * Data passed : {me.Renderer} the current renderer instance
 * @see event.on
 */
export const ONCONTEXT_RESTORED = "renderer.contextrestored";

/**
 * Emitted by the GPU texture cache after a unit-reassignment reset
 * (either because the shader's sampler range was exhausted, or via
 * explicit `resetUnitAssignments()`). Subscribers — typically batchers
 * — should drop any cached `texture → unit` tracking they hold so they
 * re-bind on first use. Without that, the `texture === boundTextures[unit]`
 * short-circuit in `bindTexture2D` lets a batcher skip the actual
 * `gl.bindTexture` call while a different texture sits at the unit on
 * the GPU. The historical symptom was mesh draws coming out as black
 * silhouettes (sampling a transparent HUD Text canvas) and
 * sprite/bullet draws turning pure white (sampling the multi-material
 * white-pixel fallback).
 *
 * Named GPU-prefixed rather than WEBGL- because the same contract
 * applies to any GPU backend that batches textures across draw calls
 * (WebGL today, WebGPU once it lands).
 *
 * Data passed: none
 * @see event.on
 */
export const GPU_TEXTURE_CACHE_RESET = "renderer.gpu.texturecachereset";

/**
 * Fired by the WebGL renderer at the start of a new render pass on the
 * active target. The signal is "begin new render pass — invalidate any
 * target-scoped state you've accumulated", not strictly "the framebuffer
 * identity changed". Emitted from:
 *
 * - `clear()` — frame start: the active target's color/stencil were just
 *   wiped, depth wasn't (lazy), so a new pass begins now.
 * - `clearRenderTarget()` — a non-camera FBO was just bound and color-
 *   cleared, beginning a new pass on it.
 * - `endPostEffect()` — the parent target was rebound (a physical change
 *   of framebuffer identity), beginning a new pass on it.
 *
 * Subscribers with target-scoped state (depth-clear flag, instance buffers
 * keyed on the target, sort accumulators, etc.) invalidate it here.
 * Batchers without target-scoped state don't subscribe and pay nothing —
 * same shape as `GPU_TEXTURE_CACHE_RESET`.
 *
 * The future WebGPU renderer will emit this when it begins a new
 * `RenderPassEncoder` (clear loadOps replace `clear()` calls in WebGPU's
 * declarative pass descriptors).
 *
 * Data passed: the emitting renderer. Subscribers holding per-renderer
 * state should ignore broadcasts from other renderer instances (several
 * Applications can coexist on one page); a missing argument (legacy
 * emitters) should be treated as "mine".
 * @see event.on
 */
export const RENDER_TARGET_CHANGED = "renderer.target.changed";

/**
 * Fired when a {@link Texture2d} asset is destroyed, with its backing
 * drawable source. GPU-side caches keyed by source image — e.g. the lit
 * batcher's per-image normal-map textures — subscribe to release the GL
 * texture and drop their entry, so destroying a texture (a per-level
 * {@link NoiseTexture2d}, for instance) doesn't leak GPU memory.
 *
 * Data passed: the destroyed texture's backing canvas/image
 * @see event.on
 */
export const TEXTURE2D_DESTROYED = "texture2d.destroyed";

interface Events {
	[DOM_READY]: () => void;
	[BOOT]: () => void;
	[TICK]: (time: number) => void;
	[BLUR]: () => void;
	[FOCUS]: () => void;
	[STATE_PAUSE]: () => void;
	[STATE_RESUME]: (time: number) => void;
	[STATE_STOP]: () => void;
	[STATE_RESTART]: (time: number) => void;
	[STATE_STEP]: (dt: number) => void;
	[STATE_CHANGE]: () => void;
	[STAGE_RESET]: (stage: Stage) => void;
	[VIDEO_INIT]: (renderer: Renderer) => void;
	[GAME_INIT]: (app: Application) => void;
	[GAME_RESET]: () => void;
	[GAME_BEFORE_UPDATE]: (time: number) => void;
	[GAME_AFTER_UPDATE]: (time: number) => void;
	[GAME_UPDATE]: (time: number) => void;
	[GAME_BEFORE_DRAW]: (time: DOMHighResTimeStamp) => void;
	[GAME_AFTER_DRAW]: (time: DOMHighResTimeStamp) => void;
	[WORLD_STEP]: (dt: number) => void;
	[LEVEL_LOADED]: (levelId: string) => void;
	[LOADER_COMPLETE]: () => void;
	[LOADER_PROGRESS]: (progress: number, resource: unknown) => void;
	[LOADER_ERROR]: (resource: unknown) => void;
	[KEYDOWN]: (
		action: string | undefined,
		keyCode: number,
		edge: boolean,
	) => void;
	[KEYUP]: (action: string | undefined, keyCode: number) => void;
	[GAMEPAD_CONNECTED]: (gamepad: Gamepad) => void;
	[GAMEPAD_DISCONNECTED]: (gamepad: Gamepad) => void;
	[GAMEPAD_UPDATE]: (
		index: string,
		type: "buttons" | "axes",
		button: number,
		current: { value: number; pressed: boolean },
	) => void;
	[POINTERMOVE]: (pointer: Pointer) => void;
	[POINTERUP]: (pointer: Pointer) => void;
	[POINTERCANCEL]: (pointer: Pointer) => void;
	[POINTERLOCKCHANGE]: (locked: boolean) => void;
	[DRAGSTART]: (event: unknown, draggable: Draggable) => void;
	[DRAGEND]: (event: unknown, draggable: Draggable) => void;
	[WINDOW_ONRESIZE]: (event: Event) => void;
	[WINDOW_ONORIENTATION_CHANGE]: (event: Event) => void;
	[WINDOW_ONSCROLL]: (event: Event) => void;
	[CANVAS_ONRESIZE]: (width: number, height: number) => void;
	[VIEWPORT_ONRESIZE]: (width: number, height: number) => void;
	[VIEWPORT_ONCHANGE]: (position: Vector2d) => void;
	[ONCONTEXT_LOST]: (renderer: Renderer) => void;
	[ONCONTEXT_RESTORED]: (renderer: Renderer) => void;
	[GPU_TEXTURE_CACHE_RESET]: () => void;
	[RENDER_TARGET_CHANGED]: (renderer?: object) => void;
	[TEXTURE2D_DESTROYED]: (source: Texture2dSource) => void;
}

const eventEmitter = new EventEmitter<Events>();

/**
 * Add a listener for a given event.
 * @param eventName - The event name.
 * @param listener - The listener function.
 * @param [context] - The context to invoke the listener with.
 * @example
 * me.event.on("event-name", myFunction, this);
 */
export function on<E extends keyof Events>(
	eventName: E,
	listener: Events[E],
	context?: any,
) {
	return eventEmitter.addListener(eventName, listener, context);
}

/**
 * Add a one-time listener for a given event.
 * @param eventName - The event name.
 * @param listener - The listener function.
 * @param [context] - The context to invoke the listener with.
 * @example
 * me.event.once("event-name", myFunction, this);
 */
export function once<E extends keyof Events>(
	eventName: E,
	listener: Events[E],
	context?: any,
) {
	eventEmitter.addListenerOnce(eventName, listener, context);
}

/**
 * remove the given listener for a given event.
 * @param eventName - The event name.
 * @param listener - The listener function.
 * @param [context] - The context that was used when registering the listener.
 * @example
 * me.event.off("event-name", myFunction);
 */
export function off<E extends keyof Events>(
	eventName: E,
	listener: Events[E],
	context?: any,
) {
	eventEmitter.removeListener(eventName, listener, context);
}

/**
 * emit (trigger) the specified event.
 * @param eventName - The event name.
 * @param args - arguments to be passed to the listener functions.
 * @example
 * me.event.emit("event-name", arg1, arg2);
 */
export function emit<E extends keyof Events>(
	eventName: E,
	...args: Parameters<Events[E]>
) {
	eventEmitter.emit(eventName, ...args);
}

/**
 * Check if a listener is registered for a given event.
 * @param eventName - The event name.
 * @param listener - The listener function.
 * @param [context] - The context that was used when registering the listener.
 * @returns true if the listener is registered.
 * @example
 * if (me.event.has("event-name", myFunction)) {
 *     // listener is registered
 * }
 */
export function has<E extends keyof Events>(
	eventName: E,
	listener: Events[E],
	context?: any,
) {
	return eventEmitter.hasListener(eventName, listener, context);
}
