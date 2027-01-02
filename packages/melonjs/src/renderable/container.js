import { splitConcaveShapes } from "../geometries/convexpieces.ts";
import { colorPool } from "../math/color.ts";
import { Matrix3d } from "../math/matrix3d.ts";
import { boundsPool } from "../physics/bounds.ts";
import Body from "../physics/builtin/body.js";
import {
	needsShapeResolution,
	resolveBodyDefinition,
} from "../physics/physicseditor.js";
import state from "../state/state.ts";
import { CANVAS_ONRESIZE, ONCONTEXT_LOST, off, on } from "../system/event.ts";
import { releaseToOwningPool } from "../system/pool.ts";
import { defer } from "../utils/function";
import { createGUID } from "../utils/utils";
import Renderable from "./renderable.js";

/**
 * Private function to re-use for object removal in a defer
 * @ignore
 * @internal
 */
function deferredRemove(child, keepalive) {
	this.removeChildNow(child, keepalive);
}

/**
 * The children the engine has sent `onActivateEvent` to and not yet sent the
 * matching `onDeactivateEvent`.
 *
 * A child hears of a removal by two routes: its own `removeChildNow`, and its
 * container's `onDeactivateEvent`, which forwards to every child. Removing a
 * group walks both, one after the other — the group's `onDeactivateEvent`
 * tells every descendant, then its `destroy()` empties it through
 * `removeChildNow`, which told each of them again. A child that counted on
 * the pair (a reference count, a light or a listener registered once and
 * released once) was released twice for being added once. Each route now
 * asks this set first, so whichever comes first is the one that is heard,
 * however deep the child sits and whether the group is destroyed, pooled or
 * kept alive. Weak, so a child dropped without being removed is not kept.
 * @ignore
 * @internal
 */
const activeChildren = new WeakSet();

/**
 * Scratch for {@link Container#draw}'s depth translation: an identity matrix
 * whose z translation is rewritten per draw and consumed at once by
 * `renderer.transform`, so one is enough.
 * @ignore
 * @internal
 */
const _depthShift = new Matrix3d();

/**
 * Whether `renderer` is drawing through a perspective projection (a
 * {@link Camera3d}): the projection's z→w term is non-zero, the same test
 * {@link Renderer#setDepth} makes. Orthographic (every `Camera2d`, and the
 * screen projection floating children draw with) leaves it 0.
 * @param {Renderer} renderer - the renderer drawing
 * @returns {boolean} true under a perspective projection
 * @ignore
 * @internal
 */
function isPerspective(renderer) {
	const projection = renderer.projectionMatrix;
	if (projection !== undefined && projection.val[11] !== 0) {
		return true;
	}
	// An orthographic Camera3d has no perspective term, but it still draws a
	// world with depth; only its screen-space (floating) draws are flat
	return renderer._orthographic3d === true && !(renderer._screenSpaceDepth > 0);
}

/**
 * Whether `obj` is visible: {@link Camera2d#isVisible} asked of the stage's
 * cameras in the order they were added, and settled by the first one that
 * sees it. Its answer is {@link Renderable#inViewport}, whose changes fire
 * {@link Renderable#onVisibilityChange}. A plain loop, not a `forEach`
 * callback: this runs for every child of every container, every frame.
 * @param {Map<string, Camera2d>} cameras - the stage's cameras
 * @param {Renderable} obj - the child to test
 * @param {boolean} floating - whether it draws in screen space
 * @returns {boolean} true if a camera sees it
 * @ignore
 * @internal
 */
function isVisible(cameras, obj, floating) {
	for (const camera of cameras.values()) {
		if (camera.isVisible(obj, floating)) {
			return true;
		}
	}
	return false;
}

/**
 * Whether a child is in view, which is what `Container.draw` asks before
 * drawing it.
 *
 * A container measured from its children (`enableChildBoundsUpdate`)
 * re-measures itself at the end of its own update, and only runs that update
 * while it is in view. Culled, it would keep the bounds of where its children
 * WERE, and children carried back on screen by physics, a tween or game code
 * would never be drawn, since the update that notices they moved is the one
 * being skipped. So it is measured again, once, before it is written off.
 * @ignore
 * @internal
 * @param {Map<string, Camera2d>} cameras - the cameras of the current stage
 * @param {Renderable} obj - the child
 * @param {boolean} floating - whether it is drawn in screen space
 * @returns {boolean} true if any of the cameras sees it
 */
function inView(cameras, obj, floating) {
	if (isVisible(cameras, obj, floating)) {
		return true;
	}
	if (
		obj.enableChildBoundsUpdate === true &&
		typeof obj.updateBounds === "function"
	) {
		obj.updateBounds();
		return isVisible(cameras, obj, floating);
	}
	return false;
}

/**
 * Cull a child the pause skips, and everything below it, without updating
 * any of it.
 *
 * A camera can move or zoom while the game is paused (a photo mode, a map on
 * the pause menu, an inspector), and `Container.draw` only draws what is in
 * view: a frozen child that kept the `inViewport` it had when the pause began
 * stayed undrawn as it came into view, and stayed drawn, off screen, as it
 * left. A frozen container never runs its own loop, so its children are
 * culled here, as its update would cull them: those of a container in view
 * or with `alwaysUpdate`, carrying `floating` down.
 * @ignore
 * @internal
 * @param {Map<string, Camera2d>} cameras - the cameras of the current stage
 * @param {Renderable} obj - the frozen child
 * @param {boolean} floating - whether it is drawn in screen space
 */
function cullFrozen(cameras, obj, floating) {
	// assigned once: the setter calls `onVisibilityChange` on a change
	obj.inViewport = inView(cameras, obj, floating);
	if ((obj.inViewport || obj.alwaysUpdate) && obj instanceof Container) {
		// backwards over the live list, as `update` walks it: an
		// `onVisibilityChange` is game code, and may remove a child
		const children = obj.getChildren();
		for (let i = children.length; i--; ) {
			const child = children[i];
			if (child !== undefined && child.ancestor === obj) {
				cullFrozen(cameras, child, floating || child.floating);
			}
		}
	}
}

/**
 * Send `onActivateEvent` to a child that has not had one yet, and to what is
 * in it if it is a container: also when its class has a hook of its own that
 * does not call `super`.
 * @ignore
 * @internal
 * @param {Renderable} child - the child entering the world
 */
function activateChild(child) {
	if (
		typeof child?.onActivateEvent === "function" &&
		!activeChildren.has(child)
	) {
		// marked first, so a hook that re-enters (adding the child elsewhere)
		// does not activate it a second time
		activeChildren.add(child);
		child.onActivateEvent();
		// unless the hook took it out again
		if (child instanceof Container && activeChildren.has(child)) {
			child.forEach(activateChild);
		}
	}
}

/**
 * Send `onDeactivateEvent` to a child, once for each `onActivateEvent` it had,
 * and to what is in it if it is a container, as for {@link activateChild}.
 * @ignore
 * @internal
 * @param {Renderable} child - the child leaving the world
 */
function deactivateChild(child) {
	if (
		activeChildren.delete(child) &&
		typeof child.onDeactivateEvent === "function"
	) {
		child.onDeactivateEvent();
		if (child instanceof Container) {
			// (here too: an override may not call the one of Container)
			child._releaseCache();
			child.forEach(deactivateChild);
		}
	}
}

/**
 * Module-level cache of the camera position used by `_sortDepth`.
 * Captured once per sort (in `sort` / `sortNow`) so the comparator —
 * which runs O(N log N) times — doesn't pay a `state.current()` lookup
 * per comparison. Safe to be module-scoped: JS is single-threaded and
 * sort is synchronous within each container.
 * @ignore
 * @internal
 */
let _depthCamX = 0;
let _depthCamY = 0;
let _depthCamZ = 0;
// World-space offset of the container currently being sorted. Captured
// once per sort alongside `_depthCam*` so `_sortDepth` can translate
// each child's LOCAL `pos.x/y/z` into the world frame the camera
// distance is computed in. Without this, a container at world z=500
// (e.g. a particle emitter) would compare its children at local z=0
// against `_depthCam*` (world coords), producing a meaningless
// distance and an incorrect painter-sort order when the camera sits
// closer to the container's world position than to the global origin.
let _depthOffsetX = 0;
let _depthOffsetY = 0;
let _depthOffsetZ = 0;

/**
 * Refresh the cached camera position from the active stage. Falls back
 * to (0, 0, 0) when no camera exists yet (e.g. early init, before any
 * stage has been set). Called just-in-time before `sortOn === "depth"`
 * runs its sort. The camera is a `Renderable` (Camera2d/Camera3d), so
 * `pos.z` is guaranteed by `ObservableVector3d` — no per-field guard.
 *
 * `Stage.cameras` is a `Map`, not an array — we read the `"default"`
 * key (every Stage seeds this in `reset`). For split-screen setups the
 * world sorts once per frame against the primary camera; the secondary
 * camera sees slightly-imperfect order which is the standard
 * compromise for split-screen rendering.
 * @ignore
 * @internal
 */
function captureDepthCamera() {
	const stage = state.current();
	const cam = stage?.cameras?.get("default");
	if (cam) {
		_depthCamX = cam.pos.x;
		_depthCamY = cam.pos.y;
		_depthCamZ = cam.pos.z;
	} else {
		_depthCamX = 0;
		_depthCamY = 0;
		_depthCamZ = 0;
	}
}

// How far right and how far down the screen a place in the world is, for the
// `"x"` and `"y"` sorts under a view that is turned. As for `"depth"`, by the
// default camera: a second one, turned another way, sees the same order.
let _acrossX = 1;
let _acrossY = 0;
let _downX = 0;
let _downY = 1;
let _turnedAxes = false;

// Captured once per sort or check, as the camera's position is for `"depth"`.
function captureViewAxes(container) {
	const camera = state.current()?.cameras?.get("default");
	_turnedAxes = camera?._isTurned?.() === true && !container.isFloating;
	if (_turnedAxes) {
		const view = camera.currentTransform.val;
		_acrossX = view[0];
		_acrossY = view[4];
		_downX = view[1];
		_downY = view[5];
	}
}

// where a child stands on the `"x"` and `"y"` sorts; one that floats is on the
// screen already
function acrossKey(child) {
	const { x, y } = child.pos;
	return (
		(child.floating === true ? x : x * _acrossX + y * _acrossY) +
		child.sortOffset
	);
}
function downKey(child) {
	const { x, y } = child.pos;
	return (
		(child.floating === true ? y : x * _downX + y * _downY) + child.sortOffset
	);
}

/**
 * Painter-sort key: squared distance from the camera, so a smaller key
 * is nearer. `draw` walks children backwards, so index 0 is drawn last
 * and the nearest child lands on top.
 *
 * A `floating` child is measured differently, because its `pos` is not
 * a world position: `draw` resets the transform and swaps in the
 * camera's screen projection for it, making `pos.x/y` pixels on the
 * canvas. Feeding those to a world-space distance makes a HUD's
 * layering depend on where it sits on the screen — a centred banner
 * scores `512² + 200²` against the scene and sinks behind it while the
 * same text in a corner floats on top — and subtracting the camera
 * position makes it drift as the camera travels. Neither is meaningful
 * for something pinned to the screen, so only `pos.z` orders it.
 *
 * What remains is the magnitude: `|pos.z|` is how far in front of the
 * scene the overlay sits, so a small depth draws on top of the world and
 * a large one draws behind it. That is the convention the screen-space
 * idioms already use — a HUD at -150, a sky backdrop at -10000 or
 * 100000 — and dropping the screen coordinates and the camera position
 * makes it hold at any camera position instead of by luck of the
 * numbers. The sign is not meaningful here and is ignored: a backdrop
 * parked at a large negative depth is as far away as one parked at the
 * same positive depth.
 * @ignore
 * @internal
 */
function depthKey(r) {
	if (r.floating === true) {
		return r.pos.z * r.pos.z;
	}
	const x = r.pos.x + _depthOffsetX - _depthCamX;
	const y = r.pos.y + _depthOffsetY - _depthCamY;
	const z = r.pos.z + _depthOffsetZ - _depthCamZ;
	return x * x + y * y + z * z;
}

/**
 * The depth sort's arrays before any sort, and again once released.
 * @ignore
 */
const NO_DEPTH_KEYS = new Float64Array(0);
const NO_DEPTH_ORDER = new Uint32Array(0);

/**
 * The keys of the last `"depth"` sort, the key of `children[i]` at index
 * `i`. Read in order from one array, they are much faster to reach than a
 * key kept on each child, wherever that child sits in memory. Kept between
 * frames and grown when a longer list comes, so a frame allocates nothing;
 * given back by {@link releaseDepthSort}. Every container shares it, as one
 * sort never runs inside another. It holds numbers only, never a child.
 * @ignore
 */
