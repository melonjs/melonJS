import type { Box3d } from "../geometries/box3d.ts";
import type { Capsule3d } from "../geometries/capsule3d.ts";
import type { ConvexHull3d } from "../geometries/convexhull3d.ts";
import type { Ellipse } from "../geometries/ellipse.ts";
import type { Polygon } from "../geometries/polygon.ts";
import type { Rect } from "../geometries/rectangle.ts";
import type { Sphere } from "../geometries/sphere.ts";
import type { TriangleMesh3d } from "../geometries/trianglemesh3d.ts";
import type { Quaternion } from "../math/quaternion.ts";
import type { Vector2d } from "../math/vector2d.ts";
import type { Vector3d } from "../math/vector3d.ts";
import type Renderable from "../renderable/renderable.js";
import type { Bounds } from "./bounds.ts";
import type World from "./world.js";

/**
 * Body simulation kind. `static` bodies never move (terrain, walls);
 * `dynamic` bodies are simulated (player, projectiles); `kinematic`
 * bodies are user-positioned but participate in collision (moving
 * platforms, elevators).
 *
 * The planck and Rapier adapters simulate `kinematic` as such. The builtin
 * and matter adapters build a dynamic body, which falls under gravity; for a
 * portable moving platform use `static` and move it with
 * {@link PhysicsAdapter.setPosition}.
 */
export type BodyType = "static" | "dynamic" | "kinematic";

/**
 * Collision shape that a physics body may be composed of.
 *
 * A shape may also carry its own optional collision settings, which refine the
 * body's rather than replacing them — `collisionType`, `collisionMask`,
 * `isTrigger` and `isActive`. See {@link Body#addShape} for the semantics.
 *
 * Adapter support: the builtin, planck and Rapier adapters honour them
 * (planck and Rapier map them onto per-collider filters, which both engines
 * provide natively). The matter
 * adapter does NOT — its `collisionFilter` and `isSensor` belong to a body, not
 * to the parts it is built from, so per-shape values are ignored there, except
 * `isActive: false`, which leaves the shape out of the body.
 *
 * **The 3D shapes need a 3D adapter.** `Box3d`, `Sphere`, {@link Capsule3d},
 * {@link TriangleMesh3d} and {@link ConvexHull3d} have depth. A 3D adapter
 * (`@melonjs/rapier3d-adapter`) builds every one of them exactly. The builtin
 * solver resolves `Box3d`, `Sphere` and an upright `Capsule3d` along Z, a
 * `TriangleMesh3d` against a sphere or a capsule, and stands the bounding
 * `Box3d` in for a `ConvexHull3d`. The matter, planck and Rapier 2D adapters
 * are 2D engines with no depth to resolve, and THROW when handed any of them.
 * They are in this union because a body definition is otherwise portable, not
 * because every adapter accepts them: a 2D game that wants to stay
 * adapter-portable builds its bodies from the planar shapes.
 */
export type BodyShape =
	| Rect
	| Ellipse
	| Polygon
	| Box3d
	| Sphere
	| Capsule3d
	| TriangleMesh3d
	| ConvexHull3d;

/**
 * One overlapping SHAPE pair, passed to the shape-level collision lifecycle
 * hooks (`onShapeCollisionStart`, `onShapeCollisionActive`,
 * `onShapeCollisionEnd`).
 *
 * **Why this exists alongside `CollisionResponse`.** A body may collide with
 * another through several shapes at once. `onCollision` and the
 * `onCollision*` lifecycle report ONE contact per body pair — the one chosen
 * for physical resolution — so a footprint contact can mask a simultaneous
 * hurtbox contact. These hooks report every overlapping pair, without changing
 * which one resolves.
 *
 * **Opt-in.** The detector only enumerates shape pairs when an object declares
 * at least one of these handlers. Declaring none costs nothing.
 *
 * **Supported on every backend.** The builtin detector enumerates shape pairs
 * directly; `@melonjs/planck-adapter`, `@melonjs/matter-adapter` and
 * `@melonjs/rapier2d-adapter` map one melonJS shape onto one native collider
 * and their engines already report contacts per collider pair, so they
 * dispatch these natively. The adapters
 * derive the SAT fields from their `normal` and `depth`, as the builtin
 * defines them: `overlapN` is `-normal`, `overlapV` is `overlapN * depth`, and
 * the Z fields are 0.
 *
 * **Receiver-symmetric**, exactly like `CollisionResponse`: `a` and `shapeA`
 * are always the side whose handler is firing, `b` and `shapeB` the partner.
 *
 * **Do not retain it.** The object is pooled and reused across pairs and
 * frames. Copy anything needed beyond the handler call.
 * @example
 *   onShapeCollisionStart(contact, other) {
 *       // which of MY shapes was hit
 *       if (contact.indexShapeA === HURTBOX && contact.isTrigger) {
 *           this.takeHit(other, contact.normal);
 *       }
 *   }
 */
export interface ShapeCollisionContact {
	/** the renderable whose handler is firing — always `=== this`. */
	a: Renderable;
	/** the partner renderable — always `=== other`. */
	b: Renderable;
	/** the receiver's own shape in this contact. */
	shapeA: BodyShape;
	/** the partner's shape in this contact. */
	shapeB: BodyShape;
	/** index of `shapeA` in the receiver's `body.shapes`. */
	indexShapeA: number;
	/** index of `shapeB` in the partner's `body.shapes`. */
	indexShapeB: number;
	/** true when either shape is a trigger, so the pair contributes no push-out. */
	isTrigger: boolean;
	/** penetration depth. Zero in `onShapeCollisionEnd`, where the shapes have separated. */
	overlap: number;
	/** alias of `overlap`. */
	depth: number;
	/** minimum translation vector for the receiver. */
	overlapV: { x: number; y: number };
	/** contact normal in the legacy `overlapN` convention. */
	overlapN: { x: number; y: number };
	/** contact normal oriented for the receiver. */
	normal: { x: number; y: number };
	/** Z components, non-zero only for a `Box3d` pair that resolved along Z. */
	overlapZ: number;
	overlapNZ: number;
	normalZ: number;
	/**
	 * Whether this contact is ground one of the two stands on, as
	 * {@link CollisionResponse.grounded} says of the whole pair. Set by the
	 * built-in physics for a `Sphere` or a `Capsule3d` on a
	 * `TriangleMesh3d`; absent or `false` everywhere else, and once the
	 * contact has ended.
	 * @example
	 * // on the hero: the feet shape, and no other, has landed
	 * onShapeCollisionStart(contact) {
	 *     if (contact.indexShapeA === FEET && contact.grounded) {
	 *         audio.play("land");
	 *     }
	 * }
	 */
	grounded?: boolean;
	/**
	 * The directions the body was stopped along by a `TriangleMesh3d`, as
	 * {@link CollisionResponse.contactNormals}: the engine's own vectors,
	 * valid while the handler runs. Absent or empty everywhere else.
	 */
	contactNormals?: Vector3d[];
}

