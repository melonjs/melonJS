import { Turns } from "@melonjs/adapter-utils/turns";
import {
	type AdapterCapabilities,
	type BodyDefinition,
	type BodyShape,
	type Bounds,
	collision,
	Ellipse,
	Line,
	version as melonjsVersion,
	type PhysicsAdapter,
	type PhysicsBody,
	Polygon,
	type RaycastHit,
	Rect,
	type Renderable,
	state,
	utils,
	Vector2d,
	type World,
} from "melonjs";
import * as planck from "planck";
import { hitImpulse } from "./impact";

declare const __VERSION__: string;

/**
 * Minimum melonJS version this adapter requires: the lower bound of its
 * `melonjs` peer dependency range, so the two cannot disagree.
 * @hidden
 */
export const REQUIRED_MELONJS_VERSION = "20.0.0";

/**
 * What `world.addJoint()` passes to {@link PlanckAdapter.addJoint}: melonJS's
 * `JointDefinition`, spelled out so this package still type-checks against a
 * melonJS older than the one defining it.
 */
export interface PlanckJointDefinition {
	type: "hinge" | "rope" | "weld" | "slider";
	a: Renderable;
	b: Renderable;
	anchorA?: { x: number; y: number };
	anchorB?: { x: number; y: number };
	collideConnected?: boolean;
	limits?: { min: number; max: number };
	maxLength?: number;
	axis?: { x: number; y: number };
}

/**
 * The world's internal hook that builds a renderable's joints again after
 * `updateShape()` rebuilt its body. Internal, so not in melonJS's published
 * types, and absent before melonJS 20.15, which has no joints.
 */
type WorldJointHook = {
	_rebuildJointsOf?: (renderable: Renderable) => void;
};

/**
 * A contact whose start or active hooks are running. When one of them takes a
 * body of the pair out, the contact's end is told in the order a hook can
 * rely on: to the side going out at once, while it is whole, and to the other
 * once the hooks are done; and only to a side that heard the start.
 */
interface Dispatch {
	contact: planck.Contact;
	bodyA: planck.Body;
	bodyB: planck.Body;
	rA: Renderable;
	rB: Renderable;
	/** the contact as it was when the hooks began, for a later end */
	nx: number;
	ny: number;
	depth: number;
	/** how hard they hit, in a start */
	impulse: number | undefined;
	/** the shapes the two fixtures were built from, kept for a later end */
	entryA: ShapeEntry | undefined;
	entryB: ShapeEntry | undefined;
	/** the sides that may hear the end: those the start reached */
	reached: number;
	/** the sides already told the end */
	told: number;
	/** true once a body of the pair was taken out */
	ended: boolean;
}

/** The melonJS shape a fixture was built from, and its index in the body. */
type ShapeEntry = { shape: BodyShape; index: number };

/** Which hooks of a contact a dispatch reaches: one bit per side and level. */
const SIDE_A = 1;
const SIDE_B = 2;
const SHAPE_A = 4;
const SHAPE_B = 8;
const EVERY_SIDE = SIDE_A | SIDE_B | SHAPE_A | SHAPE_B;

/**
 * Options accepted by the {@link PlanckAdapter} constructor.
 */
export interface PlanckAdapterOptions {
	/**
	 * World gravity in **pixels per second²** (matches melonJS pixel-space
	 * convention). Default `{x: 0, y: 320}` ≈ 10 m/s² at
	 * `pixelsPerMeter = 32` — Earth-like gravity pulling down.
	 *
	 * Internally translated to meters by dividing by {@link pixelsPerMeter}
	 * before being applied to the planck world.
	 */
	gravity?: { x: number; y: number };
	/**
	 * Planck is a Box2D port and operates in **meters** internally; the
	 * adapter converts to/from melonJS's pixel-space at every boundary
	 * (positions, velocities, gravity, forces). Default `32` — i.e. one
	 * 32×32 sprite is one Box2D unit, which falls inside Box2D's tuned
	 * sweet spot (0.1 – 10 m).
	 *
	 * Bumping this makes the world feel "smaller" (objects act heavier);
	 * lowering makes everything feel "bigger" (and risks stability issues
	 * if bodies grow past Box2D's tuned scale).
	 */
	pixelsPerMeter?: number;
	/**
	 * Number of physics substeps per engine frame. Each call to
	 * {@link PlanckAdapter.step} runs `world.step(dt / N)` `N` times
	 * instead of one full-dt step. Increases narrow-phase accuracy at
	 * high relative velocities at the cost of ~N× physics CPU. Default
	 * `1`. Values < 1 are clamped to 1.
	 */
	subSteps?: number;
	/**
	 * Box2D solver iterations per step. The defaults are Box2D's
	 * recommended values; bump `position` for stiffer stacks (less
	 * jitter at the cost of CPU) or `velocity` for crisper restitution.
	 */
	velocityIterations?: number;
	positionIterations?: number;
}

/**
 * How thick a `Line` is simulated as, in pixels.
 *
 * Box2D polygons need at least three vertices, and it does NOT reject a
 * degenerate set: `b2PolygonShape` silently falls back to `SetAsBox(1, 1)`, a
 * one-metre square. A two-point `Line` therefore became a 64px box sitting
 * wherever the body happened to be, at the default `pixelsPerMeter` of 32,
 * with the authored segment discarded entirely and nothing logged.
 *
 * A thin quad along the segment is a real convex polygon, so it needs no
 * special case anywhere else: the readback, the debug overlay and the
 * simulation all treat it as the polygon it is.
 */
const LINE_THICKNESS = 2;

/**
 * The message for a shape this adapter cannot build a fixture from.
 *
 * Worth more than the shape's name. Both refusals are deliberate rather than
 * oversights, and what the caller has to do about them differs: a 3D shape is
 * a backend choice, a `Point` is a modelling one. The old message named the
 * shape and stopped, which left the reader to work out whether they had hit a
 * bug, a gap, or a rule.
 * @param adapter - the adapter's name, for the prefix
 * @param shape - the shape that was refused
 * @returns the message to throw
 */
function unsupportedShapeMessage(adapter: string, shape: BodyShape): string {
	// `type` rather than `constructor.name`: the class name is mangled by a
	// minifier and this string is most useful in a production build.
	const name =
		(shape as { type?: string }).type ??
		(shape as { constructor: { name: string } }).constructor.name;
	const prefix = `${adapter}: unsupported shape type ${name}.`;
	if (name === "Box3d" || name === "Sphere") {
		return `${prefix} Box3d and Sphere carry a depth extent, and a 2D solver has no depth to resolve it against, so they are resolved only by the builtin adapter. Either give this body the planar shape with the same footprint (an Ellipse for a Sphere, a Rect for a Box3d), or leave it on the builtin adapter.`;
	}
	if (name === "Point") {
		return `${prefix} A Point has no area to build a fixture from. Use a small Rect or Ellipse instead, with isSensor set if it is only meant to report contacts.`;
	}
	return `${prefix} This adapter builds fixtures from Rect, RoundRect, Polygon, Line and Ellipse.`;
}

/**
 * The fixture built from a body's first shape: Box2D keeps the fixture list
 * newest first, so it is the list's last.
 * @param body - the planck body
 * @returns that fixture, or null for a body without any
 */
function firstShapeFixture(body: planck.Body): planck.Fixture | null {
	let fixture = body.getFixtureList();
	while (fixture?.getNext()) {
		fixture = fixture.getNext();
	}
	return fixture;
}

/**
 * The most vertices Box2D will keep on one polygon. Measured against planck
 * rather than taken from the header: anything above this is truncated without
 * a word, and far above it the shape collapses.
 */
const MAX_POLYGON_VERTICES = 12;

/**
 * How far UP a contact normal must point for {@link PlanckAdapter.isGrounded}
 * to count the contact as ground: the upward component of the unit normal
 * the body is pushed along. `0.1` accepts any surface up to about 84 degrees
 * from horizontal, so slopes stay ground, and rejects a vertical wall with a
 * margin for float noise and a body turned by a few degrees.
 */
const GROUND_NORMAL_Y = 0.1;

/**
 * melonJS physics adapter wrapping planck.js (https://piqnt.com/planck.js/).
 *
 * Planck is a JavaScript/TypeScript port of Box2D 2.3.0 — a mature,
 * battle-tested rigid-body simulator with continuous collision detection,
 * sleeping bodies, and joint constraints. This adapter implements the
 * full {@link PhysicsAdapter} interface so the same game code that runs
 * on the built-in SAT physics also runs under planck — with the upgrade
 * in capabilities Box2D brings (CCD for fast-moving bodies, restitution-
 * based stacking, real rotational dynamics).
 *
 * Box2D operates in **meters / seconds / radians** internally. melonJS
 * stays in **pixels** for positions and **radians** for angles; the
 * adapter handles the spatial unit conversion through
 * {@link PlanckAdapterOptions.pixelsPerMeter} (default `32`). Times are
 * passed through directly (planck expects seconds, the adapter divides
 * the incoming millisecond `dt` by 1000).
 * @example
 * import { Application } from "melonjs";
 * import { PlanckAdapter } from "@melonjs/planck-adapter";
 *
 * const app = new Application(800, 600, {
 *     parent: "screen",
 *     physic: new PlanckAdapter(),
 * });
 * @category Plugins
 * @document ../README.md
 */
export class PlanckAdapter implements PhysicsAdapter {
	readonly physicLabel = "planck";
	readonly name = "@melonjs/planck-adapter";
	readonly version = __VERSION__;
	readonly url = "https://www.npmjs.com/package/@melonjs/planck-adapter";

	readonly capabilities: AdapterCapabilities = {
		constraints: true,
		continuousCollisionDetection: true,
		sleepingBodies: true,
		raycasts: true,
		// Planck (Box2D) is 2D-only; no `raycast3d` method. User code
		// under Camera3d should run on the builtin adapter (or a
		// future 3D adapter) if it needs `world.adapter.raycast3d?(...)`.
		raycasts3d: false,
		velocityLimit: true,
		isGrounded: true,
	};

	gravity: Vector2d;

	/**
	 * Raw planck namespace — escape hatch for planck-specific features
	 * the portable {@link PhysicsAdapter} interface doesn't cover (joints,
	 * compound fixtures, native queries, etc.).
	 *
	 * Saves you from adding a transitive `import * as planck from "planck"`
	 * just to reach the factories you need:
	 *
	 * ```ts
	 * const bodyA = a.body as PlanckAdapter.Body;
	 * const joint = new adapter.planck.RevoluteJoint(
	 *     { collideConnected: false },
	 *     bodyA,
	 *     b.body as PlanckAdapter.Body,
	 *     bodyA.getPosition(), // the pin, a world point in meters
	 * );
	 * adapter.world.createJoint(joint);
	 * ```
	 *
	 * Game code that touches `adapter.planck.*` is planck-only — it will
	 * not work under any other physics adapter. Use the
	 * {@link PhysicsAdapter} methods for anything that should stay
	 * portable.
	 * @see {@link https://piqnt.com/planck.js/docs/ Official planck.js documentation}
	 */
	readonly planck: typeof planck = planck;