let depthKeys = NO_DEPTH_KEYS;

/**
 * Child indices, put in key order when the insertion pass of
 * {@link sortByDepth} gives up. Made on the first time it does, then kept and
 * grown like `depthKeys`. Numbers only, too.
 * @ignore
 */
let depthOrder = NO_DEPTH_ORDER;

/**
 * Compare two children, given by index, by their key in `depthKeys`; equal
 * keys by index, so they keep their order without relying on the sort.
 * @param {number} a - a child's index
 * @param {number} b - another child's index
 * @returns {number} negative when `a` is nearer the camera
 * @ignore
 * @internal
 */
function byDepthIndex(a, b) {
	return depthKeys[a] - depthKeys[b] || a - b;
}

/**
 * Sort children by {@link depthKey}, into the order `_sortDepth` gives.
 * Each child's key is computed once, not once per comparison. Last frame's
 * order is nearly right, so an insertion pass only moves the children that
 * changed places, each with its key; past a budget (a camera cut) the indices
 * are sorted by key instead and the children moved to match. Both keep equal
 * keys in their existing order, so the result is the same either way. Once
 * the arrays have grown, neither allocates more than the small view of the
 * indices the fallback sorts through.
 * @param {Renderable[]} children - the children to sort, in place
 * @ignore
 * @internal
 */
function sortByDepth(children) {
	const n = children.length;
	if (depthKeys.length < n) {
		depthKeys = new Float64Array(n * 2);
	}
	const keys = depthKeys;
	for (let i = 0; i < n; i++) {
		keys[i] = depthKey(children[i]);
	}
	const budget = n * 16;
	let moves = 0;
	for (let i = 1; i < n; i++) {
		const key = keys[i];
		let j = i - 1;
		// most children are already in place: read their key, not the child
		if (!(keys[j] > key)) {
			continue;
		}
		const child = children[i];
		do {
			keys[j + 1] = keys[j];
			children[j + 1] = children[j];
			j--;
		} while (j >= 0 && keys[j] > key);
		keys[j + 1] = key;
		children[j + 1] = child;
		moves += i - 1 - j;
		if (moves > budget) {
			sortByDepthIndex(children, n);
			return;
		}
	}
}

/**
 * The fallback of {@link sortByDepth}: sort the indices `0..n-1` by key,
 * then move each child to its place by following them round, one cycle at a
 * time, so no second list of the children is needed. Index `k` then holds
 * the child that was at `order[k]`; a placed index is marked by setting
 * `order[k] = k`.
 * @param {Renderable[]} children - the children, with their keys in `depthKeys`
 * @param {number} n - how many children
 * @ignore
 * @internal
 */
function sortByDepthIndex(children, n) {
	if (depthOrder.length < n) {
		depthOrder = new Uint32Array(depthKeys.length);
	}
	const order = depthOrder.subarray(0, n);
	for (let k = 0; k < n; k++) {
		order[k] = k;
	}
	order.sort(byDepthIndex);
	for (let start = 0; start < n; start++) {
		if (order[start] === start) {
			continue;
		}
		const first = children[start];
		let k = start;
		let from = order[k];
		while (from !== start) {
			children[k] = children[from];
			order[k] = k;
			k = from;
			from = order[k];
		}
		children[k] = first;
		order[k] = k;
	}
}

/**
 * Give back the memory of the depth sort's arrays, sized for the longest list
 * sorted so far. Called by {@link World#reset}, which a game reset, a state
 * change and a level load all go through, and by {@link World#destroy}. The
 * arrays hold no child, so they never kept anything of the old level alive;
 * the next depth sort allocates them again, at its own size.
 * @ignore
 * @internal
 */
export function releaseDepthSort() {
	depthKeys = NO_DEPTH_KEYS;
	depthOrder = NO_DEPTH_ORDER;
}

/**
 * How many numbers the depth sort's arrays hold now, together. For the tests.
 * @returns {number} the length of `depthKeys` plus that of `depthOrder`
 * @ignore
 * @internal
 */
export function depthSortCapacity() {
	return depthKeys.length + depthOrder.length;
}

/**
 * Capture the world-space position of the given container into the
 * module-level `_depthOffset*` triple. Called once per sort by `sort` /
 * `sortNow` before walking the children, so `_sortDepth` can translate
 * each child's LOCAL `pos.x/y/z` into world space without paying for
 * an `ancestor.getAbsolutePosition()` walk per comparator call.
 * @ignore
 * @internal
 */
function captureDepthOffset(container) {
	const abs = container.getAbsolutePosition();
	/**
	 * @ignore
	 * @internal
	 */
	_depthOffsetX = abs.x;
	/**
	 * @ignore
	 * @internal
	 */
	_depthOffsetY = abs.y;
	/**
	 * @ignore
	 * @internal
	 */
	_depthOffsetZ = abs.z;
}

/**
 * A renderable named for an error message, preferring whatever the game
 * called it over the class name.
 * @param {object} child - the renderable
 * @returns {string} something a developer can find in their own code
 * @ignore
 * @internal
 */
function describeChild(child) {
	const type = child.constructor?.name ?? "Renderable";
	return child.name ? `${type} '${child.name}'` : type;
}

/**
 * Register a child's physics body with the root world container when the
 * child is added to the tree. Two paths coexist:
 *  - `child.bodyDef`: declarative {@link BodyDefinition}, routed through
 *    `world.adapter.addBody(child, child.bodyDef)`. Engine-portable.
 *    Wins whenever set — even on re-registration of a previously-built
 *    body — so pool-recycled renderables get their def fields re-applied
 *    each time (collisionType, maxVelocity, etc. restored to the def's
 *    values regardless of any in-game mutation).
 *  - `child.body instanceof Body`: pre-constructed legacy {@link Body}
 *    with no `bodyDef`, routed through `world.addBody(child.body)`.
 *    BuiltinAdapter-only.
 * @param {Renderable} child - the renderable whose body to register
 * @param {Container} worldContainer - the root world container
 * @returns {boolean} true if the renderable had a body to register
 * @ignore
 * @internal
 */
function registerChildBody(child, worldContainer) {
	if (child.bodyDef) {
		// The one place a body definition is normalized, and deliberately so:
		// the adapters each implement `PhysicsAdapter` directly with no shared
		// base, so anything done here instead of there is written once rather
		// than three times, and every adapter receives real collision shapes
		// without knowing the exported format exists.
		let def = needsShapeResolution(child.bodyDef.shapes)
			? resolveBodyDefinition(child.bodyDef, describeChild(child))
			: child.bodyDef;
		// collision is only tested between convex shapes, and of the adapters
		// only some split a concave polygon themselves: split it here, once,
		// so every backend gets convex pieces. On a copy, never on the
		// caller's definition, which may be shared.
		const shapes = Array.isArray(def.shapes)
			? splitConcaveShapes(def.shapes)
			: def.shapes;
		if (shapes !== def.shapes) {
			def = { ...def, shapes };
		}
		// adapter.addBody handles both cases: builds a fresh Body when
		// none exists, or re-applies def fields onto the existing one
		// (legacy-bridge path) — see BuiltinAdapter.addBody.
		worldContainer.adapter.addBody(child, def);
		// a renderable with a body takes part in physics and input. Adapters
		// say so in `addBody`, as the built-in `Body` constructor does; this
		// covers one that does not, whose renderables would stay kinematic
		// and be skipped by pointer events.
		child.isKinematic = false;
	} else if (child.body instanceof Body) {
		worldContainer.addBody(child.body);
	} else {
		return false;
	}
	return true;
}

/**
 * The world each renderable's body was registered with by the engine — or
 * `null` once {@link unregisterTreeBodies} has taken it out again, until the
 * renderable is next registered.
 *
 * Bodies used to be handled one level deep: adding a container registered
 * its own children's bodies and no further, and removing one took out its
 * own body and none of its children's. A body two levels down was never
 * simulated, and a group detached with `keepalive` (what moving it with
 * `addChild` does) left its children's bodies in the simulation, so adding
 * the group again registered them a second time, which the builtin adapter
 * refuses with a throw and the others would have duplicated. The whole
 * subtree is now registered on the way in and unregistered on the way out,
 * and this map is what makes both idempotent: a body is added once per
 * stay in the world and removed once, however deep it sits and however many
 * routes (the removed container, then its `destroy()` emptying it) reach it.
 * Weak, so a renderable dropped without being removed is not kept.
 * @ignore
 * @internal
 */
const registeredBodies = new WeakMap();

/**
 * Register the physics body of a renderable and of everything below it, at
 * any depth, with the given world. A renderable already registered with that
 * world is skipped.
 * @ignore
 * @internal
 * @param {Renderable} node - the renderable entering the world
 * @param {Container} worldContainer - the root world container
 * @param {Error[]} [refused] - when given, a body the adapter refuses to
 * build is recorded here and the rest of the tree is still registered;
 * otherwise the refusal is thrown
 */
export function registerTreeBodies(node, worldContainer, refused) {
	if (registeredBodies.get(node) !== worldContainer) {
		let registered;
		try {
			registered = registerChildBody(node, worldContainer);
		} catch (error) {
			if (refused === undefined) {
				throw error;
			}
			refused.push(error);
			registered = false;
		}
		if (registered) {
			registeredBodies.set(node, worldContainer);
		} else {
			// nothing for the engine to register: a body this renderable
			// holds was registered some other way, and is removed that way
			registeredBodies.delete(node);
		}
	}
	if (node instanceof Container) {
		node.forEach((child) => {
			registerTreeBodies(child, worldContainer, refused);
		});
	}
}

/**
 * Whether the engine registered a body for this renderable with the given
 * world, from its `bodyDef` or legacy `Body`.
 * @ignore
 * @internal
 * @param {Renderable} node - the renderable
 * @param {Container} worldContainer - the root world container
 * @returns {boolean}
 */
export function hasRegisteredBody(node, worldContainer) {
	return registeredBodies.get(node) === worldContainer;
}

/**
 * Take a renderable's physics body out of the simulation: from the world the
 * engine registered it with, or — for a body registered some other way, such
 * as a direct `adapter.addBody()` call — from the world the renderable is
 * being removed from.
 * @ignore
 * @internal
 * @param {Renderable} node - the renderable leaving the world
 * @param {Container} [root] - the root of the tree it is being removed from
 */
function unregisterBody(node, root) {
	if (registeredBodies.has(node)) {
		const registeredWith = registeredBodies.get(node);
		if (registeredWith) {
			// its joints first: they hold the body
			registeredWith._removeJointsOf?.(node);
			if (registeredWith.adapter?.removeBody) {
				registeredWith.adapter.removeBody(node);
			} else if (node.body instanceof Body) {
				registeredWith.removeBody?.(node.body);
			}
			// and any made while it went: removing a body ends its contacts,
			// and a collision-end handler can join it again
			registeredWith._removeJointsOf?.(node);
			// kept, as `null`, so a second route to the same removal (a
			// group's `destroy()` emptying it after the group was taken
			// out) knows the body is already gone
			registeredBodies.set(node, null);
		}
		return;
	}
	// Remove the body first to avoid a condition where a body can be
	// detached from its parent before it's removed from the game world.
	// `node.body` may be a melonJS `Body` (legacy / builtin adapter) or an
	// adapter-specific handle (e.g. `Matter.Body` under the matter adapter);
	// either way the adapter knows how to clean it up by renderable identity
	// (and does nothing for one it does not hold).
	if (node.body) {
		/** @type {{ adapter?: { removeBody?: (r: object) => void }, _removeJointsOf?: (r: object) => void }} */
		const world = root;
		world?._removeJointsOf?.(node);
		if (world?.adapter?.removeBody) {
			world.adapter.removeBody(node);
			// and any a collision-end handler made while it went
			world._removeJointsOf?.(node);
		} else if (node.body instanceof Body) {
			// Container detached from the world tree — fall back to the
			// legacy `world.removeBody(body)` path if available. This only
			// handles a legacy `Body`; an adapter-specific handle reaching
			// this branch silently leaks (warn so it surfaces in development).
			root?.removeBody?.(node.body);
		} else {
			console.warn(
				"melonJS: removeChildNow could not clean up an adapter-specific body — the container is not attached to a world with an adapter. The body remains in the physics engine.",
			);
		}
	}
}

/**
 * Unregister the physics body of a renderable and of everything below it, at
 * any depth: the counterpart of {@link registerTreeBodies}, run whether the
 * renderable is destroyed, pooled or kept alive to be added again.
 * @ignore
 * @internal
 * @param {Renderable} node - the renderable leaving the world
 * @param {Container} [root] - the root of the tree it is being removed from
 */
export function unregisterTreeBodies(node, root) {
	unregisterBody(node, root);
	if (node instanceof Container) {
		node.forEach((child) => {
			unregisterTreeBodies(child, root);
		});
	}
}

