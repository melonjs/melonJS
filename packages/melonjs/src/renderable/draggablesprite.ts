import { Vector2d } from "../math/vector2d.ts";
import { follow, letGo, listenForDrag, pickUp } from "./drag.ts";
import Sprite from "./sprite.js";

/**
 * A {@link Sprite} the player picks up and moves, with the mouse or a finger: a
 * card, a puzzle piece, an item of an inventory. It takes the settings of a
 * sprite and does all one does, such as its animations, and is dragged as a
 * {@link Draggable} is.
 *
 * It is let go wherever the pointer comes up, and every {@link DropTarget} it
 * then lies on is told. With several fingers on the screen, each one moves the
 * sprite it picked up. Of several that overlap, a press picks up the top one,
 * and what lies under it does not hear that press.
 *
 * Override {@link DraggableSprite#dragStart} to decide whether it can be picked
 * up, and {@link DraggableSprite#dragEnd} to send it back to its place.
 *
 * As with any sprite, `pos` is where its anchor point is, the center by default,
 * and what the pointer touches follows its size and its rotation.
 * @see Draggable
 * @see DropTarget
 * @category Game Objects
 * @example
 * // a card that grows in the hand, and glides back to its place
 * class Card extends DraggableSprite {
 *     constructor(x, y, atlas, name) {
 *         super(x, y, { image: atlas, region: name });
 *         this.home = { x, y };
 *     }
 *
 *     dragStart(pointer) {
 *         this.parentApp.world.moveToTop(this);
 *         this.scale(1.1);
 *         return super.dragStart(pointer);
 *     }
 *
 *     dragEnd(pointer) {
 *         this.currentTransform.identity();
 *         new Tween(this.pos).to(this.home, { duration: 250 }).start();
 *         return super.dragEnd(pointer);
 *     }
 * }
 *
 * app.world.addChild(new Card(200, 300, atlas, "queen_hearts"));
 */
export class DraggableSprite extends Sprite {
	/** whether it is being dragged */
	dragging: boolean;
	/** the id of the pointer dragging it, `null` when there is none */
	dragId: any;
	/** where it was grabbed, from its own position */
	grabOffset: Vector2d;
	/** @ignore */
	readonly _stopListening: () => void;

	/**
	 * @param x - the x coordinate of its anchor point, the center by default
	 * @param y - the y coordinate of its anchor point, the center by default
	 * @param settings - the settings of a {@link Sprite}: its `image`, its
	 * `region` in a {@link TextureAtlas}, its `anchorPoint`...
	 */
	constructor(
		x: number,
		y: number,
		settings: ConstructorParameters<typeof Sprite>[2],
	) {
		super(x, y, settings);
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
	 * @returns false if the sprite is being dragged
	 */
	dragStart(e: any): boolean | undefined {
		return pickUp(this, e);
	}

	/**
	 * Called when the pointer that holds it moves.
	 * @param e - the pointer event
	 */
	dragMove(e: any) {
		follow(this, e);
	}

	/**
	 * Called when it is let go, or when the browser took the pointer away. The
	 * {@link DropTarget#drop} of a target it lies on may come before or after.
	 * @param _e - the pointer that let it go
	 * @returns false if the sprite stopped being dragged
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