	/** Spatial conversion factor between melonJS pixels and Box2D meters. */
	readonly pixelsPerMeter: number;

	/** The underlying planck world; exposed for advanced use cases. */
	// eslint-disable-next-line @typescript-eslint/no-deprecated -- `planck.World` is also a deprecated factory function; the type annotation refers to the class, which is not deprecated
	world!: planck.World;

	/** Back-reference to the owning melonJS world (set in {@link init}). */
	melonWorld!: World;

	private readonly bodyMap = new Map<Renderable, planck.Body>();
	/**
	 * Bodies removed while the world was locked, destroyed after the step.
	 * See {@link PlanckAdapter.removeBody}.
	 */
	private readonly lockedRemovals: planck.Body[] = [];
	/** the joints {@link PlanckAdapter.addJoint} made that are still alive */
	private readonly joints = new Set<planck.Joint>();
	/** joints made while the world was locked, created after the step */
	private readonly lockedJoints: planck.Joint[] = [];
	/** shape changes asked for during a step, made once it ends */
	private readonly lockedShapeUpdates: {
		renderable: Renderable;
		shapes: BodyShape[];
	}[] = [];
	/** joints removed while the world was locked, destroyed after the step */
	private readonly lockedJointRemovals: planck.Joint[] = [];
	/**
	 * Each body's origin in its renderable's own space, in pixels: the shape
	 * centroid it is registered at. A joint anchor, given in that space, is
	 * this far from the body origin.
	 */
	private readonly bodyOrigins = new Map<
		Renderable,
		{ x: number; y: number }
	>();
	private readonly renderableMap = new Map<planck.Body, Renderable>();
	/**
	 * planck fixture -> the melonJS shape it was built from, and that shape's
	 * index in the body definition. Box2D contacts are per fixture pair, so this
	 * is what lets a contact name the shapes rather than only the bodies.
	 */
	private readonly fixtureShapeMap = new Map<
		planck.Fixture,
		{ shape: BodyShape; index: number }
	>();
	private readonly velocityLimits = new Map<
		Renderable,
		{ x: number; y: number }
	>();
	/**
	 * Caps set before the renderable had a body, applied when `addBody`
	 * builds one. Held weakly: a renderable never added is not kept alive.
	 */
	private pendingLimits = new WeakMap<Renderable, { x: number; y: number }>();
	/** touching contacts, from their start hooks until their end */
	private readonly started = new Set<planck.Contact>();
	/** the contacts whose start or active hooks are running, innermost last */
	private readonly dispatching: Dispatch[] = [];
	private readonly defMap = new Map<Renderable, BodyDefinition>();
	/**
	 * Shapes handed back by {@link PlanckAdapter#getBodyShapes}: one reusable
	 * array per renderable whose members are refreshed in place, so a spinning
	 * body costs no allocation on the debug overlay's per-frame path. Dropped
	 * in `removeBody`, so nothing outlives the body it describes.
	 */
	private readonly reportedShapes = new Map<Renderable, BodyShape[]>();

	/**
	 * One reusable proxy for reading a polygon fixture's vertices. It aliases
	 * the shape's own array, so this holds no geometry between calls.
	 */
	private readonly shapeProxy = new planck.DistanceProxy();

	/** Scratch world manifold reused by {@link isGrounded}. */
	private readonly groundManifold = new planck.WorldManifold();

	/**
	 * Offset between `renderable.pos` (top-left in melonJS convention)
	 * and `planck.Body.getPosition()` (the body anchor we register at,
	 * usually the visible center). Stored in pixels at addBody time so
	 * `syncFromPhysics` can place the sprite correctly.
	 */
	private readonly posOffsets = new Map<Renderable, { x: number; y: number }>();
	/** how a body's turn is drawn, on top of how its renderable stood */
	private readonly turns = new Turns();
	/**
	 * Saved reference to the body's native `applyForce` BEFORE we splice
	 * the portable helper of the same name. Adapter methods that need
	 * the raw `(Vec2, Vec2, wake)` signature look it up here — calling
	 * `body.applyForce(...)` after splicing would resolve to the helper,
	 * coerce the Vec2 args to NaN, and silently no-op.
	 */
	private readonly nativeApplyForce = new WeakMap<
		planck.Body,
		(force: planck.Vec2Value, point: planck.Vec2Value, wake?: boolean) => void
	>();

	private readonly subSteps: number;
	private readonly velocityIterations: number;
	private readonly positionIterations: number;

	/**
	 * Resolves once the adapter can be constructed. planck is plain JavaScript, loaded with this package, so this resolves
	 * at once; it is here so every adapter has the same
	 * {@link PhysicsAdapterClass} API, and code written as
	 * `await PlanckAdapter.create()` reads the same as for one that loads
	 * WebAssembly first.
	 * @returns a resolved promise
	 */
	static load(): Promise<void> {
		return Promise.resolve();
	}

	/**
	 * Create an adapter, the same way for every adapter: wait for
	 * {@link PlanckAdapter.load}, then construct it. Here that is the same as
	 * `new PlanckAdapter(options)`, which stays supported.
	 * @param options - the constructor's options
	 * @returns the new adapter, an instance of the class `create` is called on
	 * @example
	 * const app = new Application(800, 600, {
	 *     physic: await PlanckAdapter.create(),
	 * });
	 */
	static async create<T extends PhysicsAdapter>(
		// the shape of `PhysicsAdapterClass`, spelled out so this package
		// still type-checks against a melonJS older than the one defining it
		this: Pick<typeof PlanckAdapter, "load"> &
			(new (
				options?: PlanckAdapterOptions,
			) => T),
		options?: PlanckAdapterOptions,
	): Promise<T> {
		await this.load();
		return new this(options);
	}

	constructor(options: PlanckAdapterOptions = {}) {
		// Mirror the BasePlugin version-check pattern: refuse to construct
		// against a melonJS that's too old to support the PhysicsAdapter
		// surface this adapter expects. Throwing here is loud and early —
		// the error names the required version so users know what to upgrade.
		if (utils.checkVersion(REQUIRED_MELONJS_VERSION, melonjsVersion) > 0) {
			throw new Error(
				`@melonjs/planck-adapter requires melonJS >= ${REQUIRED_MELONJS_VERSION}, ` +
					`but the loaded melonJS is ${melonjsVersion}.`,
			);
		}
		this.pixelsPerMeter = options.pixelsPerMeter ?? 32;
		this.subSteps = Math.max(1, Math.floor(options.subSteps ?? 1));
		this.velocityIterations = options.velocityIterations ?? 8;
		this.positionIterations = options.positionIterations ?? 3;
		// Default ≈ 10 m/s² at pixelsPerMeter=32 — Earth-feel gravity in
		// pixel space.
		const g = options.gravity ?? { x: 0, y: 320 };
		this.gravity = new Vector2d(g.x, g.y);
	}

	// -------------------------------------------------------------------
	// Unit conversion helpers (pixels ↔ meters)
	// -------------------------------------------------------------------

	/**
	 * pixels → meters
	 * @param px pixel value (melonJS pixel space)
	 */
	private px2m(px: number): number {
		return px / this.pixelsPerMeter;
	}

	/**
	 * meters → pixels
	 * @param m meter value (planck physics space)
	 */
	private m2px(m: number): number {
		return m * this.pixelsPerMeter;
	}

	// eslint-disable-next-line @typescript-eslint/no-deprecated -- `planck.Vec2` return type references the class (not the deprecated factory overload of the same name)
	private vec2InMeters(x: number, y: number): planck.Vec2 {
		return new planck.Vec2(this.px2m(x), this.px2m(y));
	}

	// -------------------------------------------------------------------
	// Lifecycle
	// -------------------------------------------------------------------

	init(world: World): void {
		this.melonWorld = world;
		this.world = new planck.World(
			this.vec2InMeters(this.gravity.x, this.gravity.y),
		);
		// Route planck's collision events to the renderable hooks. Box2D
		// fires begin-contact / end-contact discretely and continuously
		// reports active contacts via the contact list each step; we
		// dispatch START on begin-contact, END on end-contact, and ACTIVE
		// from a post-step pass over `world.getContactList()`.
		this.world.on("begin-contact", (contact: planck.Contact) => {
			this._dispatchContact(contact, "start");
		});
		this.world.on("end-contact", (contact: planck.Contact) => {
			this._dispatchContact(contact, "end");
		});
	}

	destroy(): void {
		// planck has no engine-level destroy; clear bodies + listeners and
		// drop references so GC can reclaim the world.
		for (let body = this.world.getBodyList(); body; ) {
			const next = body.getNext();
			this.world.destroyBody(body);
			body = next;
		}
		this.lockedRemovals.length = 0;
		// destroying the bodies destroyed their joints
		this.joints.clear();
		this.lockedJoints.length = 0;
		this.lockedJointRemovals.length = 0;
		this.lockedShapeUpdates.length = 0;
		this.bodyOrigins.clear();
		this.bodyMap.clear();
		this.renderableMap.clear();
		this.fixtureShapeMap.clear();
		this.velocityLimits.clear();
		this.pendingLimits = new WeakMap();
		this.defMap.clear();
		this.posOffsets.clear();
		this.turns.clear();
		this.reportedShapes.clear();
		this.started.clear();
		this.dispatching.length = 0;
	}

	step(dt: number): void {
		// Mirror BuiltinAdapter/MatterAdapter pause behavior: when the
		// engine is paused (browser loses focus, state.pause(), etc.)
		// skip the physics step entirely.
		if (state.isPaused()) {
			return;
		}
		// a step of no length simulates nothing, and one that is not a
		// number would turn every body it touched into NaN for good
		if (!(dt > 0) || !Number.isFinite(dt)) {
			return;
		}
		// Mirror gravity (user may have mutated this.gravity since init).
		this.world.setGravity(this.vec2InMeters(this.gravity.x, this.gravity.y));
		// melonJS passes dt in ms; planck wants seconds. Substepping
		// matches the matter-adapter shape: N ticks of `dt/N` instead of
		// one full-dt step, for narrow-phase accuracy on fast bodies.
		const dtSeconds = dt / 1000;
		if (this.subSteps === 1) {
			this._stepWorld(dtSeconds);
		} else {
			const sub = dtSeconds / this.subSteps;
			for (let i = 0; i < this.subSteps; i++) {
				this._stepWorld(sub);
			}
		}
		this._clampVelocities();
		this._dispatchActiveContacts();
	}

