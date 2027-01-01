import { prefixed } from "./../utils/agent.ts";
import { DOMContentLoaded, getLocalStorage, hasDOM } from "./dom.ts";
import { BLUR, emit, FOCUS } from "./event.ts";
import * as device_platform from "./platform.ts";
import save from "./save.ts";

// Narrow local typings for non-standard / legacy browser surfaces. The
// `lib.dom.d.ts` shipped with TypeScript omits vendor-prefixed properties
// and a handful of deprecated APIs that the engine still has to probe at
// runtime (Safari mobile, old Firefox / WebKit fullscreen, IE-era language
// fallbacks, iOS-only DeviceOrientationEvent.requestPermission, etc.).
type NavigatorLegacy = Navigator & {
	browserLanguage?: string;
	userLanguage?: string;
	standalone?: boolean;
};
type DeviceOrientationEventCtor = typeof DeviceOrientationEvent & {
	requestPermission?: () => Promise<"granted" | "denied" | "default">;
};
type ScreenLegacy = Screen & {
	mozOrientation?: string;
	msOrientation?: string;
};

/**
 * device type and capabilities
 * @namespace device
 */

let accelInitialized = false;
let deviceOrientationInitialized = false;
// swipe utility fn & flag
let swipeEnabled = true;
// a reusable cached rect for getElementBounds() fallback. Plain object
// literal (not `new DOMRect()`) so module load doesn't ReferenceError in
// Node / SSR environments where the DOMRect constructor isn't defined.
// All fields are mutable here; cast to `DOMRect` at the return site.
const domRect = {
	left: 0,
	top: 0,
	x: 0,
	y: 0,
	width: 0,
	height: 0,
	right: 0,
	bottom: 0,
};

// supported videoCodecs lookup (lazily populated on first hasVideoFormat call)
let videoCodecs: Record<string, string> | undefined;

// internal flag to avoid rechecking for support
let WebGLSupport = -1;

function disableSwipeFn(e: Event) {
	e.preventDefault();
	if (typeof globalThis.scroll === "function") {
		globalThis.scroll(0, 0);
	}
	return false;
}

function hasScreenOrientation() {
	try {
		return (
			typeof screen !== "undefined" && typeof screen.orientation !== "undefined"
		);
	} catch {
		// nx.js implements `screen.orientation` as a getter that throws "not
		// implemented": read at import, that failed `import "melonjs"` itself
		return false;
	}
}

function hasOffscreenCanvas() {
	try {
		// some browser (e.g. Safari) implements WebGL1 and WebGL2 contexts only
		// https://bugzilla.mozilla.org/show_bug.cgi?id=801176
		// 1x1, not 0x0: some runtimes (nx.js) refuse a canvas with no pixels,
		// which would read as no OffscreenCanvas at all
		return (
			typeof globalThis.OffscreenCanvas !== "undefined" &&
			new globalThis.OffscreenCanvas(1, 1).getContext("2d") !== null
		);
	} catch {
		return false;
	}
}

/**
 * used by [un]watchAccelerometer()
 * @ignore
 * @internal
 */
function onDeviceMotion(e: DeviceMotionEvent) {
	const accel = e.accelerationIncludingGravity;
	if (accel === null) {
		return;
	}
	accelerationX = accel.x ?? 0;
	accelerationY = accel.y ?? 0;
	accelerationZ = accel.z ?? 0;
}

/**
 * used by [un]watchDeviceOrientation()
 * @ignore
 * @internal
 */
export function onDeviceRotate(e: DeviceOrientationEvent) {
	gamma = e.gamma ?? 0;
	beta = e.beta ?? 0;
	alpha = e.alpha ?? 0;
}

/**
 * the device platform type
 */
export const platform = device_platform;

/**
 * True if the browser supports Touch Events.
 *
 * Without a DOM (nx.js on the Nintendo Switch, for example), a global
 * `TouchEvent` also counts: such a runtime has no `ontouchstart` property to
 * detect, but dispatches touch events on the display canvas. Browsers, which
 * all have a DOM, are detected exactly as before.
 */
export const touchEvent =
	"ontouchstart" in globalThis ||
	(!hasDOM() && typeof globalThis.TouchEvent === "function");

/**
 * True if the browser supports Pointer Events
 */
export const pointerEvent = !!globalThis.PointerEvent;

