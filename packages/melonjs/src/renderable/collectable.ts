import { polygonPool } from "../geometries/polygon.ts";
import { vector2dPool } from "../math/vector2d.ts";
import { collision } from "./../physics/collision.ts";
import { resolveAnchorPoint } from "./anchorPoint.ts";
import Sprite from "./sprite.js";

/**
 * a basic collectable helper class for immovable object (e.g. a coin)
 * @category Game Objects
 */
export default class Collectable extends Sprite {
	/** set from the settings a level gives */
	declare type: any;
	declare bodyDef: {
		type: string;
		shapes: any[];
		collisionType: number;
		collisionMask: number;
		isSensor: boolean;
	};
	declare name: any;
	id: any;

	/**
	 * @param x - the x coordinates of the collectable
	 * @param y - the y coordinates of the collectable
	 * @param settings - See {@link Sprite}
	 * @param [settings.shapes] - collision shape(s), by default the sprite's rectangle
	 * @param [settings.anchorPoint={x:0,y:0}] - anchor point (note the backward-compatible `(0, 0)` default, unlike Sprite's centered one). Also accepts the named presets `"center"`, `"top"`, `"bottom"`, `"left"`, `"right"`, `"top-left"`, `"top-right"`, `"bottom-left"`, `"bottom-right"`.
	 */
	constructor(
		x: number,
		y: number,
		settings: Partial<ConstructorParameters<typeof Sprite>[2]> & {
			type?: string;
			id?: number | string;
			shapes?: object | object[];
		},
	) {
		// call the super constructor
		super(x, y, settings as ConstructorParameters<typeof Sprite>[2]);

		this.name = settings.name;
		this.type = settings.type;
		this.id = settings.id;

		// add and configure the physic body
		let shape: unknown = settings.shapes;
		if (typeof shape === "undefined") {
			shape = polygonPool.get(0, 0, [
				vector2dPool.get(0, 0),
				vector2dPool.get(this.width, 0),
				vector2dPool.get(this.width, this.height),
				vector2dPool.get(0, this.height),
			]);
		}
		// declarative body — adapter-portable, auto-registered on addChild.
		// `isSensor: true` matches the documented intent ("immovable
		// object, picked up on overlap"): collision events still fire so
		// the pickup callback runs, but the solver does not physically
		// push the player away. Under the builtin adapter this is a
		// no-op for Collectable subclasses that don't define
		// `onCollision` (the SAT detector already skipped push-out);
		// under Matter it is required — matter's solver always resolves
		// contacts unless a body is flagged as a sensor.
		this.bodyDef = {
			type: "static",
			shapes: Array.isArray(shape) ? shape : [shape],
			collisionType: collision.types.COLLECTABLE_OBJECT,
			// by default only collides with PLAYER_OBJECT
			collisionMask: collision.types.PLAYER_OBJECT,
			isSensor: true,
		};

		// Update anchorPoint
		if (settings.anchorPoint) {
			const anchor = resolveAnchorPoint(settings.anchorPoint, "Collectable", {
				x: 0,
				y: 0,
			});
			this.anchorPoint.set(anchor.x, anchor.y);
		} else {
			// for backward compatibility
			this.anchorPoint.set(0, 0);
		}
	}
}
