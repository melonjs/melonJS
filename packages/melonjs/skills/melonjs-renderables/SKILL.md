---
name: melonjs-renderables
description: "Use this skill when subclassing Renderable, writing a custom draw() method, handling pointer or click events on game objects, applying post effects and shaders, or controlling draw order. Covers the pos-relative draw contract, isKinematic and input, addPostEffect vs the deprecated shader property, z-ordering, y-sorting with sortOn and sortOffset, Container clipping, and cacheAsTexture. Triggers on: Tween, easing, animate, Renderable, extends Renderable, draw(, update(, isKinematic, pointerEvent, registerPointerEvent, onClick, addPostEffect, removePostEffect, ShaderEffect, addChild, z-order, sortOn, sortOffset, autoSort, clipping, clipContains, cacheAsTexture, invalidateCache, anchorPoint, floating."
license: MIT
---

# Renderables, input and effects

> Subclassing `Renderable`, custom drawing, receiving pointer events, and
> applying post effects — with the traps that produce silently wrong output
> rather than an error.

Everything here is a **silent failure**: the code runs, nothing throws, and the
result is wrong. Those are the cases worth memorising, because nothing in the
type signatures warns you.

## 1. A custom `draw()` must position itself from `this.pos`

The renderer is **not** pre-translated to the renderable's position when `draw()`
is called. `Container.draw` translates by the *container's* own `pos` and then
calls `child.preDraw` / `draw` / `postDraw`; `preDraw` never translates by the
child's `pos`. Read `this.pos` and draw relative to it.

```js
class Marker extends Renderable {
    draw(renderer) {
        // ✗ draws at the parent container's origin, not at the marker
        renderer.fillRect(0, 0, this.width, this.height);

        // ✓
        renderer.fillRect(this.pos.x, this.pos.y, this.width, this.height);
    }
}
```

The symptom is an object that renders correctly at position (0, 0) and appears
stuck at the top-left as soon as you move it.

**Zero the anchor in custom-draw renderables.** `preDraw` does not translate to
`pos`, but it *does* apply the anchor offset `(-width * anchorPoint.x,
-height * anchorPoint.y)`. With the default centred anchor, drawing at
`this.pos` therefore lands half a size off:

```js
constructor(x, y, w, h) {
    super(x, y, w, h);
    this.anchorPoint.set(0, 0);   // ← or every custom draw is offset by -w/2, -h/2
}
```

## 2. `isKinematic` must be `false` to receive input or collisions

`Renderable.isKinematic` **defaults to `true`**, which means *"physics collision
and input events will not impact this renderable"*. A kinematic renderable is
skipped by the pointer-event dispatcher entirely.

```js
class Button extends Renderable {
    constructor(x, y) {
        super(x, y, 100, 40);
        this.isKinematic = false;          // ← required, or clicks never arrive
        input.registerPointerEvent("pointerdown", this, () => { /* … */ });
    }
}
```

The symptom is a handler that is registered, looks correct, and never fires.

Note that `Container`, `Camera2d`, `Draggable`, `DraggableSprite`, `DropTarget` and the `UI*`
elements set it to `false` for you, and so does giving a renderable a body (a
`bodyDef`, on every physics adapter, or a `Body`, which covers `Entity`) — so a
plain `Renderable` or `Sprite` subclass with no body is the case that catches
people. Before melonJS 20.14, matter-adapter 1.6.0 and planck-adapter 1.7.0,
only the built-in adapter cleared it: under matter or planck a renderable with
a `bodyDef` stayed kinematic and missed pointer events.

The same flag has a second, less obvious effect: it is also the opt-in to the
world **broadphase**. It skips any child with
`isKinematic === true`, so body-less objects you want `adapter.queryAABB` /
`querySphere` to find need `isKinematic = false` as well. That is the built-in
adapter; the `queryAABB` of matter, planck and Rapier only ever returns
renderables with a body. The builtin
narrowphase likewise requires *both* partners to be non-kinematic.

## 3. Draw order: only `addChild(child, z)` works

There are three separate traps here and they compound.

```js
world.addChild(sprite, 10);   // ✓ the only reliable form
```

