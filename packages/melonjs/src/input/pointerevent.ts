import type Application from "../application/application.ts";
import {
	copyMeshHit,
	createMeshHit,
	type MeshHit,
	Ray3d,
} from "./../geometries/ray3d.ts";
import { Rect } from "./../geometries/rectangle.ts";
import type { Vector2d } from "../math/vector2d.ts";
import { vector2dPool } from "../math/vector2d.ts";
import * as device from "./../system/device.js";
import { hasDOM } from "./../system/dom.ts";
import {
	emit,
	GAME_INIT,
	on,
	POINTERCANCEL,
	POINTERLOCKCHANGE,
	POINTERMOVE,
	POINTERUP,
} from "../system/event.ts";
import timer from "./../system/timer.ts";
import { remove } from "./../utils/array.ts";
import { throttle } from "./../utils/function.ts";
import { preventDefault } from "./input.ts";
import { getBindingKey, triggerKeyEvent } from "./keyboard.ts";
import Pointer from "./pointer.ts";

/** where a pointer went down, and when */
interface Press {
	pointerId: number | undefined;
	isTouch: boolean;
	time: number;
	x: number;
	y: number;
}

interface PointerHandler {
	region: any;
	callbacks: Record<string, Array<(pointer: Pointer) => boolean | void>>;
	pointerId: number | null;
	// every pointer pressed on the region that has not left it since: with
	// several fingers on it, `pointerId` holds only the last one to touch it
	pressed: Set<number | undefined>;
	/** the last press on the region, and the last whole click: see `endClick` */
	press?: Press | undefined;
	click?: Press | undefined;
}

/**
 * A pool of `Pointer` objects to cache pointer/touch event coordinates.
 * @ignore
 * @internal
 */
const T_POINTERS: Pointer[] = [];

// list of registered Event handlers
const eventHandlers: Map<any, PointerHandler> = new Map();

/** the regions under the pointer in the world's own coordinates (see `dispatchEvent`) */
const _absoluteCandidates: any[] = [];

/**
 * the regions a pointer is over, or pressed on: those to tell when it leaves
 * them, wherever it goes (see `dispatchEvent`)
 */
const _holding: Set<any> = new Set();

/**
 * Keep {@link _holding} in step with a region's pointers, after either changed.
 * @param handlers - the region's handlers
 */
function hold(handlers: PointerHandler) {
	if (handlers.pointerId !== null || handlers.pressed.size > 0) {
		_holding.add(handlers.region);
	} else {
		_holding.delete(handlers.region);
	}
}

// a cache rect represeting the current pointer area
let currentPointer: Rect;

/**
 * A region that answers rays (a `Mesh`, its subclasses, a `GLTFModel`),
 * hit-tested by the ray through the pointer under a `Camera3d` rather than by
 * its 2D bounds.
 */
interface RayRegion {
	intersectRay(ray: Ray3d, out?: MeshHit): MeshHit | null;
}

// the ray through the pointer, rebuilt for each pointer event under a Camera3d
const _pointerRay = new Ray3d();
// scratch the regions are tested into
const _rayScratch = createMeshHit();
// region → where the pointer's ray hit it this event (null: it missed). The
// records are pooled across events, so a busy pointer allocates nothing.
const _rayHits: Map<any, MeshHit | null> = new Map();
const _rayHitPool: MeshHit[] = [];
// the 3D regions of one event, nearest hit first, misses last
const _rayRegions: any[] = [];
// the 3D regions left out of one event: nothing on them answers it
const _raySkipped: Set<any> = new Set();

/**
 * Whether a region is in the world, through every container above it: one
 * in a container that was taken out of the world is not drawn, though it
 * still has an ancestor.
 * @param region - the region to look up
 * @returns whether the world is among its ancestors
 */
function inWorld(region: any): boolean {
	const world = _app.world;
	for (let a = region.ancestor; a !== undefined && a !== null; a = a.ancestor) {
		if (a === world) {
			return true;
		}
	}
	return false;
}

/**
 * Whether a move can matter to a region: it has a callback for the move
 * itself, for entering or leaving, or for the end of a press (whose state a
 * move out of it clears). A region that only answers presses (or the wheel)
 * is passed over by a move without anything happening, so it is not worth a
 * ray test on every one.
 * @param handlers - the region's handlers
 * @returns whether a move can reach anything on it
 */
function listensForMoves(handlers: PointerHandler): boolean {
	for (const type in handlers.callbacks) {
		if (
			POINTER_MOVE.includes(type) ||
			POINTER_ENTER.includes(type) ||
			POINTER_LEAVE.includes(type) ||
			POINTER_UP.includes(type) ||
			POINTER_CANCEL.includes(type)
		) {
			return true;
		}
	}
	return false;
}

/**
 * Hit-test every region that answers rays against the ray through the
 * pointer, filling `_rayHits` and `_rayRegions` (nearest first). Only under a
 * camera that builds rays (`Camera3d#screenToRay`): a 2D camera leaves them
 * on the 2D bounds test, as before. On a move, a region that does not
 * listen for moves is left out (`_raySkipped`).
 * @param pointer - the pointer event being dispatched
 * @param isMove - whether the event is a move
 * @returns whether the active camera builds rays
 */
function hitTestRayRegions(pointer: Pointer, isMove: boolean): boolean {
	for (const hit of _rayHits.values()) {
		if (hit !== null) {
			_rayHitPool.push(hit);
		}
	}
	_rayHits.clear();
	_rayRegions.length = 0;
	_raySkipped.clear();
	const viewport = _app.viewport as unknown as {
		screenToRay?: (x: number, y: number, out?: Ray3d) => Ray3d;
	};
	if (typeof viewport.screenToRay !== "function") {
		return false;
	}
	viewport.screenToRay(pointer.gameScreenX, pointer.gameScreenY, _pointerRay);
	for (const [region, handlers] of eventHandlers) {
		if (
			typeof (region as Partial<RayRegion>).intersectRay !== "function" ||
			region.isFloating === true ||
			// not in the world: nothing draws it, so nothing can be under the
			// pointer (the 2D path gets this for free from the broadphase)
			!inWorld(region)
		) {
			continue;
		}
		if (isMove && !listensForMoves(handlers)) {
			_raySkipped.add(region);
			continue;
		}
		const hit = (region as RayRegion).intersectRay(_pointerRay, _rayScratch);
		_rayHits.set(
			region,
			hit === null
				? null
				: copyMeshHit(_rayHitPool.pop() ?? createMeshHit(), hit),
		);
		_rayRegions.push(region);
	}
	_rayRegions.sort((a, b) => {
		const ha = _rayHits.get(a);
		const hb = _rayHits.get(b);
		return (
			(ha?.distance ?? Number.POSITIVE_INFINITY) -
			(hb?.distance ?? Number.POSITIVE_INFINITY)
		);
	});
	return true;
}