/**
 * Collision response passed to the modern collision lifecycle hooks
 * (`onCollisionStart`, `onCollisionActive`, `onCollisionEnd`) on every
 * adapter.
 *
 * **Receiver-symmetric:** `a` is always the renderable whose handler is
 * firing (`response.a === this`), `b` is always the partner (`response.b
 * === other`). The same overlap is dispatched once to each side as a
 * separate response with `a`/`b` swapped accordingly.
 *
 * **NOT the same contract as the legacy `onCollision`.** The legacy
 * handler receives a different response shape (fixed `a`/`b` per pair,
 * `overlapV` sign convention from b → a, fires 2× per frame for
 * dynamic-dynamic pairs). See `Renderable.onCollision` JSDoc for that
 * one.
 * @example
 *   onCollisionActive(response, other) {
 *       if (response.normal.y < -0.7) {
 *           // push-me-up direction ⇒ I'm on top of `other` (stomp)
 *       }
 *   }
 */
export interface CollisionResponse {
	/** the renderable whose handler is firing — always `=== this`. */
	a: Renderable;
	/** the partner renderable — always `=== other`. */
	b: Renderable;
	/**
	 * Unit minimum-translation vector for the receiver: the direction `a`
	 * must move to separate from `b`. Same sign convention across every
	 * adapter — in canvas coordinates (y grows downward):
	 *
	 * - `normal.y < -0.7` → push me **up** ⇒ I'm on top of `b` (stomp / landed on)
	 * - `normal.y >  0.7` → push me **down** ⇒ I'm underneath `b`
	 * - `Math.abs(normal.x) > 0.7` → mostly horizontal contact (side hit)
	 */
	normal: { x: number; y: number };
	/** Penetration depth along the shortest-separation axis (always positive). */
	depth: number;
	/**
	 * How hard the two hit each other, in `onCollisionStart`: the impulse that
	 * pushes them apart along `normal`, in the unit of
	 * {@link PhysicsAdapter.applyImpulse}. The same number for both: divided by
	 * a body's mass, it is how much the hit changes that body's speed. A
	 * lighter body, a slower hit or a glancing one gives less, and `0` is a
	 * touch with no force behind it, or a sensor.
	 *
	 * Given by the physics engines with masses (`@melonjs/planck-adapter`,
	 * `@melonjs/matter-adapter`, `@melonjs/rapier2d-adapter` and
	 * `@melonjs/rapier3d-adapter`), once for each pair of shapes that start
	 * touching. `undefined` in `onCollisionActive`, and under the built-in
	 * physics.
	 * @example
	 * // a knock, louder the harder it is
	 * onCollisionStart(response) {
	 *     const { impulse = 0 } = response;
	 *     audio.play("knock", { volume: math.clamp(impulse / HARD_HIT, 0, 1) });
	 * }
	 */
	impulse?: number;
	/**
	 * The depth (z) part of `normal`, which holds x and y only: with it, the
	 * three are the unit direction `a` must move in to separate from `b`.
	 * `normalZ < -0.7` pushes me toward the viewer, out of something further
	 * away; `normalZ > 0.7` away from the viewer.
	 *
	 * Set by the built-in physics, on `onCollisionStart` and
	 * `onCollisionActive` (`onCollisionEnd` is handed no response): `0` for
	 * a contact with no depth to it, which is every pair with a 2D shape in
	 * it. `undefined` under the other adapters; `@melonjs/rapier3d-adapter`
	 * gives the same number as `normal.z`.
	 * @example
	 * // on the hero: stopped along the depth axis ⇒ a wall ahead of it or
	 * // behind it, not one to its side
	 * onCollisionActive(response) {
	 *     if (Math.abs(response.normalZ ?? 0) > 0.7) {
	 *         this.againstFarWall = true;
	 *     }
	 * }
	 */
	normalZ?: number;
	/**
	 * Whether one of the two stands on the other in this contact: a body
	 * held up by a surface of the level within 45° of level. Both handlers of
	 * the pair read it as true, the body that stands and the thing stood on,
	 * and it is what makes {@link PhysicsAdapter.isGrounded} true of the body
	 * that stands.
	 *
	 * Set by the built-in physics for a `Sphere` or a `Capsule3d` on a
	 * `TriangleMesh3d`, the one pair that touches in several places at once:
	 * in a corner `normal` is the direction of the whole push-out, between
	 * the ground and the walls, and says of neither what it is. Absent or
	 * `false` everywhere else, where `normal` says it all.
	 * @example
	 * // on the hero: landed on the level, whatever else it is touching
	 * onCollisionStart(response, other) {
	 *     if (response.grounded) {
	 *         audio.play("land");
	 *     }
	 * }
	 * @example
	 * // on a platform: give way once something stands on it, and not when
	 * // something only brushes its side
	 * onCollisionStart(response) {
	 *     if (response.grounded) {
	 *         this.startFalling();
	 *     }
	 * }
	 */
	grounded?: boolean;
	/**
	 * The directions the body was stopped along by a `TriangleMesh3d`, one
	 * `Vector3d` each, pointing from this object toward the other: one for
	 * the ground it stands on, which is straight down whatever its slope, and
	 * one for each wall or ceiling. Its `length` is how many there are. Set
	 * by the built-in physics, with `grounded`, for a `Sphere` or a
	 * `Capsule3d` on a `TriangleMesh3d`; absent or empty everywhere else.
	 *
	 * The list and its vectors are the engine's own, used again for the next
	 * contact: they hold this contact while the handler runs. A handler that
	 * keeps a direction for later keeps a copy of it (`normal.clone()`).
	 * @example
	 * // on the hero: did it run into a wall of the level?
	 * onCollisionActive(response) {
	 *     for (const normal of response.contactNormals ?? []) {
	 *         // a direction with little of the vertical in it is a wall's
	 *         if (Math.abs(normal.y) < 0.3) {
	 *             this.touchingWall = true;
	 *             // kept beyond this handler: a copy
	 *             this.wallNormal = normal.clone();
	 *         }
	 *     }
	 * }
	 */
	contactNormals?: Vector3d[];
	/**
	 * Engine-native contact pair object. **Shape is adapter-specific** —
	 * `Matter.Pair` under `@melonjs/matter-adapter`, a planck `Contact` under
	 * `@melonjs/planck-adapter`, `{ collider1, collider2 }` (the two collider
	 * handles) under `@melonjs/rapier2d-adapter`. Reading this commits your code to a specific
	 * engine; use the portable `normal` / `depth` fields for
	 * adapter-portable handlers.
	 *
	 * Present only when the active adapter has a native pair concept;
	 * `undefined` under the built-in SAT adapter (which has no native
	 * pair representation — the SAT detector works pair-by-pair without
	 * persisting them).
	 */
	pair?: unknown;
	/**
	 * @deprecated since 19.5.0 - Use `depth`. Built-in SAT legacy field; kept on modern
	 * handler dispatches for migration. `undefined` under
	 * `@melonjs/matter-adapter`.
	 */
	overlap?: number;
	/**
	 * @deprecated since 19.5.0 - Use `normal`. Built-in SAT legacy field; flipped per
	 * receiver so the sign convention aligns with `normal` on the modern
	 * dispatch. `undefined` under `@melonjs/matter-adapter`.
	 */
	overlapN?: { x: number; y: number };
	/**
	 * @deprecated since 19.5.0 - Built-in SAT legacy field, equal to `normal × depth`.
	 * Flipped per receiver. `undefined` under `@melonjs/matter-adapter`.
	 */
	overlapV?: { x: number; y: number };
	/**
	 * The depth (z) part of `overlapN`, the built-in SAT legacy normal, in
	 * the same convention: `-normalZ`. Use `normalZ`. `0` for a contact with
	 * no depth to it; `undefined` under the other adapters.
	 */
	overlapNZ?: number;
	/**
	 * The depth (z) part of `overlapV`, the built-in SAT legacy push-out:
	 * `overlapNZ × depth`. `0` for a contact with no depth to it; `undefined`
	 * under the other adapters.
	 */
	overlapZ?: number;
}

