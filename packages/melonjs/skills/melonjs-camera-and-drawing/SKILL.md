---
name: melonjs-camera-and-drawing
description: "Use this skill for camera control and immediate-mode drawing in melonJS — following a target, viewport bounds, shake and fade, secondary cameras and what each one draws, and drawing shapes, lines and gradients inside a custom draw(). Covers world versus screen coordinate conversion, clipping and masking, baking with CanvasRenderTarget, and reading pixels back. Triggers on: Camera2d, viewport, follow, followRotation, offset, look ahead, setBounds, minimap, second camera, split screen, cullMask, visibilityLayer, hide from a camera, zoom, roll, pitch, tilt, shake, fadeIn, fadeOut, CameraEffect, addCameraEffect, MaskEffect, iris, image mask, PixelateTransitionEffect, worldToLocal, localToWorld, worldToScreen, screenToRay, screenToWorld, colorMatrix, renderer.fill, renderer.stroke, setGlobalAlpha, fillArc, Rect, Ellipse, Polygon, Line, Path2D, SVG path, Gradient, clipRect, mask, CanvasRenderTarget, NoiseTexture2d, lookAt, setBasis, orbit, toImageData, getImageData, toBlob, toDataURL, screenshot, read pixels."
license: MIT
---

# Camera and immediate-mode drawing

## Following a target

```js
app.viewport.follow(player, app.viewport.AXIS.BOTH, 0.1);
```

**Pass the renderable, not `renderable.pos`.** `follow()` accepts a `Renderable`,
a `Vector2d` or a `Vector3d` and **throws** `invalid target for me.Camera2d.follow`
for anything else. A renderable's `pos` is an `ObservableVector3d`, which is not
a `Vector3d` subclass, so `follow(player.pos, …)` throws.

The third argument is a damping factor in `[0 .. 1]` — lower is smoother and
laggier, `1` snaps. Omit it for a hard lock (it defaults to `1`). It is
frame-rate independent since 19.7. `AXIS.HORIZONTAL` / `AXIS.VERTICAL` /
`AXIS.BOTH` / `AXIS.NONE`.

During a pause the camera stops where it is, also when damping still had it on
its way (since 20.24). It goes on if what it follows has `updateWhenPaused`, or
the camera itself: `app.viewport.updateWhenPaused = true`, for a photo mode.
Shakes and fades play on during a pause.

Call it from the followed entity's `onActivateEvent`, using `this.parentApp`.

**To frame the target off centre, set `offset`; do not follow a helper
object.** It shifts the view without moving the camera, in world units, and is
applied after following and the bounds, so the view can show past them:

```js
app.viewport.follow(player, app.viewport.AXIS.BOTH, 0.1);
app.viewport.offset.set(0, -70);   // look a little above the feet

// or ahead of where the player faces, eased (see math.damp below)
const ahead = facingLeft ? -80 : 80;
app.viewport.offset.x = math.damp(app.viewport.offset.x, ahead, 4, dt / 1000);
```

Culling, tile layers, parallax `ImageLayer`s, lights and the pointer
(`localToWorld`, `worldToLocal`) all count it. `shake()` adds its jitter on top
and gives the value back when it ends, so setting it before or during a shake
is fine. `reset()` clears it.

**To turn the view with the target, set `followRotation`** (20.24): a car or a
ship seen from above then always goes up the screen, and its left stays on the
left whichever way it heads. Do not write `roll` yourself each frame:

```js
const { viewport } = app;
viewport.followRotation = true;      // before follow(), so it starts turned
viewport.rotationDamping = 0.08;     // 1 turns with it, 0.08 a moment after
viewport.offset.set(0, -150);        // ahead of the car: turns with the view
viewport.follow(car, viewport.AXIS.BOTH, 0.2);
```