1. **`renderable.z` does not exist.** There is no `z` accessor anywhere on
   `Renderable` (nor on `Rect`/`Polygon` above it) — only `depth`, which proxies
   `pos.z`, and the container's default `sortOn: "z"` comparator reads `pos.z`.
   Writing `sprite.z = 100` creates an inert property that nothing reads: a
   HUD that sets `this.z = Number.POSITIVE_INFINITY` draws on top only if it
   happens to be added last. (A `z` key in a `Sprite`/`ImageLayer` *settings*
   object is a different thing and is real — it assigns `pos.z` in the
   constructor — but trap 2 then overwrites it.)
2. **Setting `depth` *before* `addChild` is overwritten.** With `autoDepth` on
   (the default), `addChild` without an explicit `z` assigns
   `child.pos.z = children.length` after the push, discarding whatever you set.
3. **Setting `depth` *after* `addChild` does not reorder.** A `"z"` sort runs
   when a child is added (`autoSort`, deferred to the next tick), not when
   `pos.z` changes. If you must change it later, call `container.sort()`
   yourself, or use `moveToTop` / `moveUp` / `moveDown` / `moveToBottom`, which
   reorder the children themselves. (An `"x"` / `"y"` sort is different: see
   below.)

### Sorting on `"y"` (or `"x"`), and `sortOffset`

A container with `sortOn = "y"` draws its children from the smallest `pos.y` to
the largest, so whatever is lower on screen covers what is above it (top-down and
isometric games). `"x"` does the same along x. A different `pos.z` still decides
first, so keep the children that should interleave at one z.

- **Moving a child re-sorts by itself.** With `autoSort` on (the default), the
  container checks its order at the end of every update, after physics and the
  children's own updates, and re-sorts when anything is out of place: a walking
  character needs no `sort()` call. A frame where nothing moved costs one pass
  over the children and does not cause a redraw. Turn `autoSort` off to keep
  the children in the order you put them.
- **It follows the view when it is turned** (20.24): under a `Camera2d` with a
  `roll` or `followRotation`, `"y"` is down the screen and `"x"` across it, so
  what is lower on the screen still covers what is behind it. A container that
  floats (a HUD) keeps its own axes.
- **Ties keep insertion order, and the child added LAST is drawn BEHIND.** A
  torch placed at its wall's exact position disappears behind the wall.

`sortOffset` changes the ORDER only, never where anything is: the child is lined
up as if it stood that many pixels lower (positive) or higher (negative), and is
drawn exactly where it was. Use it when `pos` is not the point to sort by:

```js
torch.sortOffset = 1;                        // win the tie with the wall it hangs on
dust.sortOffset = door.pos.y - dust.pos.y;   // an emitter's pos is the top of its
                                             // spawn area: line it up with the door
prop.sortOffset = prop.height;               // sort by the bottom of the image
```

A container that keeps itself sorted picks a change up at its next update (with
`autoSort` off, call its `sort()`). `"z"` and `"depth"` sorting ignore it. It must be a finite number (a string
or `NaN` throws, rather than scrambling every sibling), and a pooled renderable
starts again at `0`.

The exception: under `Camera3d` the world's `sortOn` is `"depth"`, and the
camera calls `container.sortNow(true)` every frame. Note that mode does **not**
sort by `pos.z` as a layer index — it sorts by squared distance from the camera
in world space (nearest first in the array, painted far→near). So changing
`depth` does reorder there, but as a position change, not as a layer number.

```js
// ✗ overwritten by autoDepth
sprite.depth = 10;
world.addChild(sprite);

// ✗ no resort happens (except under Camera3d)
world.addChild(sprite);
sprite.depth = 10;

// ✓
world.addChild(sprite, 10);
```

## 4. `removePostEffect()` destroys the effect

To disable an effect temporarily, toggle it. Removing it frees its GPU
resources and leaves you holding a dead object.

```js
// ✗ effect is destroyed; re-adding it will not work
sprite.removePostEffect(effect);

// ✓
effect.enabled = false;
```

Exception worth knowing: an effect with `effect.shared === true` opts out of
auto-destroy, because it is reused across renderables.

Use `addPostEffect()` / `getPostEffect()` / `removePostEffect()`. Assigning
`renderable.shader = …` is deprecated since 19.2.0.