/**
 * Portable physics body handle returned by {@link PhysicsAdapter.addBody}
 * and stored on `renderable.body`. Every adapter guarantees these
 * methods so engine-portable code can read and mutate body state
 * without knowing which adapter is active.
 *
 * Each adapter exports a concrete `Body` type (e.g.
 * `MatterAdapter.Body`, `BuiltinAdapter.Body`) that extends this
 * interface with its native fields — cast to the adapter-specific type
 * only when reaching for engine-specific state (Matter's `frictionAir`,
 * BuiltinAdapter's `vel`/`force`, etc.).
 *
 * Methods marked optional are not implemented by every adapter; check
 * the adapter docs or fall back to the equivalent on the adapter
 * itself (e.g. `adapter.setVelocity(r, v)` always works).
 */
export interface PhysicsBody {
	/**
	 * Set linear velocity, in pixels per step on the builtin and matter
	 * adapters (a step is 1/60 s) and in pixels per second on planck and
	 * Rapier. `z` is the velocity along the depth axis, for an adapter whose
	 * bodies have depth ({@link AdapterCapabilities.bodies3d}); a 2D adapter
	 * ignores it.
	 */
	setVelocity(x: number, y: number, z?: number): void;
	/** Read linear velocity; writes into `out` if provided to avoid an alloc. */
	getVelocity(out?: Vector2d): Vector2d;
	/**
	 * Read linear velocity with its depth component, on an adapter whose
	 * bodies have depth ({@link AdapterCapabilities.bodies3d}); writes into
	 * `out` if provided. {@link PhysicsBody.getVelocity} stays 2D.
	 */
	getVelocity3d?(out?: Vector3d): Vector3d;
	/**
	 * Apply a continuous force (integrated over the next step). When the
	 * optional application point is provided and differs from the body's
	 * centroid, a corresponding torque is generated:
	 * `τ = r × F`, where `r = point - centroid`. BuiltinAdapter routes the
	 * torque into {@link applyTorque}; MatterAdapter passes the point
	 * directly to `Matter.Body.applyForce`.
	 * @example
	 * // pure linear thrust (existing 2-arg form, unchanged):
	 * ship.body.applyForce(0, -0.05);
	 *
	 * // off-centre kick: pushes the crate to the right AND tips it over,
	 * // because the contact point is at the top of the crate, away from
	 * // its centroid:
	 * const topX = crate.pos.x + crate.width / 2;
	 * const topY = crate.pos.y;
	 * crate.body.applyForce(1.5, 0, topX, topY);
	 * @param x - force X component
	 * @param y - force Y component
	 * @param pointX - world X of the application point (defaults to centroid)
	 * @param pointY - world Y of the application point (defaults to centroid)
	 */
	applyForce(x: number, y: number, pointX?: number, pointY?: number): void;
	/**
	 * Apply an instantaneous impulse (`Δv = J / mass`). `z` is its depth
	 * component, ignored by a 2D adapter.
	 */
	applyImpulse(x: number, y: number, z?: number): void;
	/**
	 * Toggle static (fixed-position, infinite-mass) state. Static bodies
	 * still participate in collisions; they just don't integrate.
	 */
	setStatic(isStatic?: boolean): void;
	/**
	 * Set the bit mask of collision types this body collides with.
	 * @see collision.types
	 */
	setCollisionMask(mask: number): void;
	/** Set the collision category bit for this body. */
	setCollisionType?(type: number): void;
	/** Toggle sensor mode (fires collision events without push-out). */
	setSensor?(isSensor?: boolean): void;
	/** Set mass directly (recomputes inertia where applicable). */
	setMass?(m: number): void;
	/** Set restitution / bounciness. */
	setBounce?(r: number): void;
	/** Set per-body gravity multiplier. */
	setGravityScale?(scale: number): void;
	/**
	 * Set angular velocity (rad / frame). BuiltinAdapter integrates this
	 * each step into the body's `angle` and updates the renderable's
	 * `currentTransform` (visual rotation only — SAT collisions remain
	 * axis-aligned). MatterAdapter routes to `Matter.Body.setAngularVelocity`,
	 * which participates fully in matter's rotational dynamics.
	 * @example
	 * // a coin sprite that spins continuously while sitting on the ground:
	 * coin.body.setAngularVelocity?.(0.05);
	 */
	setAngularVelocity?(omega: number): void;
	/**
	 * Read angular velocity (rad / frame). Returns 0 if rotation isn't tracked.
	 * @example
	 * if ((spinner.body.getAngularVelocity?.() ?? 0) > 1) {
	 *     spinner.body.setAngularVelocity?.(1); // cap spin
	 * }
	 */
	getAngularVelocity?(): number;
	/**
	 * Set absolute rotation angle (radians). Re-syncs the renderable's
	 * `currentTransform` immediately — no need to wait for the next
	 * physics step. Useful when you want to point a body at a target.
	 * @example
	 * // turret tracks the player every frame:
	 * const dx = player.centerX - turret.centerX;
	 * const dy = player.centerY - turret.centerY;
	 * turret.body.setAngle?.(Math.atan2(dy, dx));
	 */
	setAngle?(rad: number): void;
	/** Read absolute rotation angle (radians). */
	getAngle?(): number;
	/**
	 * Apply an angular impulse directly: `Δω = τ / pseudoInertia`. Bypasses
	 * the force/lever-arm computation in {@link applyForce} for the case
	 * where you want to spin something up without applying a linear force —
	 * a thruster, a power-up's intrinsic rotation, a knockback spin effect.
	 * @example
	 * // give a powerup a one-shot 360° spin-up burst on collection:
	 * powerup.body.applyTorque?.(50);
	 */
	applyTorque?(torque: number): void;
	/** Live alias of the collision category bit. */
	collisionType: number;
	/** Live alias of the collision mask bits. */
	collisionMask: number;
}

/**
 * Engine-portable body description, passed to {@link PhysicsAdapter.addBody}.
 * Adapter-native fields (Box2D meters, Matter collisionFilter bits, etc.)
 * are derived from these portable fields by each adapter.
 */
export interface BodyDefinition {
	/** simulation kind */
	type: BodyType;
	/**
	 * collision shapes (one or more — compound body support). Already
	 * resolved: a definition naming a collision shape file is a
	 * {@link BodyDefinitionInit}, and the engine resolves it before any
	 * adapter is handed it.
	 */
	shapes: BodyShape[];