/**
 * The child {@link moveChild} is taking from one container to another of the
 * same world, while it is between the two: its bodies stay in the simulation.
 * @ignore
 * @internal
 */
let movingWithinWorld = null;

/**
 * Take a child out of its container to add it to another. Within one world
 * its bodies, and everything below it, stay in the simulation as they are:
 * moving, turned, and joined to other bodies. Taken to another world, or out
 * of one, they are removed and built again on the way in.
 * @ignore
 * @internal
 * @param {Renderable} child - the child being moved
 * @param {Container} to - the container it is moving to
 */
function moveChild(child, to) {
	const from = child.ancestor;
	const world = to.getRootAncestor();
	movingWithinWorld =
		world !== undefined && world === from.getRootAncestor() ? child : null;
	try {
		// kept alive: the child is moved, not disposed of
		from.removeChildNow(child, true);
	} finally {
		movingWithinWorld = null;
	}
}

let globalFloatingCounter = 0;

/**
 * How many containers up the chain currently being stepped have opted into
 * running while the game is paused. Same idiom as `globalFloatingCounter`
 * above, for the same reason: `update` recurses through `obj.update(dt)`
 * with a fixed signature, so an ancestor's opt-in has to travel down as
 * module state rather than as a parameter.
 * @ignore
 * @internal
 */
let globalPausedCounter = 0;

/**
 * How many {@link Container#cacheAsTexture} containers are being drawn into
 * their texture, one inside the other. Inside one, the children are drawn
 * whether in view or not: the texture outlives the place of the camera.
 * @ignore
 * @internal
 */
let globalCacheDepth = 0;

/**
 * Whether a child drawn into such a texture was drawn without its post
 * effect: one that draws shapes is only found out by its first draw, and is
 * right from the next one on (see `PostEffects#end`).
 * @ignore
 * @internal
 */
let globalCacheEffectMissed = false;

/**
 * The layers drawn into such a texture while its children are updated, 0
 * outside one: it holds them in view or not, so one that changed out of view
 * is one to draw again.
 * @ignore
 * @internal
 */
let globalCacheLayers = 0;

/**
 * Whether something drawn into such a texture has changed since it was last
 * drawn: what is on none of its layers is never drawn, and stays dirty.
 * @param {Renderable} obj - what to look at
 * @param {number} layers - the layers the texture shows
 * @param {boolean} deep - look into a container too: one that was not updated
 * @returns {boolean} true when it is to be drawn again
 * @ignore
 * @internal
 */
function changedInCache(obj, layers, deep) {
	if (((obj.visibilityLayer ?? 1) & layers) === 0) {
		return false;
	}
	if (obj.isDirty === true) {
		return true;
	}
	if (deep === true && typeof obj.getChildren === "function") {
		for (const child of obj.getChildren()) {
			if (changedInCache(child, layers, true)) {
				return true;
			}
		}
	}
	return false;
}

/** what stands for the view under no projection, where a unit is a pixel */
const NO_PROJECTION = { width: 2, height: 2 };

/** the projection and the transform a container is drawn under, as one */
const cacheMatrix = new Matrix3d();

/**
 * How many pixels a unit takes on what is drawn into, through a matrix
 * @param {Renderer} renderer - the renderer drawing
 * @param {Matrix3d} matrix - from units to clip space
 * @returns {number} the pixels for a unit, along the axis that has the most
 * @ignore
 * @internal
 */
function pixelsPerUnit(renderer, matrix) {
	const m = matrix.val;
	// (before any camera has set a projection, a unit is a pixel)
	const view = renderer.projectionMatrix.isIdentity()
		? NO_PROJECTION
		: (renderer.viewportRect ?? renderer._surface);
	return (
		Math.max(
			Math.hypot(m[0] * view.width, m[1] * view.height),
			Math.hypot(m[4] * view.width, m[5] * view.height),
		) / 2
	);
}

/**
 * How many pixels of its texture a {@link Container#cacheAsTexture} container
 * gives each of its units, when its children are drawn into it: the scale it
 * has on the screen at that moment, the zoom of its camera included, and never
 * less than 1. It is not asked again until they are next drawn: scaling or
 * zooming shows the same texture.
 * @param {Renderer} renderer - the renderer drawing the container
 * @returns {number} the pixels for a unit
 * @ignore
 * @internal
 */
function cacheDensity(renderer) {
	return Math.max(
		1,
		pixelsPerUnit(
			renderer,
			cacheMatrix
				.copy(renderer.projectionMatrix)
				.multiply(renderer.currentTransform),
		),
	);
}

/**
 * Whether anything in a container has no place in a texture drawn in the
 * container's own space: a `floating` child, drawn in screen space, or a tile
 * layer, which only draws the tiles its camera sees.
 * @param {Container} container - the container to look into
 * @returns {boolean} true when it has such a descendant
 * @ignore
 * @internal
 */
function cannotCache(container) {
	for (const child of container.getChildren()) {
		if (
			child.floating === true ||
			// (a `TileLayer`, which imports this module)
			typeof child.cellAt === "function" ||
			(typeof child.getChildren === "function" && cannotCache(child))
		) {
			return true;
		}
	}
	return false;
}

/**
 * additional import for TypeScript
 * @import {Color} from "./../math/color.ts";
 * @import Entity from "./entity/entity.js";
 * @import Sprite from "./sprite.js";
 * @import Collectable from "./collectable.ts";
 * @import Trigger from "./trigger.ts";
 * @import { Draggable } from "./draggable.ts";
 * @import { DropTarget } from "./dragndrop.ts";
 * @import NineSliceSprite from "./nineslicesprite.js";
 * @import ImageLayer from "./imagelayer.js";
 * @import ColorLayer from "./colorlayer.ts";
 * @import Light2d from "../lighting/light2d.ts";
 * @import UIBaseElement from "./ui/uibaseelement.ts";
 * @import UISpriteElement from "./ui/uispriteelement.ts";
 * @import UITextButton from "./ui/uitextbutton.ts";
 * @import Text from "./text/text.js";
 * @import BitmapText from "./text/bitmaptext.js";
 * @import {Bounds} from "./../physics/bounds.ts";
 * @import CanvasRenderer from "./../video/canvas/canvas_renderer.js";
 * @import WebGLRenderer from "./../video/webgl/webgl_renderer.js";
 * @import {Matrix3d} from "../math/matrix3d.ts";
 * @import Camera2d from "../camera/camera2d.ts";
 * @import Renderer from "../video/renderer.js";
 */

/**
 * Container represents a collection of child objects.
 * When no explicit dimensions are given, width and height default to Infinity,
 * meaning the container has no intrinsic size, no clipping, and acts as a pure
 * grouping/transform node.
 * In this case, anchorPoint is treated as (0, 0) since there is no meaningful
 * center for an infinite area. Bounds are then derived entirely from children
 * when {@link Container#enableChildBoundsUpdate} is enabled.
 * @category Container
 */
export default class Container extends Renderable {
	/**
	 * @param {number} [x=0] - position of the container (accessible via the inherited pos.x property)
	 * @param {number} [y=0] - position of the container (accessible via the inherited pos.y property)
	 * @param {number} [width=Infinity] - width of the container. Defaults to Infinity (no intrinsic size, no clipping).
	 * @param {number} [height=Infinity] - height of the container. Defaults to Infinity (no intrinsic size, no clipping).
	 * @param {boolean} [root=false] - internal flag, true for the world root container
	 * @ignore root
	 */
	constructor(x = 0, y = 0, width = Infinity, height = Infinity, root = false) {
		// call the super constructor
		super(x, y, width, height);

		/**
		 * keep track of pending sort
		 * @ignore
		 * @internal
		 */
		this.pendingSort = null;

		/**
		 * whether the container is the root of the scene
		 * @type {boolean}
		 * @default false
		 */
		this.root = root;

		/**
		 * The array of children of this container.
		 * @ignore
		 * @internal
		 */
		this.children = undefined;

		/**
		 * The property of the child object that should be used to sort on this container
		 * value : "x", "y", "z"
		 * @type {string}
		 * @default "z"
		 * @ignore
		 * @internal
		 */
		this._sortOn = "z";
		/**
		 * @ignore
		 * @internal
		 */
		this._comparator = this._sortZ;

		/**
		 * Whether the container keeps its children sorted by itself.
		 *
		 * - When a child is added, the container sorts (on the next tick).
		 * - On a `"x"` or `"y"` sort, it also keeps its children in order every
		 *   frame, as they move: at the end of each update, after physics and
		 *   the children's own updates, it checks the order and re-sorts when
		 *   anything is out of place. A character walking around a y-sorted
		 *   scene passes in front of and behind things with no `sort()` call.
		 *   A frame where nothing moved costs one pass over the children, and
		 *   nothing is redrawn because of it.
		 * - On a `"z"` sort, changing a child's `depth` after adding it does
		 *   NOT re-sort: call {@link Container#sort}, or use
		 *   {@link Container#moveToTop} and the other move methods, which
		 *   reorder the children themselves. `"depth"` is re-sorted every frame
		 *   by its {@link Camera3d}.
		 *
		 * Turn it off to keep the children in the order you put them.
		 * @type {boolean}
		 * @default true
		 */
		this.autoSort = true;

		/**
		 * Specify if the children z index should automatically be managed by the parent container
		 * @type {boolean}
		 * @default true
		 */
		this.autoDepth = true;

		/**
		 * Specify if the container draw operation should clip its children to its own bounds
		 * @type {boolean}
		 * @default false
		 */
		this.clipping = false;

		/**
		 * `cacheAsTexture` state: the flag, the texture with what it was
		 * drawn for (none until a draw uses it), whether the children have
		 * changed since, and whether they were found unfit for it
		 * @ignore
		 * @internal
		 */
		this._cacheAsTexture = false;
		this._cache = null;
		this._cacheStale = true;
		this._cacheRefused = false;

		/**
		 * a callback to be extended, triggered after a child has been added or removed
		 * @param {number} index - added or removed child index
		 */
		this.onChildChange = function () {
			// to be extended
		};

		/**
		 * Re-measure this container's bounds from its children, so they follow
		 * the children as they move: on every update (after the children have
		 * been updated), whenever a child is added or removed, and, while the
		 * container is culled, before each visibility check, so a group whose
		 * members come back into view is drawn again. Expensive — every
		 * update walks the whole child list — and off by default, because a
		 * parent almost never needs it.
		 *
		 * Enable it for a group whose extent genuinely IS its members' union
		 * and moves as they do: a flock of birds, a squad of enemies. A
		 * container whose size is known (or fixed) should be given that size
		 * with {@link Renderable#resize} instead, which costs nothing per
		 * frame — that is what {@link GLTFModel} does, from the glTF scene's
		 * own bounding box.
		 *
		 * Note that a container with neither — no dimensions of its own and
		 * this left off — reports an EMPTY bounds (min `+Infinity`, max
		 * `-Infinity`), since {@link Container#updateBounds} then has nothing
		 * to measure. Anything reading it is wrong about where the container
		 * is, and the physics broadphase, which files every item by
		 * `getBounds()`, cannot place it at all.
		 * @type {boolean}
		 * @default false
		 * @see Renderable#getBounds
		 */
		this.enableChildBoundsUpdate = false;

		/**
		 * define a background color for this container
		 * @type {Color}
		 * @default (0, 0, 0, 0.0)
		 * @example
		 * // add a red background color to this container
		 * this.backgroundColor.setColor(255, 0, 0);
		 */
		this.backgroundColor = colorPool.get(0, 0, 0, 0.0);

		// container self apply any defined transformation
		this.autoTransform = true;

		// enable collision and event detection
		this.isKinematic = false;

		// container anchorPoint is always (0, 0) — children position from
		// the container's origin (top-left). This also avoids
		// Infinity * 0.5 = Infinity issues when the container has no
		// explicit size.
		this.anchorPoint.set(0, 0);

		// subscribe on the canvas resize event
		if (this.root === true) {
			// Held as a field, not an inline arrow, so `destroy()` can pass it
			// to `off()` — an anonymous handler is unremovable, and its closure
			// would keep this container (and its whole child tree) reachable
			// from the event bus for the life of the page.
			// Workaround for not updating container child-bounds automatically (it's expensive!)
			this.onCanvasResize = () => {
				// temporarly enable the enableChildBoundsUpdate flag
				// this.enableChildBoundsUpdate === true;
				// update bounds
				this.updateBounds();
				// this.enableChildBoundsUpdate === false;
			};
			on(CANVAS_ONRESIZE, this.onCanvasResize);
		}
	}