Post effects need a programmable pipeline. A `ShaderEffect` constructed against
the Canvas renderer (`renderer.shaderLanguage === null`) stays at
`enabled === false` and no-ops every method rather than throwing — and
`beginPostEffect` filters disabled effects out. The first one logs a warning,
the rest stay quiet, so a decorative effect needs no renderer check. Since `video.AUTO` picks the
backend at runtime, an effect that works on your machine may do nothing on
another.

## 5. Opacity cascades; `setChildsProperty` assigns

`alpha` composes down the tree. Fading a container fades everything inside
it, and the values multiply — a child at `0.5` inside a parent at `0.5` draws
at `0.25`. Each renderable keeps its own value; the composition happens at
draw time and is undone when the renderable is finished.

```js
model.alpha = 0.3;                             // fades the whole rig
container.setChildsProperty("alpha", 0.3, true); // REWRITES each child's alpha
```

The two are not interchangeable. `setChildsProperty` is a bulk assignment: it
changes what the children *are*, so their own `alpha` now reads `0.3` and
stays that way after the container goes back to full. Reach for it when you
mean to change the children, and for `alpha` when you mean to fade a subtree.

Do not assign alpha down a hierarchy by hand. The renderer composes it as it
walks the tree, so setting it at more than one level multiplies: in a rig
nested three deep, `0.3` applied at every level lands parts on `0.3`, `0.09`
and `0.027` depending where they sit. The symptom does not look like an
opacity problem — a model whose parts hold *different* opacities, and which
appears to change opacity as it turns, because turning changes which parts
face the camera.

A useful consequence: a `GLTFModel` is a `Container`, so `model.alpha` fades
every part of a loaded rig — which is what you want for a ghost, a fade-in,
or a reflection.

## 6. `Vector3d.set(x, y)` silently zeroes `z`

```js
v.set(10, 20);        // z becomes 0, not "unchanged"
v.set(10, 20, v.z);   // keep it
```

`pos` is an `ObservableVector3d`, whose `set(x = 0, y = 0, z = 0)` does the same
— so `this.pos.set(x, y)` wipes the object's depth.

`Renderable#setPosition(x, y, z?)` is the renderable-level form and does not:
omit `z` and the depth is left exactly as it was. Reach for it whenever you
are moving an object rather than editing a vector, and keep `v.set(x, y, v.z)`
for the vector itself.

## 7. A settings key the class never reads is silently ignored

A settings object is a plain literal: nothing rejects a key, so a name that
belongs somewhere else does nothing at all and says nothing about it.

```js
// WRONG — only the RENDERER reads a `blendMode` setting, never a renderable
const glow = new Sprite3d(x, y, { image: "sun", blendMode: "additive" });

// right: it is a property
glow.blendMode = "additive";
```

The same shape catches `transparent` on a `GLTFModel` (its parts carry it —
`model.setChildsProperty("transparent", true, true)`) and any `Mesh` setting
handed to a class that forwards only a curated subset. If a visual option
appears to do nothing, check whether the class actually reads it before
tuning the value.

## 8. `isRenderable` does not hide anything

It gates `updateBounds`, not drawing. Setting it `false` leaves the object on
screen and merely stops its bounds tracking, which is worse than doing nothing.

```js
sprite.isRenderable = false;   // WRONG — still drawn, bounds now stale
sprite.alpha = 0;              // hides it
```

Use `alpha` for a blink, or remove the child for a long absence.

## A mask belongs to you, not to the renderable

`renderable.mask` takes a shape you created, and `destroy()` releases the
reference without recycling it: the same instance may still be masking
something else, so the engine has no claim on it. If you pool masks, release
them yourself.

Before 20.7.0 `destroy()` tried to recycle it and **threw** for every type
`mask` accepts, because it used the legacy name-keyed pool and no geometry
class is registered there. It failed mid-teardown, so a masked renderable
could not be destroyed or removed without keepalive at all.

## A group that seldom changes: `cacheAsTexture`

A container with `cacheAsTexture = true` draws its children **once** into a
texture, then itself as one quad (WebGL and WebGPU). Use it for a subtree of
many objects that rarely change: a panel of sprites and labels, a static group
of props.