/**
 * reference to the active application instance
 * @ignore
 * @internal
 */
export let _app: Application;
on(GAME_INIT, (app: Application) => {
	/**
	 * @ignore
	 * @internal
	 */
	_app = app;
});

// some useful flags
let pointerInitialized = false;

// Track last event timestamp to prevent firing events out of order
let lastTimeStamp = 0;

// "active" list of supported events
let activeEventList: string[] = [];

// internal constants
const WHEEL = ["wheel"];
const POINTER_MOVE = ["pointermove", "mousemove", "touchmove"];
const POINTER_DOWN = ["pointerdown", "mousedown", "touchstart"];
const POINTER_UP = ["pointerup", "mouseup", "touchend"];
const POINTER_CANCEL = ["pointercancel", "mousecancel", "touchcancel"];
const POINTER_ENTER = ["pointerenter", "mouseenter", "touchenter"];
const POINTER_OVER = ["pointerover", "mouseover", "touchover"];
const POINTER_LEAVE = ["pointerleave", "mouseleave", "touchleave"];

// a double click, or a double tap. Browsers have no such event for a finger:
// it is made here, the same for every pointer, from the presses and releases
const DOUBLE_CLICK = "dblclick";
/** how far a click may wander from its press, in pixels of the page */
const CLICK_DISTANCE = 20;
/** how far apart the two may be: a finger does not land twice at one place */
const DOUBLE_CLICK_DISTANCE = 20;
const DOUBLE_TAP_DISTANCE = 45;

// list of standard pointer event type
const pointerEventList: string[] = [
	WHEEL[0],
	POINTER_MOVE[0],
	POINTER_DOWN[0],
	POINTER_UP[0],
	POINTER_CANCEL[0],
	POINTER_ENTER[0],
	POINTER_OVER[0],
	POINTER_LEAVE[0],
];

// legacy mouse event type
const mouseEventList: string[] = [
	WHEEL[0],
	POINTER_MOVE[1],
	POINTER_DOWN[1],
	POINTER_UP[1],
	POINTER_CANCEL[1],
	POINTER_ENTER[1],
	POINTER_OVER[1],
	POINTER_LEAVE[1],
];

// iOS style touch event type
const touchEventList: string[] = [
	POINTER_MOVE[2],
	POINTER_DOWN[2],
	POINTER_UP[2],
	POINTER_CANCEL[2],
	POINTER_ENTER[2],
	POINTER_OVER[2],
	POINTER_LEAVE[2],
];

const pointerEventMap: Record<string, string[]> = {
	wheel: WHEEL,
	pointermove: POINTER_MOVE,
	pointerdown: POINTER_DOWN,
	pointerup: POINTER_UP,
	pointercancel: POINTER_CANCEL,
	pointerenter: POINTER_ENTER,
	pointerover: POINTER_OVER,
	pointerleave: POINTER_LEAVE,
};

/**
 * The names a region's callbacks are kept under for an event type: the ones the
 * device uses for it.
 * @param eventType - as given by the user
 * @returns the names
 * @ignore
 */
function callbackNames(eventType: string): string[] {
	if (eventType === DOUBLE_CLICK) {
		return [DOUBLE_CLICK];
	}
	if (pointerEventList.indexOf(eventType) === -1) {
		throw new Error(`invalid event type : ${eventType}`);
	}
	return findAllActiveEvents(activeEventList, pointerEventMap[eventType]);
}

/**
 * Array of normalized events (mouse, touch, pointer)
 * @ignore
 * @internal
 */
const normalizedEvents: Pointer[] = [];

/**
 * addEventListerner for the specified event list and callback
 * @ignore
 * @internal
 */
function registerEventListener(
	eventList: string[],
	callback: EventListenerOrEventListenerObject,
): void {
	for (let x = 0; x < eventList.length; x++) {
		if (POINTER_MOVE.indexOf(eventList[x]) === -1) {
			pointerEventTarget!.addEventListener(eventList[x], callback, {
				passive: !preventDefault,
			});
		}
	}
}

/** styles that keep a finger held on the canvas from selecting it */
const NO_SELECTION = {
	"user-select": "none",
	"-webkit-user-select": "none",
	"-webkit-touch-callout": "none",
	"-webkit-tap-highlight-color": "transparent",
};

/** whether an object of the game took the last press */
let pressTaken = false;

/**
 * Keep the browser from answering a finger held on the canvas, by selecting it
 * or opening a menu. Canceling the pointer events does not prevent it.
 * @ignore
 */
function preventLongPress(element: HTMLElement): void {
	for (const [name, value] of Object.entries(NO_SELECTION)) {
		// (unless the page has a style of its own for it)
		if (element.style?.getPropertyValue(name) === "") {
			element.style.setProperty(name, value);
		}
	}
	// it comes right after the "pointerdown" of the same finger
	element.addEventListener(
		"touchstart",
		(e) => {
			if (pressTaken && e.cancelable) {
				e.preventDefault();
			}
		},
		{ passive: false },
	);
	element.addEventListener("contextmenu", (e) => {
		if (e.pointerType === "touch") {
			e.preventDefault();
		}
	});
}

/**
 * enable pointer event (Pointer/Mouse/Touch)
 * @ignore
 * @internal
 */
