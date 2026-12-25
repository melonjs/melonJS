# Changelog

## 1.9.1 - _unreleased_

### Fixed
- TypeScript: `adapter.matter`, `adapter.engine` and the matter-js bodies are typed without anything more to install: `@types/matter-js` now comes with the adapter

## 1.9.0 - _2026-12-24_

### Added
- `response.impulse` in `onCollisionStart`: how hard the hit was, in the unit of `applyImpulse`, for a louder crash or more damage (the type needs melonJS 20.24)

### Fixed
- A static body with a `density` no longer sends what lands on it to a `NaN` position
- A renderable scaled, flipped or turned before its body is made stays that way, and the body's turn is drawn on top. It was drawn plain from the first step, so a tile object resized, rotated or flipped in Tiled was drawn upright and at its tile's size, away from its body
- `setAngle()` turns the renderable at once, as the built-in adapter does, rather than at the next step

## 1.8.1 - _2026-12-14_

### Fixed
- `raycast()` no longer misses a small body: with a short ray and short edges, an edge was taken for parallel to the ray

## 1.8.0 - _2026-11-16_

### Added
- `isSleeping()`: whether matter has put a body to sleep, with `matterEngineOptions.enableSleeping`

### Fixed
- With sleeping enabled, a velocity, force, impulse, angle, spin, torque or position written to a sleeping body wakes it, through the adapter (`setVelocity`, `applyForce`, `applyImpulse`, `setPosition`, `setAngle`, `setAngularVelocity`, `applyTorque`) or through the body handle (`body.setVelocity()` and the rest). matter skips a sleeping body in its step, so the write was lost: a `setVelocity` on a crate at rest did nothing

## 1.7.2 - _2026-11-16_

### Fixed
- A body removed inside an `onCollisionStart`, `onCollisionActive` or shape-level hook no longer makes its partner hear `onCollisionEnd` before its own start or active hook, then that hook after the end: the side going out hears the end at once, the other once the pair's hooks are done, and only a side that heard the start hears the end. A partner touching the removed body through a pair whose start had not been told yet no longer hears an end for it
- Removing that body again from its partner's `onCollisionEnd` no longer overflows the stack (`Maximum call stack size exceeded`)
- `step()` with a `dt` that is `NaN`, infinite, zero or negative simulates nothing; a `NaN` or `Infinity` step turned the position of every body it moved into `NaN` for good
- A `NaN` `maxVelocity` on an axis no longer turns the body's velocity into `NaN`: it caps nothing. A negative one caps by its size; it used to pin the velocity at that speed, even on a body at rest
- `setMaxVelocity()` on a renderable with no body yet no longer keeps the renderable alive until `destroy()`: the cap is held weakly, and still applies once `addChild()` builds the body, unless the `bodyDef` has a `maxVelocity` of its own
- A second `addBody()` for the same renderable replaces its body; the first matter body was left in the world, still colliding
- `removeBody()` forgets the body's shapes; they were kept until `destroy()`
- A contact normal has no negative zero: the side of an axis-aligned contact that is handed the negated normal got `{ x: -0, y: -1 }`, so `toEqual({ x: 0, y: -1 })` failed; so did the shape-level `normal`, `overlapN` and `overlapV`

## 1.7.1 - _2026-11-14_

### Fixed
- Installing the adapter no longer asks for Node 24. Its `package.json` declared `engines: { node: ">=24.0.0" }`, so npm warned on an older Node and Yarn 1 refused to install it; the adapter runs in the browser

## 1.7.0 - _2026-11-13_

### Changed
- `capabilities.constraints` is `false`: melonJS's shared joints (`world.addJoint()`, melonJS 20.15) are not supported on matter, and `world.addJoint()` throws there (the adapter's own `addJoint()` returns `null`). matter's own constraints are still reached through `adapter.matter`

## 1.6.0 - _2026-11-12_

### Added
- `MatterAdapter.load()` and `MatterAdapter.create(options)`, the static API every melonJS physics adapter shares; `new MatterAdapter(options)` is unchanged