/**
 * Touch capabilities (support either Touch or Pointer events)
 */
export const touch =
	touchEvent || (pointerEvent && globalThis.navigator.maxTouchPoints > 0);

/**
 * the maximum number of simultaneous touch contact points are supported by the current device.
 * @example
 * if (me.device.maxTouchPoints > 1) {
 *     // device supports multi-touch
 * }
 */
export const maxTouchPoints = touch
	? pointerEvent
		? globalThis.navigator.maxTouchPoints || 1
		: 10
	: 1;

/**
 * W3C standard wheel events
 */
export const wheel =
	hasDOM() && "onwheel" in globalThis.document.createElement("div");

/**
 * Browser pointerlock api support
 */
export const hasPointerLockSupport =
	hasDOM() && typeof globalThis.document.pointerLockElement !== "undefined";

/**
 * Browser device orientation
 */
export const hasDeviceOrientation = !!globalThis.DeviceOrientationEvent;

/**
 * Supports the ScreenOrientation API
 * @see https://developer.mozilla.org/en-US/docs/Web/API/ScreenOrientation/onchange
 */
export const screenOrientation = hasScreenOrientation();

/**
 * Browser accelerometer capabilities
 */
export const hasAccelerometer = !!globalThis.DeviceMotionEvent;

// `hasFullscreenSupport` + `isFullscreen` live in `system/fullscreen.ts` —
// factored out so `lang/deprecated.ts` can use them without depending on
// `device.ts` (would create a circular dep with the deprecated-wrapper
// re-exports below). Re-exported here so `me.device.hasFullscreenSupport`
// / `me.device.isFullscreen` stay unchanged for consumers.
export { hasFullscreenSupport, isFullscreen } from "./fullscreen.ts";

/**
 * Device WebAudio Support
 */
export const hasWebAudio = !!(
	globalThis.AudioContext ||
	(globalThis as { webkitAudioContext?: typeof AudioContext })
		.webkitAudioContext
);

/**
 * Device HTML5Audio Support
 */
export const hasHTML5Audio = typeof globalThis.Audio !== "undefined";

/**
 * Returns true if the browser/device has audio capabilities.
 */
export const sound = hasWebAudio || hasHTML5Audio;

/**
 * Device Video Support
 */
export const hasVideo =
	hasDOM() && !!globalThis.document.createElement("video").canPlayType;

/**
 * Whether the browser's `localStorage` can be used: false where there is
 * none, where cookies are blocked, and where it is `null`, as in some
 * sandboxed frames. `save` keeps its keys in memory then.
 */
export const localStorage = getLocalStorage() !== undefined;

/**
 * equals to true if the device browser supports OffScreenCanvas.
 */
export const offscreenCanvas = hasOffscreenCanvas();

/**
 * Browser Base64 decoding capability
 */
export const nativeBase64 = typeof globalThis.atob === "function";

/**
 * a string representing the preferred language of the user, usually the language of the browser UI.
 * (will default to "en" if the information is not available)
 * @see http://www.w3schools.com/tags/ref_language_codes.asp
 */
export const language =
	typeof globalThis.navigator !== "undefined"
		? globalThis.navigator.language ||
			(globalThis.navigator as NavigatorLegacy).browserLanguage ||
			(globalThis.navigator as NavigatorLegacy).userLanguage ||
			"en"
		: "en";

/**
 * Ratio of the resolution in physical pixels to the resolution in CSS pixels for the current display device.
 */
export const devicePixelRatio = globalThis.devicePixelRatio || 1;

/**
 * equals to true if a mobile device.
 * (Android | iPhone | iPad | iPod | any UA matching `Mobi`)
 */
export const isMobile = platform.isMobile;

/**
 * contains the g-force acceleration along the x-axis.
 * @see device.watchAccelerometer
 */
export let accelerationX = 0;

/**
 * contains the g-force acceleration along the y-axis.
 * @see device.watchAccelerometer
 */
export let accelerationY = 0;

/**
 * contains the g-force acceleration along the z-axis.
 * @see device.watchAccelerometer
 */
export let accelerationZ = 0;

/**
 * Device orientation Gamma property. Gives angle on tilting a portrait held phone left or right
 * @see device.watchDeviceOrientation
 */
export let gamma = 0;

/**
 * Device orientation Beta property. Gives angle on tilting a portrait held phone forward or backward
 * @see device.watchDeviceOrientation
 */