function enablePointerEvent(): void {
	if (!pointerInitialized) {
		if (!_app) {
			throw new Error("Pointer events require an initialized Application");
		}
		// the current pointer area
		currentPointer = new Rect(0, 0, 1, 1);

		// instantiate a pool of pointer catched
		for (let v = 0; v < device.maxTouchPoints; v++) {
			T_POINTERS.push(new Pointer());
		}

		if (pointerEventTarget === null || pointerEventTarget === undefined) {
			// default pointer event target
			pointerEventTarget = _app.renderer.getCanvas();
		}

		if (device.pointerEvent) {
			// standard Pointer Events
			activeEventList = pointerEventList;
		} else {
			// Regular Mouse events
			activeEventList = mouseEventList;
		}
		if (device.touch && !device.pointerEvent) {
			// touch event on mobile devices
			activeEventList = activeEventList.concat(touchEventList);
		}
		registerEventListener(activeEventList, onPointerEvent);

		// set the PointerMove/touchMove/MouseMove event
		if (typeof throttlingInterval === "undefined") {
			// set the default value
			throttlingInterval = ~~(1000 / timer.maxfps);
		}

		if (device.autoFocus) {
			device.focus();
			pointerEventTarget.addEventListener(
				activeEventList[2], // MOUSE/POINTER DOWN
				() => {
					device.focus();
				},
				{ passive: !preventDefault },
			);
		}

		// if time interval <= 16, disable the feature
		const events = findAllActiveEvents(activeEventList, POINTER_MOVE);
		if (throttlingInterval < 17) {
			for (let i = 0; i < events.length; i++) {
				if (activeEventList.indexOf(events[i]) !== -1) {
					pointerEventTarget.addEventListener(
						events[i],
						onMoveEvent,
						{ passive: true }, // do not preventDefault on Move events
					);
				}
			}
		} else {
			for (let i = 0; i < events.length; i++) {
				if (activeEventList.indexOf(events[i]) !== -1) {
					pointerEventTarget.addEventListener(
						events[i],
						throttle(onMoveEvent, throttlingInterval),
						{ passive: true }, // do not preventDefault on Move events
					);
				}
			}
		}
		// a release or a cancel anywhere, for the global POINTERUP /
		// POINTERCANCEL broadcast: on the window, so a mouse released off the
		// canvas is heard too; the regions keep hearing theirs from the canvas
		if (typeof globalThis.addEventListener === "function") {
			const releases = device.pointerEvent
				? [POINTER_UP[0], POINTER_CANCEL[0]]
				: [POINTER_UP[1]].concat(
						device.touch ? [POINTER_UP[2], POINTER_CANCEL[2]] : [],
					);
			for (const type of releases) {
				globalThis.addEventListener(type, onGlobalRelease, {
					capture: true,
					passive: true,
				});
			}
		}

		// disable all gesture by default
		setTouchAction(pointerEventTarget as HTMLCanvasElement);
		if (preventDefault && hasDOM()) {
			preventLongPress(pointerEventTarget as HTMLCanvasElement);
		}

		// set a on change listener on pointerlock if supported
		if (device.hasPointerLockSupport) {
			globalThis.document.addEventListener(
				POINTERLOCKCHANGE,
				() => {
					// change the locked status accordingly
					locked =
						globalThis.document.pointerLockElement === _app.getParentElement();
					// emit the corresponding internal event
					emit(POINTERLOCKCHANGE, locked);
				},
				true,
			);
		}

		// all done !
		pointerInitialized = true;
	}
}

/**
 * @ignore
 * @internal
 */
function findActiveEvent(
	activeEventList: string[],
	eventTypes: string[],
): string | undefined {
	for (let i = 0; i < eventTypes.length; i++) {
		const event = activeEventList.indexOf(eventTypes[i]);
		if (event !== -1) {
			return eventTypes[i];
		}
	}
}

/**
 * @ignore
 * @internal
 */
function findAllActiveEvents(
	activeEventList: string[],
	eventTypes: string[],
): string[] {
	const events: string[] = [];
	for (let i = 0; i < eventTypes.length; i++) {
		const event = activeEventList.indexOf(eventTypes[i]);
		if (event !== -1) {
			events.push(eventTypes[i]);
		}
	}

	return events;
}

/**
 * @ignore
 * @internal
 */
function triggerEvent(
	handlers: PointerHandler,
	type: string | undefined,
	pointer: Pointer,
	pointerId: number | null,
): boolean {
	let callback;
	if (type && handlers.callbacks[type]) {
		handlers.pointerId = pointerId;
		hold(handlers);
		for (
			let i = handlers.callbacks[type].length - 1;
			i >= 0 && (callback = handlers.callbacks[type][i]);
			i--
		) {
			if (callback(pointer) === false) {
				// stop propagating the event if return false
				return true;
			}
		}
	}
	return false;
}

/**
 * How far apart two presses are, in pixels of the page.
 * @ignore
 */
function distanceBetween(a: Press, b: Press): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Where and when a pointer is, to tell a double click.
 * @ignore
 */
function toPress({ event, pointerId, clientX, clientY }: Pointer): Press {
	return {
		pointerId,
		isTouch:
			event !== undefined &&
			("pointerType" in event
				? event.pointerType === "touch"
				: event.type.startsWith("touch")),
		time: event?.timeStamp ?? globalThis.performance.now(),
		x: clientX,
		y: clientY,
	};
}

/**
 * Remember a press on a region that waits for a double click.
 * @ignore
 */
function startClick(handlers: PointerHandler, pointer: Pointer) {
	if (handlers.callbacks[DOUBLE_CLICK] && pointer.button === 0) {
		handlers.press = toPress(pointer);
	}
}

/**
 * A pointer pressed on a region is released over it: is it the second click of
 * a double one? A drag is not a click, and a third click starts again.
 * @returns whether it is
 * @ignore
 */
function endClick(handlers: PointerHandler, pointer: Pointer): boolean {
	const { press, click } = handlers;
	if (!press || press.pointerId !== pointer.pointerId) {
		return false;
	}
	const isClick = distanceBetween(press, toPress(pointer)) <= CLICK_DISTANCE;
	const reach = press.isTouch ? DOUBLE_TAP_DISTANCE : DOUBLE_CLICK_DISTANCE;
	const isDouble =
		isClick &&
		click !== undefined &&
		press.time - click.time <= doubleClickTime &&
		distanceBetween(press, click) <= reach;
	handlers.press = undefined;
	handlers.click = isClick && !isDouble ? press : undefined;
	return isDouble;
}

/**
 * Whether a region has a callback for the end of a press: a release or a
 * cancel, under whichever event names the device uses.
 * @ignore
 * @internal
 */
function listensForRelease(handlers: PointerHandler): boolean {
	for (const type in handlers.callbacks) {
		if (POINTER_UP.includes(type) || POINTER_CANCEL.includes(type)) {
			return true;
		}
	}
	return false;
}

