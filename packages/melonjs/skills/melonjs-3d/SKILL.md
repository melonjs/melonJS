---
name: melonjs-3d
description: "Use this skill for anything 3D or 2.5D in melonJS — Camera3d, Mesh, InstancedMesh, Sprite3d billboards, Light3d, ground shadows, glTF scenes, and depth sorting. Covers the Y-down/+Z-forward convention, the cameraClass opt-in, a sky and reflections, orthographic projection, clip planes, tiling or scrolling textures, and the Canvas fallback's limits. Triggers on: Camera3d, toon, cel shading, outlineWidth, outlineMode, rimLight, isometric, orthoHeight, projection, Trail3d, billboard, glTF, glb, 3D, 2.5D, depth, cameraClass, fov, setClipPlanes, setFog, fog, heightFalloff, transparent, blendMode, overlay, z-fighting, castGroundShadow, shadowGroundPoint, lit, emissive, specular, shininess, normalMap, setSky, metallic, roughness, alphaCutoff, uvScale, uvMapping, triplanar, depthTest, vertexColors, worldToScreen, screenToRay, screenToWorld, pick, pickable, intersectRay, followOffset, followRotation, setBasis, getBasis, lookAt, orbit, up vector, slerp, physics, rapier3d, Box3d, box or floor without a model."
license: MIT
---

# 3D and 2.5D in melonJS

> melonJS is a 2D engine that grew a real 3D tier: perspective cameras, meshes,
> instancing, glTF scenes and 3D lights. Most of what a model "knows" about 3D
> graphics comes from the OpenGL convention, and **melonJS's is the inverse**.
> Read the conventions section before writing any 3D code.

## Coordinate conventions — the inverse of OpenGL

This is the single most important thing on this page.

| | melonJS | OpenGL convention |
|---|---|---|
| vertical | **Y-down** — higher `y` is *lower* on screen | Y-up |
| depth | **+Z forward** — higher `z` is *farther* away | −Z forward |

`Camera3d` exposes three rotation angles: `camera.pitch`
(X, look up/down), `camera.yaw` (Y, look left/right) and `camera.roll` (Z, bank
the horizon). The view is `R(yaw) ∘ R(pitch) ∘ R(roll)` inverted, and the frustum
planes come off that same matrix — so culling follows a banked view.

The basis those angles produce is **readable and writable**: `getBasis(right,
up, forward)` reads it, `setBasis(right, up, forward)` poses the camera from
one.

`camera.rotate()` is NOT the way to bank a 3D camera. It writes the inherited
`currentTransform`, which a 3D view never reads, so the call is silently inert.
Set `roll`. (On a `Camera2d` it is the other way round: roll IS that transform's
rotation, which is why `worldToLocal` / `localToWorld` compensate for it.)

The payoff is that 2D code translates directly — anywhere you used `pos.x` /
`pos.y`, add `pos.z` and the maths still holds. The cost is that every
OpenGL-shaped instinct is backwards.

**Consequence that bites immediately:** "behind everything" is the *largest*
depth when the camera looks along +Z. Put a backdrop on the wrong side and it
either paints over the whole scene (it is nearer than everything else) or
disappears without trace (it falls in front of the near plane and the GPU clips
it). Which sign means "far" depends on which side the camera sits, so check the
camera before picking a backdrop depth.

glTF assets are authored Y-up right-handed. `level.load` converts them by
rotation (`rightHanded: true` is its default), so you do not apply a flip
yourself. The **`Mesh` constructor defaults `rightHanded` to `false`**, which
bridges by mirroring instead — geometry you hand to a `Mesh` directly comes in
flipped left/right unless you pass `rightHanded: true`. See
`melonjs-3d-assets`.

## Opting in

3D starts with the camera class, and nothing else has to change. Set it once on
the `Application`:

```js
import { Application, Camera3d } from "melonjs";

const app = new Application(1024, 768, {
    parent: "screen",
    cameraClass: Camera3d,      // ← the opt-in
});
await app.init();
```

That flips the world's sort to `"depth"`, makes the broadphase's boxes span depth,
and renders sprites and meshes with perspective projection. `Camera3d` extends
`Camera2d`, so follow, fade, shake and post effects all still work (follow with
a difference, see the camera traps).

