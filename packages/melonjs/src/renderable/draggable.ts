import { Vector2d } from "../math/vector2d.ts";
import { follow, letGo, listenForDrag, pickUp } from "./drag.ts";
import Renderable from "./renderable.js";

/**
 * An object the player picks up and moves, with the mouse or a finger: a card,
 * a puzzle piece, an item of an inventory. It draws nothing by itself: give it
 * a `draw()`, or use a {@link DraggableSprite} for one with a picture.
 *
 * It is let go wherever the pointer comes up, and every {@link DropTarget} it
 * then lies on is told. With several fingers on the screen, each one moves the
 * object it picked up. Of several that overlap, a press picks up the top one,
 * and what lies under it does not hear that press.
 *
 * Override {@link Draggable#dragStart} to decide whether it can be picked up,
 * and {@link Draggable#dragEnd} to send it back to its place.
 * @see DraggableSprite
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
	/** @ignore */
	readonly _stopListening: () => void;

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
		this._stopListening = listenForDrag(this);
	}

	/**
	 * Called when it is pressed, to pick it up. Override it to refuse: return
	 * without calling `super.dragStart(e)`, and the press goes on to what lies
	 * under it.
	 * @param e - the pointer that pressed it
	 * @returns false if the object is being dragged
	 */
	dragStart(e: any): boolean | undefined {
		return pickUp(this, e);
	}

	/**
	 * Gets called when the user drags this entity around
	 * @param e - the pointer event
	 */
	dragMove(e: any) {
		follow(this, e);
	}

	/**
	 * Called when it is let go, or when the browser took the pointer away. The
	 * {@link DropTarget#drop} of a target it lies on may come before or after.
	 * @param _e - the pointer that let it go
	 * @returns false if the object stopped being dragged
	 */
	dragEnd(_e?: any): boolean | undefined {
		return letGo(this);
	}

	/**
	 * Destructor
	 * @ignore
	 * @internal
	 */
	override destroy() {
		this._stopListening();
		super.destroy();
	}
}