	/** mass per unit area; defaults are adapter-specific */
	density?: number;
	/**
	 * Per-step velocity damping (Matter's `frictionAir`). Bleeds velocity
	 * off every frame regardless of contact, creating terminal velocity.
	 * Number applies uniformly; `{x, y}` damps each axis independently
	 * (melonJS-specific — Matter only supports scalar and will average).
	 *
	 * It damps ROTATION as well as translation on the matter, planck and
	 * Rapier adapters, so it is also what stops a body spinning once something has
	 * set it turning. Left at `0`, a spin never decays. The builtin adapter
	 * maps it onto its per-axis `body.friction` damping vector instead, and
	 * has no rotation to damp.
	 */
	frictionAir?: number | { x: number; y: number };
	/**
	 * Bounciness (coefficient of restitution): `0` = inelastic (stops on
	 * contact), `1` = perfectly elastic (rebound speed equals impact speed).
	 * Typically in `[0, 1]`. Values `> 1` produce a super-elastic
	 * ("energy-gain") rebound — physically unrealistic but useful for
	 * arcade effects like pinball flippers, slingshot boosters, or
	 * trampoline pads. The value is not clamped at the interface level;
	 * how an adapter handles out-of-range values is adapter-specific.
	 */
	restitution?: number;
	/**
	 * Surface coefficient of friction during contact. Matter's
	 * `body.friction` — `0` = frictionless (objects slide past each
	 * other), `1` = high stick. Determines how much tangential velocity
	 * is transferred between contacting bodies. Combined with body
	 * rotation, this is what produces "throw" between colliding circles
	 * and "english" off a wall. Distinct from `frictionAir` (per-step
	 * drag with no contact required). Builtin SAT adapter ignores this.
	 */
	friction?: number;
	/**
	 * Per-body gravity multiplier. `0` disables gravity for this body;
	 * negative inverts it. Matches Matter's `body.gravityScale`.
	 */
	gravityScale?: number;
	/**
	 * Hard cap on velocity magnitude per axis. melonJS extension —
	 * Matter has no direct equivalent and uses `frictionAir`-induced
	 * terminal velocity instead; MatterAdapter implements this by
	 * clamping velocity in an `afterUpdate` hook. `z` caps the depth axis
	 * on `@melonjs/rapier3d-adapter` (left out, that axis has no cap); the
	 * other adapters ignore it.
	 */
	maxVelocity?: { x: number; y: number; z?: number };

	/**
	 * Disable rotation simulation, so the body keeps whatever angle it has.
	 *
	 * Defaults to whatever the underlying engine defaults to, which for
	 * matter, planck and Rapier is `false`: a rigid body turns when something turns
	 * it. Pass `true` for anything that must stay upright, such as a
	 * platformer actor that should never tip over.
	 *
	 * The builtin adapter ignores this field, since its rotation is visual
	 * only and its collision shapes never turn either way.
	 * @default false
	 * @example
	 * // a character that stays upright whatever it walks into
	 * this.bodyDef = { type: "dynamic", shapes: [...], fixedRotation: true };
	 */
	fixedRotation?: boolean;
	/** the body generates collision events but no physical response */
	isSensor?: boolean;

	/**
	 * Bit flag identifying this body's collision type. See
	 * {@link collision.types}. Adapters translate to their native filter
	 * system (Matter `collisionFilter.category`, Box2D `categoryBits`).
	 */
	collisionType?: number;
	/**
	 * Bit mask of collision types this body can collide with. Defaults to
	 * `collision.types.ALL_OBJECT`.
	 */
	collisionMask?: number;

	/** arbitrary user data attached to the body */
	userData?: unknown;
}

/**
 * One fixture of a collision shape file, as exported by a physics-shape
 * editor. Geometry is either a polygon outline or a circle, and the material
 * values beside it are custom parameters the exporter template declares rather
 * than guaranteed fields, so the spelling varies between templates. melonJS
 * reads the common ones.
 *
 * Reached through {@link BodyDefinitionInit.shapes}; never written by hand in
 * the usual case, where `shapes` names the preloaded file instead.
 */
export interface ShapeEntry {
	/** polygon outline as a flat `[x0, y0, x1, y1, …]` coordinate list */
	shape?: number[];
	/**
	 * polygon outline as points. A concave outline is exported already
	 * decomposed, so this is normally a list of convex pieces, each of which
	 * becomes its own {@link Polygon}; a single outline is also read.
	 */
	vertices?: { x: number; y: number }[] | { x: number; y: number }[][];
	/** circle geometry, becoming an {@link Ellipse} */
	circle?: { x: number; y: number; radius: number };
	/** circle radius, when the centre sits beside it rather than inside it */
	radius?: number;
	/** circle centre, paired with a sibling `radius` */
	center?: { x: number; y: number };

	/** mass per unit area */
	density?: number;
	/** surface friction during contact */
	friction?: number;
	/** bounciness; `restitution` is the other spelling */
	bounce?: number;
	/** bounciness; `bounce` is the other spelling */
	restitution?: number;
	/** the fixture reports collisions without a physical response */
	isSensor?: boolean;

	/**
	 * Collision filtering, in melonJS's own names, for a file written or
	 * adjusted by hand. These are {@link collision.types} values.
	 *
	 * The exporting tool's own `filter` block (`categoryBits` / `maskBits`,
	 * in any spelling) is deliberately NOT read: those numbers live in that
	 * tool's namespace, a template writes its defaults for every fixture
	 * whether or not the author set anything, and its default category `1`
	 * is melonJS's `PLAYER_OBJECT`. Importing them would silently tag a shape
	 * as something it is not and stop it colliding. Set filtering on the body
	 * definition instead.
	 */
	collisionType?: number;
	/** collision filtering, in melonJS's own names. See above. */
	collisionMask?: number;
}

/**
 * A body definition as authored, before the engine resolves it.
 *
 * This is what {@link Renderable#bodyDef} takes. It is a
 * {@link BodyDefinition} whose `shapes` may additionally name a collision
 * shape file, which is resolved into real shapes when the renderable is added
 * to a container — so every adapter receives the same
 * {@link BodyDefinition}, and one definition works unchanged on the builtin,
 * matter, planck and Rapier backends alike.
 * @example
 * // preload the file the shape editor exported, like any other JSON
 * { name: "shapes", type: "json", src: "data/physics/shapes.json" }
 *
 * // then name it, and the body inside it to use
 * new Sprite(x, y, {
 *     image: "hotdog",
 *     bodyDef: { type: "dynamic", shapes: "shapes", id: "hotdog" },
 * });
 *
 * // material values the file carries are applied unless the definition
 * // states otherwise, so this body bounces at 0.9 whatever the file says
 * { type: "dynamic", shapes: "shapes", id: "hotdog", restitution: 0.9 }
 *
 * // authored shapes still work, and the two can be mixed
 * { type: "static", shapes: [new Rect(0, 0, 32, 32)] }
 */
export interface BodyDefinitionInit extends Omit<BodyDefinition, "shapes"> {
	/**
	 * The body's collision shapes, as any of:
	 *
	 * - real shapes, the usual case
	 * - the name a collision shape file was preloaded under, paired with
	 *   {@link BodyDefinitionInit.id}
	 * - the exported fixtures themselves, for a file read by hand
	 *
	 * Shapes are OWNED by the body they are given to, and a rotating body
	 * mutates them in place, so never share one array between two bodies.
	 * Naming the file instead sidesteps this: every body resolved from it
	 * mints its own shapes.
	 */
	shapes: BodyShape[] | ShapeEntry[] | string;
	/**
	 * Which body to read out of the file, when `shapes` names one. A
	 * collision shape file usually holds a map of body name to fixtures, and
	 * this is the name the shapes were authored under.
	 *
	 * Not needed for a single-body export, where the file IS one body's
	 * fixture list with no map above it; there is nothing for an id to name,
	 * and the whole file is used.
	 */
	id?: string;
}