It reads the angle the target is drawn at (`rotate()`, or its body's), 0 being
a picture that faces up. The target stays in the middle, so there is no
deadzone. `rotationDamping = 0` holds the view still for as long as it is set,
while the car spins on a patch of oil. Two things to plan for: the map needs
ground to spare all round, half the diagonal of the view past where the target
can go, and `subPixel: true` on the `Application` keeps a slow turn smooth.

**For anything that is NOT the camera, the same smoothing is `math.damp`.**
`follow()` is frame-rate independent for you; a value you smooth yourself is
not, and `lerp(current, target, alpha)` once per frame moves further on a slow
frame than on a fast one, so the feel changes with the frame rate:

```js
import { math } from "melonjs";

// dt is milliseconds, damp wants seconds
this.speed = math.damp(this.speed, targetSpeed, 5, dt / 1000);
this.turret.angle = math.damp(this.turret.angle, wanted, 8, dt / 1000);
```

`damp(current, target, lambda, dt)`. Higher `lambda` converges faster; it is
the rate, not a per-frame fraction.

**For a DIRECTION rather than a scalar, the tool is `slerp`**, on `Vector2d`
and `Vector3d` alike. Two reasons, and the second is the one that bites:

```js
// a turret, a ship, a camera: a facing that chases another facing
facing.slerp(toTarget, 1 - Math.exp((-6 * dt) / 1000));
```

1. Damping a facing component by component drags it through the inside of the
   circle, so it slows at the ends, rushes the middle and comes out shorter
   than it went in.
2. **Damping a scalar heading goes the wrong way round the wrap.** From 170
   degrees to -170 degrees is 20 degrees apart, and the numbers are 340 apart,
   so the turret sweeps all the way round the back. `slerp` works on the
   directions, takes the shorter arc by construction, and has no wrap to cross.

See `melonjs-3d` for the rest, including what happens between two exactly
opposite directions. Use it for camera pans you drive yourself,
turret tracking, zoom, input smoothing and any value that should chase another
one — it is the tool that is easy to miss and easy to hand-write slightly
wrong.

## Bounds are the thing people forget

The camera's bounds default to the **renderer size**, so it cannot scroll until
you widen them to the world:

```js
app.viewport.setBounds(0, 0, mapWidth, mapHeight);
```

Symptom: `follow()` is called, looks right, and the view never moves. Note a
canvas resize resets the default camera's bounds to `(0, 0, w, h)`, so re-apply
them from a `VIEWPORT_ONRESIZE` handler if your game resizes: the camera emits
it once the bounds are reset, and goes back where it was looking once the
handlers have run, within the bounds they set. Loading a Tiled map does this
for you from the map size.

## Camera effects

```js
app.viewport.shake(4, 200);                       // intensity, ms
app.viewport.fadeIn("#000000", 500);              // fade TO black
app.viewport.fadeOut("#000000", 500);             // start black, fade back to normal
app.viewport.colorMatrix.contrast(1.1).saturate(1.1);
app.viewport.addPostEffect(new VignetteEffect(app.renderer));
```

The fade pair is named from the *colour's* point of view, not the scene's:
`fadeIn` fades the colour in (screen goes to `color`), `fadeOut` fades it out
(screen starts at `color` and clears). Both default to a 1000 ms duration and
take an optional completion callback.

`shake()` while a shake is still running is ignored, unless its fifth
argument, `force`, is `true`, which replaces the running one:

```js
app.viewport.shake(8, 300, app.viewport.AXIS.BOTH, undefined, true);
```

**`fadeIn` does not HOLD the colour.** The effect completes, the camera's own
update destroys it, and the screen snaps back — which is why the engine's
idiom does the work in the completion callback and then calls `fadeOut`. To
keep a filled screen across a state change, own the effect: a completed one
marked `isPersistent` is left alone, and taking it away again is yours to do.

```js
const hide = camera.addCameraEffect(
    new FadeEffect(camera, { color: "#000", duration: 400, direction: "in" }),
);
hide.isPersistent = true;          // survives completion AND Camera2d#reset()
// ... later, once the new stage is up
camera.removeCameraEffect(hide);   // which destroys it for you
```

That is exactly what `state.transition()` is built on, so a hand-rolled
transition behaves the same way. Before 20.9 a persistent effect was destroyed
on completion like any other, which is why a transition used to flash the
scene it had just covered.

`colorMatrix` (`brightness` / `contrast` / `saturate` / `hueRotate` / `sepia` /
`invertColors`, all chainable) is the cheap way to grade a whole camera: the
camera appends it as a final post-effect pass by itself whenever the matrix is
non-identity, and drops it again after the frame. It is **not** shader-free —
it is a `ColorMatrixEffect`, i.e. a `ShaderEffect`, so like every post effect it
is inert on the Canvas renderer.

### The camera effects, and your own

Each is a `CameraEffect`, added with `camera.addCameraEffect(effect)` (which
returns it), found with `getCameraEffect(Class)` and taken off with
`removeCameraEffect(effect)`, which destroys it:

| effect | options | what it does |
|---|---|---|
| `ShakeEffect` | `intensity`, `duration`, `axis`, `onComplete` | jitters `offset`; what `shake()` adds. Several can run at once this way |
| `FadeEffect` | `color`, `duration` (1000), `direction: "in" \| "out"`, `onComplete` | what `fadeIn()` / `fadeOut()` add |
| `MaskEffect` | `shape`, `color`, `duration` (500), `direction: "hide" \| "reveal"`, `center`, `invert`, `onComplete` | an iris (the default) or a wipe through a unit-sized `Ellipse` or `Polygon`, an image's silhouette (the image, or a preloaded one's name) or a `Sprite`'s current frame (a `NineSliceSprite` at its full size), closing on `center` (a renderable or a screen point; the screen's centre by default). `invert` fills the shape instead and grows it to cover. Plain images and fills: the same on Canvas, WebGL and WebGPU |
| `PixelateTransitionEffect` | `renderer`, `size` (32), `duration` (500), `direction: "hide" \| "reveal"`, `onComplete` | the view breaks into blocks up to `size` screen pixels, or comes back from them. A shader: on Canvas it keeps its timing and draws nothing |

```js
// the player's own silhouette closing on the player, then a heart image
// growing out of it until it covers the screen
camera.addCameraEffect(new MaskEffect(camera, {
    shape: player, center: player, color: "#000", duration: 500,
}));
camera.addCameraEffect(new MaskEffect(camera, {
    shape: "heart_mask", center: player, invert: true, color: "#000", duration: 400,
}));
```