/**
 * Whether a point is outside the visible area of a container above a region.
 *
 * Asks each ancestor through `clipContains`, which a `Container` answers from
 * its own rectangle while `clipping` is on, and a scrolling `UIPanel` from its
 * content area. An ancestor without the method never clips.
 * @param region - the region being hit-tested
 * @param x - the point, in the coordinates of the region's bounds
 * @param y - the point, in the coordinates of the region's bounds
 * @returns true when some ancestor does not show that point
 * @ignore
 * @internal
 */
function isClippedOut(region: any, x: number, y: number): boolean {
	for (let node = region.ancestor; node != null; node = node.ancestor) {
		if (typeof node.clipContains === "function" && !node.clipContains(x, y)) {
			return true;
		}
	}
	return false;
}

/**
 * Put a pointer where a region sees it: its game coordinates on the screen
 * for a floating region, in the world otherwise, and relative to the
 * region's container; and where the pointer's ray meets it, for a region
 * tested by that ray.
 * @param region - the region
 * @param pointer - the pointer
 * @param absoluteWorldX - the pointer's x in the world, with the world's offset
 * @param absoluteWorldY - the pointer's y in the world, with the world's offset
 * @returns whether the pointer is over the region
 * @ignore
 * @internal
 */
function placePointer(
	region: any,
	pointer: Pointer,
	absoluteWorldX: number,
	absoluteWorldY: number,
): boolean {
	const ancestor = region.ancestor;
	if (region.isFloating === true) {
		pointer.gameX = pointer.gameLocalX = pointer.gameScreenX;
		pointer.gameY = pointer.gameLocalY = pointer.gameScreenY;
	} else {
		pointer.gameX = pointer.gameLocalX = pointer.gameWorldX;
		pointer.gameY = pointer.gameLocalY = pointer.gameWorldY;
	}

	// adjust gameLocalX to specify coordinates
	// within the region ancestor container
	if (typeof ancestor !== "undefined") {
		const parentBounds = ancestor.getBounds();
		if (region.isFloating === true) {
			pointer.gameLocalX = pointer.gameX - parentBounds.x;
			pointer.gameLocalY = pointer.gameY - parentBounds.y;
		} else {
			pointer.gameLocalX = absoluteWorldX - parentBounds.x;
			pointer.gameLocalY = absoluteWorldY - parentBounds.y;
		}
	}

	const hitX = region.isFloating === true ? pointer.gameX : absoluteWorldX;
	const hitY = region.isFloating === true ? pointer.gameY : absoluteWorldY;
	// a region tested by the pointer's ray is under the pointer
	// exactly when the ray hits it, and carries where to its handlers
	const rayHit = _rayHits.get(region);
	pointer.hit3d = rayHit ?? null;
	// the viewport is under the pointer where it is on the screen, whatever
	// part of the world it shows there: zoomed, offset, turned or leaning
	if (region === _app.viewport) {
		const x = pointer.gameScreenX - region.screenX;
		const y = pointer.gameScreenY - region.screenY;
		return x >= 0 && y >= 0 && x <= region.width && y <= region.height;
	}
	// inside its bounds AND inside every clipping container above
	// it: a child scrolled or cropped out of view is not drawn
	// there, so it must not answer there either
	return rayHit !== undefined
		? rayHit !== null
		: region.getBounds().contains(hitX, hitY) &&
				!isClippedOut(region, hitX, hitY);
}

/**
 * propagate events to registered objects
 * @ignore
 * @internal
 */