/**
 * Adapter feature flags. The engine reads these to negotiate optional
 * capabilities; user code can branch on them to gracefully degrade when
 * a feature isn't available under the active adapter.
 */
export interface AdapterCapabilities {
	/**
	 * supports {@link World#addJoint}: hinge, rope, weld and slider joints.
	 * `true` on the planck and Rapier adapters; `false` on the built-in and
	 * matter adapters, where `world.addJoint()` throws. Code meant to run on
	 * any adapter checks this first.
	 */
	constraints: boolean;
	/** supports continuous collision detection for fast-moving bodies */
	continuousCollisionDetection: boolean;
	/** supports body sleeping to reduce simulation cost when idle */
	sleepingBodies: boolean;
	/** supports {@link PhysicsAdapter.raycast} */
	raycasts: boolean;
	/**
	 * supports {@link PhysicsAdapter.raycast3d}. 2D-only adapters
	 * (matter, planck, Rapier) report `false` and omit the method; users can
	 * branch on this flag before calling
	 * `world.adapter.raycast3d?.(...)` to skip a no-op delegation.
	 */
	raycasts3d: boolean;
	/**
	 * Bodies have depth: the velocities, forces, impulses and positions
	 * handed to the adapter may be a {@link Vector3d}, whose `z` it applies
	 * along the depth axis, and it reads them back with
	 * {@link PhysicsAdapter.getVelocity3d}. A 2D adapter leaves this out or
	 * reports `false`, and ignores any `z`.
	 *
	 * `true` on `@melonjs/rapier3d-adapter`, which also turns bodies in 3D
	 * ({@link PhysicsAdapter.getRotation}), and on the built-in adapter,
	 * whose bodies move along Z (a {@link Box3d} or {@link Sphere} resolves
	 * there) but turn only about it, as in 2D.
	 */
	bodies3d?: boolean;
	/**
	 * supports {@link BodyDefinition.maxVelocity} /
	 * {@link PhysicsAdapter.setMaxVelocity}. BuiltinAdapter does this
	 * via its kinematic integrator; MatterAdapter via an `afterUpdate`
	 * clamp. Adapters that can't enforce a hard cap report `false`.
	 */
	velocityLimit: boolean;
	/**
	 * supports {@link PhysicsAdapter.isGrounded}. Adapters that can't
	 * cheaply derive ground contact (no contact iteration) report `false`.
	 */
	isGrounded: boolean;
}

/**
 * Common adapter constructor options. Concrete adapters may extend this
 * with their own engine-specific options.
 */
export interface AdapterOptions {
	/**
	 * world gravity vector, default `(0, 0.98)`. A {@link Vector3d} gives it a
	 * depth component, for an adapter whose bodies have depth.
	 */
	gravity?: Vector2d | Vector3d;
}

/** Result of a successful {@link PhysicsAdapter.raycast}. */
export interface RaycastHit {
	/** the renderable whose body the ray hit */
	renderable: Renderable;
	/** world-space hit point */
	point: Vector2d;
	/** surface normal at the hit point */
	normal: Vector2d;
	/** position along the ray, `0..1` from `from` to `to` */
	fraction: number;
}

/**
 * Result of a successful {@link PhysicsAdapter.raycast3d}. Same
 * shape as {@link RaycastHit}, with Vector3d in place of Vector2d.
 * 3D adapters approximate each renderable's collision volume as a
 * bounding sphere centred on `renderable.getAbsolutePosition()`
 * with radius = the renderable's bounds circumradius — same model
 * `Camera3d.isVisible` uses for frustum culling.
 */
export interface RaycastHit3d {
	/** the renderable the ray hit */
	renderable: Renderable;
	/** where the ray meets it, in the world */
	point: Vector3d;
	/** the surface's normal at that point, on the side the ray came to */
	normal: Vector3d;
	/** position along the ray, `0..1` from `from` to `to` */
	fraction: number;
}

/**
 * What a ray may meet: the options of {@link PhysicsAdapter.raycast3d}.
 *
 * A ray meets the nearest thing in its way, the object it is cast from
 * included. Asking what is under a character, the character is in the way,
 * and so are the coins round it: say what the ray is for.
 * @category Physics
 * @example
 * // the floor under the player: of the level, and nothing else
 * const hit = world.adapter.raycast3d?.(from, below, {
 *     collisionMask: collision.types.WORLD_SHAPE,
 * });
 *
 * // anything in the way of a shot, but who fires it
 * const hit = world.adapter.raycast3d?.(muzzle, target, { exclude: shooter });
 */
export interface RaycastOptions {
	/**
	 * Meet only bodies whose `collisionType` is one of these, read as a
	 * body's own `collisionMask` is: a bitmask of
	 * {@link collision.types}. With a mask, what has no body is not met.
	 * Left out, everything is.
	 */
	collisionMask?: number;
	/**
	 * A renderable the ray goes through as if it were not there, or a list
	 * of them: usually the one it is cast from.
	 */
	exclude?: Renderable | readonly Renderable[];
}

/**
 * The kinds of joint {@link World#addJoint} makes. Each maps to the same
 * joint in every engine that has joints:
 * - `"hinge"`: the two bodies share a point and turn freely about it (a
 *   chain link, a door, a wheel). Optional `limits` bound the angle.
 * - `"rope"`: the anchors stay within `maxLength` of each other, and can
 *   come closer (a pendulum, a grappling hook, a cap on a chain's length).
 * - `"weld"`: the two bodies move and turn as one, as they stand when the
 *   joint is made (parts glued together that can break apart).
 * - `"slider"`: the second body slides along `axis` and keeps its angle to
 *   the first, as it was when the joint was made (a
 *   lift, a piston). Optional `limits` bound the travel.
 */
export type JointType = "hinge" | "rope" | "weld" | "slider";

/**
 * What {@link World#addJoint} joins, and how. Distances are in pixels and
 * angles in radians, as everywhere else in melonJS; the adapter converts them
 * to its engine's units. Anchors are points in each renderable's own space,
 * the space its `bodyDef` shapes are written in.
 * @example
 * // a door that opens up to 90 degrees, hinged at its top-left corner
 * app.world.addJoint({
 *     type: "hinge",
 *     a: frame,
 *     b: door,
 *     anchorA: { x: 4, y: 0 },
 *     anchorB: { x: 0, y: 0 },
 *     limits: { min: 0, max: Math.PI / 2 },
 * });
 */
