---
name: melonjs-performance
description: "Use this skill when a melonJS game drops frames, allocates heavily, or needs to scale to many objects. Covers object pooling, draw-call batching, atlases, baking with CanvasRenderTarget, instancing, culling and alwaysUpdate, the debug plugin, and where the real costs are. Triggers on: performance, slow, frame rate, fps, lag, pool, pool.register, pool.pull, batching, draw calls, InstancedMesh, culling, alwaysUpdate, inViewport, CanvasRenderTarget, optimise, profiling, debug plugin, memory, render targets, hdr, autoInstancing, automatic instancing, many meshes."
license: MIT
---

# Performance

## Measure first

Register the debug plugin and read the numbers before changing anything:

```js
import { plugin } from "melonjs";
import { DebugPanelPlugin } from "@melonjs/debug-plugin";

await app.init();
plugin.register(DebugPanelPlugin, "debugPanel");
```

It reports update and draw time, FPS, heap and object counts, and can overlay
collision shapes, bounds, velocities and the broadphase's boxes. Its `#draws` is the
number of the world's direct children drawn this frame, **not** GPU draw
calls. Draw calls are usually the number that matters, and nothing in the
engine counts them: on WebGL, count them the way the `linkProgram` counter
below counts programs, by wrapping `drawElements` and `drawArrays` (and
their `Instanced` forms) on `WebGL2RenderingContext.prototype`.

The panel is the quick check. For which objects the time goes to, and what a
frame asks of the graphics card, `@melonjs/inspector-plugin` has a profiler:
press `I`, then Profiler in the status bar. It graphs update and draw time,
counts draw calls and triangles (WebGL), and its Record button times every
object's `update` and `draw` and lists the classes by cost (`melonjs-plugins`).
To measure a change before and after over a stretch of frames, rather than
one reading, use its `monitor()` (`melonjs-inspector`).

## Batching: the biggest lever

Both GPU backends batch **across textures**, not just within one: the quad
batcher assigns each source image a texture unit and embeds the unit in the
vertex data, so several different images still flush as a single draw. The pool
is finite — the WebGL batcher gets `renderer.maxTextures` units (the
`maxTextures` application setting, `"auto"` = the device limit capped at 32), the
WebGPU batcher eight per segment. Overflow the pool and the batch flushes.

So the goal is not "one image" but "few state changes". What actually ends a
batch:

- **Overflowing the texture-unit pool** — pack sprites into a `TextureAtlas` and
  prefer one large tileset over several small ones, so a screenful of sprites
  fits inside the pool with room to spare.
- **Changing `blendMode`** — `setBlendMode` flushes before it touches GL state.
  Group by blend mode where you can.
- **Switching batcher** — interleaving primitives (`strokeRect`, `fillRect`,
  debug shapes) or meshes between sprites flushes the quad batcher and rebinds.
  Draw all the sprites, then all the primitives.
- **Binding a custom shader** — a `ShaderEffect` on the quad batcher also turns
  multi-texture batching *off* for the duration, dropping you back to one
  texture per draw.

The advanced blend modes are the expensive ones: `overlay`, `difference`,
`hard-light`, `soft-light`, `color-dodge`, `color-burn`, `darken` and `lighten`
cannot be expressed as fixed-function blending, so each such draw is bracketed
on its own — capture the destination, redraw offscreen, composite through a
shader. Right for accents, wrong for hundreds of objects. `normal`, `additive`,
`multiply`, `screen` and `exclusion` are plain fixed-function state and cost
nothing extra.

**Labels are `BitmapText`.** All those of a font share one texture, so they are
drawn together, and new words upload nothing. Each `Text` is a texture of its
own, uploaded again when its words change: good for a prototype, to replace
before the game ships.

## Pooling

Anything spawned frequently — bullets, particles, pickups, damage numbers —
should be pooled rather than allocated:

```js
import { createPool } from "melonjs";

const bulletPool = createPool((x, y) => {
    const instance = new Bullet(x, y);
    return { instance, reset: (x, y) => instance.onResetEvent(x, y) };
});

const b = bulletPool.get(x, y);   // recycled: reset(x, y)
                                  // fresh:    new Bullet(x, y)
world.removeChild(b);             // returns to bulletPool automatically
```