A sprite or renderable is read once, when the effect is made: its frame, its
facing and its place on screen (not its scale or rotation: the shape is grown
to the screen's size anyway). The shape grows about its thickest part, which
sits on `center`. An image is read through a canvas, so a compressed texture
or a cross-origin image without CORS cannot shape a mask (it warns and uses an
iris).

`state.transition("fade" | "mask" | "pixelate", …)` drives the last three
for a state change (see `melonjs-scenes-and-state`). A `Trigger` that loads a
level transitions only with both a `color` and a `duration`, and takes only
`transition: "fade"` (the default) or `"mask"` with a `shape` (and `center`,
`invert`; `"touching"` for either is whoever walked in): anything else,
`"pixelate"` included, is a fade.

For an effect of your own, extend `CameraEffect`: `update(dt)` runs every
frame (`dt` in ms), `draw(renderer, width, height)` draws over the camera's
view, and `destroy()` frees what it holds. Set `isComplete = true` and the
camera's update destroys it that frame, unless it is `isPersistent`.

## Zoom, roll and pitch

```js
app.viewport.zoom = 2;              // above 1 zooms in, below 1 out
app.viewport.roll = Math.PI / 32;   // a slight dutch angle, in radians
app.viewport.pitch = 0.5;           // leaning back: not quite from above (20.24)
```

A zoomed camera follows, keeps to its bounds and centres on `focusOn` in world
units, and `localToWorld` / `worldToLocal` count the zoom. A zoom of 0 or less
is taken as 1.

Zoomed out until it sees more than its bounds, a camera keeps them in the middle
of its view (20.26 and later), like `level.load` does with a level smaller than
the view. It takes its place when it follows a target or is moved: after setting
`zoom` on a camera that follows nothing, call `moveTo()` or `focusOn()`.

`roll` turns the view about its middle, so a followed target stays where it
is. What floats (the HUD) and the camera's effects stay upright. A turned view
sees past the camera's box, in its corners: a camera held by `setBounds` shows
what is outside the level there, so leave a margin round the map, or set
bounds that stop a little inside it. On Canvas, tiles drawn one by one show
hairlines between them once turned: set `app.world.preRender = true` before the
level loads, which bakes each layer into one picture there. Before 20.24 the view swung about a point
that moved with the camera, and on Canvas it did not turn.

A positive `roll` turns the camera clockwise, so the world tilts anticlockwise,
as on a `Camera3d`. Before 20.24 a 2D camera turned the other way: change the
sign of a `roll` written for it.

`roll` is absolute (assigning the same angle twice changes nothing), and the
pointer conversions undo it, so picking under a rolled camera needs nothing.
It OWNS the camera's `currentTransform`: each assignment rebuilds it, so a
`rotate()` or `scale()` called on the camera itself is lost at the next one.
`reset()` puts it back to 0. On a `Camera3d` the same `roll` banks the view
(see below).

`pitch` leans the view back, so that a 2D game seen from above is seen a little
from behind: what is up the screen is farther away and smaller, and more of the
road ahead shows. `0.3` is slight, `0.6` suits a racing game, and it is kept
from -1 to 1. The game stays a 2D one, with its sprites, tile layers and 2D
physics: no `Camera3d` needed. The middle of the view keeps its place and its
size; what floats (the HUD) and the camera's effects stay flat, and
`localToWorld` / `worldToLocal` count it.

- **The view sees farther at the top**, up to twice as far at `0.7`: leave
  ground to spare round the map, more than for `roll` alone.
- **Sprites lie on the ground.** A car or a tree drawn from above gets a height,
  sides and a shadow from its `extrusion` (see `melonjs-sprites-and-animation`),
  or it looks like a carpet. A hero drawn from the side leans back with the
  floor: for pictures that stand up, use a `Camera3d` and `Sprite3d`
  (`melonjs-3d`).
- **Canvas draws it too**, the same picture: the world is drawn flat on a
  canvas of its own first, then put on the screen row by row. Something drawn
  with a blend mode where nothing is under it (no ground, no `ColorLayer`)
  blends with nothing there.
- Set `subPixel: true` on the `Application`: nothing sits on whole pixels.
- A container with `clipping` leans with the floor: on WebGL and WebGPU it clips
  to the box around it, and on Canvas to its exact shape.

## Coordinate conversion

```js
app.viewport.worldToLocal(x, y);   // world → screen
app.viewport.localToWorld(x, y);   // screen → world
```

They agree with where the camera draws: a level smaller than the view is
centred by offsetting the world container (`world.pos`), which the default
camera draws and a minimap, corner or zoomed camera leaves out, and each
camera's conversions follow suit (20.13 and later; before, a minimap's were off
by `world.pos`).

Both return a `Vector2d`; with no third argument that vector comes from the
shared pool, so in a per-frame path pass your own `v` as the third argument, or
release it with `getPool("vector2d").release(v)`.