export let beta = 0;

/**
 * Device orientation Alpha property. Gives angle based on the rotation of the phone around its z axis.
 * The z-axis is perpendicular to the phone, facing out from the center of the screen.
 * @see device.watchDeviceOrientation
 */
export let alpha = 0;

/**
 * Specify whether to automatically bring the window to the front.
 *
 * Read this binding to inspect the current value; the write surface
 * is {@link setAutoFocus} — direct assignment via the ESM namespace
 * (`me.device.autoFocus = false`) always threw a `TypeError`, since
 * namespace imports are read-only externally regardless of `let` /
 * `const`. The setter is the only way to mutate the flag from
 * user code.
 * @default true
 */
export let autoFocus = true;

/**
 * Update the {@link autoFocus} flag.
 * Mirrors the `enableSwipe` / similar function-setter shape used
 * elsewhere in this module — the engine's "bring the window to
 * the front on visibility restore" behaviour can be toggled via
 * `me.device.setAutoFocus(false)`.
 * @param enable - `true` to keep the default focus-on-restore behaviour, `false` to opt out
 * @example
 * // disable the auto-focus-on-restore behaviour
 * me.device.setAutoFocus(false);
 */
export function setAutoFocus(enable: boolean): void {
	autoFocus = enable;
}

/**
 * Whether the browser window reports the game's focus: its `blur`, `focus`
 * and `visibilitychange` events are what emit the engine's `event.BLUR` and
 * `event.FOCUS`.
 *
 * This decides WHO reports that the player switched away. What the game DOES
 * then is decided by the application's `pauseOnBlur`, `stopOnBlur` and
 * `resumeOnFocus` flags: pause or stop the game, silence its sound effects,
 * release its held keys, and undo it on focus. See {@link setFocusEvents} for
 * when to turn this off rather than the flags.
 *
 * Read this binding to inspect the current value; the write surface is
 * {@link setFocusEvents}.
 * @default true
 */
export let focusEvents = true;

/**
 * Whether boot has asked for the window focus listeners: until it has,
 * {@link setFocusEvents} only records what it is told.
 */
let focusListenersWanted = false;

/** Whether the window focus listeners are attached. */
let focusListening = false;

/**
 * The window lost the focus.
 * @ignore
 * @internal
 */
function onWindowBlur(): void {
	emit(BLUR);
}

/**
 * The window got the focus back.
 * @ignore
 * @internal
 */
function onWindowFocus(): void {
	emit(FOCUS);
	if (autoFocus) {
		focus();
	}
}

/**
 * The page was hidden, or shown again.
 * @ignore
 * @internal
 */
function onVisibilityChange(): void {
	if (globalThis.document.visibilityState === "visible") {
		onWindowFocus();
	} else {
		emit(BLUR);
	}
}

/**
 * Attach or detach the window focus listeners, once each.
 * @ignore
 * @internal
 * @param listen - whether to listen
 */
function listenToWindowFocus(listen: boolean): void {
	if (listen === focusListening) {
		return;
	}
	focusListening = listen;
	if (typeof globalThis.addEventListener === "function") {
		if (listen) {
			globalThis.addEventListener("blur", onWindowBlur, false);
			globalThis.addEventListener("focus", onWindowFocus, false);
		} else {
			globalThis.removeEventListener("blur", onWindowBlur, false);
			globalThis.removeEventListener("focus", onWindowFocus, false);
		}
	}
	if (globalThis.document?.addEventListener) {
		if (listen) {
			globalThis.document.addEventListener(
				"visibilitychange",
				onVisibilityChange,
				false,
			);
		} else {
			globalThis.document.removeEventListener(
				"visibilitychange",
				onVisibilityChange,
				false,
			);
		}
	}
}