```js
const panel = new Container(16, 16, 320, 240);   // the size is the texture's
panel.cacheAsTexture = true;

icon.alpha = 0.5;             // a change made outside the child's update()
panel.invalidateCache();      // ...has to be announced
```

- **Free:** scrolling or zooming the camera, and moving, scaling, rotating or
  fading the container. The same texture is drawn.
- **Drawn again, on the next draw:** a child added, removed or reordered; a
  child whose `update()` returns `true`; the container resized. Anything else
  needs `invalidateCache()`: a property set from outside (`alpha`, `mask`,
  `blendMode`), a change made while the game is paused, or a child whose
  `update()` returns `false`.
- **Its sharpness is that of the moment it is drawn:** the scale the container
  has on the screen then, camera zoom included, never below 1. One that grows
  a lot afterwards looks soft until a child changes: call `invalidateCache()`
  after a big change of scale, not during one.
- **Costs more than no cache:** a subtree that changes every frame (an
  animated sprite, a moving child). Cache the static part, keep what moves in
  a container beside it.
- The texture covers the container's rectangle: give it a size, or set
  `enableChildBoundsUpdate`. What a child draws outside is cut.

It is not pixel-identical to the plain container in four cases: scaled or
rotated it shows the texture resampled, like a sprite; faded, it fades as one
picture, so overlapping children do not show through each other; a child's
`blendMode` blends with its siblings only; and the texture is not in the world
of the camera (a normal-mapped sprite is drawn without its lights, an extruded
one keeps the sides it had, a post effect that reads the screen reads the
texture).

The children are drawn one by one, as without the flag, with the Canvas
renderer, for a container with no bounds, for one larger than
`renderer.maxTextureSize` at a scale of 1, with a `floating` child or a tile layer anywhere
below (a tile layer has its own `preRender`), under a `Camera3d`, and by a
second camera with another `cullMask`. Clipping, masks,
post effects and cached containers inside it all work: they are drawn into the
texture. Pointer events still test the children.

## Update and draw

```js
class Enemy extends Renderable {
    update(dt) {
        this.pos.x += this.speed * (dt / 1000);
        return true;                       // ← true means "I changed"
    }
    draw(renderer) { /* … */ }
}
```

`update()` returns a boolean meaning *"this object changed"*, which the parent
accumulates into the container's `isDirty`. The base implementation returns
`this.isDirty`, so `return super.update(dt)` is the other correct ending.

It does not decide what is drawn: with a camera on it, the world is drawn again
after every update, changed or not, paused or not. So an animated shader needs
nothing reported, a still screen costs as much to draw as a moving one, and an
object that looks frozen is not being updated (see below), whatever it returns.

`update()` is only called when `obj.inViewport === true` or
`obj.alwaysUpdate === true`. An off-screen object with the default
`alwaysUpdate = false` does not tick at all.

A `Container` is culled by its own bounds, which do not follow its children
unless it has a size of its own (`resize`) or `enableChildBoundsUpdate` is on.
With the flag, the bounds are the children's union, re-measured on every update
and, while the group is off screen, before each culling check — so a squad that
walks back into view is drawn again.

`clipping = true` crops a container's children to its own rectangle, so it
needs a size of its own: a sizeless container (the default) does not clip.
Since 20.13 the pointer skips a child where it is cropped away, and
`container.clipContains(x, y)` tells whether the container shows its children
at a point (screen pixels for a floating one). A clip inside a clip shows
their overlap, on WebGL and WebGPU as on Canvas.

## Turning: `rotate` adds, `lookAt` sets

`rotate(angle)` adds to the turn a renderable has. `lookAt(target)` turns its
right side, where an angle of 0 points, toward a renderable or a position in the
world, whichever way it was turned before, and keeps its scale:

```js
update(dt) {
    this.lookAt(player);      // a turret, drawn pointing right
    return true;
}
```

Before 20.23 each call added to the last, so it only worked once: reset
`currentTransform` first there. A 3D model has its own `lookAt` and a `yaw`, see
`melonjs-3d`. Neither turns a physics body: use the body's own angle for that.

## Anchors and floating