function dispatchEvent(normalizedEvents: Pointer[]): boolean {
	let handled = false;

	while (normalizedEvents.length > 0) {
		// keep a reference to the last item
		const pointer = normalizedEvents.pop()!;
		// and put it back into our cache
		T_POINTERS.push(pointer);

		// Do not fire older touch events (not required for PointerEvent type)
		if (
			pointer.isNormalized &&
			typeof pointer.event!.timeStamp !== "undefined"
		) {
			if (pointer.event!.timeStamp < lastTimeStamp) {
				continue;
			}
			lastTimeStamp = pointer.event!.timeStamp;
		}

		// set per region below, for the regions tested by a ray
		pointer.hit3d = null;

		const worldOffset = _app.world.pos;
		const absoluteWorldX = pointer.gameWorldX + worldOffset.x;
		const absoluteWorldY = pointer.gameWorldY + worldOffset.y;

		currentPointer.pos.set(pointer.gameWorldX, pointer.gameWorldY);
		currentPointer.setSize(pointer.width, pointer.height);

		const isPointerMove = POINTER_MOVE.includes(pointer.type);

		// the pointer left the canvas, or a finger lifted: every region it
		// was over is left, wherever the browser reports the exit (at the
		// canvas's edge, usually far from the region, so not through the
		// spatial query below, which only finds regions near that point)
		if (POINTER_LEAVE.includes(pointer.type)) {
			for (const handlers of eventHandlers.values()) {
				handlers.pressed.delete(pointer.pointerId);
				hold(handlers);
				if (handlers.pointerId === pointer.pointerId) {
					triggerEvent(handlers, pointer.type, pointer, null);
				}
			}
			continue;
		}

		// trigger a global event for pointer move
		if (isPointerMove) {
			pointer.gameX = pointer.gameLocalX = pointer.gameScreenX;
			pointer.gameY = pointer.gameLocalY = pointer.gameScreenY;
			emit(POINTERMOVE, pointer);
		}

		// Fetch candidates in level-local coordinates. Floating regions are indexed
		// in this coordinate space because Camera2d.localToWorld removes the root
		// world offset.
		let candidates = _app.world.broadphase.retrieve(
			currentPointer,
			(a: any, b: any) => _app.world._sortReverseZ(a, b),
			undefined,
		);

		// Non-floating renderable bounds include the root world offset. This offset
		// is introduced when a level is centered by flex-height or flex-width, so a
		// second query is required to find their absolute broadphase entries.
		if (worldOffset.x !== 0 || worldOffset.y !== 0) {
			currentPointer.pos.set(absoluteWorldX, absoluteWorldY);
			// (its bounds are not moved with its `pos`: made again here, as the
			// first query's were by `setSize`)
			currentPointer.updateBounds();
			// into an array of its own: the first answer is in the
			// broadphase's, which a second call without one would write over,
			// floating regions and all
			_absoluteCandidates.length = 0;
			const absoluteCandidates = _app.world.broadphase.retrieve(
				currentPointer,
				undefined,
				_absoluteCandidates,
			);
			for (const candidate of candidates) {
				if (
					candidate.isFloating === true &&
					!absoluteCandidates.includes(candidate)
				) {
					absoluteCandidates.push(candidate);
				}
			}
			candidates = absoluteCandidates.sort((a, b) =>
				_app.world._sortReverseZ(a, b),
			);
		}

		// A region this pointer is over, or pressed, and has since left may not
		// be found where the pointer is now (the broadphase names what is under
		// it, nothing near). It is put back among the others, in the order they
		// are drawn, as if it had been found: out of bounds, it lets the
		// pointer go (`POINTER_LEAVE`, and its press); still under the pointer
		// (moved since the broadphase last saw it), it covers what it is drawn
		// over. The viewport, added below, is left out here: it would be told
		// twice.
		let held: any[] | undefined;
		for (const region of _holding) {
			const handlers = eventHandlers.get(region);
			if (
				region !== _app.viewport &&
				handlers !== undefined &&
				(handlers.pointerId === pointer.pointerId ||
					handlers.pressed.has(pointer.pointerId)) &&
				!candidates.includes(region)
			) {
				(held ??= []).push(region);
			}
		}
		if (held !== undefined) {
			candidates = candidates
				.concat(held)
				.sort((a: any, b: any) => _app.world._sortReverseZ(a, b));
		}

		// Under a Camera3d, a region that answers rays is hit-tested by the ray
		// through the pointer, not by its 2D bounds, which a perspective
		// projection makes meaningless. The walk below runs from the END of
		// the list, so they go at the front, farthest first: they are visited
		// after the 2D candidates (screen-space UI is drawn over the scene),
		// nearest hit first, then the ones the ray missed, which still need
		// visiting to be left.
		if (hitTestRayRegions(pointer, isPointerMove)) {
			candidates = candidates.filter((c: any) => {
				return !_rayHits.has(c) && !_raySkipped.has(c);
			});
			candidates = _rayRegions.slice().reverse().concat(candidates);
		}

		// add the main game viewport to the list of candidates
		candidates = candidates.concat([_app.viewport]);

		// A move first tells the regions it took the pointer out of, as a
		// browser does: told after another region was entered, a region left
		// could undo what that one did (a tooltip a slot sets when entered and
		// clears when left, the pointer going from one slot to the slot drawn
		// over it). What they return neither stops the walk below nor covers
		// what the pointer is over now, which they are not.
		if (isPointerMove) {
			for (let c = candidates.length - 1; c >= 0; c--) {
				const candidate = candidates[c];
				const handlers = eventHandlers.get(candidate);
				if (
					handlers !== undefined &&
					candidate.isKinematic !== true &&
					handlers.pointerId === pointer.pointerId &&
					!placePointer(
						handlers.region,
						pointer,
						absoluteWorldX,
						absoluteWorldY,
					)
				) {
					handlers.pressed.delete(pointer.pointerId);
					hold(handlers);
					triggerEvent(
						handlers,
						findActiveEvent(activeEventList, POINTER_LEAVE),
						pointer,
						null,
					);
				}
			}
		}

		// set once something above has consumed a move: everything left in the
		// walk is drawn under it, so the pointer is no longer theirs
		let occluded = false;

		for (
			let c = candidates.length, candidate;
			c--, (candidate = candidates[c]);
		) {
			if (eventHandlers.has(candidate) && candidate.isKinematic !== true) {
				const handlers = eventHandlers.get(candidate)!;
				const eventInBounds = placePointer(
					handlers.region,
					pointer,
					absoluteWorldX,
					absoluteWorldY,
				);

				// Covered by whatever consumed the move above. Being inside its
				// own bounds is no longer what decides it, so release the
				// pointer the same way moving out of bounds would: a region
				// left holding one it cannot see stays in its hover state until
				// the pointer happens to leave its bounds entirely, which is
				// how a button half under a panel stayed lit while the pointer
				// sat on the panel.
				if (occluded) {
					handlers.pressed.delete(pointer.pointerId);
					hold(handlers);
					if (handlers.pointerId === pointer.pointerId) {
						// the pointer is over something else: nothing on this one
						pointer.hit3d = null;
						triggerEvent(
							handlers,
							findActiveEvent(activeEventList, POINTER_LEAVE),
							pointer,
							null,
						);
					}
					continue;
				}

				switch (pointer.type) {
					case POINTER_MOVE[0]:
					case POINTER_MOVE[1]:
					case POINTER_MOVE[2]:
					case POINTER_MOVE[3]:
						// moved out of bounds: its press no longer counts here
						if (!eventInBounds) {
							handlers.pressed.delete(pointer.pointerId);
							hold(handlers);
						}
						// moved out of bounds: trigger the POINTER_LEAVE callbacks
						if (handlers.pointerId === pointer.pointerId && !eventInBounds) {
							if (
								triggerEvent(
									handlers,
									findActiveEvent(activeEventList, POINTER_LEAVE),
									pointer,
									null,
								)
							) {
								handled = true;
								break;
							}
						}
						// no pointer & moved inside of bounds: trigger the POINTER_ENTER callbacks
						else if (handlers.pointerId === null && eventInBounds) {
							if (
								triggerEvent(
									handlers,
									findActiveEvent(activeEventList, POINTER_ENTER),
									pointer,
									pointer.pointerId!,
								)
							) {
								handled = true;
								break;
							}
						}

						// trigger the POINTER_MOVE callbacks
						if (
							eventInBounds &&
							triggerEvent(handlers, pointer.type, pointer, pointer.pointerId!)
						) {
							handled = true;
							break;
						}
						break;

					case POINTER_UP[0]:
					case POINTER_UP[1]:
					case POINTER_UP[2]:
					case POINTER_UP[3]: {
						// pointer defined & inside of bounds: trigger the POINTER_UP callback.
						// The region keeps the pointer: the press is over, but the
						// pointer is still over it, so moving away still leaves it and
						// moving on over it does not enter it again. A legacy
						// `touchend` is the exception: a lifted finger is over nothing,
						// and touch events send no leave after it, so it leaves here.
						// A pointer pressed on it is released here as well after
						// another one took `pointerId`, which then keeps it.
						const ours = handlers.pointerId === pointer.pointerId;
						const pressed = handlers.pressed.delete(pointer.pointerId);
						hold(handlers);
						if ((ours || pressed) && eventInBounds) {
							const lifted = pointer.type === POINTER_UP[2];
							let keep = handlers.pointerId;
							if (ours) {
								keep = lifted ? null : (pointer.pointerId ?? null);
							}
							// trigger the corresponding callback
							let stop = triggerEvent(handlers, pointer.type, pointer, keep);
							if (pressed && endClick(handlers, pointer)) {
								stop =
									triggerEvent(handlers, DOUBLE_CLICK, pointer, keep) || stop;
							}
							if (lifted && ours) {
								triggerEvent(
									handlers,
									findActiveEvent(activeEventList, POINTER_LEAVE),
									pointer,
									null,
								);
							}
							if (stop) {
								handled = true;
								break;
							}
						}
						break;
					}

					case POINTER_CANCEL[0]:
					case POINTER_CANCEL[1]:
					case POINTER_CANCEL[2]:
					case POINTER_CANCEL[3]: {
						// pointer defined: trigger the POINTER_CANCEL callback, then
						// leave: a cancelled pointer is gone, and the region forgets it
						// here, so the browser's own leave after it would not reach it.
						// A pointer pressed on it is cancelled here as well after
						// another one took `pointerId`, which then keeps it.
						const ours = handlers.pointerId === pointer.pointerId;
						const pressed = handlers.pressed.delete(pointer.pointerId);
						hold(handlers);
						if (ours || pressed) {
							const stop = triggerEvent(
								handlers,
								pointer.type,
								pointer,
								ours ? null : handlers.pointerId,
							);
							if (ours) {
								triggerEvent(
									handlers,
									findActiveEvent(activeEventList, POINTER_LEAVE),
									pointer,
									null,
								);
							}
							if (stop) {
								handled = true;
								break;
							}
						}
						break;
					}

					default:
						// event inside of bounds: trigger the POINTER_DOWN or WHEEL callback
						if (eventInBounds) {
							if (POINTER_DOWN.includes(pointer.type)) {
								handlers.pressed.add(pointer.pointerId);
								startClick(handlers, pointer);
								hold(handlers);
								// a press takes the pointer for a region waiting
								// for its release, even with no callback for the
								// press itself (taken for any other region, the
								// pointer would leave one it never entered)
								if (listensForRelease(handlers)) {
									handlers.pointerId = pointer.pointerId ?? null;
									hold(handlers);
								}
							}
							// trigger the corresponding callback
							if (
								triggerEvent(
									handlers,
									pointer.type,
									pointer,
									pointer.pointerId!,
								)
							) {
								handled = true;
								break;
							}
						}
						break;
				}
			}
			if (handled) {
				if (!isPointerMove) {
					// stop iterating through this list of candidates
					break;
				}
				// a move still has to reach the regions underneath, not to
				// offer them the event but to take it away from them
				occluded = true;
			}
		}
	}
	return handled;
}