	/**
	 * One `world.step`, then the joints and bodies added or removed while it
	 * ran: the world is unlocked again, so planck acts on them now. Joints
	 * removed first, as destroying a body destroys its joints too.
	 * @param seconds the time to advance the world by
	 */
	private _stepWorld(seconds: number): void {
		this.world.step(seconds, this.velocityIterations, this.positionIterations);
		if (this.lockedJointRemovals.length > 0) {
			for (const joint of this.lockedJointRemovals) {
				this.world.destroyJoint(joint);
			}
			this.lockedJointRemovals.length = 0;
		}
		if (this.lockedRemovals.length > 0) {
			for (const body of this.lockedRemovals) {
				this.world.destroyBody(body);
			}
			this.lockedRemovals.length = 0;
		}
		if (this.lockedJoints.length > 0) {
			for (const joint of this.lockedJoints) {
				this.world.createJoint(joint);
			}
			this.lockedJoints.length = 0;
		}
		if (this.lockedShapeUpdates.length > 0) {
			// a body removed since is skipped: updateShape() ignores a
			// renderable without one
			const updates = this.lockedShapeUpdates.splice(0);
			for (const { renderable, shapes } of updates) {
				this.updateShape(renderable, shapes);
			}
		}
	}

	/**
	 * Draw a renderable as its body is turned. The body turns about its own
	 * origin, which sits `-posOffset` from the renderable's `pos`.
	 * @param renderable - the renderable
	 * @param angle - the body's angle, in radians
	 */
	private drawTurn(renderable: Renderable, angle: number): void {
		const offset = this.posOffsets.get(renderable);
		this.turns.draw(renderable, angle, -(offset?.x ?? 0), -(offset?.y ?? 0));
	}

	syncFromPhysics(): void {
		for (const [body, renderable] of this.renderableMap) {
			// Renderables can be destroyed mid-step (level reset, pool
			// recycle, removeChild); skip those instead of crashing.
			// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- runtime guard: pos is typed non-null but the pool releases it on recycle
			if (!renderable.pos) {
				continue;
			}
			const p = body.getPosition();
			const px = this.m2px(p.x);
			const py = this.m2px(p.y);
			const off = this.posOffsets.get(renderable);
			if (off) {
				renderable.pos.x = px + off.x;
				renderable.pos.y = py + off.y;
			} else {
				renderable.pos.x = px;
				renderable.pos.y = py;
			}
			this.drawTurn(renderable, body.getAngle());
		}
	}

	// -------------------------------------------------------------------
	// Body registration
	// -------------------------------------------------------------------

	addBody(renderable: Renderable, def: BodyDefinition): PlanckAdapter.Body {
		// The frame the renderable DRAWS in. `anchorPoint` shifts a
		// renderable's bounds by `-size * anchorPoint` and `preDraw` shifts
		// its pixels by the same amount, and collision shapes are authored in
		// that same frame, so the body is built there rather than on `pos`.
		// Zero for an anchor of (0, 0) — what `Entity` and Tiled objects set —
		// so those paths are unchanged. Zero too when the renderable opts out
		// of the anchor entirely via `applyAnchorTransform === false`, the
		// flag `preDraw` itself reads: a `GLTFModel`, and a `Mesh` on the
		// `Camera3d` world-space path, place themselves by their own transform
		// and draw at `pos` with no anchor shift, so taking one off here would
		// build the body half a bounds box away from the model. Guarded on
		// `Number.isFinite` as `preDraw` is: a `Container`'s default size is
		// `Infinity`, and `Infinity * 0` is `NaN`.
		const anchored = renderable.applyAnchorTransform;
		const anchorX =
			anchored && Number.isFinite(renderable.width)
				? renderable.width * renderable.anchorPoint.x
				: 0;
		const anchorY =
			anchored && Number.isFinite(renderable.height)
				? renderable.height * renderable.anchorPoint.y
				: 0;
		const baseX = renderable.pos.x - anchorX;
		const baseY = renderable.pos.y - anchorY;

		// Compute the shape centroid in renderable-local pixel space. We
		// register the body anchor at that centroid (in world meters), so
		// the rotation pivot matches melonJS's "rotate around centre"
		// expectation when the user opts into rotation.
		const centroid = this._computeCentroid(def.shapes);
		const bodyWorldPx = { x: baseX + centroid.x, y: baseY + centroid.y };

		// build every shape first, so a refused one leaves no body behind,
		// nor takes away the one the renderable had
		const built: {
			shape: BodyShape;
			shapeIndex: number;
			planckShape: planck.Shape;
		}[] = [];
		for (const [shapeIndex, shape] of def.shapes.entries()) {
			// `isActive === false` keeps a shape out of the simulation without
			// removing it from the body — no fixture, so Box2D never sees it
			if ((shape as { isActive?: boolean }).isActive === false) {
				continue;
			}
			const planckShape = this._shapeToPlanck(shape, centroid);
			if (planckShape) {
				built.push({ shape, shapeIndex, planckShape });
			}
		}
		// a renderable has one body: a second one replaces the first
		this.removeBody(renderable);

		const bodyDef: planck.BodyDef = {
			type: def.type,
			position: this.vec2InMeters(bodyWorldPx.x, bodyWorldPx.y),
			angle: 0,
			// unset means planck's own default, which is `false`: a rigid body
			// rotates unless told not to
			fixedRotation: def.fixedRotation === true,
			linearDamping: this._scalarOf(def.frictionAir) ?? 0,
			// `frictionAir` damps rotation as well as translation, which is
			// what matter does with the same field: its integrator multiplies
			// angular velocity by the same factor. Left unset, planck's own
			// default of 0 means a spin never decays, so a body that picks up
			// rotation keeps it forever. That only became visible once
			// rotation stopped being locked by default.
			angularDamping: this._scalarOf(def.frictionAir) ?? 0,
			gravityScale: def.gravityScale ?? 1,
			bullet: false,
		};
		const body = this.world.createBody(bodyDef);

		// Attach each shape as a fixture, with vertices in body-local
		// meters (renderable-space shape position minus centroid, divided
		// by pixelsPerMeter).
		for (const { shape, shapeIndex, planckShape } of built) {
			// Per-shape collision settings (melonJS #1590) override the
			// body-level ones. This backend needs no special handling for them:
			// it already builds one fixture per shape, and Box2D filters and
			// flags sensors per FIXTURE — so the shape-level values simply feed
			// the fields that were previously fed from the body.
			const shapeType = (shape as { collisionType?: number }).collisionType;
			const shapeMask = (shape as { collisionMask?: number }).collisionMask;
			const shapeTrigger = (shape as { isTrigger?: boolean }).isTrigger;
			const fixtureDef: planck.FixtureOpt = {
				density: def.density ?? (def.type === "static" ? 0 : 1),
				friction: def.friction ?? 0.2,
				restitution: def.restitution ?? 0,
				// a trigger shape is a sensor fixture: it reports contacts and
				// contributes nothing to the solver
				isSensor: def.isSensor === true || shapeTrigger === true,
				// melonJS collisionType/Mask map directly onto Box2D's
				// categoryBits/maskBits. With no mask, collide with every
				// collision type, as the other adapters do: Box2D's own default
				// (0xFFFF) ignored user types from bit 16 up.
				filterCategoryBits:
					typeof shapeType === "number"
						? shapeType
						: typeof def.collisionType === "number"
							? def.collisionType
							: 0x0001,
				filterMaskBits:
					typeof shapeMask === "number"
						? shapeMask
						: typeof def.collisionMask === "number"
							? def.collisionMask
							: collision.types.ALL_OBJECT,
			};
			const fixture = body.createFixture(planckShape, fixtureDef);
			// Box2D reports contacts per FIXTURE pair, and this backend already
			// builds one fixture per shape, so remembering the origin shape here is
			// all that shape-level collision events need (melonjs#1596). Note the
			// index is the position in `def.shapes`, which includes shapes skipped
			// for `isActive === false` above, so it stays aligned with
			// `body.shapes` on the melonJS side.
			this.fixtureShapeMap.set(fixture, { shape, index: shapeIndex });
		}

		// Box2D recomputes mass from fixtures when fixtures are added; for
		// dynamic bodies with zero-density (rare) the mass stays zero,
		// which Box2D treats as "infinite mass" — same as static. Force a
		// recompute so the user gets the expected dynamic behaviour.
		if (def.type === "dynamic") {
			body.resetMassData();
		}

		this.bodyMap.set(renderable, body);
		this.renderableMap.set(body, renderable);
		this.defMap.set(renderable, def);
		// the definition's cap, or else one set before the body was built
		const limit = def.maxVelocity ?? this.pendingLimits.get(renderable);
		this.pendingLimits.delete(renderable);
		if (limit) {
			this.setMaxVelocity(renderable, limit);
		}
		// Maps the body origin back onto `renderable.pos` on the way out of
		// the simulation. The body is anchored in the renderable's DRAWN
		// frame (`pos - anchor`), so the anchor has to come back on here or
		// every sync would pull the sprite to `pos - anchor` and a body that
		// never moved would appear to jump on its first step.
		this.turns.begin(renderable);
		this.posOffsets.set(renderable, {
			x: anchorX - centroid.x,
			y: anchorY - centroid.y,
		});
		this.bodyOrigins.set(renderable, { x: centroid.x, y: centroid.y });

		// Helper methods spliced onto the planck body so user code can
		// write `renderable.body.setVelocity(x, y)` regardless of which
		// adapter is active. The body is still a real `planck.Body`.
		//
		// **Splicing rule:** only splice helpers whose name doesn't
		// already exist on `planck.Body` with the same signature. Methods
		// like `setAngularVelocity`, `getAngle`, `applyTorque`, and
		// `setGravityScale` are NATIVE on planck.Body with signatures
		// compatible with `PhysicsBody`; the native implementations
		// already satisfy the portable contract, so we leave them alone
		// and let TS see them via the `planck.Body` half of the
		// `PlanckAdapter.Body` intersection type. Splicing those would
		// shadow the native method AND recurse (`body.setAngularVelocity`
		// would call the helper, which would call `body.setAngularVelocity`,
		// …). Verified by `tests/planck-adapter.spec.ts`.
		//
		// `applyForce` IS spliced because its signature differs from the
		// native — the portable helper takes `(x, y, pointX?, pointY?)`
		// numbers while planck's native takes `(Vec2, Vec2, wake?)`. The
		// native is reachable via `body.applyForceToCenter(Vec2)`, or as
		// `planck.Body.prototype.applyForce.call(body, …)`: the helper is an
		// own property of the body, so no cast gets past it.
		// Capture native applyForce reference so the spliced helper can
		// reach the real planck method without recursing. Also stored on
		// the adapter (in `nativeApplyForce`) so adapter-level methods
		// can reach the native signature too.
		const nativeApplyForce = body.applyForce.bind(body);
		this.nativeApplyForce.set(body, nativeApplyForce);
		// All helpers are arrow functions so `this` lexically refers to
		// the adapter (not the helpers object literal). Avoids the
		// `const self = this` aliasing pattern that no-this-alias forbids.
		const helpers: Omit<PhysicsBody, "collisionType" | "collisionMask"> = {
			setVelocity: (x: number, y: number) => {
				body.setLinearVelocity(this.vec2InMeters(x, y));
			},
			getVelocity: (out?: Vector2d): Vector2d => {
				const v = body.getLinearVelocity();
				return (out ?? new Vector2d()).set(this.m2px(v.x), this.m2px(v.y));
			},
			applyForce: (x: number, y: number, pointX?: number, pointY?: number) => {
				// Planck's native `applyForce(Vec2, Vec2, wake)` is
				// inherently lever-arm-aware: applying a force at a
				// point != body anchor generates a torque automatically.
				// Pass the point through when provided, otherwise use the
				// body anchor (pure linear, matching the 2-arg call).
				const point =
					typeof pointX === "number" && typeof pointY === "number"
						? this.vec2InMeters(pointX, pointY)
						: body.getPosition();
				nativeApplyForce(this.vec2InMeters(x, y), point, true);
			},
			applyImpulse: (x: number, y: number) => {
				body.applyLinearImpulse(
					this.vec2InMeters(x, y),
					body.getPosition(),
					true,
				);
			},
			setSensor: (isSensor = true) => {
				for (
					let fixture = body.getFixtureList();
					fixture;
					fixture = fixture.getNext()
				) {
					fixture.setSensor(isSensor);
				}
			},
			setStatic: (isStatic = true) => {
				body.setType(isStatic ? "static" : "dynamic");
			},
			setCollisionMask: (mask: number) => {
				for (
					let fixture = body.getFixtureList();
					fixture;
					fixture = fixture.getNext()
				) {
					fixture.setFilterMaskBits(mask);
				}
			},
			setCollisionType: (type: number) => {
				for (
					let fixture = body.getFixtureList();
					fixture;
					fixture = fixture.getNext()
				) {
					fixture.setFilterCategoryBits(type);
				}
			},
			/**
			 * Replace the body's mass while preserving center of mass +
			 * inertia. Used when game code needs a body to feel heavier
			 * or lighter without rebuilding it.
			 * @param m new mass value in kilograms
			 */
			setMass: (m: number) => {
				// planck.getMassData(out) fills the passed object in place
				// (Box2D's "scratch buffer" convention); allocate a fresh
				// MassData, read current mass/center/inertia, swap in the
				// new mass, then write back via setMassData.
				const data: planck.MassData = {
					center: new planck.Vec2(0, 0),
					mass: 0,
					I: 0,
				};
				body.getMassData(data);
				data.mass = m;
				body.setMassData(data);
			},
			setBounce: (r: number) => {
				for (
					let fixture = body.getFixtureList();
					fixture;
					fixture = fixture.getNext()
				) {
					fixture.setRestitution(r);
				}
			},
			// NOTE: `setGravityScale`, `setAngularVelocity`,
			// `getAngularVelocity`, `setAngle`, `getAngle`, and
			// `applyTorque` are deliberately NOT spliced — planck.Body
			// already provides them with compatible signatures, and the
			// PhysicsAdapter.Body intersection type surfaces them via the
			// `planck.Body` side of the intersection.
		};
		Object.assign(body, helpers);

		// Live getter/setter aliases for `collisionType` / `collisionMask`
		// that read the first shape's filter bits and write every fixture's.
		// Box2D keeps its fixture list newest first, so the first shape's
		// fixture is the list's last. Each
		// fixture has its own filter in Box2D; we surface the body-wide
		// aliases here because user code expects single values. Writes
		// propagate to every fixture (see setCollisionType / setCollisionMask).
		Object.defineProperties(body, {
			collisionType: {
				get(this: planck.Body) {
					const f = firstShapeFixture(this);
					return f ? f.getFilterCategoryBits() : 0;
				},
				set(this: planck.Body, v: number) {
					for (
						let fixture = this.getFixtureList();
						fixture;
						fixture = fixture.getNext()
					) {
						fixture.setFilterCategoryBits(v);
					}
				},
				configurable: true,
				enumerable: true,
			},
			collisionMask: {
				get(this: planck.Body) {
					const f = firstShapeFixture(this);
					return f ? f.getFilterMaskBits() : 0;
				},
				set(this: planck.Body, v: number) {
					for (
						let fixture = this.getFixtureList();
						fixture;
						fixture = fixture.getNext()
					) {
						fixture.setFilterMaskBits(v);
					}
				},
				configurable: true,
				enumerable: true,
			},
		});

		const adapterBody = body as PlanckAdapter.Body;
		renderable.body = adapterBody;
		// as the builtin `Body` constructor does: a renderable with a body
		// takes part in physics and receives pointer events
		renderable.isKinematic = false;
		return adapterBody;
	}