The container returns a child to whichever pool built it, so removal is enough;
you only call `release()` yourself for something that was never added to the
world.

A pool makes an object the first time it runs out. When making one is slow (a
Spine skeleton, a `GLTFModel`), fill the pool while the stage is set up:

```js
const aliens = createPool(() => ({ instance: new Alien() }));
const ready = Array.from({ length: 5 }, () => aliens.get());
ready.forEach((alien) => aliens.release(alien));
```

Shapes, vectors, matrices and colors have a pool already: `getPool("rectangle")`,
`"roundedRectangle"`, `"polygon"`, `"line"`, `"ellipse"`, `"point"`, `"sphere"`,
`"box3d"`, `"capsule3d"`, `"vector2d"` and so on. `clone()` takes the copy from
there, so give it back when done with it, which is what makes the next one
cheap. A shape given to a body goes back by itself when the last body that has it
is destroyed:

```js
import { getPool } from "melonjs";

const area = zone.clone();                 // from getPool("rectangle")
// ...
getPool("rectangle").release(area);        // and never touch `area` again
```

Give what comes and goes a `Container` of its own (`course`, `bullets`): its
children are then exactly what is in play, so clearing it, or looking for what
fell behind, is a loop over `getChildren()` (a copy of it, when removing).

**`me.pool` is the older, string-keyed version and is deprecated since
18.0.0.** `pool.register(name, Class, true)` / `pool.pull(name)` still work and
print a one-off console notice, but a recycled object is no longer returned on
removal, so pooling through it now costs an allocation per spawn. To register a
class so a level can name it, use `registerObjectClass` (named
`registerTiledObjectClass` before 20.18) — that is a separate registry.

Two rules that cause subtle bugs when missed:

- **`onResetEvent` must restore everything the object's lifetime mutates** —
  alpha, tint, scale, animation, velocity. Anything you forget carries into the
  next use, which looks like a random visual glitch.
- **Pooled objects do not fire `onDestroyEvent` on removal.** Removal always
  calls `onDeactivateEvent`, then tries to return the object to the pool that
  built it; only when nothing owns it does it fall through to `destroy()`,
  which is what calls `onDestroyEvent`. So a successfully recycled object never
  sees it. Pair event subscriptions with `onActivateEvent` /
  `onDeactivateEvent` instead, or you leak handlers.

- **`removeChild` is DEFERRED, which breaks a pool you re-lend in the same
  frame.** The removal is queued and runs after the update and draw stack has
  unwound, so an object you remove and immediately hand out again is torn out
  from under its new owner when the queue drains: it vanishes, and the frame
  after that the removal throws `Child is not mine.` Take it out immediately
  instead, keeping the instance alive for reuse:

  ```js
  world.removeChildNow(bullet, true);   // keepalive: do NOT destroy it
  this.freeList.push(bullet);
  ```

  `removeChildNow(child, keepalive)` with `keepalive` true skips the destroy,
  which is what you want for anything you own the lifetime of. This is the
  usual cause of a pooled effect that flickers out one frame after it is
  recycled.

**The engine's own classes are NOT in this pool.** They were registered in it
once, which bought nothing: most had recycling off, so `pool.pull("Sprite")`
was a plain construction behind a string key. The ones worth recycling have
typed pools instead, reached by key and fully typed:

```js
const tween = getPool("tween").get(target);
const label = getPool("text").get(x, y, { font: "Arial", size: 12 });
getPool("text").release(label);          // yours to release, as with particles
```

A recycled label comes back with its **base-class** state reset as well as its
own: `floating`, `blendMode`, `alpha`, `tint`, the transform, the anchor, the
behaviour flags, any mask and any post effect, and `depth` back to 0. The
settings object names none of those, so set them again after `get()`. A pooled
HUD number that is not re-marked `floating` is drawn through the camera, i.e.
somewhere out in the world rather than on the screen, and `addChild(label, z)`
is what gives it its depth back.