Pointer events already carry every frame of reference: `gameWorldX`/`gameWorldY`
(world), `gameScreenX`/`gameScreenY` (screen), `gameLocalX`/`gameLocalY`
(relative to the registered region's container) and `gameX`/`gameY`, which is
whichever of world/screen matches the region — screen for a `floating` region,
world otherwise. Use the screen pair for anything that *moves* the camera, or
the drag feeds back on itself.

### In 3D: `Camera3d#worldToScreen`

`worldToLocal` is a 2D camera's offset subtraction — it knows nothing about a
perspective projection. To pin a label, damage number or marker to a point in a
3D scene, project it:

```js
const p = camera.worldToScreen(target);    // a Vector3d; view + projection, divide included
if (p !== null) {                          // null = at or BEHIND the camera
    label.pos.set(p.x, p.y);
}
```

It returns canvas pixels with the origin top-left and **y down**, which is the
engine's own 2D draw space — so the result feeds a `floating` renderable or the
immediate-mode API directly, with no flip.

**Always check for `null`.** A point at or behind the camera (clip `w <= 0`)
has no honest screen position, and projecting it anyway yields a mirrored
coordinate that puts your label on the wrong side of the screen. Skip it.

Do not hand-roll this with `Matrix3d` — the perspective divide and the behind-
camera case are exactly what gets it wrong.

The other way round, a screen point is not a world point under perspective but
a whole line of them (20.16):

```js
const ray = camera.screenToRay(pointer.gameScreenX, pointer.gameScreenY); // a Ray3d
const onFloor = camera.screenToWorld(pointer.gameScreenX, pointer.gameScreenY, FLOOR_Y);
const hit = camera.pick(pointer.gameScreenX, pointer.gameScreenY, app.world);
```

Feed them the **screen** pair (`gameScreenX` / `gameScreenY`), never
`gameWorldX`, which a `Camera3d` can only approximate. `melonjs-3d` covers all
three.

## Pointing a 3D camera

A 2D camera has `roll` and `pitch` alone. A 3D one can be pointed at a target, and
optionally banked at the same time:

```js
camera.lookAt(target);                  // pitch and yaw; roll untouched
camera.lookAt(target, up);              // and bank, where `up` is what should
                                        // appear UP ON SCREEN
camera.setBasis(right, up, forward);    // or pose it from a basis outright
camera.orbit(target, yaw, pitch, distance); // or circle the target, looking
                                        // at it: a model viewer, an overview
```

`orbit` is `lookAt` the other way round: it keeps the angles you give it and
works out the position, so a drag or the wheel turns and zooms by changing the
three numbers. A negative `pitch` looks down, from above. `melonjs-3d` covers
it, with a drag-and-wheel sample.

`up` has no default, so the one-argument form behaves exactly as it always
did. Because this engine renders Y-down, a level horizon is `(0, -1, 0)`.
`setBasis` is the writable counterpart of `getBasis` and takes the camera's
own columns, whose `up` points down the screen: the opposite sense, one
negation apart. See `melonjs-3d` for the full account.

## Secondary cameras

Cameras are first-class — a minimap is a second camera with `autoResize = false`
and an overridden `postDraw`:

```js
this.cameras.set("minimap", new MinimapCamera());
```

A stage's cameras draw in the order they were added, each over the ones before
it, so a full-screen second camera is a layer: a `Camera3d` drawing a 3D
background first, the game's own camera over it, each kept to its part of the
world with `visibilityLayer` / `cullMask` (below). A camera's post effects
apply to what that camera draws: the first camera's pass starts the frame, and
a later camera's is blended over what is already there (20.13 and later;
before, it wiped out the cameras before it).

View state is per camera, not per scene: a `Camera3d` carries its own distance
fog (`setFog`), so a minimap or split-screen view fogs independently of the main
one — and a `Camera2d` never fogs. See `melonjs-3d`.

### What each camera draws: `visibilityLayer` and `cullMask`

Every camera draws the whole world. To keep something off one camera only, put
it on a layer that camera leaves out. A renderable's `visibilityLayer` is the
layers it is on, as bits (1, 2, 4...); a camera's `cullMask` is the layers it
draws. A camera draws a renderable only if the two share a bit:

```js
const PARTICLES = 2;
emitter.visibilityLayer = PARTICLES;   // the particles go on layer 2
minimap.cullMask = ~PARTICLES;         // the minimap draws every layer but 2
```

- By default every renderable is on layer 1 and every camera draws every layer
  (`cullMask` is `-1`), so nothing changes until a game sets one.
- A container left out is left out with everything inside it, however deep:
  set it on an emitter and none of its particles are drawn. The world itself
  obeys it too, and so does what it contains: a child is drawn only if it and
  every container above it share a bit with the camera.
- Particles are on their emitter's layers, and follow a change to them on the
  emitter's next update, so a camera that draws only the emitter's layer draws
  its particles too.
- A renderable on layer `0` is drawn by no camera; a `cullMask` of `0` draws
  nothing.
- It decides drawing only: what a camera leaves out still updates, collides and
  receives pointer events.
- A `Light2d` a camera leaves out, itself or a container it is in, neither
  glows, nor cuts its hole in the darkness, nor lights normal-mapped sprites in
  that camera. A `Light3d` lights the meshes of every camera.
- It adds to the floating rule: a floating renderable is drawn by a secondary
  camera only with `visibleInAllCameras`, and only if the layers match as well.
- On a Tiled object, set it as an `int` custom property named
  `visibilityLayer`.

## Immediate-mode drawing

Inside a custom `draw(renderer)` you can draw shapes directly. Remember the two
renderable rules: read `this.pos`, and zero the anchor.

```js
draw(renderer) {
    renderer.setColor("#ff8800");
    renderer.fillRect(this.pos.x, this.pos.y, this.width, this.height);

    renderer.setColor("#ffffff");
    renderer.lineWidth = 2;                 // property, not setLineWidth()
    renderer.stroke(new Line(0, 0, [/* … */]));
}
```