/**
 * translate event coordinates
 * @ignore
 * @internal
 */
function normalizeEvent(originalEvent: any): Pointer[] {
	let _pointer: Pointer;

	// PointerEvent or standard Mouse event
	if (device.touchEvent && originalEvent.changedTouches) {
		// iOS/Android Touch event
		for (let i = 0, l = originalEvent.changedTouches.length; i < l; i++) {
			const touchEvent = originalEvent.changedTouches[i];
			_pointer = T_POINTERS.pop()!;
			// Without a DOM there is no page to scroll, so page and client
			// coordinates are the same, and a runtime may only report the
			// client ones: nx.js's touches have no `pageX` / `pageY` at all,
			// which read as (0, 0) for every finger.
			const noPage = !hasDOM();
			_pointer.setEvent(
				originalEvent,
				noPage ? touchEvent.clientX : touchEvent.pageX,
				noPage ? touchEvent.clientY : touchEvent.pageY,
				touchEvent.clientX,
				touchEvent.clientY,
				touchEvent.identifier,
			);
			normalizedEvents.push(_pointer);
		}
	} else {
		// Mouse or PointerEvent
		_pointer = T_POINTERS.pop()!;
		_pointer.setEvent(
			originalEvent,
			originalEvent.pageX,
			originalEvent.pageY,
			originalEvent.clientX,
			originalEvent.clientY,
			originalEvent.pointerId,
		);
		normalizedEvents.push(_pointer);
	}

	// if event.isPrimary is defined and false, return
	if (originalEvent.isPrimary === false) {
		return normalizedEvents;
	}

	// else use the first entry to simulate mouse event: its event state only.
	// The button bindings (`bind`, set by bindPointer) belong to the global
	// pointer: every pooled pointer has its own empty list, which would
	// otherwise replace them on each event.
	normalizedEvents[0].isPrimary = true;
	const bind = pointer.bind;
	Object.assign(pointer, normalizedEvents[0]);
	pointer.bind = bind;

	return normalizedEvents;
}

/**
 * the pointer handed to the global {@link POINTERUP} / {@link POINTERCANCEL}
 * broadcast: its own, not the pooled ones the dispatcher hands out and takes
 * back, nor the shared `pointer` whose state the dispatcher keeps
 * @ignore
 */
let releasePointer: Pointer | undefined;

/**
 * Broadcast a release, or a cancel, wherever it happened. Listened for on the
 * window, in the capture phase: the canvas only hears a mouse released over
 * it, and a page script stopping the event on its way must not hide it.
 * @ignore
 * @internal
 */
function onGlobalRelease(e: Event): void {
	const name = POINTER_CANCEL.includes(e.type) ? POINTERCANCEL : POINTERUP;
	releasePointer ??= new Pointer();
	const touches = (e as TouchEvent).changedTouches as TouchList | undefined;
	if (touches !== undefined) {
		// one broadcast per finger lifted
		for (let i = 0; i < touches.length; i++) {
			const touch = touches[i];
			releasePointer.setEvent(
				e,
				hasDOM() ? touch.pageX : touch.clientX,
				hasDOM() ? touch.pageY : touch.clientY,
				touch.clientX,
				touch.clientY,
				touch.identifier,
			);
			emitRelease(name, releasePointer);
		}
		return;
	}
	const me = e as MouseEvent;
	releasePointer.setEvent(
		e,
		me.pageX,
		me.pageY,
		me.clientX,
		me.clientY,
		(e as PointerEvent).pointerId ?? 1,
	);
	emitRelease(name, releasePointer);
}