	removeBody(renderable: Renderable): void {
		const body = this.bodyMap.get(renderable);
		if (body) {
			// a partner still touching this body learns the contact ended now:
			// planck would report it only once the body is destroyed, which
			// waits for the step to end when the world is locked
			this._endContacts(body);
			// one of their hooks may have taken this body out already
			if (this.bodyMap.get(renderable) !== body) {
				return;
			}
			// destroying the body destroys its joints: forget them, and drop
			// any still waiting for the step to end
			for (let edge = body.getJointList(); edge; edge = edge.next) {
				if (edge.joint) {
					this.joints.delete(edge.joint);
				}
			}
			for (const queue of [this.lockedJoints, this.lockedJointRemovals]) {
				for (let i = queue.length - 1; i >= 0; i--) {
					if (queue[i].getBodyA() === body || queue[i].getBodyB() === body) {
						this.joints.delete(queue[i]);
						queue.splice(i, 1);
					}
				}
			}
			this.bodyOrigins.delete(renderable);
			if (this.world.isLocked()) {
				// inside a step (a contact event handler): planck ignores
				// `destroyBody` there without a word, which left a body that
				// nothing tracked but that still collided. Destroy it once the
				// step ends; dropping it from the maps now already keeps it
				// out of every event and query.
				this.lockedRemovals.push(body);
			} else {
				this.world.destroyBody(body);
			}
			this.bodyMap.delete(renderable);
			this.renderableMap.delete(body);
			for (let f = body.getFixtureList(); f; f = f.getNext()) {
				this.fixtureShapeMap.delete(f);
			}
			this.velocityLimits.delete(renderable);
			this.defMap.delete(renderable);
			this.posOffsets.delete(renderable);
			this.turns.end(renderable);
			// `updateShape` is a remove + add, so this also stops a reshaped
			// body reporting its previous geometry
			this.reportedShapes.delete(renderable);
		}
	}

	updateShape(renderable: Renderable, shapes: BodyShape[]): void {
		// Box2D doesn't support live shape mutation; rebuild the body and
		// carry forward its angle and its linear + angular velocity, so a
		// moving body whose shape changes mid-flight doesn't stop dead or
		// snap upright.
		const oldDef = this.defMap.get(renderable);
		if (!oldDef) {
			return;
		}
		if (this.world.isLocked()) {
			// inside a step (a contact event handler): planck refuses to make
			// a body there. Reshape it once the step ends
			this.lockedShapeUpdates.push({ renderable, shapes });
			return;
		}
		const oldBody = this.bodyMap.get(renderable);
		const savedVel = oldBody
			? { x: oldBody.getLinearVelocity().x, y: oldBody.getLinearVelocity().y }
			: undefined;
		const savedAngVel = oldBody?.getAngularVelocity() ?? 0;
		const savedAngle = oldBody?.getAngle() ?? 0;
		const savedPos = oldBody
			? { x: oldBody.getPosition().x, y: oldBody.getPosition().y }
			: undefined;
		const oldOrigin = this.bodyOrigins.get(renderable);
		this.removeBody(renderable);
		const newBody = this.addBody(renderable, { ...oldDef, shapes });
		const newOrigin = this.bodyOrigins.get(renderable);
		if (savedPos && oldOrigin && newOrigin) {
			// the new centre where it lies on the turned body, so the body
			// stays where it stood
			const dx = newOrigin.x - oldOrigin.x;
			const dy = newOrigin.y - oldOrigin.y;
			const cos = Math.cos(savedAngle);
			const sin = Math.sin(savedAngle);
			newBody.setTransform(
				{
					x: savedPos.x + this.px2m(dx * cos - dy * sin),
					y: savedPos.y + this.px2m(dx * sin + dy * cos),
				},
				savedAngle,
			);
		}
		if (savedVel) {
			newBody.setLinearVelocity(new planck.Vec2(savedVel.x, savedVel.y));
			newBody.setAngularVelocity(savedAngVel);
		}
		// the old body took its joints with it: the world builds them again
		(this.melonWorld as WorldJointHook)._rebuildJointsOf?.(renderable);
	}