`getPool` covers `vector2d`, `vector3d`, `point`, `matrix2d`, `matrix3d`,
`bounds`, `color`, `polygon`, `line`, `rectangle`, `roundedRectangle`,
`ellipse`, `tween`, `particle`, `text`, `colorLayer` and `bitmapTextData`.

`pool.register` still aliases every name you give it under an `me.` prefix,
pointing at the same entry, so `pool.pull("me.Bullet")` resolves identically —
and the same alias reaches the Tiled object factory, which is why a map
authored against melonJS 1.x still finds its classes. Prefer the unprefixed
name in new code; do not "correct" an `me.`-prefixed one, it is not broken.

## `scale()` is multiplicative

A pooled sprite arrives carrying its previous life's transform, and calling
`scale()` each frame compounds. `rotate()` is the same. For absolute values,
reset first:

```js
sprite.currentTransform.identity();
sprite.currentTransform.scale(s, s, 1);
```

**Order matters, and it is the opposite of what reads naturally.**
`Matrix2d.scale` multiplies the matrix ROWS, so it applies AFTER whatever the
matrix already holds. Scale first and then rotate; rotate first and the scale
lands in the rotated frame and SHEARS anything non-uniform:

```js
// correct: a long thin quad, rotated
t.identity();
t.scale(length / texW, width / texH);
t.rotate(angle);

// wrong: the same quad arrives as a parallelogram
t.identity();
t.rotate(angle);
t.scale(length / texW, width / texH);
```

The symptom is a sprite that looks right at 0 and 90 degrees and skews in
between, which reads as a bad texture rather than as a transform bug.

## Culling and update cost

- `Container` recomputes `inViewport` for every child each frame against every
  active camera, and skips both its `draw()` **and** its `update(dt)` when it is
  off-screen. That gate is `inViewport || alwaysUpdate`, and it applies to every
  container in every game, whichever physics you use.
- On top of that, the **built-in physics adapter** gates body integration and
  narrow-phase collision on the same `inViewport || alwaysUpdate` — so an
  off-screen body stops simulating even if something else calls its `update`.
  The planck, matter and Rapier adapters have no such gate: they step the
  whole world regardless of the camera.
- Set `alwaysUpdate = true` on anything that must keep moving off-screen, and
  accept the cost. On many objects it removes the saving entirely.
- `floating = true` does **not** disable culling — it moves the test into screen
  space: a floating renderable is checked against the camera's screen rectangle
  (`0, 0, camera.width, camera.height`) instead of the world view. That is why a
  HUD stays put as the camera moves. `Container.draw` then draws floating
  children unconditionally, but `update()` is still gated, so a floating object
  parked outside the screen rectangle stops updating.

## Bake once, draw many

When you would otherwise issue hundreds of identical draws every frame, render
once into a `CanvasRenderTarget` and draw the result as a single sprite. This is
the sanctioned idiom before reaching for a custom shader — hundreds of draws
collapse to one.

For a group of existing objects, a `Container` does it for you:
`cacheAsTexture = true` draws the children once into a texture and the
container as one quad from then on, until a child changes (WebGL and WebGPU).
See `melonjs-renderables` for what draws it again and what it costs.

## Instancing in 3D

Opaque meshes of one model and one material are drawn as one instanced draw
by themselves, each keeping its own transform, tint and depth sort (setting
`autoInstancing`, on by default). See `melonjs-3d` for what makes two meshes
share a draw.

What that leaves is the per-object cost: each `Mesh` is still updated and
walked on its own. `InstancedMesh` draws one mesh many times as **one**
object. Start with it for scenery that repeats, trees, plants or rocks,
whatever the count: one set for each kind, from a model with one material.
glTF scenes using `EXT_mesh_gpu_instancing` load as an `InstancedMesh`
automatically.

It trades per-object control for that: the set gets ONE depth sort key
and ONE ground shadow, and `removeInstance` swaps the last instance into the
hole so held indices go stale. Scenery always; anything the game removes or
queries one at a time, usually not. See `melonjs-3d` for the decision table.

