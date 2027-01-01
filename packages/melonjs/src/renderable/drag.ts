import * as input from "./../input/input.ts";
import type Pointer from "../input/pointer.ts";
import {
	DRAGEND,
	DRAGSTART,
	emit,
	off,
	on,
	POINTERCANCEL,
	POINTERMOVE,
	POINTERUP,
} from "../system/event.ts";
import type { Draggable } from "./draggable.ts";

// How an object is dragged: shared by `Draggable` and `DraggableSprite`, which
// have the same members and differ only in what they draw. A `Draggable` below
// is either of them.

/**
 * Whether a pointer is the one dragging an object: with several fingers on the
 * screen, the others move and lift too.
 * @param object - the object
 * @param e - the pointer event
 * @returns false for another pointer than the one that started the drag, and
 * for any pointer while the object is not dragged
 * @ignore
 */
function isDraggedBy(object: Draggable, e: any): boolean {
	return (
		object.dragging && (object.dragId === null || e.pointerId === object.dragId)
	);
}

/**
 * Say that the drag is over, with the pointer's `gameX` and `gameY` in the
 * world for an object in the world, as in its `dragStart`. The release is
 * shared with everyone who listens for it, in screen coordinates: it is given
 * back as it came.
 * @param object - the object let go
 * @param e - the pointer that let it go
 * @ignore
 */
function emitDragEnd(object: Draggable, e: Pointer) {
	const { gameX, gameY } = e;
	if (!object.isFloating) {
		e.gameX = e.gameWorldX;
		e.gameY = e.gameWorldY;
	}
	emit(DRAGEND, e, object);
	e.gameX = gameX;
	e.gameY = gameY;
}

/**
 * Call the `dragStart()`, `dragMove()` and `dragEnd()` of an object as it is
 * pressed, moved and let go, and tell everyone with the `DRAGSTART` and
 * `DRAGEND` events.
 * @param object - the object
 * @returns what stops it, for when the object is destroyed
 * @ignore
 */
export function listenForDrag(object: Draggable): () => void {
	input.registerPointerEvent("pointerdown", object, (e) => {
		emit(DRAGSTART, e, object);
		// what lies under it is not pressed too, unless it let the press go
		return !object.dragging;
	});

	const handlePointerMove = (e: Pointer) => {
		if (isDraggedBy(object, e)) {
			object.dragMove(e);
		}
	};

	// the release heard anywhere, not the one on this object: that one is
	// missed under something drawn over it, or outside the canvas
	const handleRelease = (e: Pointer) => {
		if (isDraggedBy(object, e)) {
			emitDragEnd(object, e);
		}
	};

	const handleDragStart = (e: unknown, draggable: Draggable) => {
		if (draggable === object) {
			object.dragStart(e);
		}
	};

	const handleDragEnd = (e: unknown, draggable: Draggable) => {
		if (draggable === object) {
			object.dragEnd(e);
		}
	};

	on(POINTERMOVE, handlePointerMove);
	on(POINTERUP, handleRelease);
	on(POINTERCANCEL, handleRelease);
	on(DRAGSTART, handleDragStart);
	on(DRAGEND, handleDragEnd);

	return () => {
		off(POINTERMOVE, handlePointerMove);
		off(POINTERUP, handleRelease);
		off(POINTERCANCEL, handleRelease);
		off(DRAGSTART, handleDragStart);
		off(DRAGEND, handleDragEnd);
		input.releasePointerEvent("pointerdown", object);
	};
}

/**
 * Put an object in the hand of a pointer.
 * @param object - the object
 * @param e - the pointer that pressed it
 * @returns false if that changed who drags it
 * @ignore
 */
export function pickUp(object: Draggable, e: any): boolean | undefined {
	// a second finger on it takes the drag over, from where it touches
	if (!isDraggedBy(object, e)) {
		object.dragging = true;
		object.dragId = e.pointerId ?? null;
		object.grabOffset.set(e.gameX, e.gameY);
		object.grabOffset.sub(object.pos);
		return false;
	}
}

/**
 * Move an object with the pointer that drags it.
 * @param object - the object
 * @param e - the pointer event
 * @ignore
 */
export function follow(object: Draggable, e: any) {
	if (object.dragging) {
		// the global move carries screen coordinates in `gameX`; the grab was
		// measured in world ones for an object in the world (`gameX` still
		// serves an event made by hand without them)
		const x = (object.isFloating ? e.gameScreenX : e.gameWorldX) ?? e.gameX;
		const y = (object.isFloating ? e.gameScreenY : e.gameWorldY) ?? e.gameY;
		object.pos.set(x, y, object.pos.z);
		object.pos.sub(object.grabOffset);
	}
}

/**
 * Take an object out of the hand of its pointer.
 * @param object - the object
 * @returns false if it was dragged
 * @ignore
 */
export function letGo(object: Draggable): boolean | undefined {
	if (object.dragging) {
		object.dragging = false;
		object.dragId = null;
		return false;
	}
}