	/**
	 * Make a joint between two bodies: what `world.addJoint()` calls, which
	 * game code uses instead. A `"hinge"` is a planck `RevoluteJoint`, a
	 * `"rope"` a `RopeJoint`, a `"weld"` a `WeldJoint` and a `"slider"` a
	 * `PrismaticJoint`. Made during a step (from a collision handler), the
	 * joint takes effect once the step ends: planck refuses to change its
	 * world while it steps.
	 * @param def - what to join, and how, in pixels and radians
	 * @returns the planck joint
	 */
	addJoint(def: PlanckJointDefinition): planck.Joint {
		const bodyA = this.bodyMap.get(def.a);
		const bodyB = this.bodyMap.get(def.b);
		if (bodyA === undefined || bodyB === undefined) {
			throw new Error(
				"@melonjs/planck-adapter: addJoint() needs both renderables to have a body in the world; add them with addChild() first.",
			);
		}
		const localAnchorB = this._localAnchor(def.b, def.anchorB);
		const base = {
			bodyA,
			bodyB,
			// no anchor on `a`: the point of `a` under b's anchor, so nothing
			// moves when the joint is made; a rope joins the two centres
			localAnchorA:
				def.anchorA === undefined && def.type !== "rope"
					? bodyA.getLocalPoint(bodyB.getWorldPoint(localAnchorB))
					: this._localAnchor(def.a, def.anchorA),
			localAnchorB,
			collideConnected: def.collideConnected === true,
		};
		// the defaults resolved here are written back, so the same joint is
		// made again when the world rebuilds it (`setAdapter`, `updateShape`)
		if (def.anchorA === undefined) {
			const origin = this.bodyOrigins.get(def.a) ?? { x: 0, y: 0 };
			def.anchorA = {
				x: this.m2px(base.localAnchorA.x) + origin.x,
				y: this.m2px(base.localAnchorA.y) + origin.y,
			};
		}
		if (def.anchorB === undefined) {
			// b's centre now, which a new shape would move
			const origin = this.bodyOrigins.get(def.b) ?? { x: 0, y: 0 };
			def.anchorB = { x: origin.x, y: origin.y };
		}
		const limited = def.limits !== undefined;
		let joint: planck.Joint;
		switch (def.type) {
			case "hinge":
				joint = new planck.RevoluteJoint({
					...base,
					// the angle is b's minus a's, as on Rapier
					referenceAngle: 0,
					enableLimit: limited,
					lowerAngle: def.limits?.min ?? 0,
					upperAngle: def.limits?.max ?? 0,
				});
				break;
			case "rope":
				if (def.maxLength === undefined) {
					const pa = bodyA.getWorldPoint(base.localAnchorA);
					const pb = bodyB.getWorldPoint(base.localAnchorB);
					def.maxLength = this.m2px(Math.hypot(pb.x - pa.x, pb.y - pa.y));
				}
				joint = new planck.RopeJoint({
					...base,
					maxLength: this.px2m(def.maxLength),
				});
				break;
			case "weld":
				joint = new planck.WeldJoint({
					...base,
					// welded as they stand
					referenceAngle: bodyB.getAngle() - bodyA.getAngle(),
				});
				break;
			case "slider": {
				const axis = def.axis ?? { x: 1, y: 0 };
				const length = Math.hypot(axis.x, axis.y);
				joint = new planck.PrismaticJoint({
					...base,
					localAxisA: new planck.Vec2(axis.x / length, axis.y / length),
					// joined as they stand: b keeps its own angle, as on a weld
					referenceAngle: bodyB.getAngle() - bodyA.getAngle(),
					enableLimit: limited,
					lowerTranslation: this.px2m(def.limits?.min ?? 0),
					upperTranslation: this.px2m(def.limits?.max ?? 0),
				});
				break;
			}
			default:
				throw new Error(
					`@melonjs/planck-adapter: unknown joint type "${String((def as { type: unknown }).type)}"; use "hinge", "rope", "weld" or "slider".`,
				);
		}
		if (this.world.isLocked()) {
			this.lockedJoints.push(joint);
		} else {
			this.world.createJoint(joint);
		}
		this.joints.add(joint);
		return joint;
	}

	/**
	 * Remove a joint {@link PlanckAdapter.addJoint} made: what
	 * `world.removeJoint()` calls. A joint already gone, with one of its
	 * bodies, is ignored.
	 * @param joint - the planck joint
	 */
	removeJoint(joint: planck.Joint): void {
		if (!this.joints.delete(joint)) {
			return;
		}
		const queued = this.lockedJoints.indexOf(joint);
		if (queued !== -1) {
			// never made: nothing to destroy
			this.lockedJoints.splice(queued, 1);
		} else if (this.world.isLocked()) {
			this.lockedJointRemovals.push(joint);
		} else {
			this.world.destroyJoint(joint);
		}
	}

	/**
	 * A joint anchor, given in the renderable's own space in pixels, as a
	 * point on its body in meters. No anchor is the body's origin.
	 * @param renderable - the renderable owning the body
	 * @param anchor - the anchor in pixels, or undefined
	 * @returns the body-local anchor
	 */
	private _localAnchor(
		renderable: Renderable,
		anchor?: planck.Vec2Value,
	): planck.Vec2Value {
		if (anchor === undefined) {
			return { x: 0, y: 0 };
		}
		const origin = this.bodyOrigins.get(renderable) ?? { x: 0, y: 0 };
		return this.vec2InMeters(anchor.x - origin.x, anchor.y - origin.y);
	}

	// -------------------------------------------------------------------
	// Portable velocity / force / position API
	// -------------------------------------------------------------------

	getVelocity(renderable: Renderable, out?: Vector2d): Vector2d {
		const body = this.bodyMap.get(renderable);
		const target = out ?? new Vector2d();
		if (body) {
			const v = body.getLinearVelocity();
			return target.set(this.m2px(v.x), this.m2px(v.y));
		}
		return target.set(0, 0);
	}

	setVelocity(renderable: Renderable, v: Vector2d): void {
		const body = this.bodyMap.get(renderable);
		if (body) {
			body.setLinearVelocity(this.vec2InMeters(v.x, v.y));
		}
	}

	applyForce(renderable: Renderable, force: Vector2d, point?: Vector2d): void {
		const body = this.bodyMap.get(renderable);
		if (!body) return;
		const p = point ? this.vec2InMeters(point.x, point.y) : body.getPosition();
		// `body.applyForce` is shadowed by the portable helper after
		// splice (takes numbers, not Vec2s); fall back to the saved
		// native reference for the raw planck (Vec2, Vec2, wake)
		// signature.
		this.nativeApplyForce.get(body)?.(
			this.vec2InMeters(force.x, force.y),
			p,
			true,
		);
	}

	applyImpulse(
		renderable: Renderable,
		impulse: Vector2d,
		point?: Vector2d,
	): void {
		const body = this.bodyMap.get(renderable);
		if (!body) return;
		const p = point ? this.vec2InMeters(point.x, point.y) : body.getPosition();
		body.applyLinearImpulse(this.vec2InMeters(impulse.x, impulse.y), p, true);
	}

	setPosition(renderable: Renderable, p: Vector2d): void {
		const body = this.bodyMap.get(renderable);
		if (body) {
			// `p` is in renderable.pos space (typically top-left). The body
			// is anchored at the shape centroid; convert via the cached
			// offset so syncFromPhysics keeps renderable.pos at the
			// requested value.
			const off = this.posOffsets.get(renderable);
			const wpx = p.x - (off?.x ?? 0);
			const wpy = p.y - (off?.y ?? 0);
			body.setTransform(this.vec2InMeters(wpx, wpy), body.getAngle());
		}
		renderable.pos.x = p.x;
		renderable.pos.y = p.y;
	}

	setAngle(renderable: Renderable, angle: number): void {
		const body = this.bodyMap.get(renderable);
		if (body) {
			body.setTransform(body.getPosition(), angle);
			this.drawTurn(renderable, angle);
		}
	}

	getAngle(renderable: Renderable): number {
		const body = this.bodyMap.get(renderable);
		return body ? body.getAngle() : 0;
	}

	setAngularVelocity(renderable: Renderable, omega: number): void {
		const body = this.bodyMap.get(renderable);
		if (body) {
			body.setAngularVelocity(omega);
		}
	}

	getAngularVelocity(renderable: Renderable): number {
		const body = this.bodyMap.get(renderable);
		return body ? body.getAngularVelocity() : 0;
	}

	applyTorque(renderable: Renderable, torque: number): void {
		const body = this.bodyMap.get(renderable);
		if (body) {
			body.applyTorque(torque, true);
		}
	}

	// -------------------------------------------------------------------
	// Runtime body-property mutators
	// -------------------------------------------------------------------

	setStatic(renderable: Renderable, isStatic: boolean): void {
		const body = this.bodyMap.get(renderable);
		if (body) {
			body.setType(isStatic ? "static" : "dynamic");
		}
	}

	setGravityScale(renderable: Renderable, scale: number): void {
		const body = this.bodyMap.get(renderable);
		if (body) {
			body.setGravityScale(scale);
		}
	}

	setSensor(renderable: Renderable, isSensor: boolean): void {
		const body = this.bodyMap.get(renderable);
		if (!body) return;
		for (
			let fixture = body.getFixtureList();
			fixture;
			fixture = fixture.getNext()
		) {
			fixture.setSensor(isSensor);
		}
	}

	setFrictionAir(
		renderable: Renderable,
		friction: number | { x: number; y: number },
	): void {
		const body = this.bodyMap.get(renderable);
		if (!body) return;
		// both, as `addBody` sets them from the `bodyDef`'s `frictionAir`
		const damping = this._scalarOf(friction) ?? 0;
		body.setLinearDamping(damping);
		body.setAngularDamping(damping);
	}

	setMaxVelocity(
		renderable: Renderable,
		limit: { x: number; y: number },
	): void {
		const copy = { x: limit.x, y: limit.y };
		if (this.bodyMap.has(renderable)) {
			this.velocityLimits.set(renderable, copy);
		} else {
			// no body yet: kept for the one `addBody` builds, unless the
			// body definition has a cap of its own
			this.pendingLimits.set(renderable, copy);
		}
	}

	getMaxVelocity(renderable: Renderable): { x: number; y: number } {
		// a copy, so changing it does not change the cap; and no cap reads as
		// Infinity, where `{ 0, 0 }` read as a cap that holds the body still
		const limit =
			this.velocityLimits.get(renderable) ?? this.pendingLimits.get(renderable);
		return limit ? { x: limit.x, y: limit.y } : { x: Infinity, y: Infinity };
	}

	setCollisionType(renderable: Renderable, type: number): void {
		const body = this.bodyMap.get(renderable);
		if (!body) return;
		for (
			let fixture = body.getFixtureList();
			fixture;
			fixture = fixture.getNext()
		) {
			fixture.setFilterCategoryBits(type);
		}
	}

	setCollisionMask(renderable: Renderable, mask: number): void {
		const body = this.bodyMap.get(renderable);
		if (!body) return;
		for (
			let fixture = body.getFixtureList();
			fixture;
			fixture = fixture.getNext()
		) {
			fixture.setFilterMaskBits(mask);
		}
	}

	// -------------------------------------------------------------------
	// Debug surface
	// -------------------------------------------------------------------

	/**
	 * Adapter-side debug surface: the body's AABB in renderable-local
	 * pixel coordinates. Planck computes fixture AABBs in world meters;
	 * we union them, convert to pixels, then subtract `renderable.pos`
	 * so the debug plugin (which translates to renderable origin before
	 * drawing) gets local-space bounds.
	 * @param renderable - the renderable whose body bounds to read
	 * @param out - destination `Bounds` (filled in place, also returned)
	 */
	getBodyAABB(renderable: Renderable, out: Bounds): Bounds | undefined {
		const body = this.bodyMap.get(renderable);
		if (!body) return undefined;
		let minX = Number.POSITIVE_INFINITY;
		let minY = Number.POSITIVE_INFINITY;
		let maxX = Number.NEGATIVE_INFINITY;
		let maxY = Number.NEGATIVE_INFINITY;
		const tmpAABB = new planck.AABB();
		for (
			let fixture = body.getFixtureList();
			fixture;
			fixture = fixture.getNext()
		) {
			// Each fixture may have multiple child proxies (for chain
			// shapes); for the primitive shapes we use, child 0 is the
			// canonical AABB. planck always returns a defined AABB for
			// valid child indices.
			//
			// Measured rather than assumed: the broadphase proxy tracks the
			// exact AABB to within 0.001 m (0.03 px at the default scale) and
			// does not drift with speed, so there is nothing to gain from
			// recomputing it per fixture per frame.
			const aabb = fixture.getAABB(0);
			tmpAABB.combine(aabb);
			if (aabb.lowerBound.x < minX) minX = aabb.lowerBound.x;
			if (aabb.lowerBound.y < minY) minY = aabb.lowerBound.y;
			if (aabb.upperBound.x > maxX) maxX = aabb.upperBound.x;
			if (aabb.upperBound.y > maxY) maxY = aabb.upperBound.y;
		}
		if (minX === Number.POSITIVE_INFINITY) return undefined;
		const rp = renderable.pos;
		out.setMinMax(
			this.m2px(minX) - rp.x,
			this.m2px(minY) - rp.y,
			this.m2px(maxX) - rp.x,
			this.m2px(maxY) - rp.y,
		);
		return out;
	}