### Fixed
- `raycast()` finds a body made of several shapes, or a concave outline matter splits into parts; it returned `null`
- The shape-level hooks (`onShapeCollisionStart`, `Active`, `End`) get the same normal as `onCollisionStart`; it pointed the other way
- `capabilities.continuousCollisionDetection` is `false`: matter-js has none, and `subSteps` is the remedy for fast bodies
- The start-up version check requires melonJS 20.0 or later, as the peer dependency does; it accepted 19.5
- A shape contact carries `overlapN`, `overlapV` and the Z fields its type declares, as on the builtin adapter
- `getMaxVelocity()` reads a body with no cap as `Infinity`, not `{ 0, 0 }`, and returns a copy
- `addBody()` sets `renderable.isKinematic` to `false`, as the builtin adapter does, so a renderable with a body receives pointer events
- A body still touching one that is removed gets its `onCollisionEnd`
- `raycast()` skips a body the ray starts inside, as the other adapters do
- A body removed by its partner's collision handler is no longer told about that contact

## 1.5.3 - _2026-11-09_

### Fixed
- `isGrounded()` works for a body made of several shapes, or a concave outline matter splits into parts
- `isGrounded()` counts a contact only when it pushes the body up, so the side of a wall no longer counts as ground and can no longer be climbed with repeated jumps. A sensor contact keeps the old rule
- `setSensor()` takes effect on a body already in contact, so a one-way platform can be dropped through, and it reaches every part of a body made of several shapes, as `bodyDef.isSensor` does

## 1.5.2 - _2026-10-07_

### Changed
- Refusing a shape this adapter cannot simulate now says why and what to use instead: a `Box3d` or `Sphere` is builtin-only and the message names the planar shape with the same footprint, while a `Point` has no area to build a fixture from. Both are still refused loudly rather than skipped silently

## 1.5.1 - _2026-09-22_

### Fixed
- A renderable that places itself is built at its `pos`, whatever its `anchorPoint` holds. 1.5.0 started measuring a body from the frame its renderable draws in, which `anchorPoint` shifts by `-size * anchorPoint`, but a renderable can opt out of that offset entirely by clearing `applyAnchorTransform`, which is what `preDraw` itself reads: a `GLTFModel` sets it outright and a `Mesh` clears it under a `Camera3d`, because both emit world coordinates and pivot about their own model origin rather than a bounds box. Reading the anchor on those anyway moved each body by half its OWN bounds box, and a scene sizes that box per node, so two objects that overlap on screen were displaced by different amounts and stopped colliding at all

## 1.5.0 - _2026-09-22_

### Fixed
- A `Line` collides as the segment it is. matter has no segment primitive and refuses a zero-area outline, so a line fell back to its AXIS-ALIGNED BOUNDING BOX: a diagonal became a solid block, and a body rested on the top of that rectangle rather than on the slope. It is simulated as a thin oriented rectangle following the segment now, which is also what `getBodyShapes()` reports. `Line` is what Tiled emits for a polyline, so this is the usual way to author a slope or a strip of ground
- A body is built in the frame its renderable draws in. The body origin was taken from `renderable.pos` with no regard for `anchorPoint`, which shifts where a renderable draws by `-size * anchorPoint`, so a sprite anchored anywhere other than its corner collided where it was not drawn: half its size away at the default centred anchor. A shape's own offset is untouched, so a hitbox deliberately placed inside the frame still lands where it was put
- Polygon bodies are placed where they were authored. `Bodies.fromVertices` puts a polygon's area centroid at the position it is handed, and the adapter handed it the arithmetic mean of the vertices instead, so every polygon was shifted by the difference between those two points. The two coincide for a rectangle and for any triangle, which is why simple shapes never showed this; the gap grows with how unevenly the vertices are spread, making a traced outline from a shape editor the worst case, far enough off to sit visibly clear of the artwork it was drawn on

## 1.4.0 - _2026-09-21_

