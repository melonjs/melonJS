import * as input from "./../input/input.ts";
import { Vector2d } from "../math/vector2d.ts";
import Renderable from "./../renderable/renderable.js";
import {
	DRAGEND,
	DRAGSTART,
	emit,
	off,
	on,
	POINTERMOVE,
} from "../system/event.ts";

/**
 * A Draggable base object
 * @see DropTarget
 * @category Game Objects
 */
export class Draggable extends Renderable {
	dragging: boolean;
	dragId: any;
	grabOffset: Vector2d;
	handlePointerMove!: (e: any) => void;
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
		});
		// a pointer let go over it while it is not dragged drops nothing
		input.registerPointerEvent("pointerup", this, (e) => {
			if (this.dragging && this._isDraggedBy(e)) {
				emit(DRAGEND, e, this);
			}
		});
		input.registerPointerEvent("pointercancel", this, (e) => {
			if (this.dragging && this._isDraggedBy(e)) {
				emit(DRAGEND, e, this);
			}
		});

		this.handlePointerMove = (e) => {
			if (this._isDraggedBy(e)) {
				this.dragMove(e);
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
		on(DRAGSTART, this.handleDragStart);
		on(DRAGEND, this.handleDragEnd);
	}

	/**
	 * Whether a pointer is the one dragging this object: with several fingers
	 * on the screen, the others move and lift too.
	 * @param e - the pointer event
	 * @returns false for another pointer than the one that started the drag
	 */
	private _isDraggedBy(e: any): boolean {
		return this.dragId === null || e.pointerId === this.dragId;
	}

	/**
	 * Gets called when the user starts dragging the entity
	 * @param e - the pointer event
	 * @returns false if the object is being dragged
	 */
	dragStart(e: any): boolean | undefined {
		// a second finger on it takes the drag over, from where it touches
		if (!this.dragging || !this._isDraggedBy(e)) {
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
	 * Gets called when the user stops dragging the entity
	 * @param _e - the triggering event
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
		off(DRAGSTART, this.handleDragStart);
		off(DRAGEND, this.handleDragEnd);
		input.releasePointerEvent("pointerdown", this);
		input.releasePointerEvent("pointerup", this);
		input.releasePointerEvent("pointercancel", this);
		super.destroy();
	}
}