	/**
	 * Adapter-side debug surface: the body's collision shapes in
	 * renderable-local coordinates, **at the body's current rotation**.
	 *
	 * The authored `def.shapes` are the pose the body was created with;
	 * rotation lives in the physics body, not in them. Returning them
	 * unrotated made anything reading this — the debug overlay most visibly —
	 * describe a spinning body with an axis-aligned shape. Read-only.
	 * @param renderable - the renderable whose body shapes to read
	 */
	getBodyShapes(renderable: Renderable): readonly BodyShape[] {
		// Reported from PLANCK'S OWN fixtures, not by re-rotating the authored
		// shapes. The fixture vertices are body-local and the body transform
		// supplies the pose, so there is no pivot to derive and nothing to keep
		// in sync with `syncFromPhysics`.
		//
		// Note the transform's origin is the BODY ORIGIN, not its centre of
		// mass: Box2D composes `world = xf.p + R(angle) * local`, and
		// `getLocalCenter()` is a different point entirely on a compound body.
		// Reading it back sidesteps that distinction rather than encoding it.
		//
		// It also reports what actually collides, which the authored shapes do
		// not: an Ellipse is simulated as a circle of the average radius, a
		// concave polygon is hulled, and a shape with `isActive: false` has no
		// fixture at all.
		const body = this.bodyMap.get(renderable);
		if (body === undefined) {
			return [];
		}
		const xf = body.getTransform();
		const cos = xf.q.c;
		const sin = xf.q.s;
		const ox = this.m2px(xf.p.x) - renderable.pos.x;
		const oy = this.m2px(xf.p.y) - renderable.pos.y;

		let cached = this.reportedShapes.get(renderable);
		let i = 0;
		// the fixture list is newest-first, so it runs opposite to `def.shapes`
		const fixtures: planck.Fixture[] = [];
		for (let f = body.getFixtureList(); f; f = f.getNext()) {
			fixtures.push(f);
		}
		fixtures.reverse();

		// rebuilt only when the STRUCTURE changes — the pose below is refreshed
		// in place, so a spinning body allocates nothing per frame
		if (cached === undefined || cached.length !== fixtures.length) {
			cached = [];
			this.reportedShapes.set(renderable, cached);
		}

		for (const fixture of fixtures) {
			const shape = fixture.getShape();
			if (shape.getType() === "circle") {
				// structurally typed rather than cast to `CircleShape`: that
				// name resolves to planck's deprecated factory overload, and
				// these two accessors are all this needs
				const circle = shape as unknown as {
					getCenter(): { x: number; y: number };
					getRadius(): number;
				};
				const c = circle.getCenter();
				const cx = this.m2px(c.x);
				const cy = this.m2px(c.y);
				const r = this.m2px(circle.getRadius());
				const x = ox + (cos * cx - sin * cy);
				const y = oy + (sin * cx + cos * cy);
				const existing = cached[i];
				if (existing instanceof Ellipse) {
					existing.pos.set(x, y);
					existing.radiusV.set(r, r);
				} else {
					cached[i] = new Ellipse(x, y, r * 2, r * 2);
				}
				i++;
				continue;
			}
			// `computeDistanceProxy` is the public way to reach a polygon's
			// vertices; it aliases the shape's own array rather than copying
			const proxy = this.shapeProxy;
			shape.computeDistanceProxy(proxy, 0);
			const count = proxy.getVertexCount();
			const existing = cached[i];
			const poly =
				existing instanceof Polygon && existing.points.length === count
					? existing
					: undefined;
			if (poly !== undefined) {
				for (let v = 0; v < count; v++) {
					const p = proxy.getVertex(v);
					const px = this.m2px(p.x);
					const py = this.m2px(p.y);
					poly.points[v].set(
						ox + (cos * px - sin * py),
						oy + (sin * px + cos * py),
					);
				}
				poly.pos.set(0, 0);
				poly.recalc();
				poly.updateBounds();
			} else {
				const pts: Vector2d[] = [];
				for (let v = 0; v < count; v++) {
					const p = proxy.getVertex(v);
					const px = this.m2px(p.x);
					const py = this.m2px(p.y);
					pts.push(
						new Vector2d(
							ox + (cos * px - sin * py),
							oy + (sin * px + cos * py),
						),
					);
				}
				cached[i] = new Polygon(
					0,
					0,
					pts as unknown as ConstructorParameters<typeof Polygon>[2],
				);
			}
			i++;
		}
		return cached;
	}

	/**
	 * Whether planck has put the body to sleep: a dynamic body at rest,
	 * which it leaves out of the simulation until a contact, a force or a
	 * velocity wakes it. `false` for a static or kinematic body (planck keeps
	 * a static body "not awake" from the start) and for a renderable this
	 * adapter does not know.
	 * @param renderable - the renderable whose body to read
	 * @returns `true` while the body sleeps
	 */
	isSleeping(renderable: Renderable): boolean {
		const body = this.bodyMap.get(renderable);
		return body !== undefined && body.isDynamic() && !body.isAwake();
	}

	isGrounded(renderable: Renderable): boolean {
		const body = this.bodyMap.get(renderable);
		if (!body) return false;
		// "Grounded" = at least one touching contact that pushes us UP,
		// the rule the builtin adapter applies too: a side contact (a
		// wall) never lands a body. Comparing the other body's position
		// instead made the side of a tall wall count once the player's
		// centre was above the wall's (wall climbing with repeated jumps),
		// and missed ground whose body origin, its first shape, sits above
		// the player (a Tiled polyline that starts on a ledge).
		//
		// Box2D's world-manifold normal points from fixture A to fixture B,
		// so the direction this body is pushed is `-normal` when it owns
		// fixture A and `+normal` when it owns fixture B.
		//
		// Sleeping bodies in Box2D keep their contact list but the
		// contact edges aren't refreshed until something wakes them up;
		// for a settled body the check is still accurate because the
		// sleeping contact's `isTouching` reflects the last resolved
		// state (which is the rested-on-floor state we care about).
		for (
			let contactEdge = body.getContactList();
			contactEdge;
			contactEdge = contactEdge.next
		) {
			const contact = contactEdge.contact;
			if (!contact.isTouching()) continue;
			const fixtureA = contact.getFixtureA();
			if (fixtureA.isSensor() || contact.getFixtureB().isSensor()) {
				// A sensor pushes nothing and Box2D computes no manifold for
				// it, so it keeps the rule it always had: the other body is
				// below us. Games use a sensor with a response of their own
				// as ground and rely on it to jump from there.
				//
				// `other` is nullable in planck's typings (a contact edge
				// can outlive its partner during destruction).
				const other = contactEdge.other;
				if (other && other.getPosition().y > body.getPosition().y) {
					return true;
				}
				continue;
			}
			const manifold = contact.getWorldManifold(this.groundManifold);
			if (!manifold) continue;
			const ny =
				fixtureA.getBody() === body ? -manifold.normal.y : manifold.normal.y;
			if (ny < -GROUND_NORMAL_Y) {
				return true;
			}
		}
		return false;
	}

	raycast(from: Vector2d, to: Vector2d): RaycastHit | null {
		const p1 = this.vec2InMeters(from.x, from.y);
		const p2 = this.vec2InMeters(to.x, to.y);
		// Plain primitives captured by the closure so TS narrowing
		// survives across the callback boundary — typing `hit` as a
		// nullable struct would either trip eslint's "always truthy"
		// CFA pass (because the callback assigns to it) or force a
		// `// eslint-disable-next-line` dance.
		let hitFixture: planck.Fixture | null = null;
		let hitPointX = 0;
		let hitPointY = 0;
		let hitNormalX = 0;
		let hitNormalY = 0;
		let hitFraction = 0;
		// Planck's rayCast callback returns the new ray fraction:
		// 0 = stop, 1 = continue, current value = clip to closest. We
		// return the fraction to clip and keep updating the hit state,
		// ending with the closest fixture along the ray.
		this.world.rayCast(p1, p2, (fixture, point, normal, fraction) => {
			hitFixture = fixture;
			hitPointX = point.x;
			hitPointY = point.y;
			hitNormalX = normal.x;
			hitNormalY = normal.y;
			hitFraction = fraction;
			return fraction;
		});
		// TS CFA can't see closure-captured assignments — the callback
		// above sets `hitFixture` but TS still narrows it to its initial
		// `null` here, so this check looks redundant. It is not: when
		// the ray misses everything, planck never invokes the callback
		// and the original `null` survives.
		// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
		if (hitFixture === null) return null;
		const body = (hitFixture as planck.Fixture).getBody();
		const renderable = this.renderableMap.get(body);
		if (!renderable) return null;
		return {
			renderable,
			point: new Vector2d(this.m2px(hitPointX), this.m2px(hitPointY)),
			normal: new Vector2d(hitNormalX, hitNormalY),
			fraction: hitFraction,
		};
	}

	queryAABB(rect: Rect): Renderable[] {
		const aabb = new planck.AABB(
			this.vec2InMeters(rect.pos.x, rect.pos.y),
			this.vec2InMeters(rect.pos.x + rect.width, rect.pos.y + rect.height),
		);
		const result: Renderable[] = [];
		const seen = new Set<planck.Body>();
		this.world.queryAABB(aabb, (fixture) => {
			const body = fixture.getBody();
			if (seen.has(body)) return true;
			seen.add(body);
			const r = this.renderableMap.get(body);
			if (r) result.push(r);
			return true;
		});
		return result;
	}

	// -------------------------------------------------------------------
	// Internal helpers
	// -------------------------------------------------------------------

	private _scalarOf(
		v: number | { x: number; y: number } | undefined,
	): number | undefined {
		if (v === undefined) return undefined;
		if (typeof v === "number") return v;
		// Planck only supports scalar linear damping; melonJS defs can be
		// {x, y} — average the two so the simulation feels close even when
		// the user passes per-axis values (rare).
		return (v.x + v.y) / 2;
	}

