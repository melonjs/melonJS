import * as input from "./../input/input.ts";
import type Pointer from "../input/pointer.ts";
import { Vector2d } from "../math/vector2d.ts";
import Renderable from "./../renderable/renderable.js";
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

/**
 * An object the player picks up and moves, with the mouse or a finger: a card,
 * a puzzle piece, an item of an inventory. It draws nothing by itself: give it
 * a `draw()`.
 *
 * It is let go wherever the pointer comes up, and every {@link DropTarget} it
 * then lies on is told. With several fingers on the screen, each one moves the
 * object it picked up. Of several that overlap, a press picks up the top one,
 * and what lies under it does not hear that press.
 *
 * Override {@link Draggable#dragStart} to decide whether it can be picked up,
 * and {@link Draggable#dragEnd} to send it back to its place.
 * @see DropTarget
 * @category Game Objects
 * @example
 * class Card extends Draggable {
 *     home = { x: this.pos.x, y: this.pos.y };
 *
 *     dragStart(pointer) {
 *         if (!this.faceUp) {
 *             return;   // not picked up: the press goes to what lies under it
 *         }
 *         this.parentApp.world.moveToTop(this);
 *         return super.dragStart(pointer);
 *     }
 *
 *     // back to its place, unless a drop target gave it another one
 *     dragEnd(pointer) {
 *         this.settle(this.home.x, this.home.y);
 *         return super.dragEnd(pointer);
 *     }
 *
 *     settle(x, y) {
 *         this.home = { x, y };
 *         this.glide?.stop();
 *         this.glide = new Tween(this.pos).to({ x, y }, { duration: 250 }).start();
 *     }
 *
 *     draw(renderer) {
 *         renderer.setColor("#f4f4f4");
 *         renderer.fillRect(this.pos.x, this.pos.y, this.width, this.height);
 *     }
 * }
 */
export class Draggable extends Renderable {
	/** whether it is being dragged */
	dragging: boolean;
	/** the id of the pointer dragging it, `null` when there is none */
	dragId: any;
	/** where it was grabbed, from its own position */
	grabOffset: Vector2d;
	handlePointerMove!: (e: any) => void;
	private handleRelease!: (e: Pointer) => void;
	handleDragStart!: (e: any, draggable: any) => void;
	handleDragEnd!: (e: any, draggable: any) => void;

	/**
	 * @param x - the x coordinates of the draggable object
	 * @param y - the y coordinates of the draggable object
	 * @param width - draggable object width
	 * @param height - draggable object height
	 */
	constructor(x: number, y: number, width: number, height: number) {
		super(x, y, width, height);
		this.isKinematic = false;
		this.dragging = false;
		this.dragId = null;
		this.grabOffset = new Vector2d(0, 0);
		this.initEvents();
	}

	/**
	 * Initializes the events the modules needs to listen to
	 * It translates the pointer events to me.events
	 * in order to make them pass through the system and to make
	 * this module testable. Then we subscribe this module to the
	 * transformed events.
	 */
	private initEvents() {
		input.registerPointerEvent("pointerdown", this, (e) => {
			emit(DRAGSTART, e, this);
			// what lies under it is not pressed too, unless it let the press go
			return !this.dragging;
		});

		this.handlePointerMove = (e) => {
			if (this._isDraggedBy(e)) {
				this.dragMove(e);
			}
		};

		// the release heard anywhere, not the one on this object: that one is
		// missed under something drawn over it, or outside the canvas
		this.handleRelease = (e) => {
			if (this._isDraggedBy(e)) {
				this._emitDragEnd(e);
			}
		};

		this.handleDragStart = (e, draggable) => {
			if (draggable === this) {
				this.dragStart(e);
			}
		};

		this.handleDragEnd = (e, draggable) => {
			if (draggable === this) {
				this.dragEnd(e);
			}
		};

		on(POINTERMOVE, this.handlePointerMove);
		on(POINTERUP, this.handleRelease);
		on(POINTERCANCEL, this.handleRelease);
		on(DRAGSTART, this.handleDragStart);
		on(DRAGEND, this.handleDragEnd);
	}

	/**
	 * Whether a pointer is the one dragging this object: with several fingers
	 * on the screen, the others move and lift too.
	 * @param e - the pointer event
	 * @returns false for another pointer than the one that started the drag,
	 * and for any pointer while the object is not dragged
	 */
	private _isDraggedBy(e: any): boolean {
		return (
			this.dragging && (this.dragId === null || e.pointerId === this.dragId)
		);
	}

	/**
	 * Say that the drag is over, with the pointer's `gameX` and `gameY` in the
	 * world for an object in the world, as in its `dragStart`. The release is
	 * shared with everyone who listens for it, in screen coordinates: it is
	 * given back as it came.
	 * @param e - the pointer let go
	 */
	private _emitDragEnd(e: Pointer) {
		const { gameX, gameY } = e;
		if (!this.isFloating) {
			e.gameX = e.gameWorldX;
			e.gameY = e.gameWorldY;
		}
		emit(DRAGEND, e, this);
		e.gameX = gameX;
		e.gameY = gameY;
	}

	/**
	 * Called when it is pressed, to pick it up. Override it to refuse: return
	 * without calling `super.dragStart(e)`, and the press goes on to what lies
	 * under it.
	 * @param e - the pointer that pressed it
	 * @returns false if the object is being dragged
	 */
	dragStart(e: any): boolean | undefined {
		// a second finger on it takes the drag over, from where it touches
		if (!this._isDraggedBy(e)) {
			this.dragging = true;
			this.dragId = e.pointerId ?? null;
			this.grabOffset.set(e.gameX, e.gameY);
			this.grabOffset.sub(this.pos);
			return false;
		}
	}

	/**
	 * Gets called when the user drags this entity around
	 * @param e - the pointer event
	 */
	dragMove(e: any) {
		if (this.dragging) {
			// the global move carries screen coordinates in `gameX`; the
			// grab was measured in world ones for an object in the world
			// (`gameX` still serves an event made by hand without them)
			const x = (this.isFloating ? e.gameScreenX : e.gameWorldX) ?? e.gameX;
			const y = (this.isFloating ? e.gameScreenY : e.gameWorldY) ?? e.gameY;
			this.pos.set(x, y, this.pos.z);
			this.pos.sub(this.grabOffset);
		}
	}

	/**
	 * Called when it is let go, or when the browser took the pointer away. The
	 * {@link DropTarget#drop} of a target it lies on may come before or after.
	 * @param _e - the pointer that let it go
	 * @returns false if the object stopped being dragged
	 */
	dragEnd(_e?: any): boolean | undefined {
		if (this.dragging) {
			this.dragging = false;
			this.dragId = null;
			return false;
		}
	}

	/**
	 * Destructor
	 * @ignore
	 * @internal
	 */
	override destroy() {
		off(POINTERMOVE, this.handlePointerMove);
		off(POINTERUP, this.handleRelease);
		off(POINTERCANCEL, this.handleRelease);
		off(DRAGSTART, this.handleDragStart);
		off(DRAGEND, this.handleDragEnd);
		input.releasePointerEvent("pointerdown", this);
		super.destroy();
	}
}
