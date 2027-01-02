import Renderable from "./../renderable/renderable.js";
import { DRAGEND, on } from "../system/event.ts";
import type { Draggable } from "./draggable.ts";

/**
 * A place to let a {@link Draggable} or a {@link DraggableSprite} go: a slot, a pile of cards, a bin. Its
 * {@link DropTarget#drop} is called with each one let go on it. It draws
 * nothing by itself: give it a `draw()`.
 *
 * Touching it is enough by default. With
 * `setCheckMethod(target.CHECKMETHOD_CONTAINS)` the object must lie wholly
 * inside. One let go over several targets is dropped on each of them: a target
 * that takes it has to leave a sign for the next ones, such as the object's new
 * place.
 * @see Draggable
 * @see DraggableSprite
 * @category Game Objects
 * @example
 * // a slot that takes one card, with the `Card` of {@link Draggable}'s example
 * class Slot extends DropTarget {
 *     drop(card) {
 *         if (!this.card) {
 *             this.card = card;
 *             card.settle(this.pos.x, this.pos.y);
 *         }
 *     }
 * }
 */
export class DropTarget extends Renderable {
	/**
	 * constant for the overlaps method
	 */
	CHECKMETHOD_OVERLAP: string;

	/**
	 * constant for the contains method
	 */
	CHECKMETHOD_CONTAINS: string;

	/**
	 * the checkmethod we want to use
	 * @default "CHECKMETHOD_OVERLAP"
	 */
	checkMethod: string;
	removeDragEndListener: () => void;

	/**
	 * @param x - the x coordinates of the drop target
	 * @param y - the y coordinates of the drop target
	 * @param width - drop target width
	 * @param height - drop target height
	 */
	constructor(x: number, y: number, width: number, height: number) {
		super(x, y, width, height);

		this.isKinematic = false;

		this.CHECKMETHOD_OVERLAP = "overlaps";

		this.CHECKMETHOD_CONTAINS = "contains";

		this.checkMethod = this.CHECKMETHOD_OVERLAP;

		// eslint-disable-next-line @typescript-eslint/unbound-method
		this.removeDragEndListener = on(DRAGEND, this.checkOnMe, this);
	}

	/**
	 * Sets the collision method which is going to be used to check a valid drop
	 * @param checkMethod - the checkmethod (defaults to CHECKMETHOD_OVERLAP)
	 */
	setCheckMethod(checkMethod: string) {
		//  We can improve this check,
		//  because now you can use every method in theory
		if (typeof (this.getBounds() as any)[checkMethod] === "function") {
			this.checkMethod = checkMethod;
		}
	}

	/**
	 * Checks if a dropped entity is dropped on the current entity
	 * @param _e - the triggering event
	 * @param draggable - the draggable object that is dropped
	 */
	checkOnMe(_e: unknown, draggable: Draggable) {
		if (
			draggable &&
			(this.getBounds() as any)[this.checkMethod](draggable.getBounds())
		) {
			// call the drop method on the current entity
			this.drop(draggable);
		}
	}

	/**
	 * Called when a draggable object is let go on this one. Override it to take
	 * the object, or to leave it: its own `dragEnd()` can send it back.
	 * @param _draggable - the object let go
	 */
	drop(_draggable: Draggable) {}

	/**
	 * Destructor
	 * @ignore
	 * @internal
	 */
	override destroy() {
		this.removeDragEndListener();
		super.destroy();
	}
}