export interface JointDefinition {
	/** the kind of joint */
	type: JointType;
	/** the first body: a renderable with a body in the world */
	a: Renderable;
	/**
	 * the second body. To pin `a` to a fixed point, join it to a renderable
	 * with a `"static"` body.
	 */
	b: Renderable;
	/**
	 * where the joint holds `a`, in `a`'s own space. Default: the point of
	 * `a` under `b`'s anchor when the joint is made, so nothing moves; for a
	 * `"rope"`, the centre of `a`'s body. `z` is its depth, for an adapter
	 * whose bodies have depth ({@link AdapterCapabilities.bodies3d}); a 2D
	 * adapter ignores it.
	 */
	anchorA?: { x: number; y: number; z?: number };
	/**
	 * where the joint holds `b`, in `b`'s own space; default: the centre of
	 * its body. `z` as for `anchorA`.
	 */
	anchorB?: { x: number; y: number; z?: number };
	/** whether `a` and `b` still collide with each other; default `false` */
	collideConnected?: boolean;
	/**
	 * `"hinge"`: the range of `b`'s angle minus `a`'s, in radians.
	 * `"slider"`: the range of travel along `axis`, in pixels, measured
	 * between the two anchors: from where `b` starts, when `anchorA` is left
	 * out. Unbounded when left out.
	 */
	limits?: { min: number; max: number };
	/** `"rope"`: the most the anchors can be apart, in pixels; default: their distance when the joint is made */
	maxLength?: number;
	/**
	 * `"slider"`: the direction `b` slides in, in `a`'s own space; default:
	 * along x. On an adapter whose bodies have depth
	 * ({@link AdapterCapabilities.bodies3d}) it may carry a `z`, and a
	 * `"hinge"` takes it as the axis the bodies turn about (default: z, as a
	 * 2D hinge turns); a 2D adapter ignores both.
	 */
	axis?: { x: number; y: number; z?: number };
}

/**
 * A joint {@link World#addJoint} made. Keep it to remove the joint with
 * {@link World#removeJoint}.
 * @example
 * const rope = app.world.addJoint({ type: "rope", a: hook, b: lantern });
 * rope.definition.maxLength; // the length it was given, or the distance when it was made
 * app.world.removeJoint(rope);
 * rope.native; // null once removed
 */
export interface PhysicsJoint {
	/**
	 * what the joint was made from: a copy of the definition given, with the
	 * defaults filled in (`anchorA`, a rope's `maxLength`).
	 * {@link World#setAdapter} rebuilds the joint from it.
	 */
	readonly definition: JointDefinition;
	/**
	 * The engine's own joint: a `planck.Joint` or a Rapier `ImpulseJoint`,
	 * for what the shared definition does not cover (a motor, for example).
	 * Changes made to it are not kept when {@link World#setAdapter} rebuilds
	 * the joint, and it is `null` once the joint is removed.
	 */
	readonly native: unknown;
}

/**
 * Swappable physics engine integration. `BuiltinAdapter` ships with
 * melonjs and wraps the engine's native SAT-based physics; third-party
 * adapters (e.g. `@melonjs/matter-adapter`) implement this interface to
 * plug a different engine in.
 *
 * **Lifecycle contract:** one adapter per {@link World} at a time, passed
 * to `Application` at construction or swapped in later with
 * {@link World#setAdapter}. A swap rebuilds every body from its `bodyDef`
 * and every joint from its {@link JointDefinition}; the rest of an
 * adapter's state (velocities, contacts, sleeping flags) does not carry over.
 *
 * **Body handle convention:** {@link PhysicsAdapter.addBody} returns an
 * opaque handle that becomes `renderable.body`. Each adapter chooses its
 * own concrete body type — `BuiltinAdapter` returns the legacy
 * {@link Body} class so existing property-based code (`body.vel.x = 5`,
 * `body.isStatic = true`) keeps working unchanged. Third-party adapters
 * return their engine's native body type. For adapter-agnostic code, use
 * the portable methods on the adapter itself ({@link setVelocity},
 * {@link applyForce}, etc.) instead of mutating the handle directly.
 */
export interface PhysicsAdapter {
	/** advertised capabilities; user code may branch on these */
	readonly capabilities: AdapterCapabilities;

	/**
	 * Short adapter identifier exposed as `world.physic`. User code uses
	 * it to branch on which physics implementation is active without
	 * importing the adapter class — e.g.
	 *
	 * ```ts
	 * if (app.world.physic === "matter") {
	 *     // matter-only setup (constraints, etc.)
	 * }
	 * ```
	 *
	 * Convention: a single lowercase token. The first-party labels are
	 * `"builtin"` (default — `BuiltinAdapter`) and `"matter"`
	 * (`@melonjs/matter-adapter`). Third-party adapters should pick a
	 * concise identifier that won't collide with future official ones.
	 *
	 * The reserved value `"none"` is set on `world.physic` only when the
	 * user passes `physic: "none"` to `Application` to disable physics
	 * entirely; adapters should not use it.
	 *
	 * Defaults to `"builtin"` if an adapter doesn't declare its own — keeps
	 * legacy adapters wired in before this field was added still working.
	 */
	readonly physicLabel?: string;

	/**
	 * Optional display name reported on the startup banner. Falls back to the
	 * adapter's `physicLabel`, then its class name — avoid relying on the latter,
	 * as it is mangled in minified builds. Third-party packages typically set
	 * this to their npm package id (e.g. `"@melonjs/matter-adapter"`).
	 */
	readonly name?: string;
	/**
	 * Optional package version reported on the startup banner. Set this
	 * when shipping the adapter as a separate npm package so users can
	 * tell which version is wired in at a glance.
	 */
	readonly version?: string;
	/**
	 * Optional URL (npm / homepage / repo) reported on the startup banner.
	 * Convention matches the debug-plugin's startup line.
	 */
	readonly url?: string;

	/**
	 * World gravity. Mutate to change at runtime. On an adapter whose bodies
	 * have depth ({@link AdapterCapabilities.bodies3d}) it may be a
	 * {@link Vector3d}, whose `z` pulls along the depth axis; a 2D adapter
	 * keeps a {@link Vector2d}.
	 */
	gravity: Vector2d | Vector3d;

	/**
	 * Called once after the adapter is attached to a {@link World}.
	 * Adapters may register internal listeners, allocate native engine
	 * state, or read world bounds here.
	 */
	init?(world: World): void;

	/** Called when the adapter is being torn down; release native resources. */
	destroy?(): void;

	/** Advance the simulation by one frame. Called from `World.update(dt)`. */
	step(dt: number): void;

	/**
	 * Copy physics-engine body positions back to `renderable.pos` and
	 * rotations to the renderable's transform. Called after {@link step}
	 * each frame. Adapters that mutate the renderable directly during
	 * step (e.g. `BuiltinAdapter`) may leave this a no-op.
	 */
	syncFromPhysics(): void;

	/**
	 * Optional inverse of {@link syncFromPhysics} — push a single
	 * renderable's current pos/angle into the physics engine. Called by
	 * the engine when game code teleports a renderable. Adapters may
	 * also expose this via {@link setPosition} and skip implementing
	 * it directly.
	 */
	syncToPhysics?(renderable: Renderable): void;

	/**
	 * Register a body with the simulation. Returns an opaque handle that
	 * becomes `renderable.body`. Each adapter chooses its own concrete
	 * body type — see the class doc for the convention. Like the builtin
	 * `Body` constructor, it sets `renderable.isKinematic` to `false`, so the
	 * renderable takes part in physics and receives pointer events.
	 *
	 * **Prefer the declarative path.** Set `renderable.bodyDef` and call
	 * `Container.addChild(renderable)` — the container auto-invokes
	 * `addBody` AND inserts the renderable into the world's broadphase
	 * in one atomic step. Direct calls to `addBody` only
	 * register the body with this adapter; they do NOT add the renderable
	 * to the world's container hierarchy, so the broadphase won't return
	 * it as a collision candidate. A body registered via direct `addBody`
	 * without a matching `addChild` will integrate (velocity, forces) but
	 * never collide.
	 */
	addBody(renderable: Renderable, def: BodyDefinition): PhysicsBody;