	/**
	 * The property of the child object that should be used to sort on
	 * this container.
	 *
	 * - `"x"` / `"y"` — 2D scroll-order, descending on both axes
	 *   (higher pos.z first; tied z, higher pos.x or pos.y first).
	 *   Suited to side-scrollers and top-down games. Each child is compared
	 *   at `pos.x` / `pos.y` plus its {@link Renderable#sortOffset}, which
	 *   changes the order and never the position. With
	 *   {@link Container#autoSort} on (the default), the children are kept in
	 *   that order every frame as they move. While the view is turned
	 *   ({@link Camera2d#roll}, {@link Camera2d#followRotation}) it is across
	 *   and down the screen, so what is lower on it still covers what is above:
	 *   the screen of the default camera, when there are several.
	 * - `"z"` — descending pos.z (higher z draws on top). Default for
	 *   `Camera2d` — matches the painter's-algorithm 2D layering model
	 *   where pos.z is "layer index".
	 * - `"depth"` — **Camera3d-only.** Ascending squared distance from
	 *   the active camera (closest first in the array → far drawn first
	 *   → close drawn on top under `Container.draw`'s reverse-iteration
	 *   walk). This is the only correct sort for alpha-blended sprites
	 *   under perspective projection, where neither pos.z nor pos.x/y
	 *   layering produces correct occlusion (the closer/farther
	 *   relationship flips as the camera orbits). Set automatically
	 *   when an `Application` or `Stage` is constructed with
	 *   `cameraClass: Camera3d`. Has no useful effect under `Camera2d`
	 *   (ortho projection doesn't need camera-distance ordering) and
	 *   pays an O(N log N) sort per frame, so don't enable it manually
	 *   in 2D-only games.
	 * @type {"x"|"y"|"z"|"depth"}
	 * @default "z"
	 */
	get sortOn() {
		return this._sortOn;
	}
	set sortOn(value) {
		const v = value.toLowerCase();
		if (v !== "x" && v !== "y" && v !== "z" && v !== "depth") {
			throw new Error(
				`Invalid sortOn value: "${value}" (expected "x", "y", "z", or "depth")`,
			);
		}
		this._sortOn = v;
		if (v === "depth") {
			this._comparator = this._sortDepth;
		} else {
			this._comparator = this["_sort" + v.toUpperCase()];
		}
	}

	/**
	 * reset the container, removing all children, and resetting transforms.
	 * Persistent children ({@link Renderable#isPersistent}) are kept, and a
	 * sort still pending for them still happens.
	 */
	reset() {
		// `clearChildren` cancels a pending sort, which is right for the
		// children it removes and wrong for the persistent ones it keeps:
		// added just before a reset (a `level.load` straight after setting a
		// screen up), they would stay in the order they were added, their
		// depth ignored, until something else sorted the container
		const sortPending = this.pendingSort !== null;
		this.clearChildren();
		if (sortPending && this.getChildren().length > 0) {
			this.sort();
		}

		this.currentTransform.identity();

		this.backgroundColor.setColor(0, 0, 0, 0.0);
	}

	/**
	 * Empty the container and cancel any sort it still owes.
	 *
	 * Split out of {@link Container#reset} so {@link Container#destroy} does
	 * not have to call it. `reset` is public and subclasses legitimately
	 * redefine it to mean something else: {@link ParticleEmitter#reset} takes
	 * a settings object and re-applies it. A `destroy` routed through `reset`
	 * therefore tore down a plain container correctly and an emitter not at
	 * all, which left two things behind on every destroyed emitter — its
	 * particles, never removed and so never returned to the pool, and its
	 * deferred sort, which then ran against a container whose `pos` had
	 * already been released and threw from `getAbsolutePosition`.
	 * @ignore
	 * @internal
	 */
	clearChildren() {
		// cancel any sort operation
		if (this.pendingSort) {
			clearTimeout(this.pendingSort);
			this.pendingSort = null;
		}

		// delete all children
		const children = this.getChildren();
		for (let i = children.length, child; i >= 0; child = children[--i]) {
			// don't remove it if a persistent object
			if (child && child.isPersistent !== true) {
				this.removeChildNow(child);
			}
		}
	}

	/**
	 * Add a child to the container <br>
	 * if auto-sort is disabled, the object will be appended at the bottom of the list.
	 * Adding a child to the container will automatically remove it from its other container.
	 * Meaning a child can only have one parent. This is important if you add a renderable
	 * to a container then add it to the World container it will move it out of the
	 * original container. Then when the World container reset() method is called the renderable
	 * will not be in any container. <br>
	 * if the given child implements an onActivateEvent method, that method will be called
	 * once the child is added to this container, when this container is in the
	 * world (or as soon as it is added to it). Each `onActivateEvent` is matched
	 * by exactly one `onDeactivateEvent` when the child leaves the world again. <br>
	 * Once this container is in the world, the physics body of the child
	 * (its `bodyDef`, or a pre-built `Body`) is registered with the world's
	 * physics adapter, and so is the body of every renderable below it if it is
	 * a container, at any depth. They are taken out again when the child leaves
	 * the world. A child moved here from another container of the same world
	 * keeps its bodies as they are: moving, turned, and joined to other bodies
	 * (see {@link World#addJoint}).
	 * @param {Renderable|Entity|Sprite|Collectable|Trigger|Draggable|DropTarget|NineSliceSprite|ImageLayer|ColorLayer|Light2d|UIBaseElement|UISpriteElement|UITextButton|Text|BitmapText} child - Child to be added
	 * @param {number} [z] - forces the z index of the child to the specified
	 * value. This depth is scoped to THIS container: it orders the child among
	 * its siblings only, and says nothing about children of another container.
	 * Both drawing and pointer hit-testing resolve a cross-container pair at
	 * the common ancestor instead, so to put a whole subtree in front use
	 * {@link Container#moveToTop} on the container rather than a large `z` on
	 * something inside it. Left out, `autoDepth` numbers children from 1.
	 * @returns {Renderable} the added child
	 */
	addChild(child, z) {
		if (!(child instanceof Renderable)) {
			throw new Error(`${String(child)} is not an instance of Renderable`);
		}
		if (child.ancestor instanceof Container) {
			// Reparenting: detach from the previous ancestor WITHOUT
			// destroying the child. The default `removeChildNow` path
			// runs `destroy()` for any child not registered with the
			// legacy `pool.push` registry (Particle pool-recycled
			// instances are a real-world example) — which nulls
			// `child.pos` and crashes the very next `updateBounds`
			// call below. We're moving the child, not disposing of it.
			moveChild(child, this);
		} else {
			// only allocate a GUID if the object has no previous ancestor
			// (e.g. move one child from one container to another)
			child.GUID = createGUID(child.id);
		}

		// add the new child
		child.ancestor = this;
		this.getChildren().push(child);

		// update child bounds to reflect the new ancestor
		if (this.isFloating === true) {
			// only parent container can be floating
			child.floating = false;
		}
		child.updateBounds();

		// set the child z value if required
		if (typeof z === "number") {
			child.pos.z = z;
		} else if (this.autoDepth === true) {
			child.pos.z = this.getChildren().length;
		}

		if (this.autoSort === true) {
			this.sort();
		}

		// Register physics bodies BEFORE firing onActivateEvent so that
		// `child.body` is available inside the hook for both legacy
		// (pre-built `new Body(...)`) AND declarative (`bodyDef`) users.
		// Legacy users are unaffected — their body was already set in
		// the constructor; the order swap only matters for bodyDef.
		if (this.isAttachedToRoot()) {
			const worldContainer = this.getRootAncestor();
			// the child's body and those of everything below it, at any depth
			registerTreeBodies(child, worldContainer);
			// it will draw from the next frame on: build what that draw needs
			// now (honours the `prewarm` setting)
			worldContainer?.app?.renderer?._queueWarm?.(child);
		}

		if (this.isAttachedToRoot()) {
			activateChild(child);
		}

		// force container bounds update if required
		if (this.enableChildBoundsUpdate === true) {
			this.updateBounds();
		}

		// mark the container for repaint
		this.invalidateCache();

		// triggered callback if defined
		this.onChildChange.call(this, this.getChildren().length - 1);

		return child;
	}

	/**
	 * Add a child to the container at the specified index<br>
	 * (the list won't be sorted after insertion)
	 * @param {Renderable|Entity|Sprite|Collectable|Trigger|Draggable|DropTarget|NineSliceSprite|ImageLayer|ColorLayer|Light2d|UIBaseElement|UISpriteElement|UITextButton|Text|BitmapText} child - Child to be added
	 * @param {number} index - The index at which to insert the child
	 * @returns {Renderable} the added child
	 */
	addChildAt(child, index) {
		if (!(child instanceof Renderable)) {
			throw new Error(`${String(child)} is not an instance of Renderable`);
		}
		if (index >= 0 && index <= this.getChildren().length) {
			if (child.ancestor instanceof Container) {
				// Reparenting — see Container.addChild for why the child is
				// kept alive here.
				moveChild(child, this);
			} else {
				// only allocate a GUID if the object has no previous ancestor
				// (e.g. move one child from one container to another)
				child.GUID = createGUID();
			}

			// add the new child
			child.ancestor = this;
			this.getChildren().splice(index, 0, child);

			// update child bounds to reflect the new ancestor
			if (this.isFloating === true) {
				// only parent container can be floating
				child.floating = false;
			}
			child.updateBounds();

			// Register physics bodies BEFORE firing onActivateEvent so
			// `child.body` is available in the hook for both legacy
			// (pre-built `new Body(...)`) AND declarative (`bodyDef`)
			// users. See addChild for the rationale.
			if (this.isAttachedToRoot()) {
				const worldContainer = this.getRootAncestor();
				// see addChild
				registerTreeBodies(child, worldContainer);
				// see addChild
				worldContainer?.app?.renderer?._queueWarm?.(child);
			}

			if (this.isAttachedToRoot()) {
				activateChild(child);
			}

			// force container bounds update if required
			if (this.enableChildBoundsUpdate === true) {
				this.updateBounds();
			}

			// mark the container for repaint
			this.invalidateCache();

			// triggered callback if defined
			this.onChildChange.call(this, index);

			return child;
		} else {
			throw new Error("Index (" + index + ") Out Of Bounds for addChildAt()");
		}
	}

	/**
	 * The forEach() method executes a provided function once per child element. <br>
	 * the callback function is invoked with three arguments: <br>
	 *    - The current element being processed in the array <br>
	 *    - The index of element in the array. <br>
	 *    - The array forEach() was called upon. <br>
	 * @param {Function} callback - function to execute on each element
	 * @param {object} [thisArg] - value to use as this(i.e reference Object) when executing callback.
	 * @example
	 * // iterate through all children of this container
	 * container.forEach((child) => {
	 *    // do something with the child
	 *    child.doSomething();
	 * });
	 * container.forEach((child, index) => { ... });
	 * container.forEach((child, index, array) => { ... });
	 * container.forEach((child, index, array) => { ... }, thisArg);
	 */
	forEach(callback, thisArg) {
		let i = 0;
		const children = this.getChildren();

		const len = children.length;

		if (typeof callback !== "function") {
			throw new Error(callback + " is not a function");
		}

		while (i < len) {
			callback.call(thisArg ?? this, children[i], i, children);
			i++;
		}
	}

	/**
	 * Swaps the position (z-index) of 2 children
	 * @param {Renderable|Entity|Sprite|Collectable|Trigger|Draggable|DropTarget|NineSliceSprite|ImageLayer|ColorLayer|Light2d|UIBaseElement|UISpriteElement|UITextButton|Text|BitmapText} child - Child to be added
	 * @param {Renderable|Entity|Sprite|Collectable|Trigger|Draggable|DropTarget|NineSliceSprite|ImageLayer|ColorLayer|Light2d|UIBaseElement|UISpriteElement|UITextButton|Text|BitmapText} child2 - Child to be added
	 */
	swapChildren(child, child2) {
		const index = this.getChildIndex(child);
		const index2 = this.getChildIndex(child2);

		if (index !== -1 && index2 !== -1) {
			// swap z index
			const _z = child.pos.z;
			child.pos.z = child2.pos.z;
			child2.pos.z = _z;
			// swap the positions..
			this.getChildren()[index] = child2;
			this.getChildren()[index2] = child;
			// mark the container as dirty
			this.invalidateCache();
		} else {
			throw new Error(
				child +
					" Both the supplied children must be a child of the caller " +
					this,
			);
		}
	}

	/**
	 * Returns the Child at the specified index
	 * @param {number} index - The index of the child
	 * @returns {Renderable} the child at the specified index
	 */
	getChildAt(index) {
		if (index >= 0 && index < this.getChildren().length) {
			return this.getChildren()[index];
		} else {
			throw new Error("Index (" + index + ") Out Of Bounds for getChildAt()");
		}
	}