	private _clampVelocities(): void {
		for (const [renderable, limit] of this.velocityLimits) {
			const body = this.bodyMap.get(renderable);
			if (!body) continue;
			const v = body.getLinearVelocity();
			// Limits are in pixel-space; convert to m/s for comparison
			// with planck's linear velocity.
			const clamp = (value: number, px: number) => {
				// one that is not a number caps nothing (it would turn the
				// velocity itself into NaN); a negative one caps by its size
				if (Number.isNaN(px)) return value;
				const m = this.px2m(Math.abs(px));
				return Math.max(-m, Math.min(m, value));
			};
			const vx = clamp(v.x, limit.x);
			const vy = clamp(v.y, limit.y);
			if (vx !== v.x || vy !== v.y) {
				body.setLinearVelocity(new planck.Vec2(vx, vy));
			}
		}
	}

	private _dispatchActiveContacts(): void {
		// After each step, walk the world contact list for currently-
		// touching pairs and dispatch `onCollisionActive` / `onCollision`.
		// Begin/End are dispatched from the event handlers (instant), and
		// active is per-frame while contact persists. The contacts are
		// gathered first: a hook that removes a body destroys its contacts.
		const touching: planck.Contact[] = [];
		for (
			let contact = this.world.getContactList();
			contact;
			contact = contact.getNext()
		) {
			if (contact.isTouching() && this.started.has(contact)) {
				touching.push(contact);
			}
		}
		for (const contact of touching) {
			// an earlier hook may have ended it
			if (this.started.has(contact)) {
				this._dispatchContact(contact, "active");
			}
		}
	}

	/**
	 * Fire the hooks of one contact, on both renderables. A start or active
	 * hook may take a body of the pair out: see {@link Dispatch}.
	 * @param contact the Box2D contact being reported
	 * @param phase which lifecycle hook to fire
	 */
	private _dispatchContact(
		contact: planck.Contact,
		phase: "start" | "active" | "end",
	): void {
		const bodyA = contact.getFixtureA().getBody();
		const bodyB = contact.getFixtureB().getBody();
		const rA = this.renderableMap.get(bodyA);
		const rB = this.renderableMap.get(bodyB);
		if (!rA || !rB) return;
		if (phase === "end") {
			// a contact already ended (one of its bodies was removed), or
			// never started, is not ended again
			if (this.started.delete(contact)) {
				this._dispatch(contact, rA, rB, phase, EVERY_SIDE);
			}
			return;
		}
		if (phase === "start") {
			this.started.add(contact);
		}
		const { nx, ny, depth } = this._contactOf(contact);
		const current: Dispatch = {
			contact,
			bodyA,
			bodyB,
			rA,
			rB,
			nx,
			ny,
			depth,
			impulse: phase === "start" ? this._hitImpulse(contact) : undefined,
			entryA: this.fixtureShapeMap.get(contact.getFixtureA()),
			entryB: this.fixtureShapeMap.get(contact.getFixtureB()),
			// a contact already active had its start on every side
			reached: phase === "start" ? 0 : EVERY_SIDE,
			told: 0,
			ended: false,
		};
		this.dispatching.push(current);
		try {
			this._dispatch(
				contact,
				rA,
				rB,
				phase,
				EVERY_SIDE,
				phase === "start" ? current : undefined,
				current,
			);
		} finally {
			this.dispatching.splice(this.dispatching.indexOf(current), 1);
		}
		if (current.ended) {
			this._dispatch(
				contact,
				rA,
				rB,
				"end",
				current.reached & ~current.told,
				undefined,
				current,
			);
		}
	}

	/**
	 * Tell the contacts touching a body about to go that they ended.
	 * @param body the body leaving the world
	 */
	private _endContacts(body: planck.Body): void {
		// a contact whose start or active hooks are running: the side going
		// out hears the end now, the other once those hooks are done, so
		// that no one hears of an end before its start
		for (const d of this.dispatching) {
			const going =
				(d.bodyA === body ? SIDE_A | SHAPE_A : 0) |
				(d.bodyB === body ? SIDE_B | SHAPE_B : 0);
			if (going !== 0 && (this.started.delete(d.contact) || d.ended)) {
				d.ended = true;
				const sides = going & d.reached & ~d.told;
				d.told |= sides;
				this._dispatch(d.contact, d.rA, d.rB, "end", sides, undefined, d);
			}
		}
		// gathered first: a hook may change the contact list
		const ending: planck.Contact[] = [];
		for (let edge = body.getContactList(); edge; edge = edge.next) {
			if (this.started.has(edge.contact)) {
				ending.push(edge.contact);
			}
		}
		for (const contact of ending) {
			this._dispatchContact(contact, "end");
		}
	}

	/**
	 * A contact's normal, from fixture A to fixture B, and its depth.
	 * @param contact the Box2D contact
	 * @returns the normal and the depth, in pixels
	 */
	private _contactOf(contact: planck.Contact): {
		nx: number;
		ny: number;
		depth: number;
	} {
		// World-space manifold gives us the collision normal in world
		// coords; we report it as the MTV for the receiver side.
		const worldManifold = new planck.WorldManifold();
		contact.getWorldManifold(worldManifold);
		return {
			nx: worldManifold.normal.x,
			ny: worldManifold.normal.y,
			depth: this._contactDepth(contact, worldManifold),
		};
	}

	/**
	 * How hard two fixtures that start touching hit each other. Box2D reports
	 * the contact before it solves it, so this is worked out, from what its
	 * solver is about to use.
	 * @param contact the Box2D contact being reported
	 * @returns the impulse, in the unit of `applyImpulse`: 0 for a sensor
	 */
	private _hitImpulse(contact: planck.Contact): number {
		const fixtureA = contact.getFixtureA();
		const fixtureB = contact.getFixtureB();
		if (fixtureA.isSensor() || fixtureB.isSensor()) {
			return 0;
		}
		const manifold = new planck.WorldManifold();
		contact.getWorldManifold(manifold);
		const moving = (body: planck.Body) => {
			const center = body.getWorldCenter();
			const velocity = body.getLinearVelocity();
			const mass = body.isDynamic() ? body.getMass() : 0;
			// `getInertia` is about the body's origin, and it turns about its
			// centre of mass
			const { x, y } = body.getLocalCenter();
			const inertia =
				mass > 0 && !body.isFixedRotation()
					? body.getInertia() - mass * (x * x + y * y)
					: 0;
			return {
				x: center.x,
				y: center.y,
				vx: velocity.x,
				vy: velocity.y,
				spin: body.getAngularVelocity(),
				invMass: mass > 0 ? 1 / mass : 0,
				invInertia: inertia > 0 ? 1 / inertia : 0,
			};
		};
		const impulse = hitImpulse(
			moving(fixtureA.getBody()),
			moving(fixtureB.getBody()),
			manifold.normal,
			manifold.points.slice(0, contact.getManifold().pointCount),
			(closing) => {
				// Box2D lets a slow hit settle rather than bounce
				return closing > planck.Settings.velocityThreshold
					? contact.getRestitution()
					: 0;
			},
		);
		return this.m2px(impulse);
	}

	/**
	 * Fire one phase of a contact's hooks: the shape-level ones, then the
	 * renderables' own. A renderable whose body is gone hears nothing.
	 * @param contact the Box2D contact being reported
	 * @param rA renderable owning fixture A
	 * @param rB renderable owning fixture B
	 * @param phase which lifecycle hook to fire
	 * @param sides the sides and levels to fire it on, as bits
	 * @param [record] where to note each side reached, before its hook runs
	 * @param [known] the contact as its hooks began, when a body of it may
	 * since have gone
	 */
	private _dispatch(
		contact: planck.Contact,
		rA: Renderable,
		rB: Renderable,
		phase: "start" | "active" | "end",
		sides: number,
		record?: Dispatch,
		known?: Dispatch,
	): void {
		// Detachment handling. Same rules as matter-adapter: skip stale
		// pairs (both detached) and skip start/active when either side is
		// detached; for `end`, dispatch to whichever partner remains.
		const ancA = (rA as Renderable & { ancestor?: object | null }).ancestor;
		const ancB = (rB as Renderable & { ancestor?: object | null }).ancestor;
		// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- runtime guard: ancestor is set to null by Container on removeChild
		const aDetached = ancA === null;
		// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- runtime guard: ancestor is set to null by Container on removeChild
		const bDetached = ancB === null;
		if (phase === "end") {
			if (aDetached && bDetached) return;
		} else if (aDetached || bDetached) {
			return;
		}
		// a hook earlier in this dispatch may have removed a body: its
		// renderable hears nothing from then on
		const reaches = (side: number, receiver: Renderable, detached: boolean) => {
			if ((sides & side) === 0 || detached || !this.bodyMap.has(receiver)) {
				return false;
			}
			if (record !== undefined) {
				record.reached |= side;
			}
			return true;
		};

		// Box2D's normal points from fixtureA to fixtureB; the MTV for A
		// to escape B is `-normal`, MTV for B is `+normal`. Per
		// CollisionResponse contract, each side sees the normal pointing
		// in the direction it must move to separate.
		const { nx, ny, depth } = known ?? this._contactOf(contact);

		const methodForSide = (receiver: Renderable): string => {
			if (phase === "start") return "onCollisionStart";
			if (phase === "end") return "onCollisionEnd";
			return typeof (receiver as Renderable & { onCollisionActive?: unknown })
				.onCollisionActive === "function"
				? "onCollisionActive"
				: "onCollision";
		};

		this._dispatchShapeContact(
			contact,
			known ? known.entryA : this.fixtureShapeMap.get(contact.getFixtureA()),
			known ? known.entryB : this.fixtureShapeMap.get(contact.getFixtureB()),
			rA,
			rB,
			nx,
			ny,
			depth,
			phase,
			() => {
				return reaches(SHAPE_A, rA, aDetached);
			},
			() => {
				return reaches(SHAPE_B, rB, bDetached);
			},
		);

		const emit = (receiver: Renderable, other: Renderable, sign: number) => {
			const fn = (receiver as Renderable & Record<string, unknown>)[
				methodForSide(receiver)
			];
			if (typeof fn !== "function") return;
			(fn as (response: unknown, other: Renderable) => unknown).call(
				receiver,
				{
					a: receiver,
					b: other,
					// (`+ 0` keeps a zero component from reading as -0)
					normal: { x: sign * nx + 0, y: sign * ny + 0 },
					depth,
					impulse: phase === "start" ? known?.impulse : undefined,
					pair: contact,
				},
				other,
			);
		};
		if (reaches(SIDE_A, rA, aDetached)) {
			emit(rA, rB, -1);
		}
		if (reaches(SIDE_B, rB, bDetached)) {
			emit(rB, rA, 1);
		}
	}