### Fixed
- **`fixedRotation` now defaults to `false`, as it does in matter itself.** The adapter used to lock rotation unless told otherwise, giving every body infinite rotational inertia so that no collision, torque or impulse could turn it. That inverted the engine it wraps: a rigid body sat on a corner instead of toppling, a pile landed holding whatever angles it was given, and because `setAngle()` writes the transform directly a body could look rotated while being unable to rotate. The intent was to keep a game ported from the builtin solver behaving as it did, but the cost was that matter appeared broken. Pass `fixedRotation: true` for anything that must stay upright, such as a platformer actor; that is the only change a game relying on the old default needs

## 1.3.0 - _2026-09-18_

### Fixed
- `getBodyShapes()` is read back from matter rather than derived, which fixes a body whose shapes came apart under rotation. 1.2.1 rotated the authored shapes about the renderable's origin, and `Polygon#rotate` moves a shape's points without its `pos`, so a body built from several shapes at different offsets saw each one spin about its own origin: the parts visibly separated, and shapes carrying their offset in `points` instead swung away from the body altogether. The reported geometry now comes from `part.vertices`, which matter keeps in world space and already rotated, so there is no pivot to derive and nothing to keep in step with the sprite
- `shape.isActive === false` keeps a shape out of the simulation, as it already did on the planck and builtin backends. matter simulated it regardless, so one body definition collided differently depending on which backend was driving it
- `getBodyShapes()` no longer reports a body's previous geometry after `updateShape()` at an unchanged angle, and no longer pins a removed renderable and its shapes for the adapter's lifetime. The cache was keyed by angle and cleared on no path but one
- `getBodyShapes()` allocates nothing once a body's structure is settled. It is called once per body per frame by the debug overlay, and the previous cache missed on every frame of a body that was actually turning, allocating a fresh shape set each time through the object pools without ever releasing it

### Changed
- `getBodyShapes()` reports the geometry matter **simulates**, not the shapes as authored. A `Rect` comes back as the `Polygon` matter holds, an `Ellipse` as the circle of average radius it is simulated as, a concave polygon as the convex parts it is decomposed into, and a degenerate one as the box it falls back to. The overlay previously drew outlines that did not describe what collides. The authored definitions are unchanged and remain available on `renderable.bodyDef.shapes`

### Notes
- The peer range stays `>=20.0.0`: nothing here needs a newer engine

## 1.2.1 - _2026-09-17_

### Fixed
- `getBodyShapes()` follows the body's rotation. It returned the authored `def.shapes` — the pose the body was created with — while rotation lives in the matter body, so a turning body reported a shape that no longer matched where it collides. The debug overlay was the visible casualty, drawing an axis-aligned hitbox around a spinning body. Shapes are now rotated to the body's current angle, cached per body and rebuilt only when the angle changes, so an unrotated body still returns the authored array untouched

## 1.2.0 - _2026-08-24_

### Fixed
- **A body with more than one shape received NO collision events at all.** matter reports collisions between compound **parts**, but only the parent body was registered against its renderable, so every dispatch failed its lookup and returned early. That silently dropped `onCollision`, `onCollisionStart`, `onCollisionActive` and `onCollisionEnd` for any multi-shape body, while single-shape bodies worked normally. Parts now resolve through `body.parent`, which matter sets to the body itself for a simple body, so both cases take one path