	/**
	 * Returns the index of the given Child
	 * @param {Renderable|Entity|Sprite|Collectable|Trigger|Draggable|DropTarget|NineSliceSprite|ImageLayer|ColorLayer|Light2d|UIBaseElement|UISpriteElement|UITextButton|Text|BitmapText} child - The child object
	 * @returns {number} index
	 */
	getChildIndex(child) {
		return this.getChildren().indexOf(child);
	}

	/**
	 * Returns the next child within the container or undefined if none
	 * @param {Renderable|Entity|Sprite|Collectable|Trigger|Draggable|DropTarget|NineSliceSprite|ImageLayer|ColorLayer|Light2d|UIBaseElement|UISpriteElement|UITextButton|Text|BitmapText} child - The child object
	 * @returns {Renderable} child
	 */
	getNextChild(child) {
		const index = this.getChildren().indexOf(child);
		// `indexOf` returns -1 for a non-member — without this check the +1
		// would alias "not found" to index 0 and return the first child
		if (index !== -1 && index + 1 < this.getChildren().length) {
			return this.getChildAt(index + 1);
		}
		return undefined;
	}

	/**
	 * Returns true if contains the specified Child
	 * @param {Renderable|Entity|Sprite|Collectable|Trigger|Draggable|DropTarget|NineSliceSprite|ImageLayer|ColorLayer|Light2d|UIBaseElement|UISpriteElement|UITextButton|Text|BitmapText} child - The child object
	 * @returns {boolean}
	 */
	hasChild(child) {
		return this === child.ancestor;
	}

	/**
	 * return the child corresponding to the given property and value.<br>
	 * note : avoid calling this function every frame since
	 * it parses the whole object tree each time
	 * @param {string} prop - Property name
	 * @param {string|RegExp|number|boolean} value - Value of the property
	 * @returns {Renderable[]} Array of children
	 * @example
	 * // get the first child object called "mainPlayer" in a specific container :
	 * let ent = myContainer.getChildByProp("name", "mainPlayer");
	 *
	 * // or query the whole world :
	 * let ent = container.getChildByProp("name", "mainPlayer");
	 *
	 * // partial property matches are also allowed by using a RegExp.
	 * // the following matches "redCOIN", "bluecoin", "bagOfCoins", etc :
	 * let allCoins = container.getChildByProp("name", /coin/i);
	 *
	 * // searching for numbers or other data types :
	 * let depth10 = container.getChildByProp("depth", 10);
	 * let inViewport = container.getChildByProp("inViewport", true);
	 */
	getChildByProp(prop, value, objList = []) {
		this.forEach((child) => {
			const v = child[prop];
			if (value instanceof RegExp && typeof v === "string") {
				// search(), not test(): a "g" or "y" RegExp moves lastIndex
				if (v.search(value) !== -1) {
					objList.push(child);
				}
			} else if (v === value) {
				objList.push(child);
			}
			if (child instanceof Container) {
				child.getChildByProp(prop, value, objList);
			}
		});

		return objList;
	}

	/**
	 * returns the list of children with the specified class type
	 * @template {Renderable} T
	 * @param {abstract new (...args: any[]) => T} classType - the class; its subclasses count too
	 * @param {T[]} [objList] - an array to add them to, a new one by default
	 * @returns {T[]} Array of children, those of nested containers included
	 * @example
	 * for (const coin of app.world.getChildByType(Coin)) {
	 *     coin.collect();
	 * }
	 */
	getChildByType(classType, objList = []) {
		this.forEach((child) => {
			if (child instanceof classType) {
				objList.push(child);
			}
			if (child instanceof Container) {
				child.getChildByType(classType, objList);
			}
		});

		return objList;
	}

	/**
	 * returns the list of children with the specified name<br>
	 * as defined in Tiled (Name field of the Object Properties)<br>
	 * note : avoid calling this function every frame since
	 * it parses the whole object list each time
	 * @param {string|RegExp|number|boolean} name - child name
	 * @returns {Renderable[]} Array of children
	 */
	getChildByName(name) {
		return this.getChildByProp("name", name);
	}

	/**
	 * return the child corresponding to the specified GUID<br>
	 * note : avoid calling this function every frame since
	 * it parses the whole object list each time
	 * @param {string|RegExp|number|boolean} guid - child GUID
	 * @returns {Renderable} corresponding child or null
	 */
	getChildByGUID(guid) {
		const obj = this.getChildByProp("GUID", guid);
		return obj.length > 0 ? obj[0] : null;
	}

	/**
	 * The area this container draws in, when something in it draws outside
	 * the container's own bounds and has said so: a tile layer does (see
	 * `TMXLayer#getDrawBounds`), whose tiles stand above its grid, which an
	 * offset can move, and which on an infinite map starts left of and above
	 * the map's origin. A container with a size of its own (one a level was
	 * loaded into) is in view by this area, as the layer would be (see
	 * `Camera2d#isVisible`).
	 * @param {Camera2d} [camera] - the camera asking: a layer with a
	 * parallax is drawn in another place for each one
	 * @returns {Bounds|undefined} that area, or undefined when it is the
	 * container's bounds (or the container has no size of its own)
	 * @ignore
	 */
	getDrawBounds(camera) {
		const layers = this._drawPast;
		if (layers === undefined || layers.size === 0) {
			return undefined;
		}
		const bounds = this.getBounds();
		if (!bounds.isFinite()) {
			return undefined;
		}
		/** @ignore */
		this._drawBounds ??= boundsPool.get();
		this._drawBounds.setMinMax(
			bounds.left,
			bounds.top,
			bounds.right,
			bounds.bottom,
		);
		for (const layer of layers) {
			this._drawBounds.addBounds(layer.getDrawBounds(camera));
		}
		return this._drawBounds;
	}

	/**
	 * return all child in this container
	 * @returns {Renderable[]} an array of renderable object
	 */
	getChildren() {
		if (typeof this.children === "undefined") {
			this.children = [];
		}
		return this.children;
	}

	/**
	 * update the bounding box for this container.
	 * @param {boolean} [absolute=true] - update the bounds size and position in (world) absolute coordinates
	 * @returns {Bounds} this container bounding box Rectangle object
	 */
	updateBounds(absolute = true) {
		const bounds = this.getBounds();

		if (this.isFinite()) {
			// call parent method only when container has finite dimensions
			super.updateBounds(absolute);
		} else if (this.enableChildBoundsUpdate === true) {
			// clear bounds so child aggregation starts fresh
			bounds.clear();
		}

		if (this.enableChildBoundsUpdate === true) {
			this.forEach((child) => {
				const childBounds = child.updateBounds(absolute);
				if (childBounds.isFinite()) {
					bounds.addBounds(childBounds);
				}
			});
		}

		return bounds;
	}

	/**
	 * Checks if this container is root or if it's attached to the root container.
	 * @returns {boolean} true if this container is root or if it's attached to the root container
	 */
	isAttachedToRoot() {
		if (this.root === true) {
			return true;
		} else {
			let ancestor = this.ancestor;
			while (ancestor) {
				if (ancestor.root === true) {
					return true;
				}
				ancestor = ancestor.ancestor;
			}
			return false;
		}
	}

	/**
	 * Returns the instance of the root container (i.e. the current application World container).
	 * @returns {Container} root container
	 */
	getRootAncestor() {
		if (this.root === true) {
			return this;
		} else {
			let ancestor = this.ancestor;
			while (ancestor) {
				if (ancestor.root === true) {
					break;
				}
				ancestor = ancestor.ancestor;
			}
			return ancestor;
		}
	}

	/**
	 * @ignore
	 * @internal
	 * @param {...*} _args - reserved; widens the signature so subclass
	 *   overrides like `onActivateEvent(app)` remain structurally
	 *   assignable to the base Container/Renderable type.
	 */
	onActivateEvent(..._args) {
		this.forEach(activateChild);
	}

	/**
	 * Invokes the removeChildNow in a defer, to ensure the child is removed safely after the update & draw stack has completed. <br>
	 * if the given child implements an onDeactivateEvent() method, that method will be called once the child is removed from this container
	 * (exactly once, for a child that had its `onActivateEvent`: the children of a removed container are told once, however deep they sit).
	 * @param {Renderable|Sprite|Collectable|Trigger|Draggable|DropTarget|NineSliceSprite|ImageLayer|ColorLayer|Light2d|UIBaseElement|UISpriteElement|UITextButton|Text|BitmapText} child - Child to be removed
	 * @param {boolean} [keepalive=false] - true to prevent calling child.destroy()
	 */
	removeChild(child, keepalive) {
		if (this.hasChild(child)) {
			defer(deferredRemove, this, child, keepalive);
		} else {
			throw new Error("Child is not mine.");
		}
	}

	/**
	 * Removes (and optionally destroys) a child from the container.<br>
	 * (removal is immediate and unconditional)<br>
	 * A child that had its `onActivateEvent` gets one `onDeactivateEvent`, and
	 * so does each child below it if it is a container — once, even though the
	 * container's own `onDeactivateEvent` and its `destroy()` both reach them.<br>
	 * The physics bodies of the child and of everything below it are taken out
	 * of the simulation, at any depth and with or without `keepalive`; a child
	 * kept alive and added back gets them registered again.<br>
	 * Never use keepalive=true with objects from {@link pool}. Doing so will create a memory leak.
	 * @param {Renderable|Entity|Sprite|Collectable|Trigger|Draggable|DropTarget|NineSliceSprite|ImageLayer|ColorLayer|Light2d|UIBaseElement|UISpriteElement|UITextButton|Text|BitmapText} child - Child to be removed
	 * @param {boolean} [keepalive=False] - True to prevent calling child.destroy()
	 */
	removeChildNow(child, keepalive) {
		if (this.hasChild(child) && this.getChildIndex(child) >= 0) {
			// once per activation: a child already told by its container's
			// own `onDeactivateEvent` (a group being removed) is not told again
			// here when that group's `destroy()` empties it
			deactivateChild(child);

			const root = this.getRootAncestor();

			// Evict the child (and any descendants if it's a container)
			// from the broadphase. The broadphase drops what has gone at
			// each `world.update()`, but pointer events and narrow-phase
			// queries can fire between the deferred `removeChildNow` and
			// the next update — a stale reference there would return a
			// destroyed renderable and crash any caller that read its
			// `pos` (e.g. `_sortReverseZ`).
			if (root?.broadphase) {
				if (typeof child.addChild === "function") {
					root.broadphase.removeContainer(child);
				}
				root.broadphase.remove(child);
			}

			// Take the bodies out first, so none is left behind in the
			// simulation by a renderable leaving the world: the child's, and
			// — if it is a container — those of everything below it, at any
			// depth, whether it is destroyed, pooled or kept alive (moved by
			// `addChild` to another world, or removed to be added again
			// later). A move within this world leaves them in.
			if (child !== movingWithinWorld) {
				unregisterTreeBodies(child, root);
			}

			if (!keepalive) {
				// Back to whichever pool built it, if any. A container holds a
				// child and has no idea what it is, so the object has to carry
				// the answer: `createPool` stamps the owning pool on everything
				// it builds. The legacy pool answered the same question with a
				// `className` string and a global registry.
				if (!releaseToOwningPool(child)) {
					// nothing owns it, so it is ours to destroy
					if (typeof child.destroy === "function") {
						child.destroy();
					}
				}
			}

			// Don't cache the child index; another element might have been removed
			// by the child's `onDeactivateEvent` or `destroy` methods
			const childIndex = this.getChildIndex(child);
			if (childIndex >= 0) {
				this.getChildren().splice(childIndex, 1);
				child.ancestor = undefined;
			}

			// force bounds update if required
			if (this.enableChildBoundsUpdate === true) {
				this.updateBounds();
			}

			// mark the container for repaint
			this.invalidateCache();

			// triggered callback if defined
			this.onChildChange.call(this, childIndex);
		}
	}

	/**
	 * Automatically set the specified property of all childs to the given value
	 *
	 * This ASSIGNS to the children — after it, their own property carries the
	 * value. To fade a subtree without touching what the children are, set
	 * {@link Renderable#alpha} on the container instead: opacity cascades at
	 * draw time and leaves every child's own value alone.
	 * @param {string} prop - property name
	 * @param {*} value - property value; whatever the named property holds, so a
	 * flag is a boolean and a colour is a string, not only an object
	 * @param {boolean} [recursive=false] - recursively apply the value to child containers if true
	 * @see Renderable#alpha
	 */
	setChildsProperty(prop, value, recursive) {
		this.forEach((child) => {
			if (recursive === true && child instanceof Container) {
				child.setChildsProperty(prop, value, recursive);
			}
			child[prop] = value;
		});
		this.invalidateCache();
	}