	/**
	 * Fire the shape-level collision hooks for one Box2D contact.
	 *
	 * Box2D creates one contact per FIXTURE pair and this backend builds one
	 * fixture per shape, so the enumeration melonjs#1596 asks for is what the
	 * engine already reports: a compound body overlapping through several
	 * shapes produces several contacts, and each names its own pair. Fixtures
	 * not built from a melonJS shape are skipped.
	 * @param contact the Box2D contact being reported
	 * @param entryA the shape fixture A was built from
	 * @param entryB the shape fixture B was built from
	 * @param rA renderable owning fixture A
	 * @param rB renderable owning fixture B
	 * @param nx contact normal x, in A -> B orientation
	 * @param ny contact normal y, in A -> B orientation
	 * @param depth penetration depth
	 * @param phase which lifecycle hook to fire
	 * @param toA whether A's hook fires, asked just before it would
	 * @param toB whether B's hook fires, asked just before it would
	 */
	private _dispatchShapeContact(
		contact: planck.Contact,
		entryA: ShapeEntry | undefined,
		entryB: ShapeEntry | undefined,
		rA: Renderable,
		rB: Renderable,
		nx: number,
		ny: number,
		depth: number,
		phase: "start" | "active" | "end",
		toA: () => boolean,
		toB: () => boolean,
	): void {
		if (entryA === undefined || entryB === undefined) {
			return;
		}
		const method =
			phase === "start"
				? "onShapeCollisionStart"
				: phase === "end"
					? "onShapeCollisionEnd"
					: "onShapeCollisionActive";
		const isTrigger =
			(entryA.shape as { isTrigger?: boolean }).isTrigger === true ||
			(entryB.shape as { isTrigger?: boolean }).isTrigger === true;
		const emit = (
			receiver: Renderable,
			partner: Renderable,
			own: { shape: BodyShape; index: number },
			other: { shape: BodyShape; index: number },
			sign: number,
		): void => {
			const fn = (receiver as Renderable & Record<string, unknown>)[method];
			if (typeof fn !== "function") {
				return;
			}
			// (`+ 0` keeps a zero component from reading as -0)
			const ownNx = sign * nx + 0;
			const ownNy = sign * ny + 0;
			// a separated contact carries identity only, matching the builtin
			// adapter and `onCollisionEnd`
			const d = phase === "end" ? 0 : depth;
			(fn as (contact: unknown, other: Renderable) => unknown).call(
				receiver,
				{
					a: receiver,
					b: partner,
					shapeA: own.shape,
					shapeB: other.shape,
					indexShapeA: own.index,
					indexShapeB: other.index,
					isTrigger,
					depth: d,
					overlap: d,
					normal: { x: ownNx, y: ownNy },
					// the legacy SAT fields `ShapeCollisionContact` declares, in
					// the builtin's convention: `overlapN` is the opposite of
					// `normal`, `overlapV` is `overlapN` scaled by the depth, and
					// a 2D engine has no Z
					overlapN: { x: -ownNx + 0, y: -ownNy + 0 },
					overlapV: { x: -ownNx * d + 0, y: -ownNy * d + 0 },
					overlapZ: 0,
					overlapNZ: 0,
					normalZ: 0,
					pair: contact,
				},
				partner,
			);
		};
		if (toA()) {
			emit(rA, rB, entryA, entryB, -1);
		}
		if (toB()) {
			emit(rB, rA, entryB, entryA, 1);
		}
	}

	/**
	 * How deep two fixtures overlap, in pixels: the deepest of the contact's
	 * points. Box2D keeps a point's separation on the world manifold, not on
	 * the manifold point, where this used to be read from and always came
	 * back empty, so every contact reported a depth of 0. A separation is in
	 * meters and negative while the fixtures overlap.
	 * @param contact the Box2D contact being reported
	 * @param worldManifold its world manifold, already computed
	 * @returns the penetration depth, 0 when the fixtures do not overlap
	 */
	private _contactDepth(
		contact: planck.Contact,
		worldManifold: planck.WorldManifold,
	): number {
		const count = contact.getManifold().pointCount;
		let minSep = 0;
		for (let i = 0; i < count; i++) {
			const sep = worldManifold.separations[i];
			if (sep < minSep) {
				minSep = sep;
			}
		}
		// pixels, the unit of `depth` on every adapter
		return this.m2px(-minSep);
	}

	private _computeCentroid(shapes: BodyShape[]): { x: number; y: number } {
		// Pick the first shape's geometric centre as the body anchor.
		// Multi-shape bodies still rotate around that single point;
		// that's the same approximation matter-adapter makes (Matter uses
		// the parent body's centroid even for compound bodies).
		if (shapes.length === 0) return { x: 0, y: 0 };
		const shape = shapes[0];
		if (shape instanceof Rect) {
			return {
				x: shape.pos.x + shape.width / 2,
				y: shape.pos.y + shape.height / 2,
			};
		}
		if (shape instanceof Ellipse) {
			return { x: shape.pos.x, y: shape.pos.y };
		}
		if (shape instanceof Polygon) {
			let sx = 0;
			let sy = 0;
			for (const p of shape.points) {
				sx += p.x;
				sy += p.y;
			}
			const n = Math.max(1, shape.points.length);
			return { x: shape.pos.x + sx / n, y: shape.pos.y + sy / n };
		}
		return { x: 0, y: 0 };
	}

	private _shapeToPlanck(
		shape: BodyShape,
		centroid: { x: number; y: number },
	): planck.Shape | null {
		// All planck shapes are body-local in meters. We translate the
		// melonJS shape into local space by subtracting the body
		// centroid (which is the body's anchor in renderable-local
		// pixel space), then convert pixels → meters.
		if (shape instanceof Rect) {
			const w = shape.width;
			const h = shape.height;
			const cx = shape.pos.x + w / 2 - centroid.x;
			const cy = shape.pos.y + h / 2 - centroid.y;
			// planck.Box wants half-extents in meters.
			return new planck.Box(
				this.px2m(w / 2),
				this.px2m(h / 2),
				new planck.Vec2(this.px2m(cx), this.px2m(cy)),
				0,
			);
		}
		if (shape instanceof Ellipse) {
			// Box2D has no native ellipse — approximate as a circle with
			// the average radius. Future improvement: polygon hull for
			// tall/narrow ellipses.
			const radius = (shape.radiusV.x + shape.radiusV.y) / 2;
			const cx = shape.pos.x - centroid.x;
			const cy = shape.pos.y - centroid.y;
			return new planck.Circle(
				new planck.Vec2(this.px2m(cx), this.px2m(cy)),
				this.px2m(radius),
			);
		}
		// A `Line` is two points and no area. Checked BEFORE `Polygon`, which
		// it extends, so it never reaches the degenerate fallback above.
		if (shape instanceof Line) {
			const [a, b] = shape.points;
			const dx = b.x - a.x;
			const dy = b.y - a.y;
			const length = Math.hypot(dx, dy);
			if (length > 0) {
				const nx = (-dy / length) * (LINE_THICKNESS / 2);
				const ny = (dx / length) * (LINE_THICKNESS / 2);
				const quad = [
					{ x: a.x + nx, y: a.y + ny },
					{ x: b.x + nx, y: b.y + ny },
					{ x: b.x - nx, y: b.y - ny },
					{ x: a.x - nx, y: a.y - ny },
				];
				return new planck.Polygon(
					quad.map((q) => {
						return new planck.Vec2(
							this.px2m(shape.pos.x + q.x - centroid.x),
							this.px2m(shape.pos.y + q.y - centroid.y),
						);
					}),
				);
			}
			// a zero-length segment has no orientation to follow
		}
		if (shape instanceof Polygon) {
			// Box2D polygons must be convex with vertices in CCW order
			// and ≤ 8 vertices. The melonJS Polygon class doesn't enforce
			// these constraints; we let planck throw if the user passes
			// something invalid (same failure mode as matter's
			// `Bodies.fromVertices` on a degenerate hull).
			// Box2D caps a polygon's vertex count, and it does NOT report going
			// over: measured, a 16-point outline comes back with 12 vertices
			// and a 36-point one collapses from 70x36 to 47x18, silently. A
			// `RoundRect` is the common way to hit this, since it carries 36
			// points (4 corners x 9 arc segments).
			//
			// An outline over the cap is therefore sampled down to it, evenly,
			// which keeps the extent and the overall silhouette. It is an
			// approximation and it is reported as one: `getBodyShapes()`
			// returns the decimated outline, so the debug overlay draws what
			// is actually simulated.
			const source = shape.points;
			const step = source.length / MAX_POLYGON_VERTICES;
			const kept =
				source.length > MAX_POLYGON_VERTICES
					? Array.from({ length: MAX_POLYGON_VERTICES }, (_, i) => {
							return source[Math.round(i * step) % source.length];
						})
					: source;
			const pts = kept.map(
				(p) =>
					new planck.Vec2(
						this.px2m(shape.pos.x + p.x - centroid.x),
						this.px2m(shape.pos.y + p.y - centroid.y),
					),
			);
			return new planck.Polygon(pts);
		}
		// Unsupported shape type. Thrown rather than skipped: returning null
		// left the body with no collision geometry at all and said nothing,
		// so a `Point`, `Box3d` or `Sphere` simply never collided. The matter
		// adapter throws for the same input, and a game that silently does
		// not collide on one backend and throws on the other is worse than
		// one that fails the same way on both. The message says which of the
		// two reasons applies and what to do about it.
		throw new Error(unsupportedShapeMessage("PlanckAdapter", shape));
	}
}

/**
 * Namespace-merged with the {@link PlanckAdapter} class to expose
 * adapter-owned types alongside the runtime API. Access via
 * `PlanckAdapter.Body`, etc.
 */
// biome-ignore lint/style/useNamingConvention: namespace must match the class it merges with
// eslint-disable-next-line @typescript-eslint/no-namespace -- intentional class+namespace declaration merge so adapter-owned types (`PlanckAdapter.Body`) are reachable alongside the runtime class; cannot be expressed as a separate ES2015 module export
export namespace PlanckAdapter {
	/**
	 * The concrete body handle attached to `renderable.body` under
	 * {@link PlanckAdapter}. Combines the raw `planck.Body` (with all
	 * native methods — `getLinearVelocity`, `getAngle`, `getMass`,
	 * `setSleepingAllowed`, …) with the portable melonJS helper methods
	 * (`setVelocity`, `applyImpulse`, `setStatic`, etc.) spliced on at
	 * `addBody` time.
	 *
	 * Type it explicitly when reaching for planck-native methods:
	 *
	 * ```ts
	 * (this.body as PlanckAdapter.Body).setBullet(true);
	 * ```
	 *
	 * Keeps user code free of a direct `planck` import — the planck
	 * dependency stays behind the adapter boundary.
	 */
	export type Body = planck.Body & PhysicsBody;
}