/**
 * Let the browser window report the game's focus, or leave it to the game's
 * host (see {@link focusEvents}).
 *
 * Two separate settings decide what happens when the player switches away:
 *
 * - WHO reports it: the browser window by default, whose `blur`, `focus` and
 *   `visibilitychange` events the engine turns into `event.BLUR` and
 *   `event.FOCUS`. This function turns that on or off.
 * - WHAT the game does then: the application's `pauseOnBlur`, `stopOnBlur`
 *   and `resumeOnFocus` flags. They apply to every `event.BLUR` and
 *   `event.FOCUS`, wherever it comes from.
 *
 * To keep a game running while the player is away, turn the flags off
 * (`app.pauseOnBlur = false`): the window still reports, and nothing pauses.
 *
 * To let a host decide when the game runs, such as a web game portal's SDK
 * (YouTube Playables forbids pausing on the page's visibility) or a native
 * wrapper, turn this off instead and keep the flags: the window then reports
 * nothing, the host's callbacks emit `event.BLUR` and `event.FOCUS`, and the
 * flags react to them exactly as they did to the window, silencing the sound
 * effects, releasing held keys and undoing only a pause the engine applied.
 * Turning the flags off would not do it: they cannot tell the window's events
 * from the host's, so the host's pause would do nothing either.
 *
 * It can be called before or after the application is created.
 * @param enable - `true` (the default) to follow the browser window, `false`
 * to leave the focus to the game's host
 * @example
 * // YouTube Playables: only YouTube's own events pause and resume the game
 * me.device.setFocusEvents(false);
 * app.stopOnBlur = true; // a pause stops the rendering too
 * app.pauseOnBlur = false;
 * ytgame.system.onPause(() => me.event.emit(me.event.BLUR));
 * ytgame.system.onResume(() => me.event.emit(me.event.FOCUS));
 */
export function setFocusEvents(enable: boolean): void {
	focusEvents = enable;
	if (focusListenersWanted) {
		listenToWindowFocus(enable);
	}
}

/**
 * specify a function to execute when the Device is fully loaded and ready
 * @param fn - the function to be executed
 * @example
 * // the modern equivalent is simply to await the Application
 * const app = new Application(640, 480, { parent: "screen" });
 * await app.init();
 * @deprecated since 18.3.0 — no longer needed when using {@link Application} as entry point.
 * @category Application
 */
export function onReady(fn: () => void) {
	DOMContentLoaded(fn);
}

/**
 * Register blur/focus and visibility change event handlers.
 * Called once during boot to emit BLUR/FOCUS events when the
 * window or tab gains/loses focus, unless {@link setFocusEvents} turned
 * that off.
 * @ignore
 * @internal
 */
export function initVisibilityEvents() {
	focusListenersWanted = true;
	listenToWindowFocus(focusEvents);
}

/**
 * enable/disable swipe on WebView.
 * @param [enable=true] - enable or disable swipe.
 * @category Application
 */
export function enableSwipe(enable?: boolean) {
	// no document to scroll, and nothing to listen on
	if (!hasDOM()) {
		return;
	}
	const moveEvent = pointerEvent
		? "pointermove"
		: touchEvent
			? "touchmove"
			: "mousemove";
	if (enable !== false) {
		if (!swipeEnabled) {
			globalThis.document.removeEventListener(moveEvent, disableSwipeFn);
			swipeEnabled = true;
		}
	} else if (swipeEnabled) {
		globalThis.document.addEventListener(moveEvent, disableSwipeFn, {
			passive: false,
		});
		swipeEnabled = false;
	}
}

// `requestFullscreen` / `exitFullscreen` were deprecated in 19.7.0 — the
// implementations live with the rest of the engine's deprecation surface in
// `lang/deprecated.ts`. Re-exported here so they stay reachable as
// `me.device.requestFullscreen` / `me.device.exitFullscreen` for backwards
// compat; the disable below covers the re-export of `@deprecated` symbols
// (the whole point — consumers still get the JSDoc + runtime warning when
// they call them).
// eslint-disable-next-line @typescript-eslint/no-deprecated
export { exitFullscreen, requestFullscreen } from "../lang/deprecated.ts";

/**
 * Return a string representing the orientation of the device screen.
 * It can be "any", "natural", "landscape", "portrait", "portrait-primary", "portrait-secondary", "landscape-primary", "landscape-secondary"
 * @see https://developer.mozilla.org/en-US/docs/Web/API/Screen/orientation
 * @returns the screen orientation
 * @category Application
 */