**The colour's alpha and the global alpha are two things**, as on a 2D
context. A fill or a stroke is drawn at the alpha of `setColor` times
`setGlobalAlpha` (which is where the renderable's opacity comes in), an image at
the global alpha (times the tint) alone, and `getGlobalAlpha()` never moves with
`setColor`. So to fade a translucent shape, lower the global alpha and keep the
colour; folding the colour's alpha into `setGlobalAlpha` as well counts it twice.

**Curves stay round at any scale** (from 20.26): circles, rounded corners and
the curves of a path are drawn as short lines, as many as the pixels they cover
ask for, the current transform and the camera's zoom included. A path keeps the
lines it was built with: scale first, then build it.

**Outlines follow the HTML standard for a 2D context, on every renderer:**

- `lineJoin` is `"miter"` (pointed, the default), `"round"` or `"bevel"`. Before
  20.26 WebGL and WebGPU ignored it, and only rounded the corners of rectangles
  and polygons.
- `miterLimit` (10 by default, 20.26 and later) is how far the tip of a miter may
  be, in half line widths, before the corner is cut flat. Lower it when a sharp
  corner shoots a long point; 2 keeps right angles pointed.
- `setLineDash([10, 6])` dashes every outline, `setLineDash([])` stops it. It is
  not only for lines: before 20.26 WebGL and WebGPU left rectangles, ellipses and
  arcs solid.
- A path that comes back to its start has a corner there once it is closed, with
  `closePath()` (or `Z` in an SVG path).

`lineWidth`, `lineJoin`, `miterLimit`, the colour and the global alpha are all part of what
`save()` / `restore()` keep, and every renderable's `draw()` runs between the
two, so set them freely there: the next renderable gets them back. Set outside
of a renderable, they stay from one frame to the next, until they are changed
again. A value the standard does not take is ignored: a `lineWidth` of 0 (to
draw no outline, leave the call out), an alpha outside of 0 to 1, a dash pattern
with a negative number.

`fillArc` / `strokeArc` read their angles like `CanvasRenderingContext2D.arc`:
an end before the start wraps round (`end + 2π`), and a span of 2π or more in
the arc's own direction is the whole circle. A filled part-circle differs by
backend, though: Canvas closes it with a straight chord, the GPU renderers fill
a pie slice from the centre.

Geometry available: `Rect`, `RoundRect`, `Ellipse`, `Polygon`, `Line`, `Point`
(and a `Bounds`), plus the 3D `Box3d` and `Sphere`, drawn as their footprint
and their circle on the screen plane. `renderer.fill(shape)` and
`renderer.stroke(shape)` take any of them and throw `Invalid geometry for
fill/stroke` for anything else.

### Paths and SVG strings

A shape is drawn at once, or added to a path, and the name says which:

| | at once: `fill` or `stroke` in the name | added to the path: the bare name, as in the HTML standard |
| --- | --- | --- |
| rectangle | `fillRect`, `strokeRect` | `rect` |
| rounded rectangle | `fillRoundRect`, `strokeRoundRect` | `roundRect` |
| arc, circle | `fillArc`, `strokeArc` | `arc` (20.26) |
| ellipse | `fillEllipse`, `strokeEllipse` | `ellipse` (20.26) |
| line | `strokeLine` | `lineTo` |
| corner, curves | | `arcTo`, `quadraticCurveTo`, `bezierCurveTo` |

Use the first for a plain shape. For any other outline, build a path: start it
with `beginPath()`, place the pen with `moveTo()`, add to it, and close it with
`closePath()`. Nothing is drawn until `fill()` or `stroke()` is called with no
argument. Do not call a `fill…` or `stroke…` method while building one: it may
reset the path. Before 20.26, build a path with an arc on `renderer.path2D`.

```js
// a pie: from its center, round, and back to it
renderer.setColor("#4CAF50");
renderer.beginPath();
renderer.moveTo(50, 50);
renderer.arc(50, 50, 40, 0.5, Math.PI * 2 - 0.5);
renderer.closePath();
renderer.fill();
```

An SVG path string goes on the renderer's own `renderer.path2D`, which has the
same methods. Build a path with one or the other, not both: with Canvas, what is
on `path2D` is drawn alone.

```js
renderer.path2D.parseSVGPath("M 50 0 L 100 100 L 0 100 Z");
renderer.fill();
```

- **Every `moveTo`, every `M`, starts a sub-path, and filled, each one after
  the first is a HOLE**: a donut, the counter of an "O". Wind a hole the
  opposite way to the outline, as Canvas fills by the non-zero rule, where a
  hole wound the same way fills in. Draw separate shapes with separate fills.
- **`parseSVGPath` reads absolute commands only** (`M L H V Q C A Z`). A
  lowercase, relative command is read as its absolute twin, so a path
  exported with relative commands comes out scrambled. Export absolute
  coordinates. Before 20.25.1 `H` / `V` took an OFFSET from the pen, not the
  coordinate SVG means.
- **The engine's `Path2D` class is not exported.** `new Path2D()` in a game is
  the browser's own, which `fill()` / `stroke()` refuse as invalid geometry:
  use `renderer.path2D`.

### Gradients

`renderer.createLinearGradient(x0, y0, x1, y1)` and
`renderer.createRadialGradient(x0, y0, r0, x1, y1, r1)` make a `Gradient`, which
`setColor` takes like a color. It fills every shape and path, on every renderer,
and follows the HTML standard for a 2D context:

```js
onActivateEvent() {
    // once: a soft light, of a radius of 100 around the origin
    this.glow = this.parentApp.renderer.createRadialGradient(0, 0, 0, 0, 0, 100);
    this.glow.addColorStop(0, "rgba(255, 220, 140, 1)");
    this.glow.addColorStop(1, "rgba(255, 220, 140, 0)");
}

draw(renderer) {
    // moved and sized by the transform, not by its coordinates
    renderer.translate(this.pos.x, this.pos.y);
    renderer.scale(this.size, this.size);
    renderer.setColor(this.glow);
    renderer.fillRect(-100, -100, 200, 200);
}
```

- **Its coordinates are those of the drawing, not those of the shape**: `(0, 0)`
  is the renderer's current origin, and the current transform applies to it.
- Before the first stop, the color is that of the first stop. After the last
  one, it is that of the last. With no stops, or with two ends that are the
  same, nothing shows.
- A radial gradient paints the cone between its two circles. Past the end circle
  it goes on in its last color: give that one no alpha for a light that ends.
- **Make it once, not in `draw()`.** On WebGL and WebGPU a gradient is painted on
  a small canvas, then drawn as an image. From 20.26 one that does not change,
  over an area that does not change, is painted once; a new one, a stop added or
  another area paints it again. To move, turn, size or fade one, use
  `translate`, `rotate`, `scale` and `setGlobalAlpha`, as above: it is not
  painted again. One made anew each frame still works, for the few that need it.
- **To fade one into another**, such as the sky at dawn into the sky of the day,
  draw both and raise the global alpha of the second, rather than changing stops.
- **It is painted at 256 by 256 pixels at most** there, and stretched. Smooth
  colors do not show it; two stops at the same place, for a hard edge, do.
- Fade to the same color with no alpha (`rgba(255, 220, 140, 0)`), not to
  `transparent`, which is black.
- `gradient.getColorAt(position, color)` reads a color of it, for a tint or a
  light that changes with time.
- Letters take one too: `fillStyle` of `Text`, and of `BitmapText` from 20.26
  (see `melonjs-ui-and-text`).

### Noise

`NoiseTexture2d` generates cellular and simplex noise — including seamless
tiling and `asNormalMap` — so you rarely need to ship noise PNGs.

Two things to get right when one is animated:

- **Drive it yourself.** `update(dt)` advances the time axis and re-bakes; the
  engine never calls it. An `animated: true` texture nobody updates is a still
  image, with no error to say so.
- **Hand consumers the texture, not its canvas.** Re-baking bumps the
  `Texture2d`'s `version`, and that bump is what tells the renderer to
  re-upload. `getTexture()` returns the baked canvas, which carries no version
  — so a mesh given the canvas shows frame one forever.

Set `seamless: true` for anything tiled by UVs past 1, or every repeat carries a
visible seam.

**And it still will not animate on a `Mesh`.** Driving `update(dt)` genuinely
re-bakes the field — the pixels change, the version increments — but the mesh
path does not pick the new copy up, so a 3D surface textured with an animated
noise renders frozen while every counter reports success. Verify with a
checksum of `getTexture()` before concluding the animation is broken; it is the
upload that is missing, not the bake. For a moving 3D surface, scroll the UVs
or move the geometry instead.

## A background color, or a colored rectangle

`ColorLayer` fills the whole canvas with one color, wherever the camera is:
`app.world.addChild(new ColorLayer("background", "#202020"), 0)`.

It is a renderable like any other, so given a size it fills that rectangle
only (20.18): one of the world when it does not float, one of the screen when
it does.

```js
const cave = new ColorLayer("cave", "#1b1026");
cave.floating = false;            // a place in the world, not on the screen
cave.anchorPoint.set(0, 0);       // placed by its top left corner
cave.pos.x = 640;
cave.resize(320, 180);
app.world.addChild(cave, 1);      // its draw order, given as it is added
```

## Clipping and masking

```js
renderer.clipRect(x, y, w, h);        // rectangular clip
renderable.mask = new Ellipse(/* … */);  // shape mask on an object
renderer.setMask(shape);              // the same, for a part of a draw()
renderer.clearMask();
```

A clip is where what it clips is drawn, whatever the camera: zoomed, a minimap,
a 3D view. Turned, or leaning in a 3D view, it is the box around it on WebGL and
WebGPU, and turns with it on Canvas: use a mask for a turned shape.

Masks add up: a child shows where its own mask and those of its containers
overlap, and so does what a `draw()` masks with `setMask()`. `clearMask()` ends
the masks set in that `draw()`, never those of the object or its containers.

Note that a `Container` with `clipping` enabled clips **after** its own
`translate(pos)`, in container-local coordinates — `clipRect(0, 0, width,
height)`. It also silently does nothing unless the container is non-root and has
a finite `width`/`height`: a `Container` built with no explicit size is
`Infinity × Infinity`, and `clipping = true` on it is a no-op.

## Bake once, draw many

When you would otherwise issue hundreds of identical draws every frame, render
them once into a `CanvasRenderTarget` and draw the result:

```js
const rt = new CanvasRenderTarget(width, height, { context: "2d" });
const ctx = rt.context;          // a CanvasRenderingContext2D — draw into it once…
// then draw the backing canvas, not the target object:
renderer.drawImage(rt.canvas, x, y);
// or wrap it: new Sprite(0, 0, { image: rt.canvas })
```

Pass `rt.canvas`, never `rt` — a `CanvasRenderTarget` is a wrapper, not a
drawable, and the engine's own bakes (the particle emitter's default texture)
hand `.canvas` on for exactly that reason.