	/**
	 * Unregister a body. Called automatically when `Container.removeChild`
	 * detaches the renderable; direct calls are the inverse of a direct
	 * `addBody` (rare — use `removeChild` for the normal lifecycle).
	 */
	removeBody(renderable: Renderable): void;

	/** Replace the body's collision geometry without re-creating the body. */
	updateShape?(renderable: Renderable, shapes: BodyShape[]): void;

	/**
	 * Make a joint between the bodies of `def.a` and `def.b` and return the
	 * engine's own joint, or `null` when this adapter has no joints
	 * (`capabilities.constraints` is `false`), which makes
	 * {@link World#addJoint} throw. Called by
	 * {@link World#addJoint}, which game code uses instead: the world keeps
	 * the joint, rebuilds it on {@link World#setAdapter} and removes it with
	 * its bodies. The adapter writes the defaults it resolves (`anchorA`, a
	 * rope's `maxLength`) onto `def`, the world's own copy, so that a rebuild
	 * makes the same joint.
	 */
	addJoint?(def: JointDefinition): unknown;

	/**
	 * Remove a joint {@link PhysicsAdapter.addJoint} made. Does nothing on an
	 * adapter without joints. Called by {@link World#removeJoint}.
	 */
	removeJoint?(joint: unknown): void;

	/**
	 * Portable velocity / force / position API. Every adapter implements
	 * these by routing to its native engine. Use these instead of
	 * mutating the body handle directly when writing adapter-agnostic
	 * code. They act on the live body, which a renderable has once it is in
	 * the world: call them from its `onActivateEvent()`, which runs after the
	 * body is built, or later, never from its constructor.
	 */
	getVelocity(renderable: Renderable, out?: Vector2d): Vector2d;
	/**
	 * Set the body's velocity. A {@link Vector3d} also sets it along the
	 * depth axis on an adapter whose bodies have depth
	 * ({@link AdapterCapabilities.bodies3d}); a 2D adapter reads `x` and `y`
	 * only. The same holds for {@link applyForce}, {@link applyImpulse} and
	 * {@link setPosition}.
	 * @example
	 * // a 2D game, as ever
	 * world.adapter.setVelocity(player, new Vector2d(4, 0));
	 * // a 3D one: the same call, with depth
	 * world.adapter.setVelocity(ball, new Vector3d(0, -6, 12));
	 */
	setVelocity(renderable: Renderable, v: Vector2d | Vector3d): void;
	applyForce(
		renderable: Renderable,
		force: Vector2d | Vector3d,
		point?: Vector2d | Vector3d,
	): void;
	applyImpulse(
		renderable: Renderable,
		impulse: Vector2d | Vector3d,
		point?: Vector2d | Vector3d,
	): void;
	setPosition(renderable: Renderable, p: Vector2d | Vector3d): void;
	/**
	 * Read the body's velocity with its depth component, on an adapter whose
	 * bodies have depth ({@link AdapterCapabilities.bodies3d}).
	 * {@link getVelocity} stays 2D, so the code reading it is unchanged.
	 * @example
	 * const v = world.adapter.getVelocity3d?.(ball) ?? new Vector3d();
	 */
	getVelocity3d?(renderable: Renderable, out?: Vector3d): Vector3d;
	/**
	 * Read the body's orientation in 3D, on an adapter that turns bodies in
	 * 3D (`@melonjs/rapier3d-adapter`). The built-in adapter, whose bodies
	 * turn about Z only, reports that turn.
	 */
	getRotation?(renderable: Renderable, out?: Quaternion): Quaternion;
	/**
	 * Turn the body to an orientation in 3D. The built-in adapter, whose
	 * bodies turn about Z only, applies the part of it about Z.
	 * @example
	 * // stand a crate on its side
	 * world.adapter.setRotation?.(crate, new Quaternion().rotate(Math.PI / 2, new Vector3d(0, 0, 1)));
	 */
	setRotation?(renderable: Renderable, q: Quaternion): void;
	setAngle?(renderable: Renderable, angle: number): void;
	/** Read absolute rotation angle (radians). Returns 0 if not tracked. */
	getAngle?(renderable: Renderable): number;
	/**
	 * Set angular velocity: radians per step, per second on planck and
	 * Rapier. A {@link Vector3d} is a turn about each axis, for an adapter
	 * that turns bodies in 3D; a number turns about Z, as in 2D.
	 */
	setAngularVelocity?(renderable: Renderable, omega: number | Vector3d): void;
	/** Read angular velocity, in the same unit. Returns 0 if not tracked. */
	getAngularVelocity?(renderable: Renderable): number;
	/**
	 * Read angular velocity about each axis, for an adapter that turns
	 * bodies in 3D. {@link getAngularVelocity} stays the turn about Z.
	 */
	getAngularVelocity3d?(renderable: Renderable, out?: Vector3d): Vector3d;
	/** Apply an angular impulse (`Δω = τ / inertia`). */
	applyTorque?(renderable: Renderable, torque: number): void;

	/**
	 * Runtime body-property mutators. Each maps to the corresponding
	 * {@link BodyDefinition} field and lets game code change a body's
	 * physical properties without re-creating it. Adapter implementations
	 * route to their native engine (BuiltinAdapter writes to the `Body`
	 * handle; MatterAdapter calls Matter's `Body.set*` helpers). They act on
	 * the live body: what a body starts with goes in its
	 * {@link BodyDefinition}, and what is set on it from the start goes in
	 * the renderable's `onActivateEvent()`, which runs after the body is
	 * built, each time it enters the world.
	 */
	setStatic(renderable: Renderable, isStatic: boolean): void;
	setGravityScale(renderable: Renderable, scale: number): void;
	setFrictionAir(
		renderable: Renderable,
		friction: number | { x: number; y: number },
	): void;
	setMaxVelocity(
		renderable: Renderable,
		limit: { x: number; y: number; z?: number },
	): void;
	/**
	 * Read the body's current velocity cap (mirror of
	 * {@link setMaxVelocity}). Returns plain `{x, y}` so callers don't
	 * need to import a vector type. A body with no cap reports `Infinity`
	 * on both axes; a builtin `Body` always has one, 490 by default. Optional — adapters that don't implement velocity caps
	 * omit this method.
	 */
	getMaxVelocity?(renderable: Renderable): {
		x: number;
		y: number;
	};
	setCollisionType(renderable: Renderable, type: number): void;
	setCollisionMask(renderable: Renderable, mask: number): void;
	/**
	 * Toggle a body between solid and sensor mode. A sensor still fires
	 * collision events (`onCollisionStart` / `onCollisionActive` /
	 * `onCollisionEnd`) but the engine does not push the bodies apart on
	 * contact — useful for one-way platforms, trigger zones, ground-snap
	 * ground assists, etc.
	 *
	 * Adapters without a native sensor flag emulate by toggling the
	 * collision mask between its previous value and `NO_OBJECT`.
	 */
	setSensor?(renderable: Renderable, isSensor: boolean): void;