/**
 * Emit one release broadcast, in screen coordinates as POINTERMOVE is.
 * @ignore
 */
function emitRelease(
	name: typeof POINTERUP | typeof POINTERCANCEL,
	released: Pointer,
): void {
	released.gameX = released.gameLocalX = released.gameScreenX;
	released.gameY = released.gameLocalY = released.gameScreenY;
	emit(name, released);
}

/**
 * mouse/touch/pointer event management (move)
 * @ignore
 * @internal
 */
function onMoveEvent(e: Event): void {
	// dispatch mouse event to registered object
	dispatchEvent(normalizeEvent(e));
	// do not prevent default on moveEvent :
}

/**
 * mouse/touch/pointer event management (start/down, end/up)
 * @ignore
 * @internal
 */
function onPointerEvent(e: Event): void {
	// normalize eventTypes
	normalizeEvent(e);

	// remember/use the first "primary" normalized event for pointer.bind
	const button = normalizedEvents[0].button;

	// dispatch event to registered objects
	const handled = dispatchEvent(normalizedEvents);
	if (POINTER_DOWN.includes(e.type)) {
		pressTaken = handled;
	}
	if (handled || e.type === "wheel") {
		// always preventDefault for wheel event (?legacy code/behavior?)
		if (preventDefault) {
			e.preventDefault();
		}
	}

	const keycode = pointer.bind[button];

	// check if mapped to a key. Not on a wheel turn: a wheel event always
	// reports the main button, pressed or not, and would release its key
	if (keycode && e.type !== WHEEL[0]) {
		triggerKeyEvent(keycode, POINTER_DOWN.includes(e.type), button + 1);
	}
}

/*
 * PUBLIC STUFF
 */

/**
 * the default target element for pointer events (usually the canvas element in which the game is rendered)
 */
export let pointerEventTarget: EventTarget | null = null;

/**
 * Pointer information (current position and size)
 */
export const pointer: Pointer = new Pointer(0, 0, 1, 1);

/**
 * indicates if the pointer is currently locked
 */
export let locked: boolean = false;

/**
 * time interval for event throttling in milliseconds<br>
 * default value : "1000/me.timer.maxfps" ms<br>
 * set to 0 ms to disable the feature
 */
export let throttlingInterval: number | undefined;

/**
 * the longest time between the two presses of a `"dblclick"`, in milliseconds.
 *
 * Read-only: change it with {@link input.setDoubleClickTime}.
 * @default 500
 * @see input.setDoubleClickTime
 */
export let doubleClickTime: number = 500;

/**
 * Set how much time a player has for a double click, or a double tap, from the
 * first press to the second. It is for the whole game, and can be changed at any
 * time.
 * @param value - the time, in milliseconds (500 by default)
 * @example
 * // only quick double taps
 * input.setDoubleClickTime(300);
 * input.registerPointerEvent("dblclick", card, () => {
 *     card.play();
 * });
 */
export function setDoubleClickTime(value: number): void {
	doubleClickTime = value;
}

/**
 * return true if there are pending pointer events in the queue
 * @returns true if there are pending events
 */
export function hasActiveEvents(): boolean {
	return normalizedEvents.length > 0;
}

/**
 * return true if there are register pointer events
 * @see {@link registerPointerEvent}
 * @returns true if there are pending events
 */
export function hasRegisteredEvents(): boolean {
	return eventHandlers.size > 0;
}

/**
 * Translate the specified x and y values from the global (absolute)
 * coordinate to local (viewport) relative coordinate.
 * @param x - the global x coordinate to be translated.
 * @param y - the global y coordinate to be translated.
 * @param v - an optional vector object where to set the translated coordinates
 * @returns A vector object with the corresponding translated coordinates
 * @example
 * onMouseEvent : function (pointer) {
 *    // convert the given into local (viewport) relative coordinates
 *    let pos = me.input.globalToLocal(pointer.clientX, pointer.clientY);
 *    // do something with pos !
 * };
 */
export function globalToLocal(x: number, y: number, v?: Vector2d): Vector2d {
	v = v || vector2dPool.get();
	const rect = device.getElementBounds(_app.renderer.getCanvas());
	// the ratio `scaleRatio` was built with, so that the two cancel out: the
	// canvas's CSS size is its backing size times the fit factor alone, and
	// the live ratio changes with browser zoom or another screen without it
	const pixelRatio = device.devicePixelRatio;
	x -= rect.left + (globalThis.pageXOffset || 0);
	y -= rect.top + (globalThis.pageYOffset || 0);
	const scale = _app.renderer.scaleRatio;
	if (scale.x !== 1.0 || scale.y !== 1.0) {
		x /= scale.x;
		y /= scale.y;
	}
	return v.set(x * pixelRatio, y * pixelRatio);
}

/**
 * enable/disable all gestures on the given element.<br>
 * by default melonJS will disable browser handling of all panning and zooming gestures.
 * @see {@link https://developer.mozilla.org/en-US/docs/Web/CSS/touch-action}
 * @param element - the HTML element to configure
 * @param value - the touch-action CSS value
 */
export function setTouchAction(
	element: HTMLCanvasElement,
	value?: string,
): void {
	// a canvas with no `style` (nx.js's `screen`) has no browser gestures
	// to disable
	const style = (element as { style?: CSSStyleDeclaration }).style;
	if (style) {
		style["touch-action" as any] = value || "none";
	}
}

/**
 * Associate a pointer event to a keycode<br>
 * Left button -- 0
 * Middle button -- 1
 * Right button -- 2
 * @param args - button and/or keyCode
 * @example
 * // enable the keyboard
 * me.input.bindKey(me.input.KEY.X, "shoot");
 * // map the left button click on the X key (default if the button is not specified)
 * me.input.bindPointer(me.input.KEY.X);
 * // map the right button click on the X key
 * me.input.bindPointer(me.input.pointer.RIGHT, me.input.KEY.X);
 */
export function bindPointer(...args: number[]): void {
	const button = args.length < 2 ? pointer.LEFT : args[0];
	const keyCode = args.length < 2 ? args[0] : args[1];

	// make sure the mouse is initialized
	enablePointerEvent();

	// throw an exception if no action is defined for the specified keycode
	if (!getBindingKey(keyCode)) {
		throw new Error(`no action defined for keycode ${keyCode}`);
	}
	// map the mouse button to the keycode
	pointer.bind[button] = keyCode;
}