**Create it once and keep it.** On a GPU backend, once drawn, its texture stays
on the GPU until `rt.destroy(renderer)` frees it: a stage change does not, and
`destroy()` without the renderer frees the canvas but not that copy. A target
made for every level, every restart or every spawned object and never
destroyed leaks one texture each time, so make it once (at module level, say)
and clear it for reuse: `rt.clear()` leaves it transparent, `rt.clear("#202020")`
fills it with a color (20.26). If you paint into it again after it has
been drawn, call `rt.invalidate(renderer)` before the next draw so the GPU copy
is refreshed, whatever draws it: an image, a mesh's texture, a normal map, a
sky, an effect's texture. Before its first draw there is nothing to refresh, so
no call is needed.

This is the sanctioned performance idiom before reaching for a custom shader.

**For a solid fill you do not need a canvas at all.** `Renderer.getWhitePixel()`
is a shared, lazily-created 1x1 white canvas, and stretching it is how you get
a coloured rectangle, a bar, a flat screen overlay, or a blank carrier for an
effect that paints from scratch:

```js
const bar = new Sprite(0, 0, { image: Renderer.getWhitePixel() });
bar.anchorPoint.set(0, 0);
bar.setTint("#39d0ff");
bar.scale(width, height);     // a 1x1 texture, so scale IS the size in pixels
```