### Added
- **Shape-level collision events** ([melonjs#1596](https://github.com/melonjs/melonJS/issues/1596)): `onShapeCollisionStart`, `onShapeCollisionActive` and `onShapeCollisionEnd` now fire on this backend, reporting every overlapping shape pair rather than one contact per body pair. Each melonJS shape becomes one matter part and matter's pairs are already per-part, so a compound body overlapping through several shapes produces several pairs and every one is reported. Each contact carries both shapes, both indices into the body definition, the trigger status and the contact normal and depth, receiver-symmetric so `shapeA` / `indexShapeA` are always your own

### Notes
- The peer range stays `>=20.0.0`. These hooks are dispatched by the adapter itself and are ordinary methods on your renderable, so nothing here needs the engine release that introduced them: the events work on any melonJS 20.x. The builtin detector's own implementation arrived in 20.1.0


## 1.1.1 - _2026-08-21_

### Changed
- **Minimum melonJS bumped to 20.0.0** — tracks the engine's physics contract in 20.0.0
- **Per-shape collision settings are not supported** ([melonjs#1590](https://github.com/melonjs/melonJS/issues/1590)) — a shape's own `collisionType` / `collisionMask` / `isTrigger` / `isActive` are ignored under this adapter. Matter's `collisionFilter` and `isSensor` are properties of a *body*, not of the parts it is built from, so there is nothing to map them onto. Body-level filtering is unaffected; use the builtin or planck adapter if you need per-shape control


## 1.1.0 - _2026-06-06_

### Changed
- **Minimum melonJS bumped to 19.7.0.** The `PhysicsAdapter` interface gained the required `raycasts3d: boolean` capability and the optional `raycast3d?` / `querySphere?` methods in 19.7 alongside `Camera3d` + the `Octree` broadphase. `@melonjs/matter-adapter` declares `raycasts3d: false` and omits both 3D methods — Matter is 2D-only, so any `world.raycast3d` / `world.adapter.querySphere?(...)` call under this adapter falls through to `null` / `undefined` at the call site.

## 1.0.0 - _2026-05-22_

### Added
- **`MatterAdapter.Body`** — published type for `renderable.body` under this adapter. Namespace-merged with the class, defined as `ReturnType<typeof Matter.Body.create> & PhysicsBody`. Lets user code reach matter-native fields (`frictionAir`, `angle`, `angularVelocity`, `torque`, …) via `(this.body as MatterAdapter.Body).frictionAir = 0.02` without importing `matter-js` directly — the matter dependency stays behind the adapter boundary.
- **`subSteps` option** on `MatterAdapterOptions` (default 1). Runs `Matter.Engine.update(engine, dt / N)` N times per `step()` call. Increases narrow-phase accuracy at high relative velocities (break shots, projectiles) at the cost of ~N× physics CPU. Matter's broad phase isn't swept, so a body moving more than ~one collision radius per tick can tunnel through a wall or other body; smaller per-tick deltas cap inter-body motion and eliminate the tunneling.
- **Angular API helpers spliced onto each body**: `setAngularVelocity(omega)` / `getAngularVelocity()` / `setAngle(rad)` / `getAngle()` / `applyTorque(t)`. Match the corresponding `PhysicsBody` interface methods. `applyForce(x, y)` extended to accept an optional point `(x, y, pointX, pointY)` — when present, forwarded to `Matter.Body.applyForce(body, point, F)` so matter's native lever-arm handling generates the corresponding torque.
- **Adapter-level angular methods**: `setAngle` / `getAngle` / `setAngularVelocity` / `getAngularVelocity` / `applyTorque` / `applyForce(rend, F, point?)`. Mirror the body-level helpers for portable code.
- **`BodyDefinition.friction` passthrough** — matter's `body.friction` (surface coefficient of friction) is now honored on body registration. Combined with `fixedRotation: false`, produces the matter-native "throw" effect between balls and rail-friction-induced trajectory changes off walls.
- **Helpers contract enforced by the type system** — the `helpers` object spliced onto each body at registration is typed `Omit<PhysicsBody, "collisionType" | "collisionMask">`. Drift between the matter helpers and the engine's portable `PhysicsBody` interface now fails the matter-adapter build immediately.

### Fixed
- **`syncFromPhysics` rotation pivot** — the per-frame transform sync set `currentTransform.identity().rotate(body.angle)`, which `Renderable.preDraw` then applies pivoted at `renderable.pos`. For renderables with `anchorPoint = (0, 0)` and a body shape centered inside the bounds (the common case), the sprite rotated around its top-left corner instead of its visible center. Now pre-translates by the negated `posOffset` (the centroid → pos delta cached at addBody time), so rotation lands on the visible center regardless of anchor.

### Notes
- Initial release.