	/**
	 * Move the child in the group one step forward (z depth).
	 * @param {Renderable|Entity|Sprite|Collectable|Trigger|Draggable|DropTarget|NineSliceSprite|ImageLayer|ColorLayer|Light2d|UIBaseElement|UISpriteElement|UITextButton|Text|BitmapText} child -  Child to be moved
	 */
	moveUp(child) {
		this._sortPending();
		const childIndex = this.getChildIndex(child);
		if (childIndex - 1 >= 0) {
			// note : we use an inverted loop
			this.swapChildren(child, this.getChildAt(childIndex - 1));
			// mark the container as dirty
			this.invalidateCache();
		}
	}

	/**
	 * Move the child in the group one step backward (z depth).
	 * @param {Renderable|Entity|Sprite|Collectable|Trigger|Draggable|DropTarget|NineSliceSprite|ImageLayer|ColorLayer|Light2d|UIBaseElement|UISpriteElement|UITextButton|Text|BitmapText} child - Child to be moved
	 */
	moveDown(child) {
		this._sortPending();
		const childIndex = this.getChildIndex(child);
		if (childIndex >= 0 && childIndex + 1 < this.getChildren().length) {
			// note : we use an inverted loop
			this.swapChildren(child, this.getChildAt(childIndex + 1));
			// mark the container as dirty
			this.invalidateCache();
		}
	}

	/**
	 * Move the specified child to the top(z depth).
	 *
	 * Moves the whole subtree: the child's own children keep their depths among
	 * themselves and come with it, because depth is resolved per container. This
	 * is how one overlapping panel is brought in front of another, for drawing
	 * and for pointer hit-testing alike.
	 *
	 * In a container sorted by distance (`sortOn` `"depth"`, the world under a
	 * {@link Camera3d}) it is for a `floating` child, such as a HUD panel. What
	 * stands in the 3D scene stays where it is, at its own distance.
	 * @param {Renderable|Entity|Sprite|Collectable|Trigger|Draggable|DropTarget|NineSliceSprite|ImageLayer|ColorLayer|Light2d|UIBaseElement|UISpriteElement|UITextButton|Text|BitmapText} child - Child to be moved
	 */
	moveToTop(child) {
		this._sortPending();
		const childIndex = this.getChildIndex(child);
		if (childIndex > 0) {
			const children = this.getChildren();
			// note : we use an inverted loop
			children.splice(0, 0, children.splice(childIndex, 1)[0]);
			if (this._sortOn === "depth") {
				// the smaller depth is in front
				if (child.floating) {
					child.pos.z = this._distanceOf(children[1]) / 2;
				}
			} else {
				// increment our child z value based on the previous child depth
				child.pos.z = children[1].pos.z + 1;
			}
			// mark the container as dirty
			this.invalidateCache();
		}
	}

	/**
	 * Move the specified child to the bottom (z depth). As for
	 * {@link Container#moveToTop}, only a `floating` child in a container sorted
	 * by distance.
	 * @param {Renderable|Entity|Sprite|Collectable|Trigger|Draggable|DropTarget|NineSliceSprite|ImageLayer|ColorLayer|Light2d|UIBaseElement|UISpriteElement|UITextButton|Text|BitmapText} child - Child to be moved
	 */
	moveToBottom(child) {
		this._sortPending();
		const childIndex = this.getChildIndex(child);
		const children = this.getChildren();
		if (childIndex >= 0 && childIndex < children.length - 1) {
			// note : we use an inverted loop
			children.splice(
				children.length - 1,
				0,
				children.splice(childIndex, 1)[0],
			);
			const last = children[children.length - 2];
			if (this._sortOn === "depth") {
				if (child.floating) {
					child.pos.z = this._distanceOf(last) + 1;
				}
			} else {
				// decrement our child z value based on the next child depth
				child.pos.z = last.pos.z - 1;
			}
			// mark the container as dirty
			this.invalidateCache();
		}
	}

	/**
	 * Sort the children now if a sort is waiting for the next tick, as after
	 * an `addChild`: until then the first one is not the one on top.
	 * @ignore
	 * @internal
	 */
	_sortPending() {
		if (this.pendingSort !== null) {
			this.sortNow();
		}
	}

	/**
	 * How far from the camera the `"depth"` sort counts a child.
	 * @param {Renderable} child - one of its children
	 * @returns {number} a distance, or the depth of a floating child
	 * @ignore
	 * @internal
	 */
	_distanceOf(child) {
		captureDepthCamera();
		captureDepthOffset(this);
		return Math.sqrt(depthKey(child));
	}

	/**
	 * Manually trigger the sort of all the childs in the container
	 * @param {boolean} [recursive=false] - recursively sort all containers if true
	 */
	sort(recursive) {
		// do nothing if there is already a pending sort
		if (!this.pendingSort) {
			if (recursive === true) {
				this.forEach((child) => {
					if (child instanceof Container) {
						// note : this will generate one deferred sorting function
						// for each existing containe
						child.sort(recursive);
					}
				});
			}
			this.pendingSort = defer(function () {
				// refresh the cached camera + container offset so
				// `_sortDepth` sees the current view in world space —
				// no-op for x/y/z modes.
				if (this._sortOn === "depth") {
					captureDepthCamera();
					captureDepthOffset(this);
				}
				// sort everything in this container
				if (this._sortOn === "depth") {
					sortByDepth(this.getChildren());
				} else {
					captureViewAxes(this);
					this.getChildren().sort(this._comparator);
				}
				// clear the defer id
				this.pendingSort = null;
				// make sure we redraw everything
				this.invalidateCache();
			}, this);
		}
	}

	/**
	 * Synchronous variant of {@link Container#sort}. Sorts immediately
	 * — no defer — in the order the current `_comparator` gives. Intended for
	 * per-frame callers that need the order to be valid for the very
	 * next render (e.g. `Camera3d` refreshing the `"depth"` sort after
	 * the camera has moved, where waiting for the deferred sort tick
	 * would render a stale frame).
	 * @param {boolean} [recursive=false] - recursively sort sub-containers
	 */
	sortNow(recursive) {
		if (this._sortOn === "depth") {
			captureDepthCamera();
			captureDepthOffset(this);
		}
		const children = this.getChildren();
		if (children.length > 1) {
			if (this._sortOn === "depth") {
				sortByDepth(children);
			} else {
				captureViewAxes(this);
				children.sort(this._comparator);
			}
			this.invalidateCache();
		}
		if (recursive === true) {
			for (let i = 0; i < children.length; i++) {
				const c = children[i];
				if (c instanceof Container) {
					c.sortNow(true);
				}
			}
		}
	}

	/**
	 * @ignore
	 * @internal
	 * @param {...*} _args - reserved; widens the signature so subclass
	 *   overrides like `onDeactivateEvent(app)` remain structurally
	 *   assignable to the base Container/Renderable type.
	 */
	onDeactivateEvent(..._args) {
		this.forEach(deactivateChild);
		this._releaseCache();
	}

	/**
	 * Z Sorting function
	 * @ignore
	 * @internal
	 */
	_sortZ(a, b) {
		return b.pos.z - a.pos.z;
	}

	/**
	 * Hit-test ordering function: orders renderables the way
	 * {@link Container#draw} paints them, topmost last.
	 *
	 * `pos.z` is **container-local** - `autoDepth` numbers each
	 * container's own children from 1, so the z of two children of
	 * different containers are unrelated numbers. `draw` never compares
	 * them: it recurses, so a child's z is only ever weighed against its
	 * siblings. The pointer hit-test sorts one flat list of broadphase
	 * candidates instead, so comparing raw z there let a button nested in
	 * a low panel sort above an entire panel stacked on top of it, and
	 * the covered button still answered the pointer.
	 *
	 * Resolve each pair at the depth where `draw` decides it: walk both
	 * up to their common parent and compare the two siblings whose order
	 * picks which subtree paints last. When one is an ancestor of the
	 * other the descendant wins, since a child paints after its parent.
	 * Equal sibling z falls back to child order, because the sort in
	 * `draw` is stable and its reverse walk paints the lower index last.
	 *
	 * Siblings in a `"depth"` container (the world under a `Camera3d`)
	 * are compared by the same key `_sortDepth` draws them by, not by z:
	 * there the smaller depth draws on top, floating children included.
	 * @ignore
	 * @internal
	 */
	_sortReverseZ(a, b) {
		let nodeA = a;
		let nodeB = b;

		if (nodeA.ancestor !== nodeB.ancestor) {
			let depthA = 0;
			for (let n = nodeA.ancestor; n; n = n.ancestor) {
				depthA++;
			}
			let depthB = 0;
			for (let n = nodeB.ancestor; n; n = n.ancestor) {
				depthB++;
			}
			// keep the original difference: if the two turn out to be on
			// the same ancestor chain, the deeper one paints later
			const deeper = depthA - depthB;
			while (depthA > depthB) {
				nodeA = nodeA.ancestor;
				depthA--;
			}
			while (depthB > depthA) {
				nodeB = nodeB.ancestor;
				depthB--;
			}
			// both at equal depth now, rise in step until they are siblings
			while (nodeA.ancestor !== nodeB.ancestor) {
				nodeA = nodeA.ancestor;
				nodeB = nodeB.ancestor;
			}
			if (nodeA === nodeB) {
				return deeper;
			}
		}

		const parent = nodeA.ancestor;

		// A `"depth"` container (the world under a `Camera3d`) does not draw
		// by z: it paints the SMALLER depth key last, so a floating dialog at
		// depth 1 covers a full-screen floating region at depth 4. Ranking
		// them by raw z here asked the region first and it took the press.
		// Use the key the draw sort uses instead, smaller on top.
		if (parent?._sortOn === "depth") {
			// a floating child's key is its depth alone; anything else is a
			// distance from the camera, in the world frame of this container
			if (nodeA.floating !== true || nodeB.floating !== true) {
				captureDepthCamera();
				captureDepthOffset(parent);
			}
			const byKey = depthKey(nodeB) - depthKey(nodeA);
			if (byKey !== 0) {
				return byKey;
			}
		} else if (nodeA.pos.z !== nodeB.pos.z) {
			return nodeA.pos.z - nodeB.pos.z;
		}

		// a tie: the sort in `draw` is stable, so the lower index paints last
		return parent
			? parent.getChildIndex(nodeB) - parent.getChildIndex(nodeA)
			: 0;
	}

	/**
	 * Camera-distance sorting function used by `sortOn = "depth"`.
	 * Orders children by ascending squared distance from the cached
	 * camera position — closest first in the array, so
	 * {@link Container#draw}'s reverse-iteration walk paints far→near
	 * (correct painter's algorithm for alpha-blended sprites under
	 * perspective). The cached position is refreshed by
	 * {@link captureDepthCamera} just before each sort runs; this
	 * comparator stays tight (zero allocation, six subtracts + three
	 * mul-adds per pair) for the hot O(N log N) path.
	 *
	 * Container children are `Renderable` instances with an
	 * `ObservableVector3d` pos — `pos.z` is always defined, no guard
	 * needed here.
	 * @ignore
	 * @internal
	 */
	_sortDepth(a, b) {
		// Translate each child's LOCAL `pos` into world space via the
		// parent container's offset (captured once per sort by
		// `captureDepthOffset`). For the world container itself the
		// offset is (0, 0, 0), so this collapses to the original
		// local-only math. For nested containers (an emitter at
		// world z=500, particles at local z=0) it's the difference
		// between "particles all sort identically because their
		// local d²=0" and "particles sort by their actual world
		// distance from the camera".
		return depthKey(a) - depthKey(b);
	}

	/**
	 * X Sorting function
	 * @ignore
	 * @internal
	 */
	_sortX(a, b) {
		return (
			b.pos.z - a.pos.z ||
			(_turnedAxes
				? acrossKey(b) - acrossKey(a)
				: b.pos.x + b.sortOffset - (a.pos.x + a.sortOffset))
		);
	}

	/**
	 * Y Sorting function
	 * @ignore
	 * @internal
	 */
	_sortY(a, b) {
		return (
			b.pos.z - a.pos.z ||
			(_turnedAxes
				? downKey(b) - downKey(a)
				: b.pos.y + b.sortOffset - (a.pos.y + a.sortOffset))
		);
	}

	/**
	 * Destroy function<br>
	 * @ignore
	 * @internal
	 */
	destroy() {
		// drop the root container's resize subscription before anything else —
		// the handler closes over `this`, so leaving it registered keeps the
		// container and its entire child tree reachable from the event bus,
		// and a destroyed container would still try to update its bounds on
		// every canvas resize. Only root containers ever subscribe.
		if (this.onCanvasResize) {
			off(CANVAS_ONRESIZE, this.onCanvasResize);
			this.onCanvasResize = undefined;
		}

		// empty the container. NOT via `reset()`: that is public and a
		// subclass may have redefined it to mean something else entirely.
		this.clearChildren();
		this.cacheAsTexture = false;
		// blanked before it goes back to the pool, which `reset()` used to do
		// on this path: the next caller to take this instance out must not
		// find the colour still on it
		this.backgroundColor.setColor(0, 0, 0, 0.0);
		// call the parent destroy method, spreading the actual arguments —
		// passing the `arguments` object itself would hand subclasses'
		// `onDestroyEvent(app)` an Arguments wrapper instead of the value
		super.destroy(...arguments);

		colorPool.release(this.backgroundColor);
	}