- `anchorPoint` defaults to centre `(0.5, 0.5)` on `Renderable`, but `Container`
  forces `(0, 0)`. Mixing them up shifts children by half their size.
- `floating = true` pins a renderable to the screen rather than the world, which
  is what you want for HUD elements. It opts the object out of camera transforms
  and out of ancestor position accumulation.
- `visibilityLayer` decides which cameras draw a renderable: a camera draws it
  only if it shares a bit with the camera's `cullMask` (every camera, by
  default). See `melonjs-camera-and-drawing` for keeping something off a
  minimap.

## Prefer built-in features

Before writing custom `draw()` code, check whether the engine already covers it —
`ParticleEmitter`, `Tween`, the `ShaderEffect` presets, the UI widgets
(`UITextButton`, `UISpriteElement`, `UIPanel`, `ProgressBar` and the rest, see
`melonjs-ui-and-text`), `NineSliceSprite`, the physics adapters, and the Tiled
tilemap renderers all exist.
Hand-rolled equivalents miss the batching and the multi-backend support.

## Symptom → cause

| symptom | cause |
|---|---|
| TypeScript: "Class 'Hero' incorrectly extends base class 'Sprite'", `update` is protected but public in `Sprite` | since 20.24 `update()` is public on `Sprite` and `GLTFModel`, as on `Renderable`: write `override update(dt)`, without `protected` |
| something that calls `lookAt` each frame spins (before 20.23) | each call added to the last: update, or reset `currentTransform` first |
| object draws at its parent's origin, ignores its position | `draw()` not reading `this.pos` |
| pointer handler registered but never fires | `isKinematic` left at its `true` default |
| wrong draw order | anything other than `addChild(child, z)` — see section 3 |
| `me.pool: object ... cannot be recycled` while destroying | a mask on a renderable, before 20.7.0 |
| effect cannot be re-enabled after removal | `removePostEffect()` destroyed it |
| effect silently does nothing | running on the Canvas renderer |
| object appears frozen while its state changes | `update()` not returning `true` |
| off-screen object never ticks | `update()` is gated on `inViewport` — set `alwaysUpdate = true` |
| a group of moving children vanishes once they leave where they started | a sizeless container's bounds did not follow its children: give it a size, or `enableChildBoundsUpdate` (which only followed them from 20.13.0) |
| custom draw offset by half the size | centred `anchorPoint` default not zeroed |
| spatial query never finds an object | `isKinematic` left `true` — not in the broadphase |
| `z` unexpectedly 0 after a `set` | `Vector3d.set(x, y)` defaults `z` to 0 — `setPosition(x, y)` on the renderable leaves the depth alone |
| a settings option appears to do nothing | the class never reads that key — see section 7 |
| `isRenderable = false` did not hide the object | it gates bounds, not drawing — use `alpha` |
| `clipping = true` crops nothing | the container has no size of its own: give it one (`resize`) |
| a child cropped out of a clipping container still takes clicks where it is hidden | before 20.13 the pointer ignored the clip: update |
| a `cacheAsTexture` container shows an old picture after a child changed | the change was made outside the child's `update()`, or it returned `false`: call `invalidateCache()` |
| `cacheAsTexture` made the frame slower | a child changes every frame, so the texture is drawn every frame: move it out of the cached container |
| a `cacheAsTexture` container is blurry when scaled up, or a child is cut at its edge | the texture is made at the scale the container had when its children were last drawn, and covers its rectangle: call `invalidateCache()` once it has its new scale, and size the container to its content |
| the debug panel's hitboxes do not show, or stay, in a `cacheAsTexture` container | they are drawn with each child, into the texture: they follow the next redraw (`invalidateCache()`) |
| `cacheAsTexture` changes nothing | the Canvas renderer, a container with no size, a `floating` child or a tile layer below it, or a `Camera3d`: the children are drawn as usual |

## Related skills
- `melonjs-scenes-and-state` — `Tween` and the easing families, for animating any of this

- `melonjs-getting-started` — Application lifecycle and the scene graph
- `melonjs-ui-and-text` — the UI widgets, before drawing your own
- `melonjs-20-migration` — the deprecated `shader` property and other pre-20 APIs