It is also the right texture under a `ShaderEffect` whose body ignores the
incoming colour, and it keeps the quad batched with everything else using it.
When you DO need a real canvas, `Renderer.createCanvas(width, height)` is the
engine's allocator, in place of `document.createElement("canvas")`: it works
where there is no document (a Web Worker hands back an `OffscreenCanvas`),
and throws on a zero dimension rather than making a canvas nothing can draw.
On a page it is an `HTMLCanvasElement`; in TypeScript the result is typed as
either, so page-only code that needs the element narrows it with
`as HTMLCanvasElement`. A `Sprite` or a `Sprite3d` takes either as its
`image` (20.19 for the `OffscreenCanvas` in TypeScript).

`renderer.toFrameTexture()` is the related tool for capturing the *current frame*
into a texture for a shader to sample.

## Reading pixels back

To grab what a render target holds, as pixels or as a file:

```js
const pixels = await rt.toImageData();      // ImageData, any backend
const blob   = await rt.toBlob();           // Blob, "image/png" by default
const url    = await rt.toDataURL();        // data: URL string
const bitmap = await rt.toImageBitmap();    // ImageBitmap
```

All four are promises, and that is not decoration. **WebGPU cannot read a
texture back synchronously** — it has to map a buffer, which only completes on
a later tick. So `toImageData()` is the portable readback and the other three
are built on it.

There is also a synchronous `getImageData()` on `CanvasRenderTarget` and
`WebGLRenderTarget`, because those two genuinely can. It is **not** part of the
`RenderTarget` contract and it **throws on a WebGPU target**. Reach for it only
in code that already knows which backend it is on; anything backend-agnostic
should await `toImageData()`.

```js
// fine in canvas-only or WebGL-only code
const data = rt.getImageData(0, 0, w, h);

// the version that works wherever the game runs
const data = await rt.toImageData(0, 0, w, h);
```

## Symptom → cause