A new game made with `npm create melonjs@latest my-game -- --3d` starts this
way: the opt-in, the refusal of the Canvas fallback (see "Requires a GPU
backend"), a sun and an ambient light, a floor, and a glTF cube turning over
its ground shadow.

### Keep the camera, do not fish it back out

`app.viewport` is the **active stage's** default camera, so it is typed
`Camera2d`: a stage overrides the application's `cameraClass`, and the
built-in loading screen does exactly that. Reading your `Camera3d` back out of
it therefore needs a cast, and a cast that is wrong while the loader is up:

```js
const camera = app.viewport as Camera3d;   // works, until it does not
```

Own it instead. Pass the camera in and keep the typed reference, and nothing
downstream ever narrows:

```js
class GameStage extends Stage {
    readonly camera: Camera3d;

    constructor(app) {
        const camera = new Camera3d(0, 0, app.renderer.width, app.renderer.height);
        super({ cameras: [camera] });
        this.camera = camera;
    }
}
```

A freshly built camera is named `"default"`, and a stage registers its
`cameras` by name, so this IS the stage's default camera: `app.viewport`
returns the same instance.

### The two patterns differ in LIFETIME, and that decides which you want

This is the part that bites. `cameraClass` builds a **fresh camera for each
stage**, which the engine does deliberately so "Camera3d state shouldn't
bleed across stages". An owned camera passed through `super({ cameras })` is
built once and lives as long as the stage object, which for a stage you
register with `state.set()` means as long as the application.

So anything you attach to the camera now outlives the visit:

```js
// in onResetEvent — runs EVERY time the stage is entered
app.viewport.addPostEffect(bloom);
```

With `cameraClass` that lands on a fresh camera each time and is harmless.
With an owned camera it stacks: a second bloom on the second visit, a third
on the third. The symptom is text and edges appearing to double or smear,
because the scene is being post-processed once per accumulated effect.

Note that `removePostEffect` DESTROYS the effect rather than detaching it, so
"just remove it on the way out" is not a free undo.

**Choose on lifetime, not on typing:**

| your effects / camera state are | use |
|---|---|
| set up per stage visit, in `onResetEvent` | `cameraClass` — fresh camera per stage |
| set up once, in the stage constructor | an owned camera in `super({ cameras })` |

If you want the typed reference but your setup is per-visit, keep
`cameraClass` and narrow once on reset:

```js
override onResetEvent(app) {
    const viewport = app.viewport;
    if (!(viewport instanceof Camera3d)) {
        throw new Error("this stage needs a Camera3d");
    }
    this.camera = viewport;   // typed, checked, and still fresh per visit
}
```

That is what the Earth Defender example does, and why: it attaches post
effects on every reset and never removes them.

Narrowing beats asserting wherever you read the shared slot: the language
verifies `instanceof`, and fails loudly if the application was never given a
`cameraClass`, where a cast fails silently at the first 3D call.

Per-stage opt-in also works, which is useful when the loading screen is 2D:

```js
class GameStage extends Stage {
    constructor() {
        super({ cameras: [new Camera3d(0, 0, 1024, 768, { fov: Math.PI / 3 })] });
    }
}
```

## Camera traps

- **The background is a flat colour until you set a sky.** The frame clears to
  `renderer.backgroundColor` (opaque black unless the renderer was created
  transparent), and `world.backgroundColor` clears over it when you set one.
  `camera.setSky({ panorama })` draws an image all round instead (see "A sky,
  and what reflects it").
- **Set the clip planes for your scene scale.** Defaults are near 0.1 / far 1000.
  Objects beyond the far plane clip or project with bad w-divides; a `near` that
  is too small wastes depth precision and distant props z-fight. Use
  `camera.setClipPlanes(near, far)`.
- **`camera.pos.set(x, y)` zeroes z**, as `pos.set(x, y, z)` takes all three. Use
  `camera.setPosition(x, y, z)`, which leaves the depth untouched when `z` is
  omitted; `camera.depth` is the z accessor if you only want that.
- **`lookAt(target)` solves pitch and yaw only**, so on its own it cannot
  express "up is this direction" and it leaves `roll` alone. Pass an up to
  bank the horizon too: `camera.lookAt(target, up)`, where `up` is what should
  appear UP ON SCREEN. This engine renders Y-down, so a level horizon is
  `(0, -1, 0)`. There is deliberately no default, because giving one would
  silently level every camera that had banked its own horizon.
- **When the game already has all three axes, hand them over**:
  `camera.setBasis(right, up, forward)`, the writable counterpart of
  `getBasis`. The case that needs it is a view over a curved surface, where up
  is the surface normal and differs at every point, so no pitch and yaw pair
  expresses it and integrating towards one drifts and gimbals at the poles.
  `setBasis` absorbs a triple that has drifted off orthonormal rather than
  leaving the camera holding something that is not a rotation, and it does not
  care what the axes are scaled to: a direction is a direction, so anything
  from a denormal to 1e300 resolves the same way. Note its `up` is the camera's
  local +Y column, which under Y-down points DOWN the screen: the opposite
  sense to `lookAt`'s, and one negation apart.
- **`worldToLocal` does not project.** It is a 2D camera's offset subtraction.
  To pin a label or marker to a point in the scene use
  `camera.worldToScreen(point, out?)`: it takes a `Vector3d`, applies the
  projection and returns a `Vector2d` in the camera's pixels (y down), or
  `null` behind the camera. See `melonjs-camera-and-drawing`.
- **`follow()` keeps the camera at an offset.** Under a `Camera3d` the camera
  sits at the target's position plus `followOffset`, in world space. Set the
  offset first, then follow, with a damping under 1 to trail behind the target
  (20.24; before that a `Camera3d` ignored it), and aim the camera once:

  ```js
  camera.setFollowOffset(0, -600, -400);
  camera.follow(car, camera.AXIS.BOTH, 0.1);  // 0.1 soft, 0.5 snappy, 1 exact
  camera.pitch = -0.98;
  ```

  To choose the view by its angles, let `orbit` work the offset out, around a
  target at the origin, and look past it to see more of what is ahead:

  ```js
  camera.orbit({ x: 600, y: -230, z: 0 }, 0.24, -0.13, 1250);
  camera.setFollowOffset(camera.pos.x, camera.pos.y, camera.depth);
  camera.follow(runner, camera.AXIS.BOTH, 0.08);
  ```

  With a damping the target gets ahead of the camera, more so the faster it
  goes. Ground, sky objects and scenery that go along must then follow the
  camera (`camera.pos.x - camera.followOffset.x`), not the target.

  The 2D follow's axis and deadzone are not applied.
- **For a camera that stays behind its target, set `followRotation`** (20.24).
  `followOffset` and the camera's `yaw` then turn with the target, on a circle
  round it, so that left is left whichever way it drives:

  ```js
  camera.setFollowOffset(0, -300, -500);  // above it and behind it
  camera.followRotation = true;           // before follow(), so it starts there
  camera.rotationDamping = 0.08;          // 1 turns with it, 0 holds still
  camera.follow(car, camera.AXIS.BOTH, 0.2);
  camera.pitch = -0.6;                    // yours to set, as is the roll
  ```

  `lookAt` is no substitute: it aims the camera and leaves it where it is. It
  goes behind the target's front as `yaw` has it; only its turn about the
  vertical counts, so a car that tips over does not tip the view.

## Orbiting a point: `orbit`

`camera.orbit(target, yaw, pitch, distance)` places the camera on a sphere
around a point, looking at it: the camera of a model viewer, a level overview,
a turn-table, a third-person view. The angles are the camera's own `yaw` and
`pitch`, which it keeps: `lookAt` the other way round (that one keeps the
position and finds the angles, this one keeps the angles and finds the
position). A **negative** `pitch` looks down, from above the point.

Keep the three numbers in your own state and call `orbit` again when they
change. A drag reads screen coordinates (`gameScreenX` / `gameScreenY`), not
world ones, which move with the camera; clamp the pitch short of a quarter
turn; ease toward where the player asks with `math.damp`:

```js
const view = { yaw: 0.6, pitch: -0.4, distance: 900 };
const want = { ...view };
let dragging = false;
let lastX = 0;
let lastY = 0;
input.registerPointerEvent("pointerdown", camera, (ev) => {
	dragging = true;
	lastX = ev.gameScreenX;
	lastY = ev.gameScreenY;
});
// let go anywhere, on the canvas or off it
event.on(event.POINTERUP, () => {
	dragging = false;
});
input.registerPointerEvent("pointermove", camera, (ev) => {
	if (!dragging) return;
	want.yaw += (ev.gameScreenX - lastX) * 0.005;
	want.pitch = math.clamp(want.pitch - (ev.gameScreenY - lastY) * 0.005, -1.4, 1.4);
	lastX = ev.gameScreenX;
	lastY = ev.gameScreenY;
});
input.registerPointerEvent("wheel", camera, (ev) => {
	want.distance = math.clamp(want.distance * (1 + ev.deltaY * 0.001), 200, 4000);
});
// in update(dt), dt in ms
for (const k of ["yaw", "pitch", "distance"]) {
	view[k] = math.damp(view[k], want[k], 8, dt / 1000);
}
camera.orbit(model.pos, view.yaw, view.pitch, view.distance);
```

Release the three pointer events (`input.releasePointerEvent`) and
`event.off` the release when the stage ends. The camera is asked before
anything drawn, UI widgets included, so with a `UIPanel` on screen a drag on
its slider would turn the view too: return early from the `pointerdown` when
`panel.getBounds().contains(ev.gameScreenX, ev.gameScreenY)`. `orbit` places the camera once: a camera with a `follow()` target is put
back at the target on its next update, so orbit with no target set.

## Orthographic projection: the isometric look

`camera.projection = "orthographic"` (or `projection: "orthographic"` in the
`Camera3d` options) keeps everything 3D — depth buffer, lighting, fog, ground
shadows, billboards, sprites and particles at their depth, culling, picking,
glTF scenes — and drops the
foreshortening (20.16). Parallel edges stay parallel and a prop is the same
size at the back as at the front: the look of an isometric tactics, builder or
diorama game, without isometric tile maths.

```js
const camera = app.viewport;              // cameraClass: Camera3d
camera.projection = "orthographic";
camera.orthoHeight = 900;                 // world units tall, at zoom 1
// true isometric: a quarter turn of 45°, looking down atan(1/√2) ≈ 35.26°
// (a negative pitch looks down), 1800 units from the point it looks at
const yaw = Math.PI / 4;
const pitch = -Math.atan(1 / Math.SQRT2);
camera.orbit({ x: 0, y: 0, z: 0 }, yaw, pitch, 1800);
camera.setClipPlanes(50, 6000);
```

- **`orthoHeight` frames the view, `zoom` zooms it.** `orthoHeight` is the
  height of the view in world units at zoom 1 (the width follows the aspect),
  defaulting to the camera's height in pixels, one unit per pixel. `zoom`
  divides it, as on a `Camera2d`: `zoom = 2` shows half as much world, and
  `orthoHeight` still reads what was set. `fov` is ignored; a perspective
  camera ignores `zoom` (narrow its `fov` instead).
- **`orthoWidth` keeps the width instead.** Set it (or pass it as an option,
  instead of `orthoHeight`) and the view's width survives every resize while
  the height follows the aspect: a board that must always fit across a phone
  held upright. Whichever of the two was set last is the one kept; the other
  reads what it works out to. `zoom` divides both.

```js
camera.orthoWidth = 1200;   // the board's width always fits, portrait or landscape
```
- **Still stand the camera back.** It is placed and pointed as a perspective
  one is: `near` / `far` are measured from it, so something behind it is
  clipped, and specular highlights are measured from its position.
- **Switching at run time** keeps the camera where it is; only the projection
  changes. To make the two frame alike, give perspective
  `fov = 2 * atan(orthoHeight / 2 / distance)`.
- Picking works the same: `screenToRay` returns parallel rays, one per pixel,
  each starting on the camera's plane.

## Where an up vector earns its keep

Three cases. In the first two, `lookAt(target)` on its own is already right and
an up would be noise. The third is the one it exists for.

```js
// 1. ordinary third-person: world up never changes, so say nothing
camera.setPosition(x, y, z).lookAt(player);

// 2. a deliberate dutch angle: this is a ROLL, not an up vector
camera.lookAt(player);
camera.roll = Math.PI / 32;

// 3. a view over a curved surface: up is the surface normal, and it is
//    different at every point on the globe. No pitch and yaw pair expresses
//    it, and integrating towards it drifts and gimbals over the poles.
const up = player.pos.clone().sub(planetCentre).normalize();  // surface normal
camera.setPosition(eye.x, eye.y, eye.z).lookAt(player, up.negate());
```

Note the `negate()` in case 3. The surface normal points away from the planet,
which is the direction the player's head points, and `up` wants what should
appear UP ON SCREEN. This engine renders Y-down, so `(0, -1, 0)` is a level
horizon and a world-space "up" direction has to be handed over in that sense.
Get it backwards and the view is upside down, which is the single most likely
mistake with this argument.

If the game already computes all three axes, skip the solve entirely:

```js
// a surface frame the game is already maintaining
camera.setBasis(right, up, forward);
```

`setBasis` takes the camera's OWN columns, where `up` is local +Y and so points
down the screen: the opposite sense to `lookAt`'s, one negation apart. It also
absorbs a frame that has drifted off orthonormal, which one integrated over
thousands of steps will have.

**A camera posed this way and a world rotated into a fixed camera's frame are
the same picture.** If a game already transforms its world into view space by
hand, there is nothing to gain by switching; the value of `setBasis` is not
having to write that transform in the first place.

## Turning a direction: `slerp`, not `lerp`

`lerp` walks the straight line between the two tips, which passes INSIDE the
sphere. The result points the right way at both ends, lingers near them, rushes
the middle, and comes out shorter than either input as it crosses the midpoint.
On a camera swing that reads as a lurch; on a body walking over a globe it dips
into the surface.

`Vector3d#slerp` turns along the great circle instead, at a constant angular
rate, and carries the length across linearly, so two unit vectors give back a
unit vector and nothing needs renormalizing.

```js
// a turret, a camera, a ship: a facing chasing another facing
facing.slerp(toTarget, 0.25);

// frame-rate independent, the same shape as math.damp
facing.slerp(toTarget, 1 - Math.exp((-6 * dt) / 1000));
```

`ObservableVector3d` has it too and fires its callback ONCE, so
`renderable.pos.slerp(...)` is one notification rather than three.

**`Vector2d` has the same method**, and it is not a cut-down copy: in 2D the
whole turn is one signed angle, so there is no sine to divide by and no
degenerate near-parallel case at all. What it buys a 2D game is the wrap: a
heading damped as a NUMBER from 170 degrees to -170 degrees sweeps the long 340
instead of the short 20, and an arc between directions cannot do that.

Two degenerate pairs are handled inside rather than left to the caller, and
both turn up in ordinary game code:

- **the same direction**, where every path between them is the same path.
- **opposite directions**, where infinitely many great circles pass through
  both and none is the shorter way round. The textbook formula divides by a
  vanishing sine here and hands back `NaN`, which propagates into a position or
  a matrix and the object disappears. `slerp` picks a stable perpendicular and
  turns through half a circle instead.

That second case is why a hand-rolled version is a liability rather than a
shortcut: anything orbiting a planet reaches the antipode of where it started,
every run.

**`math.damp` for a scalar, `slerp` for a direction, `math.lerpAngle` for an
angle** (20.23), which goes the shorter way round, as `slerp` does. A character
on the ground is an angle: see "Making a model face something" below.

## Depth sorting

Under `Camera3d` the world sorts on `"depth"` **every frame** (recursively), so
unlike 2D you *can* assign `depth` after `addChild` and it will reorder. That is
the one place where the usual z-ordering rule is relaxed — see
`melonjs-renderables` for the 2D rules, which still apply everywhere else.

You will often *have* to. A `Container` has `autoDepth: true` by default, so
`addChild(child)` with no explicit z **overwrites `pos.z` with the child's
index** — a real world depth in a 3D scene, and never the one you wanted. Pass
it (`world.addChild(mesh, z)`), or set `mesh.depth` afterwards. The glTF
importer turns `autoDepth` off on the container it loads into for this reason.

A `Container`'s depth carries to its children when they are drawn, as it
already did for culling and the sort: a group at depth 400 draws its sprites
and meshes 400 units further away. One more reason to give containers an
explicit z.

**`floating` does not opt out of this sort.** It skips the camera *transform*,
not the depth *order*. A floating child is ordered by `|pos.z|` alone — its
`pos.x/y` are screen pixels, and the camera does not move relative to it — so
the magnitude is the distance and the sign is ignored:

```js
world.addChild(hud, -150);       // small -> nearer than anything -> on top
world.addChild(skybox, -10000);  // large -> farther -> behind everything
world.addChild(skybox, 100000);  // equally far: sign does not matter
```

Both hold at any camera position. A HUD given the huge z that would put it on
top in 2D lands at the far end of the level instead, with the scenery drawing
over it. Pointer events follow the same order (20.16): of two overlapping
floating regions, the one at the smaller depth is asked first.

## Transparency

A mesh fades by setting its opacity — there is nothing else to switch on:

```js
ghost.setOpacity(0.4);
```

Meshes render in two phases. The **opaque pass** writes depth in sort order; the
**transparent pass** replays afterwards, back-to-front, blending and writing no
depth. A draw lands in the second whenever its alpha is fractional.

That default matters because the opaque path writes premultiplied colour with
blending off, so a faded mesh that stays there (as every one did before 20.4)
comes out **darkened toward black** rather than see-through — the background
contributes nothing.

**`transparent: true`** when the transparency is in the TEXTURE rather than the
opacity — a soft-edged glow, smoke, a glTF material with `alphaMode: "BLEND"`.
The automatic check reads the draw's alpha and cannot see into a texture. Watch
`alphaCutoff` here: it discards texels *before* blending sees them, so a soft
edge needs a low cutoff (`Sprite3d` drops its own default to `1/255` when you
set `transparent: true`). The cutoff thresholds the MATERIAL's alpha, not the
drawn alpha, so a fading cutout mesh keeps its shape instead of disappearing at
its own threshold.

The glTF loader does **not** set this for you: one loaded mesh can merge several
materials and the flag routes the whole mesh, so a `"BLEND"` material sharing
geometry with an opaque one would drag the opaque half into the transparent pass.

**Under a 2D camera** (20.25) there is no such pass: `transparent: true` blends
the mesh in its place in the drawing order (`depth`), with its `blendMode`, and
one left unset stays opaque, so a faded mesh there needs `transparent: true`.
It writes no depth, so it does not hide its own far side: fine for a flat shape,
not for a closed model. With `depthTest: false` as well, the advanced blend modes
(`"overlay"`, `"difference"`...) work on it too.

**`transparent: false`** pins a mesh to the opaque pass however it is faded.

### `depthTest: false` for something with no surface to be occluded on

`transparent` decides the PASS, and the transparent pass turns depth *writing*
off on its own so overlapping blended draws blend instead of fighting. Whether
geometry in front of a mesh **hides** it is a separate question, and
`depthTest` is where you answer it. The default, `true`, is what you want for
anything genuinely in the scene — a muzzle flash behind a wall should still be
behind the wall, and this is not a synonym for "additive".

Set it `false` for a mesh standing in for a screen-space effect: an additive
glow carrying a world position only so it can sort and move with the thing it
belongs to. A world-space caption billboarded over a prop wants it for the
same reason, since it has no surface for the prop's own foliage to be in front
of. Left depth tested, a flat billboard is sliced along a hard straight
line the moment any geometry is nearer at some pixel. That shows up worst
around something round — a glow on a rock near a planet's limb gets cut,
and no offset escapes it, because the near surface bulges further toward the
camera than any offset you would dare apply.

```js
const halo = new Sprite3d(0, 0, {
    image: glowTexture,
    width: rock.radius * 3, height: rock.radius * 3,
    billboard: "spherical",
    blendMode: "additive",
    transparent: true,     // the blended pass
    alphaCutoff: 0,        // do not cut the soft falloff
    depthTest: false,      // and do not let the world slice it
});
```

Honoured in the **transparent pass only**, on both GPU backends: a mesh drawn
in the opaque pass ignores it, so pair it with `transparent: true` as above.
The Canvas renderer has no depth buffer and ignores it.

A mark that lies **on** a surface, such as a highlight on a floor tile, is the
opposite case: `depthTest: false` would show it through the walls in front of
it. It wants `overlay` (below), which keeps the depth test.

Blending uses the renderable's existing `blendMode`, so a glow is one property.
The advanced modes (`"overlay"`, `"difference"`, and the rest that need a
compositing pass) fall back to `"normal"` here, on both backends:

```js
const glow = new Mesh(0, 0, {
    ...quad, texture: glowTexture,
    transparent: true, blendMode: "additive", alphaCutoff: 0,
});
```

| | |
| --- | --- |
| sorting | **per object**, by distance from the camera |
| intersecting transparent meshes | may pop as the camera moves — split them, or accept it |
| `InstancedMesh` | sorts as **one** object; instances draw in buffer order |
| needs | a GPU backend and a `Camera3d` |

Ground shadows ride the same pass — a blob is a decal, and decals are its first
client rather than a feature of their own.

### A mark laid on a surface: `overlay`

A highlight on the selected floor tile, a road marking, a scorch mark, a
painted sign: a flat mesh laid exactly on another is at the same depth as the
surface under it. Left opaque, it shows only when it happens to be drawn after
that surface, and where the two do not share their vertices it flickers as the
camera moves (z-fighting). Say what it is instead:

```js
const highlight = new Mesh(x, 0, {
    ...tileGeometry,          // the same quad as the tile, or a smaller one on it
    texture: "highlight",
    overlay: true,
});
selected.overlay = true;      // or on a mesh that already exists
```

An overlay is drawn in the transparent pass, after every opaque mesh, and
depth tested as if slightly nearer the camera, so it shows on its surface at
any distance and angle and is still hidden by what stands in front of it. It
writes no depth, blends by its alpha (a texture that fades at its edges
works), and `transparent` is ignored on it. It is lit and fogged like any
mesh, but **not picked and casts no ground shadow** by default: a click on a
highlighted tile picks the tile, and `pickable: true` or
`castGroundShadow: true` say otherwise. `Sprite3d` takes it too, for a flat
(non-billboard) sprite used as a mark, and drops its `alphaCutoff` to `1/255`
as for `transparent`.

Lay it **on** the surface: a lift to keep it visible is what this replaces,
and one big enough to stop the flicker floats visibly up close. The nudge is
a slope-scaled depth bias, so at a grazing angle a wall standing within a few
units in front of an overlay can let one row of its pixels through at the
wall's base. Like `transparent`, it needs a GPU backend and a `Camera3d`; the
Canvas renderer draws it like any mesh.

**`Trail3d`** is the transparent pass's other obvious client: a camera-facing
ribbon for an exhaust streak, a speed trail or a tyre mark. It is a `Mesh`, so
it sorts and fogs with everything else here, and like the rest of this tier it
needs a `Camera3d`. `Trail` is the 2D one and stays flat under a perspective
camera. See `melonjs-particles-and-trails`.

## Distance fog

Off until you ask for it, and one call on the camera:

```js
camera.setFog({ near: 2000, far: 7000 });   // linear: name the two distances
camera.setFog({ mode: "exp2", density: 4e-4 }); // or one density
camera.setFog(null);                         // off
```

It is the cheapest thing that stops a 3D scene reading as flat cut-outs, and it
lets props arrive at the far plane without a visible edge.

**Every parameter is optional, and the omitted ones track live.** Distances
default to the camera's own clip planes, so fog cannot silently disagree with
them after a later `setClipPlanes`. The colour defaults to
`renderer.backgroundColor` and follows it, so geometry dissolves into whatever
sky you already set — including through a day/night fade. Pass `color` only
when the fog should deliberately differ from the backdrop:

```js
camera.setFog({ far: 5000, color: "#8899aa" });
```

A `Color` is held by reference, so mutating it animates the fog.

**Height falloff** makes mist pool in low ground instead of hanging at every
altitude equally — the difference between fog reading as weather and as a global
desaturation:

```js
camera.setFog({ near: 1200, far: 7000, fogHeight: 0, heightFalloff: 0.0015 });
```

`heightFalloff` defaults to **0**, which is uniform fog — not a special case,
the same integral with the dial at zero, so leaving it out changes nothing.
Render space is **Y-down**, so `fogHeight` is the floor and density rises
*below* it; every published form of this formula assumes Y-up and has the
opposite sign.

Fog is measured **radially** from the camera and applied **per fragment**, so
it does not slide as the camera turns and does not band across large triangles.
It lives on the camera, so a split-screen or minimap view fogs independently —
and a `Camera2d` never fogs at all.

**Per object:** `fog: false` exempts a mesh however far away it is — for a
waypoint or objective marker that has to stay readable. It exempts the mesh and
not the ground shadow it casts: a blob is a mark on the floor and fogs with the
floor. Emissive surfaces fog
like everything else (light travelling through fog is attenuated too), so a
neon sign that should punch through wants `fog: false`, not a brighter
emissive.

Only meshes fog. 2D content, HUDs and `floating` renderables never reach the
mesh shaders, so a screen-space overlay stays clean with no work.

**A custom mesh shader is not fogged unless it asks to be.** Fog is compiled
into the engine's own mesh programs — `#define FOG` on WebGL, an `enable_fog`
overridable constant on WebGPU — and a shader you supply is yours: the engine
binds it as written and never substitutes a fogged variant. So a mesh given its
own `GLShader` keeps full contrast while the scene around it recedes. It is
safe — nothing throws, and the camera's fog is simply not applied — but it is
usually surprising.

A hosted `ShaderEffect` is the other case and needs nothing: its body is
spliced into the engine's own mesh program as a colour hook, and fog is applied
to the hook's result, so such a mesh fogs like any other.

To opt in, declare the same uniforms and the engine will feed them, because the
fog values are pushed to any mesh program that declares them rather than only to
the built-in ones:

```glsl
uniform vec3 uFogColor;   // straight (unpremultiplied) fog colour
uniform vec4 uFogParams;  // x = mode (0 off / 1 linear / 2 exp2),
                          // y = near, z = 1/(far - near), w = density
uniform vec4 uFogHeight;  // height falloff: xyz = falloff x world-up axis,
                          // in VIEW space; w = pre-baked altitude term
```

Your shader measures the distance itself. Hand the fragment stage the
view-space position, `(uViewMatrix * uModelMatrix * vec4(aVertex, 1.0)).xyz`,
and take its `length` there, radially so the fog does not swim as the camera
turns. Taking the length in the vertex stage instead fogs a large triangle as
far as its corners, because a distance does not interpolate across a triangle
and a position does. The blend must scale the fog colour by the fragment's own
alpha, `mix(uFogColor * a, rgb, f)`, because `vColor` arrives premultiplied.
Mixing toward the unscaled colour haloes every alpha-cutout edge.

`uFogHeight` is only needed to honour `heightFalloff`, and is fed only to a
program that also declares `uFogParams`. The engine's own shaders multiply the
distance by `uFogHeight.w * (exp(k) - 1.0) / k`, with `k = dot(uFogHeight.xyz,
viewPos)` and the factor taken as `uFogHeight.w` when `k` is near zero. Leave it
out and your mesh fogs uniformly at every altitude.

The flip side is the reason fog costs nothing when unused: with no camera fog,
the mesh programs are compiled without any of it, on both backends. It is not a
branch that is skipped at runtime — the code is not there.

## A sky, and what reflects it

`camera.setSky({ panorama })` gives a `Camera3d` a sky: one equirectangular
panorama (an image twice as wide as it is high, covering every direction) drawn
behind everything, and reflected by the camera's `lit` meshes. It is the
camera's background as well, so a 3D scene no longer needs a backdrop sprite.

```js
await loader.preload([{ name: "meadow", type: "image", src: "meadow.jpg" }]);
camera.setSky({ panorama: "meadow" });            // intensity 1, rotation 0
camera.setSky({ panorama: "meadow", intensity: 0.6, rotation: Math.PI / 2 });
camera.setSky(null);                               // off again
```

The panorama's top row is straight up, its middle column straight ahead (+z),
and it runs to the right toward +x; `rotation` (radians) turns it toward +x.
Any equirectangular image works: a sky photograph, a painted gradient, or a
tone-mapped HDRI saved as JPEG or PNG (CC0 ones at polyhaven.com). It takes a
loader key, an image, a canvas, an `ImageBitmap`, a `Texture2d` or a
`TextureAtlas`. Like fog, the sky is per camera: a minimap draws its own, or
none, and it is not drawn on the Canvas renderer. A key that is not loaded draws
no sky and says so once in the console.

A plain gradient needs no picture file: paint it on a canvas. Lay it out by
height, not by screen position: the top row is straight up, the middle row the
horizon, the bottom row straight down. A camera looking down on a scene sees
mostly the half below the horizon, so a scene floating in the sky (a diorama,
an island) needs sky down there too.

```js
const sky = new CanvasRenderTarget(256, 128, { context: "2d" });
const g = sky.context.createLinearGradient(0, 0, 0, 128);
g.addColorStop(0, "#2f7fd6");     // straight up
g.addColorStop(0.5, "#8ec7ff");   // the horizon
g.addColorStop(1, "#e7f4ff");     // straight down
sky.context.fillStyle = g;
sky.context.fillRect(0, 0, 256, 128);
camera.setSky({ panorama: sky.canvas });
```

For a day that passes, keep one `Gradient` for each color, with a stop for
each time of the day, a number's values in an array, and let a tween run the
time:

```js
const sunColor = new Gradient("linear", [0, 0, 1, 0]);
sunColor.addColorStop(0, "#fff1dc");     // noon
sunColor.addColorStop(0.5, "#8fa8ff");   // midnight
sunColor.addColorStop(1, "#fff1dc");     // noon again

const day = { time: 0 };
new Tween(day)
    .to({ time: 1 }, { duration: 90000, repeat: Infinity, autoStart: true })
    .onUpdate(() => {
        sunColor.getColorAt(day.time, sun.color);
        sun.intensity = math.lerpArray([0.9, 0.5, 0.9], day.time);
    });
```

Paint the sky again from colors made the same way, but only a few times a
second: each `setSky` with a canvas uploads it.

With drawn panoramas, preload one for each time of the day and call `setSky`
with the next one's name. Nothing blends one into the other, so change it where
it cannot be seen: behind a `fadeOut` flash, or between two levels. Give fog a
`Color` of your own and change that: the fog keeps it by reference.

A wider `fov` (a camera that opens up with speed) shows more on both sides: lay
endless scenery out for the widest one.

To change it later (a sunset), paint the canvas again and call `setSky` again:
a canvas is sent to the GPU at each call, an image only once. So for a sky that
turns or dims every frame, use an image, or keep the canvas small.

How a surface reflects it is the surface's own business, in the two numbers
glTF uses:

| setting | from | to |
|---|---|---|
| `metallic` | 0, the default: paint, plastic, stone, wood (reflects only at grazing angles) | 1: a metal (reflects fully, tinted by its own colour, and keeps no diffuse colour) |
| `roughness` | 0: a mirror (a sharp reflection) | 1, the default: fully matte (a blur of the sky's colours) |

```js
new Mesh(0, 0, { model: "ball", lit: true, metallic: 1, roughness: 0.1 }); // chrome
gold.tint.parseCSS("#ffc94d"); gold.metallic = 1; gold.roughness = 0.3;     // worn gold
```

`metallicRoughnessMap` varies both across one model, laid out as glTF's
`metallicRoughnessTexture`: roughness in GREEN, metallic in BLUE, each scaling
the mesh's own value. The glTF loader fills all three from the material (the
factors default to 1 when a material does not state them, as the glTF
specification has it), and the OBJ loader takes `Pm` and `Pr` from the MTL.
Normal maps bend the reflection as they bend the lighting.

Indoors, `background: false` keeps the panorama for reflections only: it is
not drawn behind the scene, which shows the room's own walls and its clear
colour. Render the panorama from inside the room (in Blender, a Cycles camera
set to panoramic, equirectangular, where the player stands) and the wet floor,
the water and the metal reflect that room. `intensity` above 1 then brightens
the reflections alone: the lamps in the picture were brighter than white.

```js
camera.setSky({ panorama: "hall", background: false, intensity: 2 });
floor.metallic = 0; floor.roughness = 0.15;  // a puddle: faint head on, strong at a glance
water.metallic = 0.75; water.roughness = 0.15;  // with a dark colour: a dark mirror
foam.overlay = true;                            // foam laid on the water, blended by its alpha
// scroll the ripples, and the foam at another speed: two layers read as
// flowing. 1 is a whole texture, so each lap's jump back to 0 does not show,
// and a tween pauses with the game
new Tween(water.uvOffset).to({ y: 1 }, { duration: 10000 }).repeat(Infinity).start();
new Tween(foam.uvOffset).to({ y: 1 }, { duration: 6500 }).repeat(Infinity).start();
```

Real water is not metallic and reflects about 4 % head on, which a screen
that tops out at white barely shows; a dark colour with `metallic` around
0.75 reads as water that shows the room. It reflects a picture, not the
scene: a character walking by shows in no reflection, and a light that
flickers shows through its highlight (`specular`), not through the panorama.
That is what keeps it at one texture read per pixel, with no second drawing of
the scene. Leave shafts of light, mist and other see-through effects out of
the panorama's render: reflected from a picture taken at one point, they streak
the water in rays at the wrong places. The Flooded Sewer example is all of this.

Nothing changes without a sky: `metallic` and `roughness` only decide how the
sky is reflected, and the lights' highlight keeps to `specular` and `shininess`.
With a sky, the defaults (not metallic, fully rough) take on a faint 4 % of its
colour, as real paint does. The sky costs one quad behind the scene and one
texture read per lit pixel, and none of it when there is no sky.

## Meshes

```js
const cube = new Mesh(x, y, {
    model: "cube",          // a preloaded OBJ name — no built-in primitives
    texture: atlas,         // TextureAtlas, image, or a preloaded image name
    width: 64, height: 64,
    cullBackFaces: true,    // the default
    lit: true,
});
```

**A mesh pivots about its model origin `(0, 0, 0)`, not an anchor point.** Under
`Camera3d` it opts out of the anchor offset entirely, so `anchorPoint` is inert
there — place the origin where you want the pivot at authoring time, or nest the
mesh under a transformed parent. The anchor is only honoured on the legacy
2D-camera path. `Sprite3d` is the exception: it bakes its `anchorPoint` into
the quad's vertices, so a `"bottom"` anchor works under either camera.

### Material settings

What a material file can state is also a setting, so a hand-built mesh gets the
same surface. All but `baseColorFactor` are GPU-only; the Canvas renderer
ignores them.

| setting | what it does | needs |
|---|---|---|
| `emissive: [r, g, b]` | self-illumination added on top, 0..1 (above 1 for an HDR glow); weighted by the alpha, so a see-through texel or a faded mesh glows only as much as it shows | nothing, lit or unlit |
| `specular: [r, g, b]` + `shininess` | a highlight; `shininess` 0, the default, turns it off however bright `specular` is; weighted by the alpha like `emissive` | `lit`, a `Light3d`, normals |
| `normalMap` | tangent-space relief, a loader key or image, read OpenGL-style (see Lighting below) | `lit` and a `Camera3d` |
| `normalMapInvertY` | read the `normalMap` DirectX-style, green toward the bottom of the image | a `normalMap` |
| `metallic` | 0 (paint, stone) to 1 (a metal): how it reflects the camera's sky | `lit` and a `setSky` sky |
| `roughness` | 0 (a mirror) to 1 (matte, the default): how blurred that reflection is | `lit` and a `setSky` sky |
| `metallicRoughnessMap` | both per texel: roughness in green, metallic in blue (glTF's layout) | `lit` and a `setSky` sky |
| `alphaCutoff` | discard texels below this alpha: foliage, fences | nothing |
| `alphaMap` | per-texel opacity, multiplied in before the cutoff | a non-zero `alphaCutoff` |
| `baseColorFactor` | a LINEAR colour, encoded into `tint` (see `melonjs-3d-assets`) | nothing |
| `uvScale` / `uvOffset` / `uvRotation` / `uvPivot` | move the texture over the surface: tile, scroll, turn, play a flipbook (see the UV transform below) | nothing |
| `uvMapping` + `uvBlendSharpness` | project the texture along the world's or the mesh's axes instead of its texture coordinates (see world mapping below) | a `Camera3d` |
| `toonBands` | cel shading: the light cut into this many flat bands, a hard specular spot | `lit`, a `Light3d` |
| `outlineWidth` + `outlineColor` | an ink line round the silhouette, in world units | a `Camera3d` |

`emissive`, `specular` and `shininess` can be changed after construction too;
`setBaseColorFactor()` is the method form of the last row.

A `ShaderEffect` can shade a mesh as well: `mesh.addPostEffect(fx)` splices it
into the mesh shader as a colour hook on both GPU backends, so the mesh keeps its
placement, cutout, lighting and fog. A few builtins are unavailable there, and an
`InstancedMesh` cannot host one; both warn once. See
`melonjs-effects-and-shaders`.

### Toon shading and outlines

The cartoon look is a few settings (20.16), all off by default:

```js
const hero = new GLTFModel("hero", {
    scale, lit: true,
    toonBands: 3,            // shadow, mid-tone, lit
    outlineWidth: 3,         // world units (pixels)
    outlineMode: "screen",   // or keep 3 pixels on screen, near or far
    outlineColor: "#1d1a2b", // Color, CSS string, or [r, g, b] in 0..1
    rimLight: 0.5,           // a glow along the silhouette
    rimColor: "#9fd8ff",     // same forms as outlineColor
});
// or per mesh, at any time
crate.toonBands = 2;
crate.outlineWidth = 0;      // off
```

- **`toonBands`** cuts the lit shading into flat bands from unlit (the ambient
  alone) to fully lit, with the light's terminator on a band edge, and turns a
  specular highlight into a hard-edged spot. Under 2 is smooth shading. It
  needs `lit` and a `Light3d` with a direction: an ambient-only scene has
  nothing to band.
- **`outlineWidth`** draws an *inverted hull*: a copy of the mesh pushed out
  along its normals and turned inside out, so only its rim shows. It costs
  one more draw per outlined mesh. The outline is the **silhouette** only;
  creases inside it are not inked. Normals are averaged where vertices share
  a position, so a hard-edged model still gets a closed line, and the hull
  follows the geometry — a skinned character's outline bends with it.
- **`outlineMode: "screen"`** measures `outlineWidth` in screen pixels
  instead of world units: under a perspective camera a world-unit line thins
  with distance like the mesh, a screen one stays as thick as set, and a
  zoomed orthographic camera does not thicken it. It is measured at the
  middle of the mesh, so a long wall seen end-on is inked thicker at its far
  end. A mesh moving in depth rebuilds its hull when the width changes by
  more than about 2%.
- **A shader or an effect on the mesh:** a `GLShader` of the mesh's own draws
  the mesh alone, and the outline stays flat in `outlineColor`. A
  `ShaderEffect` changes the outline's color with the mesh's (a `FlashEffect`
  flashes both). Neither touches the ground shadow.
- **`rimLight`** adds a glow along the silhouette, where the surface turns
  away from the camera, in `rimColor` (white by default) at that strength:
  `1` is the full colour, more overdrives it. It is added on top of the
  lighting, like `emissive`, so it also picks a model's shadowed side out of
  a dark background; with `toonBands` it is a hard-edged band instead of a
  gradient. Lit meshes only (`lit` and a `Camera3d`); it reads the mesh's
  normals, so flat normals facing the camera give no rim.
- The hull is built from the mesh's normals, so **a model wound inside out
  (normals pointing in) draws its outline OVER itself**; fix the export.
- Not drawn by an `InstancedMesh` or a `Sprite3d`; `Camera3d` only.
- `GLTFModel`, `level.load` and `GLTFScene` take `toonBands`, `outlineWidth`,
  `outlineColor`, `outlineMode`, `rimLight` and `rimColor` for every part at
  once.

### Many copies of one model: plain meshes group by themselves

Opaque meshes that share a model and a material are drawn as **one instanced
draw** on WebGL 2 and WebGPU, without any change to the game. A hundred crates
are still a hundred `Mesh` objects, each with its own position, rotation,
scale, `tint`, depth sort, ground shadow, picking and `removeChild`; only the
draw calls collapse.

Meshes share a draw when, in the same frame and the same camera, they have:

- **the same geometry by content**: the same vertices, UVs, normals and
  indices. Every mesh built from one model qualifies, however it was built.
- **the same texture image object** and the same material settings (`lit`,
  `fog`, `alphaCutoff`, the UV transform, culling, the lighting terms).
  `tint` and the transform may differ.
- **the same transform above them**: meshes under two containers that are
  placed differently draw apart.

These meshes draw on their own, as before:

- transparent meshes (they are sorted and blended one by one);
- meshes with `depthTest: false`;
- a mesh with a `ShaderEffect` or a custom shader;
- a mesh whose geometry was edited (`needsUpdate`, `setVertexColor`), and so
  an animated `Sprite3d`, whose frames edit its UVs;
- a multi-material glTF primitive.

A mesh with an outline (`outlineWidth`) still groups; its outline hull draws
on its own.

Turn it off for the whole game with `autoInstancing: false` in the
`Application` settings, or for one mesh with `mesh.autoInstancing = false`
(`true` turns it on for that mesh when the game has it off). Either way the
picture is the same, with the one exception below.

**Grouped meshes may draw in a different order.** Opaque meshes are drawn
group by group, which the depth buffer makes invisible everywhere but one
case: two opaque surfaces at **exactly** the same depth, where the one drawn
last shows. An opaque highlight on the same quad as the tile under it is that
case. Make the highlight an `overlay` (see "A mark laid on a surface" above),
which also stops it flickering; `autoInstancing = false` on it keeps it in its
place among the others, but does nothing for the flicker.

**Mesh draws wait for the batcher to flush.** Code that reads pixels in
the middle of a frame (a test, a screenshot tool) calls `renderer.flush()`
first, as it already had to for sprites.

**It saves the draw calls, not the cost of each object.** Every `Mesh` still
has its own update and draw in the scene graph, and its own working arrays
the size of its model (about 30 kB for a 500-vertex model). For thousands of
objects the
game addresses one by one (collectibles, enemies, pickable props), keep plain
meshes. Scenery that repeats is an `InstancedMesh`, one object for the whole
set, whatever the count.

### InstancedMesh: the first choice for scenery that repeats

**Trees, plants, rocks, fences, debris: make one `InstancedMesh` for each kind,
from the start.** It draws one mesh many times in a single draw call, and is a
single object to update, cull and sort, where a `Mesh` or a `GLTFModel` each is
one per copy. glTF scenes using
`EXT_mesh_gpu_instancing` load as one automatically; by hand it is a `Mesh`
with a count:

```js
const trees = new InstancedMesh(0, 0, { model: "tree", scale, lit: true, instanceCount: 400 });
const at = new Matrix3d();               // one scratch, reused
for (let i = 0; i < trees.instanceCount; i++) {
    // in the space of the model: its units, Y up, and a glTF's Z reversed
    at.identity().translate(x / scale, -y / scale, -z / scale);
    trees.setInstance(i, at);
}
world.addChild(trees, 0);

trees.visibleInstanceCount = 120;        // draw fewer, without re-uploading
```

One `InstancedMesh` is **one geometry and one material**: a model with
several materials cannot be given to it, and as a `GLTFModel` its parts do not
group by themselves either. Give such a model one material whose texture is a
palette, a small picture of flat colours the faces point at, when it is made.
Four things also move from per-object to per-group:

| | with `Mesh` | with `InstancedMesh` |
| --- | --- | --- |
| depth sort | each object sorts on its own `pos` | the whole set has **one** sort key |
| ground shadow | one blob per object | one instanced draw for the set |
| removal | `removeChild`, indices unaffected | `removeInstance(i)` swaps the **last** instance into the hole, so any index you were holding is now wrong |
| colour | `tint` per object | needs `instanceColors: true` and `setInstanceColor(i, …)` |

So the question is not "how many are there" but **"does the game address them
individually"**:

- **Scenery — instance it.** Trees, rocks, grass, debris: the game never asks
  about one of them.
- **Collision-tested props — still fine.** You test against positions you
  already own; instancing only changes how they are *drawn*.
- **Collectibles and enemies — usually not.** Anything removed one at a time
  makes `removeInstance`'s swap your problem: you have to keep an index↔object
  map and repair it on every removal. At small counts a pooled `Mesh` each is
  less code and no slower.

Plain meshes of one model already share their draws (see above), so what
`InstancedMesh` saves on top is the per-object cost: one scene-graph object
instead of hundreds. No two copies need look the same: turn and size each one
in its transform, and shade it with `instanceColors`.

### Scenery that goes round, for a world with no end

An endless runner or a flight keeps the same plants and places those left
behind ahead again. Keep where each one is, and place again only the ones that
went round:

```js
plants.forEach((plant, i) => {
    const x = math.wrap(plant.x, player.pos.x - behind, player.pos.x + ahead);
    if (x !== plant.x) {
        plant.x = x;
        at.identity().translate(x / scale, 0, -plant.z / scale);
        trees.setInstance(i, at);
    }
});
```

- **`behind` and `ahead` must reach past both sides of the screen, at the
  distance of the plants**, by the size of a plant. A perspective camera sees a
  wider stretch the farther it looks, and one that is turned sees much farther
  on one side than on the other: the same distance on both sides makes plants
  pop up in plain view. Give each row, near or far, its own pair, and measure
  them with `camera.worldToScreen()`.
- Placing an instance costs little, however many there are: only the ones that
  moved are measured again (20.26; before, every vertex of every copy was).
  Moving the whole group measures all of them, so move the instances or the
  camera rather than a set of many thousands.

## A box, a ball or a floor without a model

`shape` draws a `Box3d`, a `Sphere` or a `Capsule3d` (20.24), the shapes a body
is made of, so a prop can be drawn as what it collides with:

```js
const box = new Box3d(0, 0, 0, 200, 40, 200); // centre, then width, height, depth
const platform = new Mesh(x, y, { shape: box, texture: "planks", lit: true });
platform.bodyDef = { type: "static", shapes: [box] };

// a floor: a box of no height is one flat face, turned up
const floor = new Mesh(0, 0, {
    shape: new Box3d(0, 0, 0, 4000, 0, 4000),
    texture: "checker", uvScale: 4000 / 64, lit: true,
});

const ball = new Mesh(x, y, { shape: new Sphere(0, 0, 0, 24), lit: true });
```

It is drawn at the shape's own size and place, in pixels, with normals and
texture coordinates: once over each face of a box, once round a ball. `scale`
is not needed, and `texture` is optional: without one it is white, for `tint`.
A shape and a `model` together is an error.

## Normals are generated for you

A `lit` mesh needs per-vertex normals for the shader to light with. Supply them
if you have them; **omit them and the engine computes them from the geometry**:

```js
const mesh = new Mesh(x, y, { vertices, uvs, indices, lit: true });
// normals derived from the triangles — nothing else to do
```

You do not choose flat or smooth, because the geometry already decides. Face
normals accumulate into their vertices weighted by area, so where faces **share**
a vertex they average and the surface shades smoothly, and where every triangle
carries its **own** three vertices — a triangle soup, which is how most
hand-built geometry comes out — each vertex belongs to one face and the result
is that face's normal, so it shades flat. Want faceted edges: duplicate the
vertices. Want smooth: share them.

An explicit `settings.normals` always wins, and an unlit mesh gets none — there
would be nothing to read them.

**A lit mesh with no normals used to render fullbright** (before 20.4), which
looks like the lighting is broken rather than absent. If an older scene suddenly
picks up shading, that is why.

## Colouring a mesh

There are four levels, and picking the wrong one is the usual reason a colour
"does not apply". They all multiply together.

| level | how | use for |
|---|---|---|
| whole object | `mesh.setTint("#ff8800")`, or `mesh.tint.setColor(r, g, b)` | flash on hit, team colour, fading one object |
| per vertex | `settings.vertexColors`, or `mesh.setVertexColor(i, color)` | a gradient *within* one mesh — distance haze, a darker crease |
| per material | a multi-material OBJ + MTL | a model whose parts differ: each `Kd` is baked into the vertex colours, and only a different `map_Kd` costs a draw (one per `textureGroups` entry) |
| per instance | `new InstancedMesh(…, { instanceColors: true })` then `setInstanceColor(i, color)` | a thousand copies that differ |

**`tint` is per object.** That is the trap: build a terrain as one big mesh and
you can tint the whole valley or none of it. Anything that varies *across* a
single mesh is per-vertex.

```js
// fade a procedural terrain toward the sky the further out it goes
const ground = new Color(217, 230, 244);
const sky = new Color(207, 230, 247);
const haze = new Color();
for (let i = 0; i < mesh.vertexCount; i++) {
    const t = Math.min(1, mesh.originalVertices[i * 3 + 2] / 6000);
    mesh.setVertexColor(i, haze.copy(ground).lerp(sky, t));
}
```

Supply the whole array at construction when you already have it —
`vertexColors` takes a packed `Uint32Array` (the form the batchers read, so no
conversion) or one `Color` per vertex. A length that does not match
`vertexCount` **throws**; it is not padded, because a short array would leave
the tail of the mesh mis-coloured and that reads as a lighting bug.

Mutating the array directly is fine, but say so afterwards:

```js
mesh.vertexColors[i] = color.toUint32(color.alpha);
mesh.needsUpdate = true;   // the retained Camera3d path uploads once
```

`setVertexColor` does that for you. Skip it and the colour applies under a 2D
camera and silently does not under `Camera3d`.

On a lit mesh the colour multiplies the **lit** result, so it behaves as albedo
rather than as an emissive override — a vertex colour will not make an unlit
face bright.

`alpha` hides a mesh as it hides anything else: below 1/255 the draw is skipped.
A fractional `alpha` fades it, through the transparent pass described under
Transparency above, which needs a `Camera3d` on a GPU backend. Without that pass
(a 2D camera on a GPU backend, or `transparent: false`) the mesh path does not
blend, and a faded mesh darkens instead of turning see-through.

## Moving a texture over a mesh: the UV transform

Four settings move a mesh's texture over its surface without touching the
geometry. They are read at every draw, like `tint`, and applied by the
shader, so changing them every frame costs nothing: scrolling a river never
re-uploads it.

| setting | default | what it does |
|---|---|---|
| `uvScale` | `(1, 1)` | how many times the texture repeats: `[4, 1]` tiles it four times along U; `[1/4, 1/4]` shows a quarter of it |
| `uvOffset` | `(0, 0)` | shifts the texture, in texture units: 1 is its whole width (or height) |
| `uvRotation` | `0` | turns it, in radians, about `uvPivot` |
| `uvPivot` | `(0, 0)` | the point `uvRotation` turns about and `uvScale` scales from |

Each texture coordinate is drawn as `R·S·(uv − pivot) + pivot + offset`:
scaled first, turned next, both about the pivot, shifted last. With the pivot
at `(0, 0)` that is glTF's `KHR_texture_transform`.

`uvScale`, `uvOffset` and `uvPivot` are `Vector2d`s the mesh owns. Change them
in place (`mesh.uvOffset.x += 0.01`), or assign one number for both axes,
`[u, v]` or a `Vector2d`, which is copied: one settings object shared by many
meshes does not tie their textures together. A value that is not a finite
number throws, here and in `uvRotation` and `uvBlendSharpness`, set up front
or later.

```js
// a 2048 × 2048 floor with a 64 px stone texture, one stone every 64 units,
// with no subdivided plane to build
const floor = new Mesh(0, 0, {
    shape: new Box3d(0, 0, 0, 2048, 0, 2048), texture: "stone",
    uvScale: 2048 / 64,
});

// water and a conveyor belt: change the offset every frame
update(dt) {
    this.belt.uvOffset.x = (this.belt.uvOffset.x + dt * 0.0005) % 1;
    this.river.uvOffset.y = (this.river.uvOffset.y - dt * 0.0002) % 1;
    return true;
}

// a flipbook: a 4 × 4 sheet of 16 frames on one quad, a frame every 80 ms
screen.uvScale.set(1 / 4, 1 / 4);
const frame = Math.floor(time / 80) % 16;
screen.uvOffset.set((frame % 4) / 4, Math.floor(frame / 4) / 4);

// a radar sweep turning about the middle of its texture, not its corner
dial.uvPivot.set(0.5, 0.5);
dial.uvRotation += dt * 0.001;
```

What to know before using it:

- **Tiling needs a repeating texture, and gets one.** Coordinates past 1 tile
  only when the texture repeats. A mesh whose transform is anything but the
  identity samples with `"repeat"` unless `textureRepeat` says otherwise,
  decided at each draw, so a texture scaled or scrolled after construction
  tiles too. A `textureRepeat` you set always wins, so remove it (or set
  `"repeat"`) if a tiled texture comes out stretched at its edges.
- **A flipbook wants `textureRepeat: "no-repeat"`.** With repeat, frames along
  the edges of the sheet blend in texels from the opposite edge.
- **Wrap a scroll with `% 1` only when the texture is all that reads the
  coordinates.** A `ShaderEffect` hosted on the mesh receives the same
  shifted `uv`; one that computes a pattern from it (waves, a sine, noise)
  repeats at its own period, not at 1, so every wrap moves the pattern at
  once. Leave that offset unwrapped, or wrap it at a multiple of the
  effect's period.
- **Keep a scrolling offset small: wrap it with `% 1`.** It reaches the GPU as
  a 32-bit float, so an offset that grows for an hour loses the precision a
  smooth scroll needs and starts to step. Wrapping by a whole number of
  repeats changes nothing on screen.
- **Rotation and scale work about the pivot.** The default pivot is the
  texture's top-left corner (glTF's convention); a dial, a vortex or a zoom
  into the middle wants `uvPivot.set(0.5, 0.5)`. A positive `uvRotation`
  turns the image clockwise as it is laid out in its file.
- **Every texture of the mesh moves together**: the base texture, the
  `alphaMap`, the `normalMap` (the lighting follows, since the tangent frame
  comes from these same coordinates) and the coordinates a hosted
  `ShaderEffect` receives.
- **One transform per mesh.** A multi-material model moves all its materials
  together. An `InstancedMesh` moves every instance together: a different
  atlas frame or scroll phase per instance needs a custom shader reading
  `instanceData`.
- **On a glTF model it is set once.** `GLTFModel`, `level.load` and `GLTFScene`
  take `uvScale`, `uvOffset`, `uvRotation`, `uvPivot`, `uvMapping` and
  `uvBlendSharpness` and hand a copy to every part. To animate them afterwards, change each part, the model's
  `Mesh` children.
- **On a `Sprite3d`, only with a whole image.** Its settings take the four,
  and `uvScale: 3` tiles a seamless sky three times each way across one quad.
  A frame of a spritesheet or an atlas points inside a larger texture, so
  there the transform moves the whole atlas under the frame.
- **GPU backends only.** The Canvas renderer draws the coordinates as they
  are.
- **A custom mesh shader honours it only if it reads it.** In GLSL, declare
  `uniform vec4 uUVTransform; uniform vec2 uUVOffset;` and use
  `aRegion + vec2(dot(uUVTransform.xy, aRegion), dot(uUVTransform.zw, aRegion)) + uUVOffset`;
  in WGSL, `uMesh.uvTransform` and `uMesh.uvOffset`, both `vec4f` (the offset
  is its `.xy`), declared after `fogHeight` in `MeshUniforms` (see
  `GLShader`). Reading `aRegion` as it is ignores the transform. On a mesh
  with a `uvMapping` projection the same uniforms hold the projection's
  values instead (`[scale x, scale y, cos, sin]`, and the shift after the
  turn), so that expression does not apply there.

### World mapping: a texture with no texture coordinates

`uvMapping` projects the texture along three axes instead of reading the
mesh's texture coordinates, and blends the three by the surface's normal
(triplanar mapping):

```js
// a blockout level: every box tiles its planks at one plank per 64 units,
// whatever its size, with no texture coordinates to compute
const box = new Mesh(x, y, {
    model: "cube", texture: "planks", width: w, height: h,
    uvMapping: "world",
    uvScale: 1 / 64,
});
```

| `uvMapping` | the texture | for |
|---|---|---|
| `"uv"` (default) | follows the mesh's own texture coordinates | everything authored |
| `"world"` | is projected along the world's axes: it stays put as the mesh moves, and every surface shows the same density whatever its size | blockouts made of scaled boxes, terrain whose coordinates stretch on steep slopes, generated geometry with none |
| `"object"` | is projected along the mesh's own axes: it moves and turns with the mesh | a moving platform that carries its texture along |

- **`uvScale` counts repeats per unit**: `x` along both horizontal axes (x and
  z), `y` along the vertical, so `uvScale: 1 / 64` is one repeat every 64
  units, and `[1 / 64, 1 / 32]` stretches the texture twice as tall on the
  walls. `uvOffset` and `uvRotation` still apply after it; `uvPivot` is then
  measured in repeats. The texture repeats unless `textureRepeat` says
  otherwise.
- **`uvBlendSharpness`** (default 1) sets how sharply the projections blend
  where the surface turns: each weighs `|normal|` to that power. A box's faces
  are flat, so it changes nothing there; on rounded terrain, 4 to 8 keeps the
  cliffs and the ground apart with a harder seam, 0 blends all three evenly.
- **An unknown `uvMapping`** (`"World"`, `"triplanar"`) draws with `"uv"`, set
  up front or later, and the console names it once.
- **Each face reads the right way round from outside.** Walls stand upright
  (the image's top is up), and a floor reads with the image's top away from a
  camera looking along +z.
- **Needs a `Camera3d`.** Under a 2D camera the mesh's vertices are already on
  the screen, so it uses its own coordinates there; when the app's camera is
  2D the console says so once.
- **"world" is the space the mesh is placed in**, its container's: for a mesh
  in `app.world` that is the world. Inside a moved container the texture
  follows the container.
- **"object" measures in the geometry's own units.** A mesh fitted to its
  `width` (the default for `vertices` and `model`) spans one unit, so
  `uvScale` counts repeats across it; a glTF part (`normalize: false`) keeps
  its authored units, usually metres.
- **The base texture and the `alphaMap` are projected; a `normalMap` is not
  applied** while a projection is on, since its detail follows the mesh's own
  coordinates. The console says so once.
- **It draws through the lit pipeline, lit or not**, because the blend needs
  the surface's normals: an unlit mesh stays unlit there. A mesh without
  normals gets them generated (12 more bytes per vertex, and one upload when
  the mapping is switched on after construction).
- **Three texture reads per pixel** instead of one, six with an `alphaMap`, on
  the meshes that use it only.
- **On an `InstancedMesh`**, `"world"` projects each instance where it stands;
  `"object"` gives every instance the same placement of the texture.
- **The normals decide the blend, so they must be right.** A box whose
  vertices are shared between its faces has its normals averaged at the
  corners, and its faces show a blurred mix of the projections: give each
  face its own vertices, or raise `uvBlendSharpness`.
- Canvas draws the mesh's own coordinates, and a custom mesh shader does its
  own texturing.

## Moving a mesh in 3D

`Mesh` and `Sprite3d` inherit the ordinary `Renderable` transform helpers, and
both are already 3D:

```js
mesh.rotate(Math.PI / 2, new Vector3d(1, 0, 0));   // axis overload
mesh.scale(2, 1, 0.5);                             // z is a real argument
```

`rotate(angle)` alone is the 2D case (about Z); pass a `Vector3d` and it
rotates about that axis. Both write to `currentTransform`, a **`Matrix3d`**,
which `Mesh` folds into its model matrix — so orienting a mesh costs a matrix
update, not new geometry.

Under a `Camera3d` on a GPU backend the geometry is uploaded once and redrawn
from the GPU, so moving, turning, scaling or re-tinting needs no signal. Editing the geometry
itself does: after writing into `originalVertices`, the UVs, normals or
indices, set `mesh.needsUpdate = true`, or the change shows under a 2D camera and
not under the 3D one.

`rotate()` **adds** to the turn the mesh has. To set which way it faces, use
`lookAt` or `yaw` (next section) rather than keeping an angle of your own.

This matters most for the case it is least obvious for: a horizontal plane.
`Sprite3d` with `billboard: false` is a quad in the sprite plane — upright —
and the way to lay one flat (water, a road, a shadow decal) is to rotate it a
quarter turn about X, **not** to hand-build vertices. A `Sprite3d` bakes its
UVs from its atlas frame, so it does not tile: a surface that repeats its
texture across many world units is a `Mesh` with `uvScale` (see "Moving a
texture over a mesh" below), which needs no geometry of its own either.

## Making a model face something: `lookAt` and `yaw`

`Mesh` and `GLTFModel` have both since 20.23, named and measured as the
camera's:

```js
enemy.lookAt(hero);               // its front at the target, up and down too
enemy.lookAt(x, y, z);            // or at a place in the world
hero.yaw = Math.atan2(dx, dz);    // on the ground: 0 along +z, a quarter turn along +x

// turn smoothly toward the way it walks, the same at any frame rate
const share = math.damp(0, 1, 14, dt / 1000);
hero.yaw = math.lerpAngle(hero.yaw, Math.atan2(move.x, move.y), share);
```

- **Both are absolute.** Call them every frame, and in any order with
  `rotate()`: `yaw` is read from the mesh's transform, so it never goes stale.
  The scale is kept, and `yaw` keeps the tilt.
- **The front is the file's +Z side**, where a model's face is meant to be. So a
  glTF starts at a `yaw` of `Math.PI`, facing a camera that looks along +z, and
  an OBJ at 0, facing away. For one made the other way round, which drives or
  walks tail first (Kenney's cars), give it `front: "-z"` (20.24). One that goes
  sideways has to be turned in the modelling tool.
- **`yaw` for a character, `lookAt` for a turret or a ship.** `lookAt` tilts the
  model when the target is higher or lower: a hero looking at a coin on the floor
  would lie down.
- `lookAt(target, up)` leans its head toward `up`, `(0, -1, 0)` by default: the
  floor's normal, to stand on a slope.
- They face the target **once**. To follow something, call it in `update()`.
- `lerpAngle` rather than `lerp`: from 170° to -170° is 20° apart, and `lerp`
  goes 340° round.
- A billboard faces the camera, and a body that turns (Rapier 3D) is turned by
  the physics: use `adapter.setRotation` for that one.

A `Tween` can drive `yaw`. On a plain 2D renderable, `lookAt(target)` turns its
right side toward the target instead (see `melonjs-renderables`).

## The opaque pass does not blend

Worth stating plainly, because the symptom does not look like a blending
problem: **the opaque mesh pass disables blending**, and a draw goes there
unless its alpha is fractional or it says `transparent: true`. A soft-edged
texture — a glow, a sun, a halo, anything with a gradient alpha — drawn at full
opacity composites as a hard-edged disc with a grey rim, which reads as a broken
texture rather than as a missing feature.

`transparent: true` routes it through the transparent pass, and `blendMode:
"additive"` on top of that makes a light source add to the sky instead of
sitting on it. This is the same feature a translucent water surface needs.

## Textures under a perspective camera

A tiling texture on a large ground plane is seen at a grazing angle, and that
changes which detail survives:

- **Nothing straight and parallel to the direction of travel.** Every such run
  converges on the vanishing point, so a few current bands on a river become a
  fan of rays radiating out of the horizon. Narrowing them and tiling more
  often only multiplies the rays. Short, scattered, direction-free detail
  minifies into an even shimmer instead.
- **`textureFilter: "linear"`** for a floor — `"nearest"` opts out of mipmaps
  and anisotropy, and detail aliases into a wash exactly where the camera looks
  most.

## Ground must outlast the props standing on it

Scenery scattered up a slope is placed by its own rule, and terrain is built by
another. When the planting reaches further than the mesh does, a low camera
sees trees standing over open sky at the corners of the frame. Build the ground
wider than the widest thing planted on it — past the profile's clamp it is a
flat plateau, so the extra columns cost two triangles and no silhouette.

Recycling has the same trap in Z: an endless runner that recycles tiles a fixed
distance behind the *player* forgets that the camera trails further back still,
and the bottom of the frame falls off the world.

## Sprite3d and billboards

`Sprite3d` is the 2.5D workhorse: a flat sprite living at a real depth, with
`billboard` controlling how it faces the camera.

| `billboard` | behaviour |
|---|---|
| `false` (default) / `"none"` | no rotation — a flat plane in the world |
| `true` / `"cylindrical"` | yaws to face the camera, stays upright (characters, trees) |
| `"spherical"` | always fully faces the camera (particles, impostors) |

`"cylindrical"` is what you want for paper-thin characters in a 2.5D game.
Billboarding needs a `Camera3d` drawing the frame; under a 2D camera the quad
renders fixed-orientation. **Any other string falls through to the spherical
branch**, so a guessed value like `"upright"` silently gives you spherical.

A billboard takes its **orientation** from the camera, so `rotate()` has no
effect on one: a card already turned to face the camera has no free rotation
left to give. Everything that is not an orientation still applies, `scale()`
and `meshScale` included, so animating the size of a shockwave or a pickup is
the ordinary call and the cull bounds grow with it:

```js
const wave = new Sprite3d(x, y, { image: "ring", width: 64, height: 64,
                                  billboard: "spherical", transparent: true });
wave.scale(1 + 3 * t);          // grows; `scale` accumulates, so drive it
                                 // from the authored size, not per frame
```

For an in-plane rotation, a bolt streak or an exhaust, use `billboard: false`
and orient the quad yourself.

A Spine skeleton has the same `billboard`, with the same values, and turns the
same way (`@melonjs/spine-plugin` 4.2.0, WebGL and WebGPU): use it for an
animated character rather than baking its frames for a `Sprite3d`. Only
`rotate()` differs, which rolls it as it faces the camera. It also takes
`castGroundShadow`, `shadowGroundY`, `shadowOpacity` and `shadowScale`, but not
the other shadow settings of a mesh, nor `lit`. See `melonjs-plugins`.

## Lighting

`Light3d` takes **one argument — the options object** (it has no `x, y, z`
pair; a light carries its own `position`). Types are `"directional"` (the
default), `"ambient"`, `"point"` and `"spot"`.

```js
world.addChild(new Light3d({ type: "directional", direction: [0.3, 1, 0.2] }));
world.addChild(new Light3d({ type: "ambient", intensity: 0.3 }));
// a Vector3d works too, wherever the game already has one
world.addChild(new Light3d({ type: "spot", position: torch.pos, range: 400 }));
```

`direction` and `position` take an `[x, y, z]` array **or** a `Vector3d`, and
`color` takes a `Color`, a CSS string or an `[r, g, b]` array in **0..1** (the
glTF convention, not 0..255) — so a value the game already holds can go straight
in. The vectors are read, not retained: move your vector afterwards and the
light stays where it was. A `Color` is kept as given, so mutating it recolours
the light.

Three things still bite, all silently:

- `new Light3d(0, 0, {…})` — the constructor takes **options alone**. JavaScript
  drops the extra arguments, so `options` becomes the number `0` and every
  setting in your literal is discarded. The light still appears, on pure
  defaults: a `type: "ambient"` written this way is a second DIRECTIONAL light,
  and the scene looks plausible enough that nobody checks. TypeScript stops
  checking a literal once the argument count is wrong, so nothing inside it is
  verified either.
- **`direction` is where the light GOES, and this is a Y-down space** — so a sun
  overhead travels *downward* and its Y is **positive**. Get the sign wrong and
  the scene is lit from underneath: faces that should be in shade are bright,
  the ground glows and the sky-facing surfaces go dark.

  ```js
  direction: [-0.35, 0.8, 0.45]   // sun overhead, late afternoon
  direction: [-0.35, -0.8, 0.45]  // lit from below — almost never what you want
  ```

  `position` follows the same convention: a lamp above the floor has a
  **smaller** y than the floor.
- **`position` and `direction` are in world coordinates, wherever the light
  sits in the tree.** A `Light3d` added under a container does not move or turn
  with it, and its own `pos` is never read. To carry a lamp with a car or a
  torch, write the object's world position into `light.position` each frame.

Use **both halves**: with a key light but no ambient, the shadow side of a mesh
goes black. With no `Light3d` in the world at all, a `lit: true` mesh falls back
to a white ambient and renders fullbright — indistinguishable from unlit, which
is why "I added `lit: true` and nothing changed" is the usual first report.

Other defaults worth knowing: `intensity` 1, `color` white, `range` 1000 (point
and spot, a stylised quadratic falloff, not inverse-square),
`innerConeAngle` 0 and `outerConeAngle` π/4 (spot).

Up to **32** directional, point and spot lights shade a mesh; ambient lights are
summed into one fill and do not count. Lights past the 32nd are dropped without
a warning.

**`Light2d` is 2D-only** and produces visible artifacts under perspective
projection. Do not combine it with `Camera3d`.

**`lit: true` only does anything under a `Camera3d`.** Lighting a mesh needs
world-space normals and a world-space fragment position, and the 2D-camera path
has neither: its vertices are already the projected output, so there is no world
space left to light in. Such a mesh degrades to unlit and warns once, naming the
fix. If you want lit 3D props in an otherwise 2D game, set
`cameraClass: Camera3d` on the application. (For 2D **sprites**, lighting is a
separate system that works under a 2D camera as normal, see the lighting skill.)

A `lit` mesh takes a **tangent-space normal map**, so relief comes from the
material rather than from geometry — `settings.normalMap` (a loader key or any
image-like source), MTL `map_bump` / `bump` / `norm`, which the MTL loader
fetches and applies per material, or a glTF material's `normalTexture`. The
tangent frame is derived per fragment, so the model needs no tangent attribute,
and an unmapped mesh is unaffected. This is the 3D counterpart of the `Sprite`
normal maps in the lighting skill; they are separate systems and a `Mesh` uses
this one.

**A normal map is read OpenGL-style**: red leans the surface toward the right of
the image, green toward its **top**. That is the convention glTF fixes, Blender
bakes, most engines expect, and the one 2D sprite normal maps already
use. Some texture sites and tools bake **DirectX-style** instead, green toward
the bottom (a download often offers both, as `_gl` and `_dx`): read such a map
with `normalMapInvertY: true`.

```js
new Mesh(0, 0, {
    model: "crate",
    normalMap: "crate_normal_dx", // a DirectX-style map
    normalMapInvertY: true,
    lit: true,
});
```

A map read the wrong way still shades, so nothing warns: its bumps look like
dents, lit from the side away from the light. Check one feature you know is
raised (a rivet, a bolt, a brick's face) against a light from above. Before
melonJS 20.22 every map was read DirectX-style on WebGL, and both axes were
turned around on WebGPU; a map made to look right on an older version is
DirectX-style, so it takes `normalMapInvertY: true` (or its green channel
flipped once, `255 - g`, in an image editor).

### What the ground-shadow tier can and cannot do

Check this table before claiming a setting is unsupported. Every one of these
is read **every draw**, so all of them can be animated.

| setting | `Mesh` / `Sprite3d` / `GLTFModel` part | `InstancedMesh` |
|---|---|---|
| `castGroundShadow` | yes | yes |
| `shadowGroundY` | yes, the caster's own floor | yes, **one plane** through the SET's origin |
| `shadowGroundPoint` | yes on a `Mesh` or `Sprite3d`; on a `GLTFModel` part only by setting it after the load, since it is neither a model nor a `level.load` option | **no**, warns and ignores |
| `shadowGroundNormal` | yes | yes, one plane for the set |
| `shadowOpacity` | yes | yes |
| `shadowScale` | yes | yes |
| `shadowOffset` | yes | yes, one throw for the set |
| `shadowStretch` | yes | yes, one stretch for the set |
| `shadowDirectionX` / `Z` | yes | yes |
| `shadowLight` | yes | yes |
| height fade as the caster rises | yes | yes, each instance by its own height |
| the blob turns with the caster, tipped over too | yes | yes, each with its own instance |
| a different setting per instance | n/a | **no**, and there is no plan for one |

A set gets ONE shadow plane, and every setting above is one value for the
whole set, which is what a set means. Each blob is still built from its own
instance: turned, scaled and tipped as it is, and faded by its own height
above the floor. A scatter over curved ground is one set per flat facet.

`shadowGroundPoint` (20.9) is the one genuinely per-object setting, and the
reason is structural rather than missing work: the instanced tier builds its
plane THROUGH the set's own origin so the translation's x and z drop out of
the intercept, which is then `groundY + lift / nY`. An arbitrary point does
not drop out, and that same `nY` divisor is why the 75 degree tilt ceiling
cannot be lifted there either. `InstancedMesh` warns and ignores rather than
storing it, so a game cannot think it took.

Apart from that one, if a claim that a setting "does not work on an
`InstancedMesh`" is in your head, it is out of date: `shadowOffset` and
`shadowStretch` both reached the instanced tier in 20.8, and in 20.22 its
blobs turn, tip and fade with each instance.

The blob's place and shape, on every tier (20.22): it is the shadow, straight
down, of the ellipsoid that fills the caster's bounding box, placed under the
middle of that box rather than under the model's origin. So a model whose
origin sits at a corner still gets its blob underneath it, a long object's
blob lies along it as it turns, and an object tipped onto its side (a crate
knocked over under `@melonjs/rapier3d-adapter`) lays its height along the
ground. `shadowGroundPoint` is the exception: the blob goes exactly where the
point says.

Ground shadows are **on by default** (the `castGroundShadow` application
setting), and need a GPU backend and a `Camera3d`. As a blanket default they
skip geometry with no vertical extent — a ground plane. Per object,
`castGroundShadow: true`/`false` overrides the app setting and is obeyed as
given, safeguard included; `shadowGroundY` names the floor the blob lands on,
`shadowOpacity` how dark it is and `shadowScale` how big it is.

On ground that is not flat, name the floor with `shadowGroundPoint` instead:
a point and `shadowGroundNormal` are a plane, and the blob leaves the caster's
vertical column to land on it. `shadowGroundY` cannot express that, because
the blob is always directly below the caster in world Y, which is only "below"
on level ground. It is also what lifts the tilt ceiling, since that ceiling
measures tilt from world up and so assumes a camera looking down the Y axis.

The height fade follows whichever floor you named. With a point **and** a
normal it is measured along that normal; with a point alone it is the
straight-line distance to the point. So on a sphere the blob fades with
ALTITUDE rather than with the vertical drop, which is the whole reason the
point exists. Two consequences worth knowing, because they fail in opposite
directions: a `shadowGroundNormal` facing inward makes the height negative, so
the fade clamps to full strength and the blob never fades at all; and a point
on the wrong side of the caster reads as a large height, so the blob
disappears outright rather than thinning to a ring the way a backwards
`shadowGroundY` does. It is also the one shadow setting that THROWS rather
than clamping or hiding: a non-finite component is rejected on the spot. A
two-component point (a `Vector2d`, a 2-element array) does not throw: its z
silently becomes 0. The point is copied, so moving the vector you passed moves
nothing; assign it again.

The blob is an ellipse sized to the caster's own footprint and placed under
the middle of it, or at `shadowGroundPoint` when one is set. So a tall or narrow object (a character, a tree, a pickup) shows
its shadow clearly, while a wide, flat-bottomed one resting on the floor covers
its own completely from a camera looking down at it. That is the shadow
behaving correctly, not a bug.

**Do not chase it by raising `shadowGroundY`.** Lifting the plane does not slide
the blob out from under the object, it floats the blob *up* — and past a few
units it projects over the top of the caster as a dark halo ringing it.

The simplest fix is a bigger blob, so its edge shows past the object:

```js
mesh.shadowScale = 1.5;        // 1 is the default; 0 hides the shadow
```

`shadowScale` works everywhere, `InstancedMesh` included. On a set it reaches
the shadow shader as a value, as does a `shadowLight` that moves, with no
geometry touched, so an animated sun costs no allocation.

Or, for the look of a sun that is not overhead, use the shape controls:

```js
mesh.shadowOffset = 1.5;       // slide it out, in blob radii
mesh.shadowDirectionX = 1;     // the ground direction it is cast along
mesh.shadowDirectionZ = 0;
mesh.shadowStretch = 2;        // and lengthen it along the same line
```

`shadowOffset` is measured in multiples of the blob's **own radius**, not in
world units, so one value serves a boulder and a pebble and every part of a
glTF model. About `stretch - 1` is what keeps the shadow attached to its
caster. It is honoured **only when the floor has been named**, by
`shadowGroundY` or by `shadowGroundPoint`, because the
blob is a flat quad on one named plane: sliding it across a plane the game has
not named puts it where there may be no floor. `shadowStretch` is clamped to 3
and the blob fades as it pulls, so an extreme value degrades to nothing rather
than to a smear.

An `InstancedMesh` honours both, as **one** offset and **one** stretch for the
whole set, which is all a shared set can carry. Both ride the quad the blobs
share rather than the matrix that also places them: a stretch in the matrix
would scale the instance positions too and smear the scatter instead of
lengthening its blobs. So a scatter can sit next to loose props under the same
sun without looking lit from somewhere else.

`shadowLight` takes the direction from a `Light3d` you name, re-read every
draw, so a moving sun carries the shadows with it. Nothing is inferred: the
engine never picks a dominant light, because a scene with several has no
non-arbitrary answer and one with none has no answer at all.

### A floor that is not level

`shadowGroundY` says where the floor is; `shadowGroundNormal` says which way
it faces:

```js
prop.shadowGroundY = floorY;
prop.shadowGroundNormal = [Math.sin(0.35), -Math.cos(0.35), 0];  // a 20 deg slope
```

World up is `(0, -1, 0)`, because render space is Y-down, and that is the
default. The blob is **rotated** onto the plane rather than projected, so it
keeps its size; it sits directly under the caster, since the normal turns it
rather than moving it, unless `shadowGroundPoint` says where instead. It needs
the floor named, by `shadowGroundY` or `shadowGroundPoint`, for the same
reason the offset does: tilting the bounds fallback has no anchor to turn
about.

The tilt is clamped at 75 degrees alongside `shadowGroundY`, past which an
edge-on blob has nothing left to show. That ceiling measures tilt from WORLD
up, which stands in for "tilted away from the viewer" only while the camera
looks down the Y axis, so it is lifted alongside `shadowGroundPoint`, where a
point and a normal state the plane outright.

On an `InstancedMesh` one plane serves the **whole set**: it passes through
the set's origin at `shadowGroundY`, faces the normal, and every blob is
projected onto it whatever height its own instance sits at, exactly as the
level case puts every blob at one height. A scatter over curved ground is
therefore one set per flat facet, each with the facet's own plane, not one
set with an averaged normal.

All three compose on a set: the stretch pulls every blob along the same
light after its own instance's turn, the offset slides the whole set along
it, and both are carried onto the tilted plane rather than applied flat, so a
bank's planting lies along its slope instead of hovering across it.

Give blobs to the plants that stand apart. Dense low ground cover is better
left without: a thousand blobs each as wide as its own fern sum to a darkened
hillside, not to a thousand shadows, and ground cover is the ground.

These are **art direction, not a projection**. A stretched ellipse is not a
silhouette and has no contact with terrain, so on ground that is not the plane
you named it will not lie on it. Direction-correct shadows want a shadow map,
which this tier does not do.

### Get the sign right: the floor is a GREATER y

Render space is **Y-down**, so the floor an object stands on is a *larger* y
than the object itself. Nudging a shadow plane below a surface is therefore a
**plus**:

```js
mesh.shadowGroundY = WATER_LEVEL + 8;   // just under the surface — correct
mesh.shadowGroundY = mesh.pos.y - 8;    // eight units ABOVE its own base — wrong
```

Get it backwards and the blob becomes a horizontal quad slicing through the
caster's own body. It is still drawn at full strength — the height fade sees a
*negative* height and clamps to 1, so nothing warns you — but the depth test
hides every part of it that falls inside the caster's silhouette. What survives
is a thin ring, only as wide as the blob overhangs the object. (Since 20.23,
a floor above the *whole* object means the object is under it, and the blob is
not drawn at all.)

The symptom is distinctive and easy to misread: **shadows appear to switch on as
casters approach the camera.** That ring is a few pixels on the nearest object
and sub-pixel further out, so a scene reads as "only nearby things have
shadows" — which looks like culling, an LOD stage or a fog problem, none of
which it is. Before chasing any of those, dump `shadowGroundY` against the
caster's own y and check which one is larger.

## Picking: what is under the pointer

Under a perspective camera a pixel is a line of world points, so every
"what did I click" question is a ray (20.16). Three levels, smallest first:

```js
// where a pixel meets a level floor (Y-down: the floor is a GREATER y)
const p = camera.screenToWorld(pointer.gameScreenX, pointer.gameScreenY, FLOOR_Y);
if (p !== null) hero.walkTo(p.x, p.z);          // null: that pixel sees sky

// the nearest mesh under a pixel, no event registered on anything
const hit = camera.pick(pointer.gameScreenX, pointer.gameScreenY, app.world);
if (hit !== null) select(hit.renderable);

// or let the mesh answer its own pointer events, as a 2D sprite does
crate.isKinematic = false;
input.registerPointerEvent("pointerdown", crate, (pointer) => {
    burst(pointer.hit3d.point);
    return false;
});
```

All three are built from `camera.screenToRay(x, y)`, a `Ray3d` from the eye
through that pixel with a unit direction, so distances are from the camera.
`Ray3d` tests planes, spheres, boxes and triangles itself, and
`mesh.intersectRay(ray)` tests one mesh's triangles. A hit (`MeshHit`) carries
`renderable`, `point`, `normal` (facing the ray), `distance`, `triangle` and
`instance`.

- **Pass the screen pair**, `gameScreenX` / `gameScreenY`. `gameWorldX` under a
  `Camera3d` is a flat approximation and lands nowhere near the mesh.
- **Triangles, not bounds**: a thin mesh is missed through its gaps, a cutout
  (`alphaCutoff`) is not — picking does not read the texture.
- **An `InstancedMesh` reports `hit.instance`**, the index for
  `setInstanceColor` / `getInstance` / `removeInstance`. Only the
  `visibleInstanceCount` drawn are tested, each costing a matrix inverse: fine
  on a click, not something to run over 100 000 trees every frame.
- **A `GLTFModel` answers for its parts**: `hit.renderable` is the part,
  `hit.renderable.name` its glTF node, and a skinned part is hit in its current
  pose.
- **Containers count**: a mesh in a moved, turned or scaled container is hit
  where it draws — as of the last frame, which is when the renderer learned
  where the container put it.
- `pick` skips `floating`, `isRenderable = false` and `alpha` 0 renderables,
  and those set **`pickable = false`**: a floor, a skybox or a decoration that
  should not stand in front of what is on it. It is a `Mesh` (and `Sprite3d`,
  `InstancedMesh`) setting and property, a `GLTFModel` option and property
  for the whole model (a part, or something attached to a node, sets its
  own), and a `level.load` option for a whole scene. Like `fog: false`, it
  opts out of one camera feature only: pointer events registered on the mesh
  and a direct `mesh.intersectRay(ray)` still see it.
- **`pickable` is not `isKinematic`**, and neither replaces the other:

  | | `isKinematic` | `pickable` |
  | --- | --- | --- |
  | default | `true` — left out | `true` — included |
  | direction | opt **in**: set `false` to take part | opt **out**: set `false` to be skipped |
  | governs | physics collisions **and** pointer events | `camera.pick()` and `pickAll()` only |

  `pick()` ignores `isKinematic`: it finds a mesh with no body and no events,
  which is the point of it. Using `isKinematic` instead would mean opting
  every mesh in, and filing each in the collision broadphase, just to click
  it. A floor that collides (`isKinematic = false`) but should not be picked
  sets `pickable = false`. The input skill's `isKinematic` section points
  back here (`melonjs-input`).

```js
// a floor: collides, but a click picks what stands on it
floor.isKinematic = false;   // opt in to collisions (and pointer events)
floor.pickable = false;      // opt out of camera.pick()

// a crate: picked with no flag at all (no body, no events, still kinematic)
const hit = camera.pick(pointer.gameScreenX, pointer.gameScreenY, app.world);
if (hit?.renderable === crate) select(crate);

// a lever: answers its own events, so it opts in with isKinematic;
// pickable has no say over them
lever.isKinematic = false;
input.registerPointerEvent("pointerdown", lever, pull);
```

```js
floor.pickable = false;
const hit = camera.pick(x, y, app.world); // the crate on the floor, not the floor
```

**Everything under the pointer, not just the nearest:**
`camera.pickAll(x, y, container, { includeUnpickable })` returns every hit on
the ray, nearest first, as new records (an empty array for none). It is for a
tool that reaches what is behind the nearest: an editor or an inspector
cycling through what is under the pointer, a shot that passes through
several. It tests what `pick` tests, one hit for each mesh the ray meets; a
renderable that answers for itself answers once (a `GLTFModel` with its
nearest part, an `InstancedMesh` with its nearest instance). It skips what
`pick` skips, and `includeUnpickable: true` also tests what is set
`pickable = false` (a floor, an overlay, a model or one of its parts: the
model is passed the option, `model.intersectRay(ray, out, { includeUnpickable })`).
`pick` and its defaults are unchanged.

```js
// each click selects the next thing under the pointer, front to back
const hits = camera.pickAll(pointer.gameScreenX, pointer.gameScreenY, app.world, {
    includeUnpickable: true,
});
if (hits.length > 0) select(hits[clicks++ % hits.length].renderable);
```

Do not call `pick` again and again while hiding what it returned to reach the
next one: `pickAll` walks the world once.

The physics adapter's `raycast3d(from, to)` is a different tool: a segment
against bodies (a `TriangleMesh3d` by its triangles, a box and a sphere
exactly, the rest by a bounding volume), for gameplay such as line of sight,
not against what is drawn.

## Collision in 3D

Use a body with a depth shape, not a hand-rolled distance check. The 3D
shapes are `Box3d`, `Sphere`, `Capsule3d` (upright, for a character),
`ConvexHull3d` (a moving prop) and `TriangleMesh3d` (static terrain); the last
two are built from a model as drawn with `fromMesh(mesh)`. Any pair is
resolved in three dimensions; the response carries `overlapNZ` / `overlapZ`
for the depth axis.

**Which physics.** The built-in resolves `Box3d`, `Sphere` and an upright
`Capsule3d` exactly, and since 20.19 a sphere or a capsule against a
`TriangleMesh3d`: a character lands on a level, walks its slopes and stops
against its walls, with nothing to download. A hull is its bounding box, a
mesh too against anything but those two shapes, and its bodies never turn in
3D: right for 2.5D games and for collision that only has to detect. When
props must tumble, stack and topple, or roll over uneven terrain, use
`@melonjs/rapier3d-adapter`: Rapier's 3D solver, every 3D shape exact, and the
body's turn written onto the mesh each frame, on top of the transform it had
when its body was made.

```js
import { Rapier3dAdapter } from "@melonjs/rapier3d-adapter";

const app = new Application(800, 600, {
    cameraClass: Camera3d,
    physic: await Rapier3dAdapter.create(),
});
await app.init();

crate.bodyDef = { type: "dynamic", shapes: [new Box3d(0, 0, 0, 64, 64, 64)] };
app.world.addChild(crate, crate.depth);   // pass the depth: autoDepth renumbers it
app.world.adapter.applyImpulse(crate, new Vector3d(0, -200, 400));
app.world.adapter.getRotation(crate);     // a Quaternion
```

Move such a body with `setPosition` / `setRotation`, not by writing `pos` or
`currentTransform`, which the next step writes back. The physics skill has the
`Vector3d` API in full.

### A character on a level

A 3D platformer needs no adapter: on the built-in (since 20.19) a `Capsule3d`
walks a level made of models. The whole of it:

```js
import {
    Application, Camera3d, Capsule3d, Sphere, TriangleMesh3d, Vector3d,
    collision, input,
} from "melonjs";

// no `physic` option: the built-in world, gravity {x: 0, y: 0.98} a step
const app = new Application(1280, 720, { parent: "screen", cameraClass: Camera3d });
await app.init();
const adapter = app.world.adapter;

// the level: each piece a static body of its own triangles, as it is drawn.
// A piece turned or tilted BEFORE this line is a ramp: fromMesh bakes it in
platform.bodyDef = {
    type: "static",
    shapes: [TriangleMesh3d.fromMesh(platform)],
    collisionType: collision.types.WORLD_SHAPE,
};
app.world.addChild(platform, platform.depth);

// the character: an upright capsule, its feet at the model's origin
hero.bodyDef = {
    type: "dynamic",
    shapes: [new Capsule3d(0, -HEIGHT / 2, 0, RADIUS, HEIGHT)],
    collisionType: collision.types.PLAYER_OBJECT,
    // a cap on the fall. A body that crosses a thin platform within a step
    // is put back on it, but not one that also leaves the platform's
    // outline in that step: well under two radii a step keeps it safe
    maxVelocity: { x: SPEED * 2, y: RADIUS },
};
app.world.addChild(hero, hero.depth);

// a pickup: a sensor, told of the hero by a collision callback
coin.bodyDef = {
    type: "static",
    isSensor: true,
    shapes: [new Sphere(0, 0, 0, 20)],
    collisionType: collision.types.COLLECTABLE_OBJECT,
    collisionMask: collision.types.PLAYER_OBJECT,
};
coin.onCollisionStart = () => { app.world.removeChild(coin); };
```

Each frame, in the hero's `update(dt)`: read the velocity, replace its level
part from the input, jump when on the ground, write it back.

```js
const velocity = new Vector3d();   // kept, not made each frame

adapter.getVelocity3d(hero, velocity);
// stick or keys, turned by the camera so that "up" walks away from it
const { x, y: z } = input.getVector("left", "right", "down", "up", move);
camera.getRight(right);                        // level already
camera.getForward(forward); forward.y = 0; forward.normalize();
velocity.x = (right.x * x + forward.x * z) * SPEED;
velocity.z = (right.z * x + forward.z * z) * SPEED;
if (adapter.isGrounded(hero) && input.isKeyJustPressed("jump")) {
    velocity.y = -JUMP;                        // up is -Y
}
adapter.setVelocity(hero, velocity);           // y is left to gravity
```

What the built-in does for that body, so that you do not write it:

- **Ground is a surface within 45° of level.** `isGrounded()` is true on a
  ramp and false against a wall. The body stands still on a slope (gravity
  does not slide it), climbs it at the speed it walks, and stays on the
  ground walking down. Do not cast a ray under the feet to ask.
- **Walls, corners and edges.** It stops against a wall and slides along it,
  stops at the foot of a bank steeper than 45° (it is not carried up it),
  rounds an outside corner, and falls past the edge of a platform it misses.
- **Small rises.** Its rounded foot rides over a kerb or a pebble of up to
  about three quarters of its radius at walking speed (it is how a round
  foot meets an edge, not a setting: slower, less). Anything taller is a wall: there is no step-up, so
  join heights with a ramp or a jump.
- **Fronts only.** A triangle stops it from the side the model is drawn from.
  A level stops a character from where it is seen; a mesh written by hand
  whose floor it falls through faces down (`mesh.backFaceCollision = true`).
- **A body never turns.** Turn the model yourself to face the way it walks, with
  its `yaw` (see "Making a model face something" above): the capsule stays
  upright.

Two things it does not do for you:

- **Off screen, a character stops**: neither its `update()` nor its body runs.
  Set `alwaysUpdate = true` on the hero, and on anything that has to keep up
  with it behind the camera (a follower, a chaser).
- **Something met before it is touched**, by a character that also stands on
  the floor, is a second shape on the same body, not a distance check each
  frame. The body stays solid, and the shape only reports:

```js
const REACH = 80;
const reach = new Sphere(0, -HEIGHT / 2, 0, REACH);
reach.isTrigger = true;                    // detects, never pushes
reach.collisionMask = collision.types.PLAYER_OBJECT;
pet.bodyDef = {
    type: "dynamic",
    shapes: [new Capsule3d(0, -HEIGHT / 2, 0, RADIUS, HEIGHT), reach],
    collisionType: collision.types.NPC_OBJECT,
};
pet.onCollisionStart = (response, other) => { if (other === hero) join(); };
```

`onCollisionStart` runs for the capsule too, when the pet lands on the floor,
hence the check of what it met.

A mesh is exact against a `Sphere` and a `Capsule3d` only. A `Box3d` crate
meets a mesh as the mesh's bounding box, and the console says so once: stand
crates on `Box3d` floors, or use the Rapier 3D adapter. In a collision handler
on a mesh, `response.grounded` says whether the body stands on it (a falling
platform asks that); `response.normal` is the direction of the whole
push-out, which in a corner points between the floor and the walls.

For the floor under a character (a blob shadow, a respawn point), cast one
ray down through the physics world, kept to the level by its collision type:
`world.adapter.raycast3d(from, below, { collisionMask: collision.types.WORLD_SHAPE })`.
It is exact on a mesh body, and without the mask it would report the
character it starts in. The
[3D Platformer](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/platformer3d)
example is the whole game: a follow camera on `orbit`, coins, blocks to bump
from below, falling platforms, touch controls with `@melonjs/gamepad-plugin`.

On the built-in, pick by whether the thing turns. `Box3d` is world-axis-aligned and cannot be
oriented, so it fits walls, floors and crates and misfits anything that
tumbles. `Sphere` has no orientation at all, which makes it the shape for
spinning debris, projectiles, and anything spread over a curved surface: on a
globe each object's own "up" points a different way, so one axis-aligned box
cannot fit any of them.

A hand-rolled check is the usual mistake here and it costs twice — it throws
away the penetration vector the response already carries, and it is invisible
to the debug plugin's hitbox overlay, which draws from `body.shapes`. If the
red boxes never appear, the reason is usually that there is no body to draw.

Against a planar shape, either 3D shape degrades to its XY footprint with the
planar side read as unbounded along Z, so a sphere or box body still collides
with an ordinary collision layer, just without a depth result. And mind the
normal: a box pair separates along one world axis, a sphere along the line
between two centres, so a sphere contact fills the 2D and depth halves of the
response at the same time. See the physics skill for the full contract.

## glTF / GLB scenes

Loaded through the same level director as everything else:

```js
await loader.preload([{ name: "diorama", type: "glb", src: "data/diorama.glb" }]);
level.load("diorama", { scale, castGroundShadow, shadowGroundY, onLoaded });

// every ground-shadow setting travels except shadowGroundPoint, which is
// per object and dropped by a scene load: a loaded scene can
// be told where its sun is, and `shadowLight` is re-read every draw
level.load("diorama", {
    scale, castGroundShadow: true, shadowGroundY: 0,
    shadowLight: sun, shadowOffset: 0.6, shadowStretch: 1.8, async: true,
});
```

`.obj` / `.mtl` are also supported loader types.

An **animated** asset instantiates as a `GLTFModel`, which is a game object as
much as a scene: construct it straight from the parsed descriptor, and place it
with `pos` / `depth` / `rotate` / `scale` like any other renderable — the
placement drives the whole rig and composes with the playing clip, and still
applies while the clip is paused, finished or was never played. `scale()`
multiplies the `scale` option it was built with.

```js
const model = new GLTFModel("boat", { scale: 40, lit: false });
model.setCurrentAnimation("paddle", { loop: true });
model.pos.set(x, y);
model.depth = z;
```

For one prop, a `Mesh` takes the name of a glTF of one part, or of one part of
a kit (since 20.23), and so does an `InstancedMesh` for a scatter of it:
`new Mesh(x, y, { model: "rocks", node: "rock_02", scale: 40, lit: true })`. See
`melonjs-3d-assets`.

`melonjs-3d-assets` covers the rest: every `level.load` option, which material
features are imported, imported lights and their intensity units, node-TRS
animation, skinned characters and crossfades between clips, and OBJ/MTL.

## Requires a GPU backend

The 3D tier is built for WebGPU or WebGL 2: target one of them. The Canvas
renderer has no depth buffer and no perspective path, so a `Camera3d` scene
does not render there — usually a black canvas. `Light3d` and shader effects
are inert too.

A `Mesh` under a *2D* camera does render on Canvas, but only as a last resort:
textured, CPU-projected, sorted back to front a triangle at a time (painter's
algorithm) and unlit. Overlapping parts can show slivers of the wrong
triangle, large textured faces are mapped without perspective correction, and
it slows down as the triangle count grows. It keeps a 2D-camera game from going
blank on a device with no GPU backend; do not design for it or tune on it.

`Application` does warn: `await app.init()` with a `cameraClass` whose
`defaultSortOn` is `"depth"`, on a renderer with no depth buffer, logs a
`console.warn`. But `video.AUTO` falls back silently to Canvas, so the strong
gate is to ask for a GPU backend by name — `renderer: video.WEBGL` (or
`video.WEBGPU`) makes `await app.init()` reject instead of misrendering:

```js
const app = new Application(1024, 768, {
    parent: "screen",
    renderer: video.WEBGL,      // init() rejects if WebGL 2 is unavailable
    cameraClass: Camera3d,
});
await app.init();
```

To branch rather than fail, read `app.renderer.supportsDepthBuffer` after
`init()`: a `Camera3d` game should refuse Canvas there with a message, while a
game whose meshes sit under a 2D camera can let it through as the fallback.

```js
const app = new Application(1024, 768, { parent: "screen", renderer: video.AUTO });
await app.init();
if (!app.renderer.supportsDepthBuffer) {
    // the Canvas fallback: no GPU backend on this device. Meshes under the
    // 2D camera still draw (CPU-projected, unlit); keep the scene small, or
    // tell the player the game needs WebGL 2 or WebGPU.
}
```

## Symptom → cause

| symptom | cause |
|---|---|
| trees or props pop up in view, or vanish at the edge, in a world that scrolls | they are placed again too close: `behind` and `ahead` must pass the sides of the screen at *their* distance, and a turned camera sees farther on one side (see "Scenery that goes round") |
| a forest of `GLTFModel` or `Mesh` objects costs a lot to update | one object per tree: use one `InstancedMesh` for each kind, which needs a model with one material |
| an orbiting camera sits below the point when it should look down on it | a positive `pitch` looks up: `orbit` with a **negative** pitch puts the camera above |
| an orbiting camera snaps back every frame | it has a `follow()` target, which puts it back at the target on each update: orbit with no target set |
| an orbiting camera flips or spins as it passes over the top | the pitch reached a quarter turn, where yaw has no meaning: clamp it short, e.g. to ±1.4 |
| a drag to orbit jumps or runs away | it reads `gameX` / `gameY`, which move with the camera: use `gameScreenX` / `gameScreenY` |
| identical meshes still cost one draw call each | they differ in a material setting or in the texture **image object** (one loaded image shares; a canvas made per mesh does not), or they are transparent, `depthTest: false`, hosting an effect, edited, or opted out with `autoInstancing: false` |
| a mark laid on a surface (a highlight, a road marking) disappears or flickers | it is at the surface's own depth, so it shows only when drawn last, and fights it where their vertices differ: set `overlay: true` on the mark, and do not lift it |
| a click on a highlighted tile returns the highlight, or a mark casts a blob shadow | it is not an `overlay`, or `pickable` / `castGroundShadow` was set on it |
| a pixel read in the middle of a frame is missing meshes | mesh draws wait for the batcher's flush: call `renderer.flush()` before reading |
| `toonBands` changes nothing | the mesh is not `lit`, or the scene has only ambient light: banding needs a directional, point or spot light |
| an outline covers the mesh instead of ringing it | the model is wound inside out (its normals point in); the hull is pushed along them |
| no rim light shows | the mesh is not `lit`, or `rimLight` is 0, or its normals face the camera everywhere (a flat card) |
| a rim light glows on the dark side too | as intended: it is added like `emissive`; lower `rimLight` or pick a dimmer `rimColor` |
| an outline is a hairline on distant meshes and a thick band up close | `outlineWidth` is in world units; `outlineMode: "screen"` keeps it in pixels |
| the ground shadow or the outline is drawn with the mesh's own shader, or a flash lights up the shadow | melonJS older than 20.25; update |
| on WebGPU a mesh ignores its `GLShader`, with "Pipeline overridable constant enable_fog not found" in the console | melonJS 20.4 to 20.24; update, or add `override enable_fog : bool = false;` to the WGSL module |
| on WebGL a mesh with an effect has the wrong tint, a white flash is grey | melonJS 20.20 to 20.24; update |
| an outline is missing on an instanced scatter or a billboard | `InstancedMesh` and `Sprite3d` do not draw one |
| a tiled or scrolled texture is stretched at its edges, or shows streaks | the mesh has `textureRepeat: "no-repeat"` (or `"repeat-x"` / `"repeat-y"`), which wins over the repeat a UV transform asks for: remove it, or set `"repeat"` |
| a scrolling texture steps or jitters after running a while | its `uvOffset` grew without bound and lost float precision on the GPU: wrap it with `% 1` |
| the pattern of a `ShaderEffect` on a scrolling mesh jumps at regular intervals | the scroll is wrapped with `% 1`, and the effect computes from `uv`, which the wrap shifts by a whole repeat: leave the offset unwrapped, or wrap at a multiple of the effect's own period |
| a texture turns about its corner instead of its middle | `uvPivot` defaults to `(0, 0)`, the top-left corner: set it to `(0.5, 0.5)` |
| `uvScale` / `uvOffset` change nothing | the renderer is Canvas, the mesh draws with a custom shader that reads `aRegion` as it is, or the value was set on a `GLTFModel` after it was built rather than on its parts |
| every instance of an `InstancedMesh` shows the same atlas frame | the UV transform is one per set: give each instance its frame through `instanceData` and a custom shader |
| `uvMapping` changes nothing | the camera is a `Camera2d` (the console says so), the name is not `"object"` or `"world"` exactly (the console names it), the renderer is Canvas, or the mesh draws with a custom shader |
| a world-mapped box shows a blurred mix of its texture across its faces | its vertices are shared between faces, so the normals are averaged at the corners: give each face its own vertices, or raise `uvBlendSharpness` |
| a world-mapped texture slides across a moving mesh | as intended for `"world"`, which stays put; `"object"` moves the texture with the mesh |
| a normal map vanishes once `uvMapping` is set | it is not applied under a projection (the console says so) |
| a normal-mapped surface looks dented where it should be raised, lit from the wrong side | the map is DirectX-style (green toward the bottom of the image): `normalMapInvertY: true`, or flip its green channel once |
| after updating to 20.22, a mesh's normal-mapped relief turned inside out | maps were read DirectX-style before 20.22: set `normalMapInvertY: true`, or flip the map's green channel to make it OpenGL-style |
| on WebGPU, normal-mapped relief looks dented where WebGL shows it raised (before 20.22) | WebGPU built the normal map's frame upside down: update |
| `setSky` shows nothing | the panorama's loader key is not loaded (the console says so once), the renderer is Canvas, or the camera is a `Camera2d` |
| a sky painted again on its canvas still shows the old one | call `setSky` with it again after painting (before 20.23, WebGL kept the first one whatever was called: update) |
| an indoor scene shows its reflection panorama through the gaps behind it | it is drawn as the background too: `setSky({ panorama, background: false })` |
| a character or a moving prop does not show in the water or the floor | the sky reflections are a picture (the panorama), not the scene: there is no live mirror |
| indoor water shows almost no reflection | `metallic: 0` reflects about 4 % head on, as real water does: a dark colour with `metallic` near 0.75, and a sky `intensity` above 1 |
| indoor water is streaked with bright rays fanning out from under the camera | the panorama has see-through effects in it (light shafts, mist): render it without them |
| a normal-mapped wall sparkles or shows moiré in the distance (before 20.22) | its normal map was sampled without mipmaps: update |
| the sky looks mirrored, or turned the wrong way | it is not equirectangular, or not 2:1: the middle column is ahead (+z), the top row straight up; turn it with `rotation` |
| `metallic` / `roughness` change nothing | no `setSky` on the camera drawing the mesh, the mesh is not `lit`, or the camera is a `Camera2d` |
| the sky stays put while the camera turns or tilts | it is a screen-space backdrop (a `floating` renderable): give the camera `setSky`, drawn along each direction the camera looks |
| a gradient sky shows only its horizon colour, or one flat band | the camera looks down, at the half below the horizon: lay the gradient out by height (top row straight up, middle the horizon), with sky below it for a scene floating in it |
| once a sky is set, a glTF model turns to dull metal | its material states no `metallicFactor`, which glTF reads as 1 (metal): set `metallic: 0` on its parts, or export the factor |
| every lit mesh takes a faint tint of the sky | the default surface reflects about 4 % of the sky, as paint does; lower the sky's `intensity` if it reads as too much |
| on WebGL, a distant textured mesh shimmers, and rough reflections stay sharp (before 20.22) | mesh textures were not sampled through their mipmaps on WebGL: update |
| world-mapped meshes tile at different densities inside different containers | "world" is the container's space: a scaled container scales the texture with it; place them under one container |
| an orthographic camera shows nothing, or half a scene | it sits inside the scene: stand it back like a perspective camera, since `near` / `far` are measured from its position |
| zooming an orthographic camera does nothing | `fov` does not apply to it: set `zoom` (or `orthoHeight`) |
| a crate under physics slides and stacks but never tips over | the built-in bodies never turn in 3D; use `@melonjs/rapier3d-adapter` |
| a 3D game looks soft or blurry all over, where a pixel-art example beside it looks crisp | `antiAlias: true` smooths the models' edges AND has the browser smooth the whole frame as the canvas is stretched to the page, on any window or screen bigger or denser than the design size. For a crisp picture set `antiAlias: false, textureFilter: "linear"` (edges then alias: the two cannot be had together). `melonjs-display-and-scaling` has the whole of it |
| the hero cannot jump on a slope, or slides down it, or its `isGrounded()` flickers going downhill (built-in, 3D) | on 20.19 none of these happen for a `Sphere` or a `Capsule3d` on a `TriangleMesh3d` up to 45°. Check the body's shape (a `Box3d` hero meets a mesh as a box), that the level's bodies come from `TriangleMesh3d.fromMesh`, and that the slope is not steeper than 45° |
| a body falls through a flat `TriangleMesh3d` floor (built-in, before 20.19) | the built-in made it a box of no thickness. Since 20.19 a `Sphere` or a `Capsule3d` lands on its triangles; give the mover one of those, or use the Rapier 3D adapter |
| a physics mesh snaps back after its `currentTransform` is changed | the adapter writes the body's turn every step; use `setRotation` |
| a mesh tumbles about the wrong point, or drawn off its collider | the shapes are relative to `pos`: build them with `fromMesh(mesh)`, or centre them on the model |
| on a phone held upright the sides of an orthographic view are cut off | the height is what is kept across resizes; set `orthoWidth` to keep the width instead |
| `orthoHeight` changes by itself after a resize | `orthoWidth` was set last, so the width is kept and the height follows the aspect |
| `new Camera3d(..., { orthoHeight, orthoWidth })` throws | give one; the other follows the aspect ratio |
| `zoom` does nothing on a 3D camera | it is a perspective one, which ignores `zoom`: narrow `fov`, or switch to `projection: "orthographic"` |
| a click on a mesh misses, or hits something beside it | the pointer's `gameWorldX`/`gameWorldY` were used; pass `gameScreenX`/`gameScreenY` to `screenToRay` / `pick` / `screenToWorld` |
| `screenToWorld` returns `null` | that pixel looks above the horizon, or the floor's Y sign is wrong (Y-down: the floor is a greater y than the camera) |
| `pick` returns the floor (or a sky dome) instead of what stands on it | it is the nearest mesh along the ray: set `floor.pickable = false` |
| a tool needs what is behind the nearest mesh, and hides each hit to `pick` again | `camera.pickAll(x, y, container)` returns every hit, nearest first, in one walk; `{ includeUnpickable: true }` for what opted out |
| a mesh set `pickable = false` still gets its pointer events | as intended: `pickable` is for `pick`; to stop its events, release them |
| `pick` still returns a mesh whose `isKinematic` is `true` | as intended: `isKinematic` gates collisions and pointer events, not `pick`; set `pickable = false` |
| a mesh was made `isKinematic = false` only to be picked, and now collides | `pick` needs no `isKinematic`; leave it at `true` |
| a mesh in a moved container is picked where it used to be | it has not been drawn since the container moved: picking learns the container's placement from the last draw |
| scene lit from underneath | `direction` Y sign — this is Y-down, so a sun overhead is **+Y** |
| `model.scale(2)` throws "not a function" on a `GLTFModel` (before 20.14) | the `scale` option hid the method: update |
| a `GLTFModel` ignores `pos` / `rotate` once its clip is paused or finished (before 20.14) | it was only re-posed while a clip played: update |
| a group, or a sprite, turned about the vertical in a 3D scene swings away and out of view (before 20.23) | it turned about depth 0 instead of its own place: update |
| a model turns further each frame instead of facing its target | `rotate()` adds to its turn: set `yaw`, or call `lookAt` (20.23) |
| a character lies down, or leans back, when it looks at something | `lookAt` tilts it toward a target that is lower or higher: set its `yaw` instead |
| a character spins the long way round now and then | its angle is eased with `lerp` or `damp`: use `math.lerpAngle` |
| a model walks sideways or backwards though its `yaw` is right | it was modelled facing another way than +Z: turn it in the modelling tool |
| a sprite or mesh in a container draws too near under `Camera3d`, and pops in and out at the wrong time (before 20.14) | the container's depth was used to cull and sort its children but not to draw them: update |
| a lit mesh inside a moved or turned container is lit as if the container were at the origin (before 20.14) | lights were not taken into the container's frame: update. Under a *scaled* container, a point light's range is measured in the container's units |
| objects at the screen edge pop in a frame late while the camera turns, or a camera cut shows one empty frame (before 20.14) | culling used the camera as it was at the last `camera.update()`: update |
| a `lit` mesh renders fullbright | no `Light3d` in the world, or a 2D camera (which warns once). Before 20.4 a mesh with no normals did it too; they are generated now |
| a gradient across one mesh is impossible | `tint` is per object — use `vertexColors` / `setVertexColor` |
| a glow is cut along a hard straight line, worst near a round object's limb | a flat billboard being depth tested against the geometry behind it — `depthTest: false` |
| `depthTest: false` changes nothing | the mesh draws in the opaque pass, which ignores it — add `transparent: true` |
| `specular` is set but no highlight appears | `shininess` is 0 (the default), or the mesh is not `lit` |
| `setInstanceColor` does nothing | the set was built without `instanceColors: true`; the slot does not exist |
| a vertex colour or a geometry edit applies under a 2D camera but not `Camera3d` | wrote the array directly without setting `needsUpdate` |
| `Mesh: vertexColors has N entries, expected M` | one colour per *vertex*, not per triangle or per index |
| nothing renders, or a backdrop covers everything | wrong depth sign — "far" is *larger* z when looking along +Z |
| distant objects vanish or warp | scene exceeds the default far plane; `setClipPlanes` |
| distant surfaces z-fight | `near` too small for the scene scale |
| black canvas under `Camera3d` | Canvas renderer (no depth buffer) — check the `console.warn` |
| a 2D-camera mesh shows slivers where it overlaps itself, or slows with many triangles | the Canvas fallback, a last resort: ask for `video.WEBGL` or `video.WEBGPU` |
| everything flat and unlit | `lit: true` with no `Light3d` in the world (falls back to fullbright), or a mesh under a 2D camera |
| a faded mesh goes dark instead of see-through | `transparent: false` on it, or a 2D camera — the transparent pass needs a `Camera3d` |
| a soft-edged glow has hard edges | `alphaCutoff` discarded the soft texels; lower it |
| a glTF `alphaMode: "BLEND"` material draws opaque | the loader does not set `transparent` — one mesh can merge several materials, so set it yourself |
| two transparent objects pop as the camera moves | per-object sorting cannot order intersecting geometry |
| a `floating` HUD draws behind the scenery | a large \|z\| is *far* under `Camera3d` — use a small depth |
| fog hangs in the sky as thickly as in the valley | uniform fog — add `heightFalloff` so it pools low |
| mist sits on the ridges instead of the valley floor | the `fogHeight` sign — Y is DOWN here, density rises below it |
| distant geometry pops in against the sky | no fog — `camera.setFog({})` picks up the clip planes and background colour |
| distant geometry fades to black under a coloured sky | the sky is `app.world.backgroundColor`, and fog follows `renderer.backgroundColor`: pass the sky's `Color` as `color` |
| fog does not match the sky after a background fade | an explicit `color` was passed; omit it to track `renderer.backgroundColor` |
| geometry clips before it has finished fading | fog `far` beyond the clip far — omit the distances and they default to the clip planes |
| one marker must stay readable in fog | `fog: false` on that mesh |
| an object casts no visible shadow | wide and flat-bottomed — its own blob is underneath it; raise `shadowScale` (or slide it out with `shadowOffset`), not `shadowGroundY`, which haloes it instead of revealing it |
| a dark ring around the top of an object | `shadowGroundY` lifted too far, floating the blob up into the caster |
| a tilted blob never fades as its caster rises | `shadowGroundNormal` faces inward, so the height came out negative and clamped to full strength |
| a blob vanishes completely after setting `shadowGroundPoint` | the point is on the wrong side of the caster; the fade reads that as height and hides it |
| a dark disc hangs in the air above something that fell off the level (before 20.23) | its blob stayed on the floor named by `shadowGroundY`, now above it: update, or set `castGroundShadow = false` while it falls |
| a follower or an enemy freezes once the camera leaves it behind | off screen, neither `update()` nor its body runs: `alwaysUpdate = true` |
| `shadowGroundPoint` throws | it is the one shadow setting that rejects a bad value instead of clamping: all three components must be finite |
| instances stand mirrored: scenery on the road, not beside it | an instance is placed in the space of the model, not the world's: `translate(x / scale, -y / scale, -z / scale)` for a glTF (`rightHanded`); Z keeps its sign in a mesh that is not |
| a scatter ignores `shadowGroundPoint` | `InstancedMesh` shares one plane across the set and warns; use one set per facet, or per-object meshes |
| a mesh sits at the wrong depth after being added | `autoDepth` overwrote `pos.z` with the child index — pass `addChild(mesh, z)` |
| a mesh sits half its size off | `anchorPoint` — only on the 2D-camera path; a `Camera3d` mesh pivots on its model origin |
| a billboard tips over when the camera looks down | `"spherical"`, or a mistyped mode string falling through to it — use `true` / `"cylindrical"` |
| `rotate()` does nothing on a billboard | the camera owns its orientation; `billboard: false` and orient the quad yourself |
| the camera will not tilt its horizon to an arbitrary up | `lookAt(target)` solves pitch and yaw only; pass the up as the next argument, or hand all three axes to `setBasis` |
| the view is upside down after `lookAt(target, up)` | `up` is the direction that should appear UP ON SCREEN, and this is Y-down, so a level horizon is `(0, -1, 0)` |
| `setBasis` throws "forward must have a non-zero length" | `forward` is all zeros, the one case that names no direction; a short one is fine, so a surface frame that shrank as it drifted still works |
| roll is ignored when the target is straight up or down | no rotation about the view axis is determined there, so `lookAt` keeps the roll it had and `setBasis` falls back to the `right` axis |
| an object jumps to the camera plane | `Vector3d.set(x, y)` / `camera.pos.set(x, y)` zeroed its z |
| under `followRotation` the camera is in front of the car, which drives toward it and down the screen | the model was made facing its file's -Z side: `front: "-z"` |
| the view does not turn with the car, steering feels upside down when it drives toward the camera | `followOffset` is in world space unless `followRotation` is set (20.24) |
| a follow camera ignores its deadzone, and before 20.24 its damping | `Camera3d` follows at the target plus `followOffset`: a deadzone is for a 2D view, and damping needs 20.24 |
| a `Light3d` parented to a moving object stays behind | `position` is in world coordinates and its container is not applied; copy the world position into it each frame |
| lighting looks wrong under a 3D camera | `Light2d` used instead of `Light3d` |

## Related skills

- `melonjs-3d-assets` — glTF/GLB and OBJ/MTL loading, imported materials and lights
- `melonjs-effects-and-shaders` — a `ShaderEffect` hosted on a mesh, and custom mesh shaders
- `melonjs-renderables` — the 2D z-ordering rules, anchors, custom draw
- `melonjs-getting-started` — Application settings and the renderer fallback