export function getScreenOrientation(): string {
	const PORTRAIT = "portrait";
	const LANDSCAPE = "landscape";

	const screen = globalThis.screen;

	// first try using "standard" values
	if (screenOrientation) {
		const orientation = prefixed(
			"orientation",
			screen as unknown as Record<string, unknown>,
		);
		if (
			typeof orientation === "object" &&
			orientation !== null &&
			typeof (orientation as ScreenOrientation).type === "string"
		) {
			// Screen Orientation API specification
			return (orientation as ScreenOrientation).type;
		} else if (typeof orientation === "string") {
			// moz/ms-orientation are strings
			return orientation;
		}
	}

	// check using the deprecated API
	if (
		typeof (globalThis as { orientation?: number }).orientation === "number"
	) {
		return Math.abs((globalThis as { orientation: number }).orientation) === 90
			? LANDSCAPE
			: PORTRAIT;
	}

	// fallback to window size check
	return globalThis.outerWidth > globalThis.outerHeight ? LANDSCAPE : PORTRAIT;
}

/**
 * the screen's `ScreenOrientation`, or `undefined` where there is none, or
 * where reading it throws (nx.js implements it as a getter that throws "not
 * implemented")
 */
function currentOrientationApi(): ScreenOrientation | undefined {
	try {
		return typeof screen !== "undefined" ? screen.orientation : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Lock the device screen into an orientation.
 *
 * Only an installed web app, or a page in fullscreen, can lock its
 * orientation, and only on a device that turns: on a desktop browser, and on
 * iOS, which has no orientation lock for web pages, the promise resolves
 * `false`. Firefox before 144 is locked through its older, prefixed call.
 * @see https://developer.mozilla.org/en-US/docs/Web/API/ScreenOrientation/lock
 * @param orientation - the orientation to lock the screen into:
 * `"landscape"`, `"portrait"`, `"landscape-primary"` and the other values of
 * `ScreenOrientation.lock()`. Given an array, the browser's current API is
 * passed its first entry, and the older one the whole array.
 * @returns a promise that resolves `true` once the screen is locked, and
 * `false` when it cannot be. It never rejects.
 * @example
 * // from a button: a page has to be fullscreen first
 * await app.requestFullscreen();
 * if (!(await device.lockOrientation("landscape"))) {
 *     // not possible here: show a "turn your device" hint instead
 * }
 * @category Application
 */
export async function lockOrientation(
	orientation: string | string[],
): Promise<boolean> {
	const current = currentOrientationApi();
	if (current !== undefined && typeof current.lock === "function") {
		try {
			await current.lock(
				(Array.isArray(orientation)
					? orientation[0]
					: orientation) as OrientationLockType,
			);
			return true;
		} catch {
			// outside fullscreen or an installed app, or on a desktop
			return false;
		}
	}
	const legacy = legacyOrientationCall("lockOrientation");
	if (legacy === undefined) {
		return false;
	}
	try {
		return legacy.call(globalThis.screen, orientation) === true;
	} catch {
		return false;
	}
}

/**
 * Release the orientation lock set by {@link device.lockOrientation}, so the
 * screen turns with the device again.
 * @see https://developer.mozilla.org/en-US/docs/Web/API/ScreenOrientation/unlock
 * @returns true if the lock was released
 * @category Application
 */
export function unlockOrientation(): boolean {
	const current = currentOrientationApi();
	try {
		if (current !== undefined && typeof current.unlock === "function") {
			current.unlock();
			return true;
		}
		const legacy = legacyOrientationCall("unlockOrientation");
		return legacy !== undefined && legacy.call(globalThis.screen) === true;
	} catch {
		return false;
	}
}

/**
 * The prefixed `screen.lockOrientation` / `unlockOrientation` that predate
 * `ScreenOrientation`, still the only lock in Firefox before 144. A native
 * method, so the caller binds it to `screen`: called on its own it throws.
 * @param name - which of the two
 * @returns the method, or `undefined` where the browser has neither form
 */
function legacyOrientationCall(
	name: "lockOrientation" | "unlockOrientation",
): ((...args: unknown[]) => unknown) | undefined {
	const screen = globalThis.screen as ScreenLegacy | undefined;
	if (typeof screen === "undefined") {
		return undefined;
	}
	const call = prefixed(name, screen as unknown as Record<string, unknown>);
	return typeof call === "function"
		? (call as (...args: unknown[]) => unknown)
		: undefined;
}

/**
 * return true if the device screen orientation is in Portrait mode
 * @category Application
 */
export function isPortrait() {
	return getScreenOrientation().includes("portrait");
}

/**
 * return true if the device screen orientation is in Landscape mode
 * @category Application
 */
export function isLandscape() {
	return getScreenOrientation().includes("landscape");
}

/**
 * return the device storage
 * @see save
 * @param [type="local"] - storage type (currently only `"local"` is supported)
 * @returns a reference to the device storage
 * @category Application
 */
export function getStorage(type: string = "local") {
	switch (type) {
		case "local":
			return save;

		default:
			throw new Error(`storage type ${type} not supported`);
	}
}

/**
 * return the parent DOM element for the given parent name or HTMLElement object
 * @param element - the parent element name or a HTMLElement object
 * @returns the parent Element
 * @category Application
 */
export function getParentElement(element: string | HTMLElement) {
	let target: HTMLElement | (Node & ParentNode) = getElement(element);

	// no DOM: there is no element, and so no parent either
	if (hasDOM() && target.parentNode !== null) {
		target = target.parentNode;
	}

	return target as HTMLElement;
}

/**
 * return the DOM element for the given element name or HTMLElement object
 * @param element - the parent element name or a HTMLElement object
 * @returns the corresponding DOM Element (falls back to `document.body` when the lookup fails or the input isn't an HTMLElement). In a runtime with no DOM (a Web Worker, nx.js), a name finds nothing and there is no `document.body`, so the result is `undefined` unless an element object was given.
 * @category Application
 */
export function getElement(element: string | HTMLElement): HTMLElement {
	let target: HTMLElement | null = null;

	if (typeof element !== "undefined") {
		if (typeof element === "string") {
			target = hasDOM() ? globalThis.document.getElementById(element) : null;
		} else if (
			typeof element === "object" &&
			// `Node.ELEMENT_NODE`, spelled out: `Node` is not defined without a DOM
			element.nodeType === 1
		) {
			target = element;
		}
	}

	// fallback, if invalid target or non HTMLElement object
	if (!target) {
		// default to document.body (undefined without a DOM, see above)
		target = (hasDOM() ? globalThis.document.body : undefined) as HTMLElement;
	}

	return target;
}

/**
 * returns the size of the given HTMLElement and its position relative to the viewport
 * <br><img src="images/element-box-diagram.png"/>
 * @see https://developer.mozilla.org/en-US/docs/Web/API/DOMRect
 * @param element - an HTMLElement object
 * @returns the size and position of the element relatively to the viewport
 * @category Application
 */
export function getElementBounds(element: string | HTMLElement): DOMRect {
	if (typeof element === "object" && !hasDOM()) {
		// No DOM, so no layout: the element (in practice the display canvas,
		// as on nx.js) IS the screen. It sits at the origin, at the size it
		// reports — its `offset*` metrics when it has them, its backing size
		// otherwise.
		const el = element as Partial<HTMLElement> & {
			width?: number;
			height?: number;
		};
		domRect.left = domRect.x = el.offsetLeft ?? 0;
		domRect.top = domRect.y = el.offsetTop ?? 0;
		domRect.width = el.offsetWidth ?? el.width ?? 0;
		domRect.height = el.offsetHeight ?? el.height ?? 0;
		domRect.right = domRect.left + domRect.width;
		domRect.bottom = domRect.top + domRect.height;
		return domRect as DOMRect;
	} else if (
		typeof element === "object" &&
		element !== globalThis.document.body &&
		typeof element.getBoundingClientRect !== "undefined"
	) {
		return element.getBoundingClientRect();
	} else {
		// the window: always at the origin (reset, as the branch above can
		// move this shared rect)
		domRect.left = domRect.x = domRect.top = domRect.y = 0;
		domRect.width = domRect.right = globalThis.innerWidth;
		domRect.height = domRect.bottom = globalThis.innerHeight;
		return domRect as DOMRect;
	}
}

/**
 * returns the size of the given HTMLElement Parent and its position relative to the viewport
 * <br><img src="images/element-box-diagram.png"/>
 * @see https://developer.mozilla.org/en-US/docs/Web/API/DOMRect
 * @param element - an HTMLElement object
 * @returns the size and position of the given element parent relative to the viewport
 * @category Application
 */
export function getParentBounds(element: string | HTMLElement) {
	return getElementBounds(getParentElement(element));
}

/**
 * Returns true if the device supports WebGL 2 — the version the WebGL
 * renderer requires since 20.0. This probes the same context type that
 * renderer construction requests, so the two can never disagree.
 *
 * When it returns false, `renderer: video.AUTO` falls back to the Canvas
 * renderer and `renderer: video.WEBGL` throws at construction time.
 * @param [options] - context creation options
 * @param [options.failIfMajorPerformanceCaveat=true] - if true, report WebGL as unsupported when the browser warns that a context would perform dramatically worse than a native application (e.g. a software rasterizer). Set false to accept WebGL on blocklisted drivers or software renderers.
 *
 * Without a DOM (a Web Worker, nx.js) there is no canvas to probe, so this
 * returns whether the runtime exposes WebGL 2 at all, and creating the
 * renderer is the real test.
 * @returns true if WebGL 2 is supported
 * @category Application
 */
export function isWebGLSupported(options?: {
	failIfMajorPerformanceCaveat?: boolean;
}): boolean {
	// Without a DOM there is no scratch canvas to probe, and on nx.js only
	// the display canvas can hold a WebGL context at all. Probing that canvas
	// would fix its context attributes before the renderer asks for its own,
	// so report what the runtime exposes and let renderer construction
	// decide: a WebGL renderer that gets no context throws, and `video.AUTO`
	// catches it to fall back to Canvas. Not cached, as it decides nothing.
	if (!hasDOM()) {
		return typeof globalThis.WebGL2RenderingContext === "function";
	}
	if (WebGLSupport === -1) {
		try {
			const canvas = globalThis.document.createElement("canvas");
			const ctxOptions: WebGLContextAttributes = {
				stencil: true,
				...(options?.failIfMajorPerformanceCaveat !== undefined && {
					failIfMajorPerformanceCaveat: options.failIfMajorPerformanceCaveat,
				}),
			};
			// WebGL 2 only since 20.0 (#1509) — this gate must agree with
			// the context actually created by the WebGL renderer (which
			// requests "webgl2"), so AUTO falls back to Canvas exactly when
			// renderer construction would fail
			// the context itself, not the `WebGL2RenderingContext` global:
			// WeChat Mini Games give a WebGL 2 context but not the global
			const _supported = !!canvas.getContext("webgl2", ctxOptions);
			WebGLSupport = _supported ? 1 : 0;
		} catch {
			WebGLSupport = 0;
		}
	}
	return WebGLSupport === 1;
}

/**
 * Makes a request to bring this device window to the front.
 * @example
 *  if (clicked) {
 *    me.device.focus();
 *  }
 * @category Application
 */
export function focus() {
	if (typeof globalThis.focus === "function") {
		globalThis.focus();
	}
}

/**
 * Enable monitor of the device accelerator to detect the amount of physical force of acceleration the device is receiving.
 * (one some device a first user gesture will be required before calling this function)
 * @see device.accelerationX
 * @see device.accelerationY
 * @see device.accelerationZ
 * @see http://www.mobilexweb.com/samples/ball.html
 * @see http://www.mobilexweb.com/blog/safari-ios-accelerometer-websockets-html5
 * @returns false if not supported or permission not granted by the user
 * @example
 * // try to enable device accelerometer event on user gesture
 * me.input.registerPointerEvent("pointerleave", app.viewport, function() {
 *     if (me.device.watchAccelerometer() === true) {
 *         // Success
 *         me.input.releasePointerEvent("pointerleave", app.viewport);
 *     } else {
 *         // ... fail at enabling the device accelerometer event
 *     }
 * });
 * @category Application
 */
export function watchAccelerometer() {
	if (hasAccelerometer && !accelInitialized) {
		const DOECtor = DeviceOrientationEvent as DeviceOrientationEventCtor;
		if (DOECtor && typeof DOECtor.requestPermission === "function") {
			DOECtor.requestPermission()
				.then((response) => {
					if (response === "granted") {
						// add a listener for the devicemotion event
						globalThis.addEventListener("devicemotion", onDeviceMotion, false);
						accelInitialized = true;
					}
				})
				.catch(console.error);
		} else {
			// add a listener for the devicemotion event
			globalThis.addEventListener("devicemotion", onDeviceMotion, false);
			accelInitialized = true;
		}
	}
	return accelInitialized;
}

/**
 * unwatch Accelerometer event
 * @category Application
 */
export function unwatchAccelerometer() {
	if (accelInitialized) {
		// remove the listener for the devicemotion event
		globalThis.removeEventListener("devicemotion", onDeviceMotion, false);
		accelInitialized = false;
	}
}

/**
 * Enable monitor of the device orientation to detect the current orientation of the device as compared to the Earth coordinate frame.
 * (one some device a first user gesture will be required before calling this function)
 * @see device.alpha
 * @see device.beta
 * @see device.gamma
 * @returns false if not supported or permission not granted by the user
 * @example
 * // try to enable device orientation event on user gesture
 * me.input.registerPointerEvent("pointerleave", app.viewport, function() {
 *     if (me.device.watchDeviceOrientation() === true) {
 *         // Success
 *         me.input.releasePointerEvent("pointerleave", app.viewport);
 *     } else {
 *         // ... fail at enabling the device orientation event
 *     }
 * });
 * @category Application
 */
export function watchDeviceOrientation() {
	if (hasDeviceOrientation && !deviceOrientationInitialized) {
		const DOECtor = DeviceOrientationEvent as DeviceOrientationEventCtor;
		if (typeof DOECtor.requestPermission === "function") {
			DOECtor.requestPermission()
				.then((response) => {
					if (response === "granted") {
						globalThis.addEventListener(
							"deviceorientation",
							onDeviceRotate,
							false,
						);
						deviceOrientationInitialized = true;
					}
				})
				.catch(console.error);
		} else {
			globalThis.addEventListener("deviceorientation", onDeviceRotate, false);
			deviceOrientationInitialized = true;
		}
	}
	return deviceOrientationInitialized;
}

/**
 * unwatch Device orientation event
 * @category Application
 */
export function unwatchDeviceOrientation() {
	if (deviceOrientationInitialized) {
		globalThis.removeEventListener("deviceorientation", onDeviceRotate, false);
		deviceOrientationInitialized = false;
	}
}

/**
 * the vibrate method pulses the vibration hardware on the device, <br>
 * If the device doesn't support vibration, this method has no effect. <br>
 * If a vibration pattern is already in progress when this method is called,
 * the previous pattern is halted and the new one begins instead.
 * @param pattern - pattern of vibration and pause intervals
 * @example
 * // vibrate for 1000 ms
 * me.device.vibrate(1000);
 * // or alternatively
 * me.device.vibrate([1000]);
 * // vibrate for 50 ms, be still for 100 ms, and then vibrate for 150 ms:
 * me.device.vibrate([50, 100, 150]);
 * // cancel any existing vibrations
 * me.device.vibrate(0);
 * @category Application
 */
export function vibrate(pattern: number | number[]) {
	if (
		typeof globalThis.navigator !== "undefined" &&
		typeof globalThis.navigator.vibrate === "function"
	) {
		globalThis.navigator.vibrate(pattern);
	}
}

/**
 * detect if the given video format is supported
 * @param codec - the video format to check for support
 * @returns return true if the given video format is supported
 * @category Application
 */
export function hasVideoFormat(
	codec: "h264" | "h265" | "ogg" | "mp4" | "m4v" | "webm" | "vp9" | "hls",
): boolean {
	let result = false;
	if (hasVideo) {
		if (typeof videoCodecs === "undefined") {
			// check for support
			const videoElement = globalThis.document.createElement("video");
			videoCodecs = {
				h264: videoElement
					.canPlayType('video/mp4; codecs="avc1.42E01E"')
					.replace(/^no$/, ""),
				h265: videoElement
					.canPlayType('video/mp4; codecs="hev1"')
					.replace(/^no$/, ""),
				ogg: videoElement
					.canPlayType('video/ogg; codecs="theora"')
					.replace(/^no$/, ""),
				mp4: videoElement
					.canPlayType('video/mp4; codecs="avc1.42E01E"')
					.replace(/^no$/, ""),
				m4v: videoElement.canPlayType("video/x-m4v").replace(/^no$/, ""),
				webm: videoElement
					.canPlayType('video/webm; codecs="vp8, vorbis"')
					.replace(/^no$/, ""),
				vp9: videoElement
					.canPlayType('video/webm; codecs="vp9"')
					.replace(/^no$/, ""),
				hls: videoElement
					.canPlayType('application/x-mpegURL; codecs="avc1.42E01E"')
					.replace(/^no$/, ""),
			};
		}
		result = !!videoCodecs[codec];
	}
	return result;
}