	/**
	 * container update function. <br>
	 * automatically called by the application update loop {@link Application}
	 *
	 * Works out which children are in view ({@link Renderable#inViewport}),
	 * and updates those (and any with `alwaysUpdate`). While the game is
	 * paused, a child that does not run through the pause (see
	 * {@link Renderable#updateWhenPaused}) is not updated, but it, and
	 * everything inside it, is still culled: a camera moved or zoomed during
	 * a pause draws what it brings into view.
	 * @param {number} dt - time since the last update in milliseconds.
	 * @returns {boolean} true if the Container is dirty
	 */
	update(dt) {
		const isPaused = state.isPaused();
		// The frame boundary, and the reason the counter below cannot strand
		// the world. Saving and restoring it around a child is idempotent but
		// NOT exception safe: a throw escaping `obj.update` skips the restore
		// just as it would skip a decrement, and a counter left raised makes
		// every container read an opt-in that is not there, so the whole game
		// steps through `state.pause()` from then on. Zeroing it where the
		// walk begins bounds that to the frame it happened in, which is what
		// `Application.draw` does with the screen-space depth for the same
		// reason. A try/finally per child would also do it, in the hottest
		// loop in the engine, to buy nothing this does not.
		if (this.root === true) {
			globalPausedCounter = 0;
			globalCacheLayers = 0;
		}
		// whether a pause is already opted out of for everything in here
		const inherited = globalPausedCounter > 0 || this.updateWhenPaused === true;
		const children = this.getChildren();
		const cameras = state.current().cameras;

		// A child's `update()` is user code and may remove siblings. Walking the
		// LIVE array in reverse makes SELF-removal safe — the shifted entries
		// are all behind us, which `Particle` relies on — but removing a child
		// at a LOWER index shifts the current one down into the slot the loop is
		// about to read, so it was updated TWICE in one frame, double-stepping
		// its animation, physics and timers.
		//
		// Iterating a snapshot fixes that at the cost of one array copy per
		// container per frame, which is nothing beside the per-child work
		// the camera-visibility check below already does. Children added
		// during the pass are still not visited until the next frame, matching
		// the previous behaviour (the loop started from a captured length).
		const pass = children.slice();
		// (put back after the loop: what a throw leaves only costs a redraw)
		const cacheLayers = globalCacheLayers;
		if (this._cache !== null) {
			globalCacheLayers = this._cache.cullMask;
			if (
				this.isFinite() &&
				(this._cache.width !== this.width || this._cache.height !== this.height)
			) {
				// resized: known here for a cached container around this one
				this.invalidateCache();
			}
		}
		for (let i = pass.length, obj; i--, (obj = pass[i]); ) {
			// removed by an earlier sibling's update: it is still in the
			// snapshot but no longer ours to step
			if (obj.ancestor !== this) {
				continue;
			}
			// A child steps through a pause on its own opt-in OR on one from
			// this container or any container above it. Not only its own: a
			// pause menu is a container that keeps running so it can read the
			// key that closes it, and its labels are nested one or two
			// containers down. Gated on their own flag alone they were skipped
			// here, and since this loop is also where `inViewport` is
			// computed, a label added while paused kept the `false` it was
			// constructed with and `draw` never painted it. Flagging each
			// descendant by hand is what a caller had to do instead, and the
			// first one missed a level.
			//
			// This container's own flag is read here too, not only carried
			// down by the counter from the loop above: the counter is only
			// raised by a PARENT visiting a flagged child, and a container
			// stepped directly, by a stage or by a test, has no parent loop.
			const runsPaused = inherited || obj.updateWhenPaused === true;
			const isFloating = globalFloatingCounter > 0 || obj.floating;
			if (isPaused && !runsPaused) {
				// not updated, but still culled: a camera can move while the
				// game is paused, and what comes into view has to be drawn
				cullFrozen(cameras, obj, isFloating);
				continue;
			}

			if (isFloating) {
				globalFloatingCounter++;
			}
			// SAVED, not incremented, so the restore below cannot get out of
			// step with it. A paired increment/decrement around `obj.update`
			// is not exception safe: one throw leaves the counter raised, and
			// from then on every container reads `inherited` as true and the
			// whole world steps through `state.pause()` for the rest of the
			// session. The engine has already been bitten by exactly this,
			// with the screen-space depth bracket in `Container.draw` (see
			// `Application.draw`, which zeroes that one per frame for the
			// same reason). Restoring a saved value is idempotent: a throw
			// skips it, and the next frame's save reads whatever is there and
			// puts the same thing back.
			const previousPaused = globalPausedCounter;
			if (runsPaused) {
				globalPausedCounter++;
			}

			// check if object is in any active cameras, and assign ONCE:
			// assigning `false` then `true` through the setter would fire
			// `onVisibilityChange` (a change-detecting setter) twice per frame
			// for every continuously-visible object
			obj.inViewport = inView(cameras, obj, isFloating);

			// update our object (in two steps: what its update marks on this
			// container is kept)
			const updates = obj.inViewport || obj.alwaysUpdate;
			const layer = obj.visibilityLayer ?? 1;
			const updated = updates && obj.update(dt);
			if (
				updated &&
				((layer | (obj.visibilityLayer ?? 1)) & globalCacheLayers) === 0 &&
				globalCacheLayers !== 0
			) {
				// on no layer of the texture, before or after: it is never
				// drawn, and says it has changed on every frame
				this.isDirty = true;
			} else if (
				updated ||
				// changed out of view: not updated, and in the texture of a
				// `cacheAsTexture` container as it was
				(globalCacheLayers !== 0 &&
					changedInCache(obj, globalCacheLayers, !updates))
			) {
				this.invalidateCache();
			}

			globalPausedCounter = previousPaused;
			if (globalFloatingCounter > 0) {
				globalFloatingCounter--;
			}
		}
		globalCacheLayers = cacheLayers;

		// an "x" / "y" sort follows its children every frame, now that they
		// have all moved, by physics or by their own update (see `autoSort`)
		if (
			this.autoSort === true &&
			(this.sortOn === "x" || this.sortOn === "y")
		) {
			this.keepSorted();
		}

		// follow the children, now that they have moved (see
		// `enableChildBoundsUpdate`): without this the bounds only changed
		// when a child was added or removed, and the camera culled the group
		// by where its members started
		if (this.enableChildBoundsUpdate === true) {
			this.updateBounds();
		}

		// call the parent method
		return super.update(dt);
	}

	/**
	 * Re-sort the children if any is out of order: one pass when none is,
	 * which leaves the container clean, so a still scene is not redrawn
	 * because of it.
	 * @ignore
	 * @internal
	 */
	keepSorted() {
		const children = this.getChildren();
		const compare = this._comparator;
		captureViewAxes(this);
		for (let i = 1; i < children.length; i++) {
			if (compare(children[i - 1], children[i]) > 0) {
				children.sort(compare);
				this.invalidateCache();
				return;
			}
		}
	}

	/**
	 * A container additionally offsets its children by its own position — the
	 * `translate()` at the top of {@link Container#draw} — which is what makes
	 * a child's coordinates mean "relative to my parent" rather than naming a
	 * place in the world. A leaf renderable has no such term.
	 * @protected
	 * @param {Matrix3d} out - matrix to write into
	 * @returns {Matrix3d} `out`, for chaining
	 */
	getLocalTransform(out) {
		super.getLocalTransform(out);
		out.translate(this.pos.x, this.pos.y);
		return out;
	}

	/**
	 * Whether this container shows its children at a point.
	 *
	 * Always true unless {@link Container#clipping} is on, in which case only
	 * its own rectangle is shown. The pointer asks every container above a
	 * region before letting it answer, so a child cropped out of view cannot
	 * be clicked where it is not drawn.
	 * @param {number} x - the point, in the same coordinates as the bounds of
	 * this container (screen pixels for a floating one)
	 * @param {number} y - the point
	 * @returns {boolean} false where the children are clipped away
	 */
	clipContains(x, y) {
		if (
			this.clipping !== true ||
			this.root === true ||
			!Number.isFinite(this.width) ||
			!Number.isFinite(this.height)
		) {
			return true;
		}
		const origin = this.getAbsolutePosition();
		return (
			x >= origin.x &&
			x < origin.x + this.width &&
			y >= origin.y &&
			y < origin.y + this.height
		);
	}

	/**
	 * The depth {@link Container#draw} moves its children by, on top of its
	 * `pos.x` / `pos.y`: this container's own `pos.z` under a perspective
	 * projection (a {@link Camera3d}), where depth is a real axis, and 0 under
	 * an orthographic one, where depth is draw order only and must stay out
	 * of the transform (a large sort key would clip against near/far, which
	 * is what {@link Renderer#setDepth} guards against for the same reason).
	 * Read from the projection installed when the container draws, so a
	 * floating container, drawn with the camera's screen projection, is 0.
	 * @param {Renderer} renderer - the renderer drawing this container
	 * @returns {number} the depth to translate the children by
	 * @ignore
	 * @internal
	 */
	_drawDepth(renderer) {
		return isPerspective(renderer) ? this._childDepth() : 0;
	}

	/**
	 * How far in depth this container moves its children in a 3D scene: its own
	 * depth, unless they carry it already
	 * @returns {number} the depth
	 * @ignore
	 * @internal
	 */
	_childDepth() {
		return this.pos.z;
	}

	/**
	 * What takes a place in the space of this container's children to the space
	 * this container is in. Unlike {@link Container#getLocalTransform} it counts
	 * the container's depth, as a 3D scene draws it.
	 * @param {Matrix3d} out - matrix to write into
	 * @returns {Matrix3d} `out`
	 * @ignore
	 * @internal
	 */
	_childFrame(out) {
		this.getLocalTransform(out);
		out.val[14] += this._childDepth();
		return out;
	}

	/**
	 * draw this renderable (automatically called by melonJS)
	 * @param {Renderer} renderer - a renderer instance
	 * @param {Camera2d} [viewport] - the viewport to (re)draw
	 */
	draw(renderer, viewport) {
		const bounds = this.getBounds();

		// adjust position before clipping so the renderer's currentTransform
		// sits at this container's local origin. `clipRect` then operates
		// in container-local coords and any scale/rotation accumulated in
		// the matrix is honored when the renderer converts to screen space.
		// (Issue #1349 — passing world-space `bounds.left/top` to the
		// previous local-space-expecting `clipRect` double-counted the
		// translation when the container was nested inside a translated
		// parent.)
		renderer.translate(this.pos.x, this.pos.y);
		// Under a perspective projection depth is a real axis, and the
		// children sit at this container's depth as well as at its x/y —
		// which is where culling (`getAbsolutePosition`) and the "depth" sort
		// already put them. See `_drawDepth`; 0, and so nothing here, under
		// an orthographic (2D) projection.
		const z = this._drawDepth(renderer);
		if (z !== 0) {
			_depthShift.val[14] = z;
			renderer.transform(_depthShift);
			// `preDraw` left this container's depth on the renderer for its
			// own draw calls; it is now carried by the transform instead, so
			// move it out of `currentDepth` or a quad drawn here (a particle
			// reads it as its emitter's depth) would count it twice
			renderer.setDepth(renderer.currentDepth - z);
		}

		// the world's own placement is now applied, so this is the transform
		// its direct children draw under: the frame 3D lights are authored in,
		// which a lit mesh further down is shaded against (see
		// `Renderer#_lightSpaceInverse`)
		if (this.root === true) {
			renderer._setLightSpace?.(isPerspective(renderer));
		}

		// clip the container children to the container bounds.
		// Container's anchorPoint is forced to (0, 0), so the local rect
		// is (0, 0, width, height). `bounds.isFinite()` covers the
		// aggregate (self + children) — a container may have a finite
		// child bounds while its own `width/height` are `Infinity`
		// (e.g., the world container or any `enableChildBoundsUpdate`
		// container with a finite child but no intrinsic size). Passing
		// `Infinity` to `clipRect` would NaN-poison the WebGL scissor
		// math, so guard on the size we actually pass too.
		if (
			this.root === false &&
			this.clipping === true &&
			bounds.isFinite() === true &&
			Number.isFinite(this.width) === true &&
			Number.isFinite(this.height) === true
		) {
			renderer.clipRect(0, 0, this.width, this.height);
		}

		// color background if defined
		if (this.backgroundColor.alpha > 1 / 255) {
			renderer.clearColor(this.backgroundColor);
		}

		if (
			this._cacheAsTexture !== true ||
			this._drawCached(renderer, viewport) !== true
		) {
			this._drawChildren(renderer, viewport);
		}
	}