/**
 * unbind the defined keycode
 * @param button - (accordingly to W3C values : 0,1,2 for left, middle and right buttons)
 * @example
 * me.input.unbindPointer(me.input.pointer.LEFT);
 */
export function unbindPointer(button?: number): void {
	// clear the event status
	pointer.bind[typeof button === "undefined" ? pointer.LEFT : button] = null;
}

/**
 * allows registration of event listeners on the object target. <br>
 * melonJS will pass a me.Pointer object to the defined callback.
 *
 * Regions under the pointer are asked in the order they are drawn, topmost
 * first, and the walk continues downwards until a callback returns `false`.
 * Depth is resolved per container, so a child's `pos.z` orders it among its
 * siblings only and a cross-container pair is decided at the common ancestor,
 * matching what is drawn on top. `app.viewport` is asked BEFORE all of them
 * rather than as a fallback, so a callback registered on it should not return
 * `false` unless it means to swallow every pointer event in the game.
 * @see Pointer
 * @see {@link http://www.w3.org/TR/pointerevents/#list-of-pointer-events | W3C Pointer Event list}
 * @param eventType - The event type for which the object is registering <br>
 * melonJS currently supports: <br>
 * <ul>
 *   <li><code>"pointermove"</code></li>
 *   <li><code>"pointerdown"</code></li>
 *   <li><code>"pointerup"</code></li>
 *   <li><code>"pointerenter"</code></li>
 *   <li><code>"pointerover"</code></li>
 *   <li><code>"pointerleave"</code></li>
 *   <li><code>"pointercancel"</code></li>
 *   <li><code>"wheel"</code></li>
 *   <li><code>"dblclick"</code>: two quick clicks, or taps, on the region. It comes
 * with the second release, after both presses and releases. See
 * {@link input.setDoubleClickTime} for the time between them</li>
 * </ul>
 * @param region - a shape representing the region to register on
 * @param callback - methods to be called when the event occurs.
 * Returning `false` from the defined callback will prevent the event to be propagated to other objects
 * @example
 *  // onActivate function
 *  onActivateEvent: function () {
 *     // register on the 'pointerdown' event
 *     me.input.registerPointerEvent('pointerdown', this, (e) => this.pointerDown(e));
 *  },
 *
 *  // pointerDown event callback
 *  pointerDown: function (pointer) {
 *    // do something
 *    ....
 *    // don"t propagate the event to other objects
 *    return false;
 *  },
 * @example
 * // a double click, or a double tap, on a card plays it
 * input.registerPointerEvent("dblclick", card, () => {
 *     card.play();
 * });
 */
export function registerPointerEvent(
	eventType: string,
	region: any,
	callback: (pointer: Pointer) => boolean | void,
): void {
	// make sure the mouse/touch events are initialized
	enablePointerEvent();

	const eventTypes = callbackNames(eventType);

	if (typeof region === "undefined") {
		throw new Error(
			`registerPointerEvent: region for ${String(region)} event is undefined `,
		);
	}

	// register the event
	if (!eventHandlers.has(region)) {
		eventHandlers.set(region, {
			region: region,
			callbacks: {},
			pointerId: null,
			pressed: new Set(),
		});
	}

	// allocate array if not defined
	const handlers = eventHandlers.get(region)!;
	for (let i = 0; i < eventTypes.length; i++) {
		const eventType = eventTypes[i];
		if (handlers.callbacks[eventType]) {
			handlers.callbacks[eventType].push(callback);
		} else {
			handlers.callbacks[eventType] = [callback];
		}
	}
}

/**
 * allows the removal of event listeners from the object target.
 * @see {@link http://www.w3.org/TR/pointerevents/#list-of-pointer-events|W3C Pointer Event list}
 * @param eventType - The event type for which the object was registered. See {@link input.registerPointerEvent}
 * @param region - the registered region to release for this event
 * @param callback - if specified unregister the event only for the specific callback
 * @example
 * // release the registered region on the 'pointerdown' event
 * me.input.releasePointerEvent('pointerdown', this);
 */
export function releasePointerEvent(
	eventType: string,
	region: any,
	callback?: (pointer: Pointer) => boolean | void,
): void {
	// convert to supported event type if pointerEvent not natively supported
	const eventTypes = callbackNames(eventType);

	const handlers = eventHandlers.get(region);
	if (typeof handlers !== "undefined") {
		for (let i = 0; i < eventTypes.length; i++) {
			const eventType = eventTypes[i];
			if (handlers.callbacks[eventType]) {
				if (typeof callback !== "undefined") {
					remove(handlers.callbacks[eventType], callback);
				} else {
					while (handlers.callbacks[eventType].length > 0) {
						handlers.callbacks[eventType].pop();
					}
				}
				// free the array if empty
				if (handlers.callbacks[eventType].length === 0) {
					delete handlers.callbacks[eventType];
				}
			}
		}
		if (Object.keys(handlers.callbacks).length === 0) {
			eventHandlers.delete(region);
			_holding.delete(region);
		}
	}
}

/**
 * allows the removal of all registered event listeners from the object target.
 * @param region - the registered region to release event from
 * @example
 * // release all registered event on the
 * me.input.releaseAllPointerEvents(this);
 */
export function releaseAllPointerEvents(region: any): void {
	if (eventHandlers.has(region)) {
		for (let i = 0; i < pointerEventList.length; i++) {
			releasePointerEvent(pointerEventList[i], region);
		}
		releasePointerEvent(DOUBLE_CLICK, region);
	}
}

/**
 * request for the pointer to be locked on the parent DOM element.
 * (Must be called in a click event or an event that requires user interaction)
 * @returns return true if the request was successfully submitted
 * @example
 * // register on the pointer lock change event
 * event.on(event.POINTERLOCKCHANGE, (locked)=> {
 *     console.log("pointer lock: " + locked);
 * });
 * // request for pointer lock
 * me.input.requestPointerLock();
 */
export function requestPointerLock(): boolean {
	if (device.hasPointerLockSupport) {
		const element = _app.getParentElement();
		void element.requestPointerLock();
		return true;
	}
	return false;
}

/**
 * Initiates an exit from pointer lock state
 * @returns return true if the request was successfully submitted
 */
export function exitPointerLock(): boolean {
	if (device.hasPointerLockSupport) {
		globalThis.document.exitPointerLock();
		return true;
	}
	return false;
}