| symptom | cause |
|---|---|
| a second camera's post effect wipes out what the first camera drew | before 20.13 a later camera's post-effect pass replaced the whole frame; update, or put the effects on a container instead of the camera |
| under `followRotation` the car drives sideways or down the screen | its picture does not face up at angle 0: turn the picture, not the camera |
| `followRotation` is on and the view does not turn | it follows a vector, which has no rotation, or a `rotationDamping` of 0; pass the renderable to `follow()` |
| under `followRotation` the edge of the map shows in the corners | a turned view reaches half its diagonal every way: add ground round the map |
| `follow()` set but the view never moves | viewport bounds still at renderer size |
| `invalid target for me.Camera2d.follow` | passed `player.pos` — pass the renderable, a `Vector2d` or a `Vector3d` |
| camera drag jumps around | using world (`gameWorldX`) instead of screen (`gameScreenX`) coordinates |
| after a window resize, a camera that follows nothing jumps to the top left of the level | before 20.22 a resize reset the bounds and pulled the camera there before the level set them back: update; bounds of your own are re-applied on `VIEWPORT_ONRESIZE`, not `CANVAS_ONRESIZE`, which runs after the camera has gone back |
| `colorMatrix` does nothing | it is a shader effect — inert on the Canvas renderer |
| a gradient shows one flat color | its coordinates are not those of the shape: they are in the space the shape is drawn in |
| many gradients are slow, in Safari above all | they are painted every frame: made in `draw()`, or drawn over an area that changes. Make them once and move them with the transform |
| custom drawing appears at the origin | `draw()` not reading `this.pos` |
| custom drawing offset by half its size | centred `anchorPoint` not zeroed |
| `setLineWidth` is not a function | it is the `lineWidth` property |
| after a translucent `setColor`, images, later colours and the next renderables come out faded (WebGL / WebGPU) | before 20.13 the colour's alpha leaked into the global alpha; update |
| a translucent colour comes out fainter than asked | its alpha folded into `setGlobalAlpha` as well, so it counts twice |
| a thick path has a notch where it starts and ends | it is not closed: `closePath()` before `stroke()` |
| `fillArc` with the end angle before the start fills the wrong part of the circle (WebGL / WebGPU) | before 20.13 the GPU renderers did not wrap the angles like Canvas; update |
| a minimap's `worldToLocal` / `localToWorld` are off by the level's centring offset | before 20.13 they applied `world.pos`, which a non-default camera does not draw; update |
| clipping in the wrong place inside a container | container clips in local coordinates, after its own translate |
| `container.clipping = true` does nothing | container has no explicit size, so `width`/`height` are `Infinity` |
| baked target draws nothing / throws | passed the `CanvasRenderTarget`, not its `.canvas` |
| `getImageData()` throws on one machine but not another | that one is on the WebGPU renderer, which cannot read back synchronously — `await toImageData()` instead |
| frame rate drops with many static draws | bake into a `CanvasRenderTarget` instead |
| GPU memory grows with every level or restart | a `CanvasRenderTarget` created each time: make one and reuse it, or `destroy(renderer)` the old one |
| a second `shake()` does nothing | one is still running: pass `force` (the fifth argument) to replace it |
| a `Trigger` with `transition: "pixelate"` fades instead | a trigger takes only `"fade"` or `"mask"`; add a `PixelateTransitionEffect` yourself |
| a `Trigger` loads its level with no transition | it needs both `color` and `duration` |
| an image or sprite `MaskEffect` is a plain circle, with a console warning | the shape could not be used: an unknown image name, a compressed texture, a cross-origin image without CORS, a fully transparent image or frame, a destroyed sprite, a renderable that is not a `Sprite`, or a value that is not a shape at all |
| a `MaskEffect` closes on the middle of the screen | it closes on `center`, the screen's centre by default: pass the renderable or point |
| a game seen from above looks flat | `viewport.pitch = 0.5` leans the view back, and an `extrusion` on its sprites gives them a height and a shadow (20.24): see `melonjs-sprites-and-animation` |
| the background shows in the top corners under `pitch` or `followRotation` | the view sees past the map there: more ground round it |
| a 2D camera tilts the other way since 20.24 | a positive `roll` now turns the camera clockwise, as on a `Camera3d`: change its sign |
| zoomed out, the level jumps from one corner of the view to the other, or a small level leaves the middle (before 20.26.0) | the camera saw more than its bounds and had no place to stay | update; on a camera that follows nothing, call `moveTo()` after changing `zoom` |
| a `rotate()` or `scale()` on the camera is lost | `roll` owns the camera's `currentTransform` and rebuilds it; use `roll` and `zoom` |
| an SVG path from an editor comes out scrambled | `parseSVGPath` reads absolute commands only; before 20.25.1 it also read `H` / `V` as offsets from the pen |
| an SVG path with its numbers run together (`10-5`, `20.5.5`) loses points | before 20.20 `parseSVGPath` split numbers on spaces and commas only; upgrade |
| a stroked round rectangle with a large radius (a pill) is scrambled on WebGL or WebGPU | before 20.20 `strokeRoundRect` did not limit the radius to half the shorter side as the fill does; upgrade |
| a hole that starts with a curve is torn open, `arcTo()` loops round a corner to the left, or part of an `ellipse()` is closed by a line | before 20.24 the engine's `Path2D` differed from the browser's there: `renderer.path2D` on every renderer, `renderer.arcTo()` and the curves on WebGL and WebGPU; upgrade |
| a hole in a path fills in, on Canvas only | it is wound the same way as the outline; wind it the opposite way |
| a filled path or polygon misses part of its shape, or fills part of a hole, on WebGL or WebGPU only | before 20.21 the triangulation went wrong on some outlines of over 80 points, and on holes touching each other; upgrade |
| `fill(new Path2D(...))` throws `Invalid geometry for fill/stroke` | that is the browser's `Path2D`; build on `renderer.path2D` and call `fill()` |
| a repainted `CanvasRenderTarget` still shows the old pixels | call `rt.invalidate(renderer)` after painting |
| it still does after `invalidate()` (before 20.23) | only plain 2D images were always refreshed; a mesh, a sky or a normal-mapped sprite on WebGL, an effect's texture, or a tinted image on Canvas was not: update |
| the map, or what is drawn, is not where the pointer or the inspector says under a rolled `Camera2d`; nothing is drawn in the view's corners; nothing rolls on Canvas | fixed in 20.24: `roll` turns the view about its middle, everywhere |
| hairlines between tiles on Canvas under a rolled camera | `app.world.preRender = true` before the level loads |
| a 3D camera should circle a point at a distance, turned by a drag or zoomed by the wheel | `camera.orbit(target, yaw, pitch, distance)` with the three numbers in your own state; see `melonjs-3d` |
| a 3D camera cannot be given an arbitrary up | `Camera3d#lookAt(target, up)` or `setBasis(right, up, forward)`; see `melonjs-3d` |
| particles or effects clutter a minimap | every camera draws everything: put them on their own `visibilityLayer` and leave it out of the minimap's `cullMask` |
| something is missing from one camera only | its `visibilityLayer`, or a container's above it, shares no bit with that camera's `cullMask` |
| a renderable shows in no camera at all | its `visibilityLayer` is `0`, or the world's own layer is left out |

## Related skills

- `melonjs-renderables` — the `draw()` contract and anchors
- `melonjs-3d` — `Camera3d`, which extends `Camera2d` and keeps all of the above