	/**
	 * Whether the children are drawn once into a texture, and the container
	 * from it as a single quad, on WebGL and WebGPU. For a subtree that
	 * seldom changes: a panel of sprites and labels, a static group of props.
	 *
	 * The texture is drawn in the container's own space. Scrolling or zooming
	 * the camera, or moving, scaling, rotating or fading the container, draws
	 * the same texture and not the children. They are drawn again, on the next
	 * draw, when one is added, removed or reordered, when the `update()` of
	 * one returns true (an animation, a move), or when the container is
	 * resized. **A change the engine is not told of needs
	 * {@link Container#invalidateCache}**: a child changed outside its
	 * `update()` (its `alpha`, `mask`, `blendMode` or `floating` set by hand,
	 * anything while the game is paused or after the world was updated in
	 * this frame), or whose `update()` returns false.
	 * A subtree that changes on every frame is drawn into the texture on
	 * every frame, which costs more than no cache.
	 *
	 * The texture covers the container's rectangle (`width` by `height`, or
	 * the bounds of its children with {@link Container#enableChildBoundsUpdate}
	 * and no size): what a child draws outside it is cut. It is drawn at the
	 * scale the container has on the screen at that moment (for the first
	 * camera to draw it), the zoom of the camera included, never below 1, and
	 * lower when the renderer allows no texture that large. A container that grows a lot afterwards looks soft
	 * until a child changes, or until {@link Container#invalidateCache}. The
	 * texture is not created before the first draw that uses it, and is
	 * released when the flag is cleared, when the container leaves the world
	 * or is destroyed, and when the graphics context is lost.
	 *
	 * What differs from the same container without the flag:
	 * - scaled or rotated, it shows the texture resampled, as a sprite is,
	 *   not the children drawn at that size, and a clip inside turns with
	 *   it; between two pixels, it is put on whole pixels as one picture (or
	 *   resampled, with `subPixel`);
	 * - faded, it fades as one picture: where two children overlap, the one
	 *   behind does not show through the one in front;
	 * - a child with a `blendMode` other than `"normal"` blends with the
	 *   other children, not with what is behind the container;
	 * - the texture is not in the world of the camera: a sprite with a normal
	 *   map is drawn without its lights, one with an `extrusion` keeps the
	 *   sides it had when drawn, and a post effect that reads what is behind
	 *   its object reads the texture.
	 *
	 * The children are drawn one by one, as without the flag, with the Canvas
	 * renderer, for a container with no bounds (no size and no
	 * `enableChildBoundsUpdate`), for one too large for a texture at a scale
	 * of 1, with a `floating` child or a tile layer anywhere
	 * below it (a tile layer has `preRender` for this), under a
	 * {@link Camera3d}, and by a camera that draws other layers
	 * ({@link Camera2d#cullMask}) than the one the texture was drawn for: a
	 * second camera, or the same one after its mask changed, until the
	 * children are next drawn again.
	 * Pointer events are not affected: they are tested against the children.
	 * @type {boolean}
	 * @default false
	 * @example
	 * // a panel of many static sprites and labels, drawn as one quad
	 * const panel = new me.Container(16, 16, 320, 240);
	 * panel.cacheAsTexture = true;
	 * // ...later, after changing a child by hand
	 * icon.alpha = 0.5;
	 * panel.invalidateCache();
	 */
	get cacheAsTexture() {
		return this._cacheAsTexture;
	}

	set cacheAsTexture(value) {
		this._cacheAsTexture = value === true;
		if (this._cacheAsTexture === false) {
			this._releaseCache();
		}
		this.isDirty = true;
	}

	/**
	 * Have the children drawn again into the {@link Container#cacheAsTexture}
	 * texture on the next draw, after a change the container is not told of.
	 */
	invalidateCache() {
		this._cacheStale = true;
		this.isDirty = true;
		if (this._cacheAsTexture === true) {
			// its texture is in that of a cached container around it
			for (let parent = this.ancestor; parent; parent = parent.ancestor) {
				if (parent._cacheAsTexture === true) {
					parent._cacheStale = true;
				}
			}
		}
	}

	/**
	 * Release the texture kept of the children.
	 * @param {Renderer} [lost] - the renderer whose context is lost: another
	 * application's leaves this texture alone
	 * @returns {boolean} false, for `_drawCached` to return
	 * @ignore
	 * @internal
	 */
	_releaseCache(lost) {
		if (
			this._cache !== null &&
			(lost === undefined || lost === this._cache.renderer)
		) {
			off(ONCONTEXT_LOST, this._releaseCache, this);
			this._cache.target.destroy();
			this._cache = null;
		}
		return false;
	}

	/**
	 * Draw the children from their texture, drawing them into it first when
	 * it is stale.
	 * @param {Renderer} renderer - a renderer instance
	 * @param {Camera2d} [viewport] - the viewport to (re)draw
	 * @returns {boolean} false when the children cannot be cached: nothing was drawn
	 * @ignore
	 * @internal
	 */
	_drawCached(renderer, viewport) {
		if (
			this.root === true ||
			// the Canvas renderer
			renderer._targetPass === undefined ||
			isPerspective(renderer)
		) {
			// (a `Camera3d` beside the camera the texture is for leaves it)
			return false;
		}
		let cache = this._cache;
		if (cache !== null && cache.renderer !== renderer) {
			cache = this._releaseCache() || null;
		}
		const stale = this._cacheStale;
		if (stale === true) {
			this._cacheStale = false;
			this._cacheRefused = cannotCache(this);
		}
		if (this._cacheRefused === true) {
			return this._releaseCache();
		}

		// the rectangle the texture covers, in the space of the children
		let x = 0;
		let y = 0;
		let width = this.width;
		let height = this.height;
		if (!this.isFinite() && this.enableChildBoundsUpdate === true) {
			if (stale === true || cache === null) {
				// the children's bounds, which count no transform of this container
				const bounds = this.getBounds();
				const origin = this.getAbsolutePosition();
				// on whole units, for the children to land on the same pixels
				x = Math.floor(bounds.left - origin.x);
				y = Math.floor(bounds.top - origin.y);
				width = Math.ceil(bounds.right - origin.x) - x;
				height = Math.ceil(bounds.bottom - origin.y) - y;
			} else {
				// measured when they last changed: moving the container is free
				x = cache.x;
				y = cache.y;
				width = cache.width;
				height = cache.height;
			}
		}

		const cullMask = viewport?.cullMask ?? -1;
		if (
			stale === true ||
			cache === null ||
			cache.x !== x ||
			cache.y !== y ||
			cache.width !== width ||
			cache.height !== height
		) {
			const max = renderer.maxTextureSize;
			// the scale it has on the screen now, or the largest one that fits
			const density = Math.min(
				cacheDensity(renderer),
				max / width,
				max / height,
			);
			const w = Math.min(max, Math.ceil(width * density - 1e-3));
			const h = Math.min(max, Math.ceil(height * density - 1e-3));
			// (no bounds: not a number, or none finite)
			if (!(density >= 1 && w >= 1 && h >= 1)) {
				return this._releaseCache();
			}
			// the zoom of the camera stays in the projection, as on the screen,
			// but for a texture less sharp than it: its pixels are what to snap to
			const zoom = Math.min(
				density,
				pixelsPerUnit(renderer, renderer.projectionMatrix),
			);
			// (what is pending is drawn before a target is made or resized)
			renderer.drawPending();
			if (cache === null) {
				cache = this._cache = {
					// as smooth as the canvas is
					target: renderer.createRenderTarget(w, h, { antiAlias: true }),
					renderer,
				};
				on(ONCONTEXT_LOST, this._releaseCache, this);
			} else if (cache.target.width !== w || cache.target.height !== h) {
				cache.target.resize(w, h);
			}
			cache.x = x;
			cache.y = y;
			cache.width = width;
			cache.height = height;
			cache.density = density;
			cache.cullMask = cullMask;

			const outer = globalCacheDepth;
			if (outer === 0) {
				globalCacheEffectMissed = false;
			}
			renderer._targetPass.begin(cache.target, 0, 0, w / zoom, h / zoom);
			globalCacheDepth = outer + 1;
			try {
				renderer.scale(density / zoom, density / zoom);
				renderer.translate(-x, -y);
				this._drawChildren(renderer, viewport);
			} finally {
				globalCacheDepth = outer;
				renderer._targetPass.end();
			}
			// not to be kept: drawn again on the next draw, as without a cache
			if (globalCacheEffectMissed === true) {
				this._cacheStale = true;
			}
		} else if (cache.cullMask !== cullMask) {
			// a camera that draws other layers of it: drawing the children
			// clears what says that one has changed since the last update
			for (const child of this.getChildren()) {
				if (changedInCache(child, cache.cullMask, true)) {
					this.invalidateCache();
					break;
				}
			}
			return false;
		}

		renderer.setBlendMode("normal");
		const tw = cache.target.width / cache.density;
		const th = cache.target.height / cache.density;
		// on whole pixels unless `subPixel` is set, as a sprite is
		const snapped = renderer._pixelSnapBegin(x, y, tw, th);
		renderer._drawTarget(cache.target, x, y, tw, th, renderer.globalAlpha());
		renderer._pixelSnapEnd(snapped);
		return true;
	}

	/**
	 * Draw the children of this container.
	 * @param {Renderer} renderer - a renderer instance
	 * @param {Camera2d} [viewport] - the viewport to (re)draw
	 * @ignore
	 * @internal
	 */
	_drawChildren(renderer, viewport) {
		// viewport is documented optional — legacy subclass overrides call
		// `super.draw(renderer)` without one; treat that as the default camera
		const isNonDefaultCamera = viewport ? !viewport.isDefault : false;
		// a minimap or a split-screen view leaves the UI-only floating
		// elements to the main camera, which draws them zoomed or not (a
		// viewport that is not a camera answers with `isDefault`)
		const skipsFloating = viewport
			? !(viewport.drawsFloating ?? viewport.isDefault)
			: false;
		// the layers this camera draws: every layer without a camera, or for
		// a viewport that has no mask
		const cullMask = viewport?.cullMask ?? -1;

		const children = this.getChildren();
		for (let i = children.length, obj; i--, (obj = children[i]); ) {
			const isFloating = obj.floating === true;

			// on no layer this camera draws: left out, and with it whatever
			// it contains
			if (((obj.visibilityLayer ?? 1) & cullMask) === 0) {
				continue;
			}

			if (obj.inViewport || isFloating || globalCacheDepth > 0) {
				if (isFloating && skipsFloating && !obj.visibleInAllCameras) {
					continue;
				}

				if (isFloating) {
					// Put any deferred ground shadows down BEFORE the screen
					// projection goes in (#1515). They are world-space geometry,
					// so they cannot be replayed once it is installed, and this
					// is where they belong in the order anyway: over the world,
					// under the overlay about to be drawn.
					renderer.flushTransparent?.();
					renderer.beginScreenSpace?.();
					renderer.save();
					renderer.resetTransform();
					// Floating renderables draw in screen space — swap to
					// the camera's flat screen ortho regardless of whether
					// we're on the default camera. Under Camera2d this is
					// a no-op (its `screenProjection` mirrors
					// `projectionMatrix`); under Camera3d this is the only
					// way to render floating Text / HUD / overlays without
					// the perspective projection NaN-ing them via
					// `w = 0` perspective divide on world-z=0 points.
					if (viewport) {
						renderer.setProjection(viewport.screenProjection);
					}
				}

				const captured = obj.postEffectNeedsCapture;
				obj.preDraw(renderer);
				obj.draw(renderer, viewport);
				obj.postDraw(renderer);
				if (obj.postEffectNeedsCapture !== captured) {
					globalCacheEffectMissed = true;
				}

				if (isFloating) {
					// Put down anything the overlay itself queued, while its
					// SCREEN projection is still installed. A floating child
					// shares the render target with the world, so its
					// transparent meshes land in the same queue — but not the
					// same projection, and replaying them after the restore
					// below sends world-space geometry through the camera's
					// perspective. Their vertices sit at view-space z = 0,
					// which is the camera itself, and the perspective divide
					// deletes them: a faded HUD mesh silently disappeared
					// while the same mesh drew correctly at full opacity.
					renderer.flushTransparentPass?.();
					// Restore the projection the camera had installed for
					// this draw pass — non-default cameras use a separate
					// `worldProjection`; the default camera just uses
					// `projectionMatrix` directly.
					if (viewport) {
						renderer.setProjection(
							isNonDefaultCamera
								? viewport.worldProjection
								: viewport.projectionMatrix,
						);
					}
					renderer.restore();
					renderer.endScreenSpace?.();
				}
			}
		}
	}
}