	/**
	 * Whether the body has at least one active contact with a surface
	 * below it (collision normal pointing up). Capability-gated by
	 * {@link AdapterCapabilities.isGrounded}. melonJS extension — Matter
	 * has no direct equivalent and the MatterAdapter implements it by
	 * scanning active pairs each call.
	 *
	 * Between two bodies with depth (the built-in physics and the Rapier 3D
	 * adapter) a surface is ground when it is within 45° of level: a ramp
	 * is, a wall or a steep bank is not.
	 *
	 * This is the whole test for "may jump": the `falling` and `jumping`
	 * flags of the built-in `Body` are not needed next to it. A second jump
	 * in the air is a count the game keeps, put back when this is true.
	 * @example
	 * // jump only from the ground: a floor, a platform, a slope
	 * if (input.isKeyPressed("jump") && world.adapter.isGrounded?.(hero)) {
	 *     world.adapter.applyImpulse(hero, new Vector2d(0, -12));
	 * }
	 */
	isGrounded?(renderable: Renderable): boolean;

	/**
	 * Whether the engine has put this body to sleep: a dynamic body at rest,
	 * which it leaves out of the simulation until a contact, a force or a
	 * velocity wakes it. A static or kinematic body, an unregistered
	 * renderable, and every body of an adapter without
	 * {@link AdapterCapabilities.sleepingBodies} (the builtin one) are never
	 * asleep. Read it to tell when a throw, a stack or a level has settled.
	 * @example
	 * // the level is over once every crate has come to rest
	 * const settled = crates.every((c) => world.adapter.isSleeping?.(c) ?? false);
	 */
	isSleeping?(renderable: Renderable): boolean;

	/**
	 * Spatial queries.
	 *
	 * `raycast` is capability-gated by {@link AdapterCapabilities.raycasts}.
	 * Adapters that don't support it may omit the method entirely
	 * (`typeof adapter.raycast === "function"`).
	 *
	 * `queryAABB` is mandatory — every adapter must support a region query
	 * (a broadphase walk is already needed for collision detection, so
	 * exposing it costs nothing).
	 */
	raycast?(from: Vector2d, to: Vector2d): RaycastHit | null;
	/**
	 * Optional 3D variant of {@link PhysicsAdapter.raycast}: the nearest
	 * renderable a segment meets, under `cameraClass: Camera3d`. 2D
	 * adapters omit this method; call sites should check
	 * `capabilities.raycasts3d` first.
	 *
	 * On the built-in physics a `Box3d` body, a body that is one `Sphere`
	 * and a `TriangleMesh3d` are measured exactly: a mesh by its triangles,
	 * on the side a body collides with it (see
	 * {@link TriangleMesh3d#backFaceCollision}). Other bodies are measured
	 * by the box round their shapes, and a renderable with no 3D shape by a
	 * sphere round its bounds. Nothing is left out unless `options` says so:
	 * a ray that starts inside the object casting it reports that object.
	 * @param from - where the ray starts
	 * @param to - where it ends
	 * @param [options] - what the ray may meet: see {@link RaycastOptions}
	 * @returns the nearest hit, or `null`
	 */
	raycast3d?(
		from: Vector3d,
		to: Vector3d,
		options?: RaycastOptions,
	): RaycastHit3d | null;
	queryAABB(rect: Rect): Renderable[];
	/**
	 * Optional 3D sphere region query — returns renderables whose
	 * `getAbsolutePosition()` lies within `radius` of `center`.
	 * The narrow phase is a point-in-sphere test against each
	 * candidate's centre; callers wanting bounding-sphere overlap
	 * should intersect with the candidate's bounds afterwards.
	 *
	 * Two call shapes:
	 * - `querySphere(center: Vector3d, radius: number)` — loose form
	 * - `querySphere(sphere: Sphere)` — packaged form, the
	 *   idiomatic surface once a query shape needs to be passed
	 *   around or cached
	 *
	 * Active only when the world is drawn in depth
	 * (`world.sortOn === "depth"`). Adapters that don't expose a 3D
	 * spatial index omit the method.
	 * @example
	 * // Loose form — quick one-off query:
	 * const nearby = world.adapter.querySphere?.(enemy.pos, HIT_RADIUS);
	 * @example
	 * // Idiomatic form — give an entity its own bounding sphere and
	 * // reuse it each frame:
	 * import { Sphere } from "melonjs";
	 *
	 * class Enemy extends Renderable {
	 *   collider = new Sphere(0, 0, 0, 30);
	 *
	 *   update(dt) {
	 *     // keep the sphere glued to this renderable's pose
	 *     this.collider.pos.set(this.pos.x, this.pos.y, this.pos.z);
	 *     // query — returns every renderable whose centre is within
	 *     // this enemy's collider
	 *     const nearby = world.adapter.querySphere?.(this.collider) ?? [];
	 *     for (const r of nearby) {
	 *       // narrow-phase / kind filter / etc.
	 *     }
	 *     return super.update(dt);
	 *   }
	 * }
	 */
	querySphere?(center: Vector3d, radius: number): Renderable[];
	querySphere?(sphere: Sphere): Renderable[];

	/**
	 * Return the body's axis-aligned bounding box in **renderable-local**
	 * coordinates (relative to `renderable.pos`). Writes into the
	 * supplied `out` Bounds so callers can poll allocation-free each
	 * frame. Returns `undefined` if the renderable has no registered
	 * body.
	 *
	 * Used by ecosystem tooling — most notably `@melonjs/debug-plugin`
	 * — to visualize the body's effective collision extent. The adapter
	 * owns coordinate-system conversion: builtin Body already stores
	 * bounds in local space, matter stores them in world space and the
	 * adapter subtracts `renderable.pos` before writing.
	 *
	 * Required by the adapter contract: any adapter that registers
	 * bodies MUST implement this. The output is the canonical, local-
	 * space representation tools rely on regardless of which engine
	 * the adapter wraps.
	 */
	getBodyAABB(renderable: Renderable, out: Bounds): Bounds | undefined;

	/**
	 * Return a snapshot of the body's collision shapes in
	 * **renderable-local** coordinates. The returned array is intended
	 * for read-only inspection (debug drawing, hit-region queries) —
	 * adapters may return a live reference for performance, so callers
	 * MUST NOT mutate it. Returns an empty array if no body.
	 *
	 * Pairs with {@link getBodyAABB} as the adapter-side debug surface;
	 * lets each adapter own its coordinate convention without polluting
	 * the underlying physics-engine body objects. Required by the
	 * adapter contract.
	 */
	getBodyShapes(renderable: Renderable): readonly BodyShape[];
}

/**
 * The static side every physics adapter class shares, next to its
 * constructor. `load()` resolves once the adapter can be constructed, and
 * `create()` waits for it, then constructs: an adapter whose engine is plain
 * JavaScript (the builtin, matter and planck adapters) resolves `load()` at
 * once, while one built on WebAssembly downloads and compiles it there. So
 * `await X.create(options)` is the same line for every adapter, at boot or
 * before {@link World#setAdapter}; `new X(options)` stays available wherever
 * the adapter needs no loading.
 * @example
 * const app = new Application(800, 600, {
 *     physic: await PlanckAdapter.create({ gravity: { x: 0, y: 320 } }),
 * });
 * // later, between two screens
 * app.world.setAdapter(await MatterAdapter.create());
 */
export interface PhysicsAdapterClass<
	T extends PhysicsAdapter = PhysicsAdapter,
	O = any,
> {
	new (options?: O): T;
	/** Resolves once the adapter can be constructed. Every call returns the same promise. */
	load(): Promise<void>;
	/** Resolves with a new adapter: waits for `load()`, then constructs it. */
	create(options?: O): Promise<T>;
}