## Update loops

- **A still screen is drawn as often as a moving one**: the world is drawn
  again after every update, a paused game included, whatever `update(dt)`
  returns. What costs less is less to draw: fewer draws, fewer effects, and
  `state.stop()` rather than `state.pause()` when nothing on the screen has to
  move, which stops the loop.
- Use `dt` for motion rather than assuming a fixed step — the engine already
  paces it, and a fixed assumption breaks on high-refresh displays.
- Move an object in **one** write: `setPosition(x, y, z)`, not `pos.x += …`,
  `pos.y = …` and `depth += …` in turn. Every write to `pos` recomputes the
  object's bounds, so three writes cost three. On 10,000 moving meshes that
  was about a sixth of the frame. For a player, a camera or a few dozen
  objects it is a few microseconds: not worth rewriting code that works.
- Use `timer.setTimeout` / `setInterval`, which are pause-aware. `window` timers
  keep firing behind a pause menu.

## Audio and assets

- `stream: true` on long music tracks plays through a streaming element instead
  of decoding the whole file into memory.
- `preload: false` on music a player may never reach (a boss theme, the
  ending) keeps it out of the initial download: it is fetched and streamed
  when first played.
- `pool` on an audio clip sizes the reuse pool for finished instances — it is
  **not** a concurrency cap.
- Free a level's assets when the player leaves it: load them as a bundle
  (`{ common: [...], level1: [...] }` passed to `loader.preload()`), then
  `loader.unload("level1")` once the next level is in. An asset another loaded
  bundle lists stays; `loader.unloadAll()` drops everything. Either way a
  freed image also frees the GPU texture uploaded from it (since 20.14; before,
  only the loader's reference went), and a shader its program — so an effect
  that outlives a level belongs in a bundle that outlives it, such as
  `common`. See `melonjs-loading-assets`.

## The first frame of a scene is not like the others

A freeze the first time a level appears, and never again, is almost always
**shader linking**, not your scene build. Measure before assuming: procedural
geometry is usually trivial next to it.

Programs are created lazily. The mesh batcher keys a variant on the feature
combination it is asked for (lit, instanced, instance colours, instance data,
fog) and links it on the first draw that needs it — and `compileProgram` calls
`getProgramParameter(LINK_STATUS)` right after `linkProgram`, which blocks until
the driver finishes. That whole cost lands inside one frame.

Since 20.6 the engine's own programs are built during `preload()` instead —
`loader.preload()` calls `renderer.prewarm()` itself, on every call, when the
application's `prewarm` setting is on, which is the default. So on a current
version this is one cause you can rule out before looking further, **unless the
game does not use the preloader at all**, which is the one way to miss it — see `melonjs-loading-assets`.
On WebGL, from 20.26, a browser with `KHR_parallel_shader_compile` (Safari, and
Chrome and Edge on a desktop) is given every link of that warm-up at once and
asked which are done, so it can compile several at a time and the page does not
wait for each in turn; a draw that needs one of them sooner waits for it, as before.
On WebGPU this holds from 20.24.1: before, the engine's pipelines were left to
the scene, which froze for 0.2 to 0.3s on a first visit when fog was turned on
after the level was loaded, or when meshes were drawn as a group. On WebGL each
program is also drawn with once, off the screen, from 20.24.1: a driver only
finishes a program on its first draw, and the first frame of a level froze for
about 0.1s on programs that were already linked. Since 20.10 the
pipelines that depend on the renderable (effects, blend modes, render targets)
are warmed when an effect is attached or a renderable is added to the world, as
long as that happens at least a frame before it is drawn: a pool built at stage
start is covered, an object created and drawn in the same frame is not. Since
20.10.1 a state change also holds the new stage's first frame until what its
`onResetEvent` built is warmed, for at most 1.5s, so the opening frame no longer
compiles them itself: a few milliseconds once the browser has compiled them
before, longer on a first visit. None of this covers the rest of what a first
frame pays for, below.

How to tell them apart, all from the page:

```js
// 1. is it the build, or the draw?  time your own setup
const t0 = performance.now(); buildLevel(); console.log(performance.now() - t0);

// 2. how long is the bad frame?  rAF deltas, not averages
let last = performance.now();
const tick = () => { const n = performance.now();
  if (n - last > 40) console.log("long frame", (n - last).toFixed(0));
  last = n; requestAnimationFrame(tick); };

// 3. is it programs?  count them, and when
const gl = WebGL2RenderingContext.prototype, link = gl.linkProgram;
gl.linkProgram = function (p) { console.count("linkProgram"); return link.call(this, p); };
```

The tell is that the second entry into the same scene is cheap: one measured
case went 852ms of stall (worst frame 479ms) on first entry to 277ms (worst
102ms) on the second.

**Careful with the conclusion, though — "the programs were cached" is the
tempting reading and it is wrong.** Linking the engine's own programs ahead of
that first entry moved the worst frame by about 3ms, measured. So the 575ms was
not program linking: it was everything else the first *submit* pays for — the
driver finishing each program for the draw it is used in, texture residency and
buffer uploads — all of which the second entry finds already done.

That distinction decides which lever to reach for. Linking is what `prewarm`
covers, and since 20.24.1 finishing the programs too; shrinking your shader
count helps both. Textures and geometry only get there early if the scene is
actually **drawn** once beforehand.

Four things follow.

- **Cut the number of programs.** Identical `ShaderEffect`s each link their own,
  so preload one as a `"shader"` asset and share it.
- **Do not ask GL a question in a frame.** `getError`, `getParameter`,
  `getTexParameter`, `getUniformLocation` or `getUniformBlockIndex` in a custom
  batcher waits for everything queued before it. Ask when it is created, and
  keep the answer.
- **Declare effects as assets, not inline**, so the loader can prepare them
  before a scene draws — an inline effect does not exist until the stage that
  builds it runs.
- **Pay what remains behind the loading screen** by drawing the scene once there
  and discarding it (see `melonjs-loading-assets`). Linking is only part of a
  first frame: texture residency and buffer uploads land on the first *submit*,
  and only an actual draw front-loads those. Measure first: since 20.24.1 the
  first frame of most scenes has no freeze left for it to remove.

Do not profile this on a software rasterizer — headless Chromium falls back to
SwiftShader, where the absolute numbers are wildly pessimistic and the JS
profile shows the time as `(program)`, outside JS entirely. Ratios transfer;
milliseconds do not.

## Render targets, and what `hdr` costs

A render target is a canvas-sized GPU surface. The engine allocates them
lazily and only where a multi-pass chain actually needs one, which is worth
knowing before assuming an effect is expensive:

- a renderable with **no** post effects: none
- a renderable with **exactly one** post effect: still none. It takes the
  `customShader` fast path and draws straight into whatever target is already
  bound
- a **camera** with effects: a pair (one capture, one ping-pong intermediate)
- a sprite with **two or more** effects: its own pair

So the first lever is the count, not the cost of any one effect: going from
one effect to two on a sprite is what allocates, not going from a cheap shader
to an expensive one.

`hdr: true` changes the format of that camera pair from 8 bits per channel to
half-float, which is **8 bytes per pixel instead of 4**. At 1920×1080 that is
about 8 MB per target instead of 4 MB, so roughly +8 MB for the pair. With
`antiAlias` on, the capture half is also multisampled and its multisampled
surface takes the same format, so that part doubles too.

Nothing else moves. Sprite chains and the advanced-blend target stay 8-bit
whatever `hdr` says, for a correctness reason rather than a thrifty one: their
final blit composites with `ONE_MINUS_SRC_ALPHA`, and additive blending
accumulates alpha past 1 in a float target, which would turn that factor
negative and subtract the backdrop.

**With `hdr` off, nothing changes at all** — every target keeps the 8-bit
attachment it has always had, and a game that never adds a camera post-effect
allocates no render targets in the first place. The setting costs nothing
until something is actually using it.

```js
// what you actually got, which is not always what you asked for
if (app.renderer.supportsHDR === false) { /* grade for a chain that clamps */ }
```

## Phones: turn anti-aliasing off in a heavy 3D scene

A game can start at 60 frames a second on a phone and lose them once the phone
is hot, so play for a few minutes before calling it fast enough. In a 3D scene
with post effects, `antiAlias: true` can be most of what the graphics chip does
for a frame, above all in Safari:

```js
import { Application, Camera3d, device } from "melonjs";

const app = new Application(1280, 720, {
	cameraClass: Camera3d,
	antiAlias: !device.isMobile,
	textureFilter: "linear", // or the textures turn blocky with it
});
```

The price is jagged edges, and a frame stretched to the screen with hard edges:
see "A 3D setup" in `melonjs-display-and-scaling`. `textureFilter: "linear"`
keeps the textures of the models smooth, mipmaps included.

Lowering the shaders' precision (`highPrecisionShader: false`, WebGL only) is
rarely worth it: an iPhone draws a heavy 3D scene no faster with it. Measure on
the phone you do it for before keeping it, and see "Precision" in
`melonjs-effects-and-shaders` for what it rounds.

Then cut the triangles: a small plant repeated fifty times rarely needs more
than a few hundred.

## Where the costs actually are

In rough order for a typical 2D game:

1. Draw calls — fix with atlases and fewer tilesets
2. Overdraw from large blended sprites
3. Per-frame allocation — fix with pooling
4. `alwaysUpdate` on objects that do not need it
5. The engine itself, which is rarely the problem

## Symptom → cause

| symptom | cause |
|---|---|
| the game stops updating for good after a long hitch, or freezes on the first frame of a new state, while `requestAnimationFrame` keeps running (20.12 and 20.13) | one update slower than ten frames made the next step need more saved time than the loop keeps: update |
| high draw-call count | the texture-unit pool overflows, or primitives/meshes are interleaved with sprites |
| frame time grows with the number of moving objects, `updateBounds` near the top of a profile | each object's `pos` is written one axis at a time: move it with one `setPosition(x, y, z)` |
| one draw call per mesh for many copies of a model | they differ in material or texture image object, or are transparent, `depthTest: false` or hosting an effect (see `melonjs-3d`) |
| draw calls jump when one effect is enabled | a custom shader on the quad batcher disables multi-texture batching |
| frame time spikes and GC pauses | allocating per frame instead of pooling |
| a recycled object looks wrong | `onResetEvent` does not restore every mutated property |
| sprite grows every frame | `scale()` is multiplicative — reset the transform |
| off-screen enemies stop moving | `update()` and built-in physics both gate on `inViewport`; set `alwaysUpdate` |
| a HUD element vanishes | `floating` is culled against the screen rect, and it sits outside it |
| everything updates even when idle | `update()` returning `true` unconditionally |
| 60 fps on a phone at first, less after a while | it gets hot and slows itself down: less work per frame, starting with `antiAlias` in 3D (see "Phones") |
| memory grows with long music | missing `stream: true` |
| a frame is slow while many labels change or fly | each `Text` is painted and uploaded again: use `BitmapText` |
| memory grows on Safari while a score counts | a `Text` in a web font that changes often: use a `BitmapText` (see `melonjs-ui-and-text`) |
| slow only on some machines | Canvas fallback — no GPU tilemap path |
| a freeze the first time a level shows, never again | shader variants linking on first draw — warm them behind the loading screen |
| a freeze the first time an effect appears mid-play (a shield, a hit flash) | the effect attached in the same frame it is drawn — attach it when the pool is built, so the warm-up has a frame to finish |
| the same scene stutters once per entry | a derived texture rebuilt per stage: the texture cache keys on the image object, so each rebuild is a new upload |
| steady movement stutters while the frame rate reads 60 | not a cost: frame-time jitter gives a frame no update and the next two; set `syncToDisplay: true` (see `melonjs-display-and-scaling`) |

## Related skills

- `melonjs-sprites-and-animation` — atlases and pooling in detail
- `melonjs-renderer-backends` — why performance differs per machine
- `melonjs-3d` — `InstancedMesh`
