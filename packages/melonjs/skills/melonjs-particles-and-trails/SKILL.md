---
name: melonjs-particles-and-trails
description: "Use this skill for particle effects and motion trails in melonJS — ParticleEmitter configuration, burst versus stream emission, the referenceSpace frame of reference introduced in 20.2, 3D particle motion through elevation and minSpread/maxSpread in 20.8, and the Trail renderable. Covers the emitter that silently does nothing until you call an emit method. Triggers on: Trail3d, ribbon, exhaust trail, speed streak, ski track, tyre mark, ribbonNormal, textured trail, textureMode, setTexture, ParticleEmitter, particles, particle editor, tune particles, spawn depth, volume, burstParticles, streamParticles, stopStream, autoDestroyOnComplete, onComplete, sprite sheet particles, framewidth, randomFrame, cone, sphere, referenceSpace, ParticleEmitterSettings, elevation, minSpread, maxSpread, spawn area, Trail, explosion, smoke, sparks, debris, ring, exhaust, emitter, tintOverLife, colour over life, color over life, flame, fire."
license: MIT
---

# Particles and trails

## An emitter does nothing until you tell it to emit

Adding a `ParticleEmitter` to the world is not enough. Nothing appears, and
nothing warns you.

```js
const emitter = new ParticleEmitter(x, y, {
    image: "spark",                       // the name it was loaded under
    totalParticles: 60,
    speed: 4,
    minLife: 200, maxLife: 800,
});

world.addChild(emitter);
emitter.streamParticles();     // continuous — or:
emitter.burstParticles();      // one shot
```

`streamParticles(ms)` takes an optional run time; without one it uses the
`duration` setting, which defaults to `Infinity` — a stream runs until
`stopStream()`. `burstParticles(n)` launches `n`, or `totalParticles`.

Without an `image`, particles are white squares of `textureSize` pixels (8 by
default), coloured by `tint`. Every such emitter draws the renderer's one
shared white pixel, stretched, so an emitter per explosion or a `reset()` on
every tweak costs no texture.

## Tuning an effect: the Particle Editor

Settings are easier to find by eye than by reasoning. The
[Particle Editor](https://melonjs.github.io/melonJS/examples/particle-editor/)
runs one emitter live, with every setting on a slider, from a preset (fire,
smoke, rain, explosions, 3D bursts and rings…), a built-in texture or a sprite
(sheet) of your own, under a 2D camera or an orbiting 3D one. It writes out the
matching `new ParticleEmitter(...)` call, listing only what differs from the
defaults, and the same settings as JSON, in the emitter's own units, to load at
run time:

```js
// preloaded with { name: "smoke-fx", type: "json", src: "data/fx/smoke.json" }
const effect = loader.getJSON("smoke-fx");
const emitter = new ParticleEmitter(x, y, {
    ...effect.settings,
    // no `image` for the plain square
    ...(effect.image ? { image: effect.image } : {}),
});
```

Point a user there when they are tuning numbers by trial and error.

`image` takes a loaded image's name since 20.23; before, it needed the image
itself, `loader.getImage("spark")`, which still works.

It covers every setting that changes how one emitter looks, but not:

- **Layered effects.** It shows one emitter at a time. A campfire (flames,
  sparks, smoke) or an explosion (flash, debris, smoke) is several emitters
  at the same spot: tune each in the editor, then add them side by side,
  the one drawn on top last (or with a higher `z`).
- **Trails.** `Trail` and `Trail3d` are separate renderables; see below.
- **Code-only settings.** `onComplete`, `autoDestroyOnComplete`,
  `accurateBounds` (deprecated since 20.2, and does nothing), and a
  `Container` as `referenceSpace` (it offers
  `"local"` and `"world"`). `textureAdditive` is left out: `blendMode`
  replaces it.
- **Changes at run time.** Calling `burstParticles()` when something
  happens, or assigning `emitter.blendMode` while particles are alive, is
  game code. Its "moving emitter" option previews the common case: an
  emitter attached to something that moves.

## Sprite-sheet particles

Use `framewidth` and `frameheight` (the same names as on `Sprite`) to divide
`image` into a regular grid. Each omitted dimension defaults to that of the
image. Frames are numbered from zero left-to-right, then top-to-bottom; only
whole cells count, so partial cells along the right/bottom edges are ignored.
Margins and spacing are not supported.

```js
const explosion = new ParticleEmitter(x, y, {
    image: "explosion-sheet",
    framewidth: 32, frameheight: 32,
    frames: [0, 1, 2, 3],
    minLife: 400, maxLife: 800,
});
world.addChild(explosion);
explosion.burstParticles();
```

Omit `frames` to use every cell. Each particle traverses the sequence once
over its own lifetime, with equal time for each entry; repeated indices hold
a frame longer. Existing scale, opacity and rotation still apply. Bounds and
the rotation pivot use one frame's dimensions, rather than the whole sheet.

Set `randomFrame: true` for debris: a particle chooses one entry at birth and
keeps it until it dies. Different frames share the same image and GPU batch.
Without sheet settings, particles still draw the whole image as before, and
that includes `randomFrame` on its own: it needs a grid to choose from, so
pair it with `framewidth`/`frameheight` or it does nothing.

Note the variety is in SHAPE, not colour. `tint` belongs to the emitter, so
every particle from one emitter is tinted alike however many frames it picks
between. For a colour that changes over each particle's life, use
`tintOverLife` (below) rather than drawing one frame per colour.

Frame dimensions must be positive integers that fit inside the image, and an
explicit `frames` sequence must be nonempty and contain valid integer indices.
Invalid configurations throw `RangeError` before changing an emitter during
`reset()`. The frame sequence is copied on construction/reset; resetting changes
only future particles, so ones already alive finish with their original image,
frame size and sequence.

## Colour over life: `tintOverLife`

`tintOverLife` is the list of tints a particle takes over its life: the first at
birth, the last at the end, evenly spaced and blended in between. Give as many
CSS colours as you like (repeat one to hold it longer); it replaces `tint`.

```js
// a flame: white hot, then orange, then deep red as it rises and dies
const flame = new ParticleEmitter(x, y, {
    image: softDot,                     // a white texture takes the tints as they are
    tintOverLife: ["#fff3b0", "#ffc455", "#ff8a26", "#e45414", "#a0280c"],
    textureAdditive: true,
});
```

- **Colour only.** Opacity is still the built-in fade over the particle's life;
  the alpha of a colour in the list is ignored. On an additive emitter, a darker
  colour is a dimmer particle, so fold a "fainter" step into the colour itself.
- **32 steps.** However many colours, the blend is taken in 32 steps, the same on
  every renderer: a particle changes colour at most 32 times. That matters on
  Canvas, which keeps a tinted copy of the texture for every colour it is asked
  to draw: 32 at most per texture.
- **Author the texture white.** `tint` multiplies, so a coloured texture muddies
  every step.
- It works alongside sprite-sheet `frames` (one picks the image, the other the
  colour), and a list that is empty, not an array, or holds a non-string throws a
  `TypeError` from the constructor or `reset()`, which then leaves the emitter as
  it was. The list is copied: change it through `reset()`.

## Where particles are born

`width` and `height` are the spawn AREA, and both default to `1` — so by
default every particle launches from the same pixel. That is fine for a
fountain and wrong for an explosion: additive sprites piled on one point clip
all three channels there however well they are tinted, so a burst reads as one
bright flash rather than as debris.

Give it the size of whatever broke. The constructor centres the area on the
point it is given, so pass the centre of the source:

```js
const area = radius * 2;
const emitter = new ParticleEmitter(x, y, { width: area, height: area });
```

After that, `pos` is the area's top-left corner, as on any renderable. To move
the emitter to a new source later, offset by half, or the burst sits down and
to the right of it:

```js
emitter.pos.set(x - area / 2, y - area / 2);   // re-aimed at (x, y)
emitter.burstParticles();
```

Under a `Camera3d`, `depth` (20.13) gives the area its third side: each
particle is born at a random depth within it, centered on the emitter's own
depth, unlike `width` and `height`. Without it every particle starts on one
plane facing the camera, so rain or dust seen from the side is a flat sheet. A
2D camera does not show depth, though with an order-dependent blend the
particles are still sorted by it. It is the spawn box's size, not the
emitter's `depth` property, which is where the emitter sits along Z.

```js
new ParticleEmitter(x, y, { width: 600, height: 20, depth: 400 });   // a volume of rain
```

## Particles in 3D

By default a particle keeps the depth it was born at for its whole life: it
moves across the emitter's plane and never toward or away from the camera.
Under a `Camera3d` that reads as a flat sticker anywhere but dead ahead.

`elevation` lifts the launch out of that plane and `elevationVariation` spreads
it. `angle` is the azimuth within the plane, as it always was:

```js
const emitter = new ParticleEmitter(x, y, {
    angle: 0, angleVariation: Math.PI * 2,
    elevation: 0, elevationVariation: Math.PI / 2,   // a sphere of debris
    speed: 9,
});
world.addChild(emitter, z);     // the depth slice the burst belongs to
emitter.burstParticles();
```

`speed` is the length of the whole 3D vector, and an "all directions" burst
covers the sphere evenly (before 20.26.0 it bunched toward the poles).

Both default to `0`, and that is a gate rather than the 3D path with zeros in
it: an emitter that asks for no elevation runs the same two trig calls it
always did, writes no depth and starts no sort.

**The launch is in WORLD axes.** `vel.x` and `vel.y` add to the particle's
`pos.x`/`pos.y` and `velZ` adds to its depth, so `angle` and `elevation`
describe a direction in the world, not on the screen. Building them from a
camera basis works only while the camera's axes ARE the world axes, which stops
being true the moment you pose a `Camera3d`. For a direction `d` already in
world terms the pair is `angle: Math.atan2(-d.y, d.x)`,
`elevation: Math.asin(d.z)`.

### Cones, rings and spheres: aiming around an axis

`angleVariation` and `elevationVariation` are sampled INDEPENDENTLY, spreading
particles over a rectangle of azimuth by elevation. That cannot describe a
shape defined against a direction. A ring of debris leaving a point on a sphere
is the set of directions at ninety degrees to that point's normal, and on a
rectangle the elevation that satisfies it is a function of the azimuth, so no
pair of variations gets there.

Set `maxSpread` and `angle`/`elevation` become an AXIS instead. Each particle
leaves at a polar angle between `minSpread` and `maxSpread` off that axis,
around a uniformly random azimuth, spread evenly over the shape (before 20.26.0
they bunched around the axis):

| `minSpread` … `maxSpread` | shape |
|---|---|
| `0` … `0.5` | a tight cone along the axis |
| `0` … `Math.PI` | the whole sphere |
| either value at `Math.PI / 2` | a flat disc perpendicular to the axis |

An explosion on a planet's surface is a ring tangent to it: set the axis to the
surface normal and use `minSpread: Math.PI / 2 - 0.3, maxSpread: Math.PI / 2`.
Keeping the band at or inside ninety degrees is what stops debris tilting back
into the body it came off. `angleVariation` and `elevationVariation` are unused
while `maxSpread` is set.

### Sorting, and why it is keyed off the blend mode

A 3D burst only needs depth sorting when its blend is order dependent, and the
emitter decides that for you. Additive blending is commutative, so an additive
burst looks the same however it is ordered and pays nothing; `"normal"` is not,
so a 3D burst drawn with it is sorted back to front.

The two differ in more than cost. Additive sprites overlapping near the centre
of a burst sum to white however they are tinted, so debris that has to keep its
colour wants `textureAdditive: false` and accepts the sort. A common shape is
two emitters: a solid, sorted body of debris with a sparser additive spray of
sparks over it.

The default particle sprite is a filled SQUARE, which additive blending hides
and normal blending does not. Pass your own soft `image` for non-additive
debris.

For one-shot effects, `autoDestroyOnComplete: true` removes the emitter once its
particles have finished. The `onComplete` callback fires at that same moment
either way. A stream finishes only once it stops emitting: one left on the
default `duration` (`Infinity`) never completes until you call `stopStream()`,
so give a stream that should clean up after itself a `duration`.

For repeated effects (muzzle flashes, impacts) keep **one** long-lived emitter
and re-aim it per shot, rather than allocating an emitter per event.

## `referenceSpace` — which frame particles live in

Added in 20.2. This decides what a particle's position is measured *from*, and
it is the difference between an effect that trails behind a moving object and
one that drags along with it.

| value | particles are measured from | use for |
|---|---|---|
| `"local"` (default) | the emitter | flames, auras, anything welded to the object |
| `"world"` | the container the emitter sits in | **trails, smoke, exhaust, dust** |
| a `Container` | that container | a moving frame — snow inside a moving carriage |

```js
// exhaust that stays where it was emitted, so the ship flies away from it
const exhaust = new ParticleEmitter(x, y, { referenceSpace: "world", /* … */ });
```

With the default `"local"`, a moving emitter carries its whole cloud along —
which is right for a torch flame and wrong for a smoke trail. Changing it at
runtime re-bases live particles, so nothing jumps.

Under a `Camera3d`, a place includes its depth: one `"world"` emitter can
follow a character in x, y and `depth`, or be moved from one puff to the next,
and the particles already out stay where they were (since 20.23; before, they
followed the emitter's depth).

## Particle tuning changed in 20.2

The 20.2 particle transform fix corrected a drift where drawn positions ran past
simulated ones. Particles now travel roughly **half as far** over their life as
they did before.

Consequence: **speed values tuned on 19.x or earlier look wrong on 20.2+.** If
you are copying emitter settings from older code or older tutorials, expect to
raise `speed` or `maxLife`.

## Trails

`Trail` is a ribbon that follows a target — use it rather than hand-rolling a
position history. **Its constructor takes one argument, the options object** —
no `x, y` pair like every other renderable:

```js
const trail = new Trail({
    target: sprite,             // a renderable or a plain Vector2d
    length: 24,                 // max points kept (default 20)
    width: 20,                  // max ribbon width in px (default 10)
    lifetime: 500,              // per-point lifetime in ms (default 500)
    widthCurve: [1, 0],         // 0 = head, 1 = tail
    gradient: ["#fff", "#f80", "#f000"],
});
trail.blendMode = "additive";
world.addChild(trail, 5);
```

Omit `target` and feed it yourself with `trail.addPoint(x, y)` — the mode for a
sword slash, where the ribbon follows a weapon tip rather than an object. Points
closer together than `minDistance` (default 4 px) are dropped.

**A trail with gaps, such as tyre marks, is one `Trail` per mark**: start a new
one each time the tyres let go, and stop feeding it when they hold again.
`autoDestroyOnComplete: true` (20.24, `Trail3d` too) removes it once its last
point has faded; a trail that follows a `target` stays until that is `null`, or
removed from the game (20.26):

```js
const mark = new Trail({
    width: 8,
    widthCurve: [1, 1],                       // as wide from end to end
    gradient: ["#00000055", "#00000055"],     // and as dark: it fades with age alone
    length: 200,
    lifetime: 3000,
    autoDestroyOnComplete: true,
});
world.addChild(mark, 1);
mark.addPoint(wheel.x, wheel.y);              // each frame the wheel slides
```

**A `texture` draws an image along the ribbon** (20.25, `Trail` only), in
place of the plain colour: a blade for a slash, a glow for a spell, a link for
a chain. It takes an image, a loader key, or a `TextureAtlas` with the name of
a `region`:

```js
const chain = new Trail({
    target: hook,
    width: 12,
    widthCurve: [1, 1],
    gradient: ["#fff", "#fff"],   // the image as it is, from end to end
    texture: atlas,               // or loader.getImage("link"), or "link"
    region: "link",
    textureMode: "tile",
});
```

- The image's left edge is at the head and its right edge towards the tail;
  its height spans the ribbon's width.
- `textureMode` is `"stretch"` (the default: the image once over the whole
  ribbon, however long), `"tile"` (repeated at its own proportions for the
  trail's `width`, and staying where it was laid as the trail moves on: a
  rope, a chain, a tyre tread) or `"fit"` (as `"tile"`, but a whole number of
  repeats, so the ribbon never ends on a cut image). A tiled image starts
  where the trail started, not at the head, and moves along when `width`
  changes: keep `width` as it is while the trail is drawn.
- **`color` and `gradient` tint the image, and still fade it.** With neither,
  the default is white fading to transparent at the tail, which suits a slash;
  `gradient: ["#fff", "#fff"]` draws the image untouched.
- `setTexture(texture, region)` changes it, and `setTexture(null)` goes back to
  the plain colour.
- The ribbon bends without gaps. One wider than the turn it takes overlaps
  itself on the inside, as a plain one does, which shows when it is see-through
  or additive.
- Every blend mode works on it, as on a plain trail.
- On Canvas each piece is clipped and drawn on its own, several times the cost
  of a plain trail: keep `length` short there when many are on screen.
- On Canvas, a tint other than white keeps a tinted copy of the whole image,
  up to 17 of them for a gradient: give a coloured trail a small image of its
  own rather than a region of a large atlas.
- A region packed rotated in its atlas is refused; pack that one unrotated.
  One packed trimmed is drawn without its transparent border.
- An image much taller than it is long (a strip one pixel wide) is for
  `"stretch"`: tiled, each repeat adds vertices, and one that would be shorter
  than a pixel is stretched instead.

**`Trail` is 2D. Use `Trail3d` in a 3D scene** (20.9.0 and later). `Trail`
stores points without a `z` and draws connected screen-space quads, which carry
one depth for the whole renderable, so under a `Camera3d` the ribbon stays flat
and does not narrow along its own length.

```js
const exhaust = new Trail3d(0, 0, {
    target: ship,                 // samples pos.x / pos.y / pos.z
    width: 6,                     // world units, and free to change per frame
    lifetime: 260,
    gradient: ["#eaffff", "#2ea8ff", "#2ea8ff00"],
});
exhaust.blendMode = "additive";
app.world.addChild(exhaust);      // no z: it derives its own from its points
```

`Trail3d` is a `Mesh`, which is most of the difference:

- `billboard` is spelled and valued exactly as on `Sprite3d` —
  `"spherical"` (the default here) faces the camera on all axes,
  `true` / `"cylindrical"` faces it but stays upright, `false` uses the
  `ribbonNormal` you give it. `billboard: false, ribbonNormal: [0, -1, 0]`
  lays the ribbon in the ground plane for a tyre mark or a wake.
- **`tint` works**, and is the per-frame colour lever. On `Trail` it does
  nothing at all, because the primitive batcher reads the draw colour and never
  the tint. `setColor()` / `setGradient()` rebuild the gradient for a change of
  state; they allocate, so they are not per-frame.

  **If the colour is going to change, author the gradient WHITE.** `tint`
  multiplies, so tinting a cyan ribbon red gives muddy brown rather than red. A
  neutral gradient hands the hue entirely to the tint, which is what lets one
  lever take a trail from white through to red as something overheats.
- A post effect reaches it properly, where `Trail` has to force a screen
  capture.
- It is **cheaper**: one indexed draw call, against one filled path per segment.
- `length` is fixed at construction, because the geometry is sized once.
  Assigning `maxPoints` throws rather than silently truncating the ribbon, and
  a `length` that is not a finite number throws at construction.
- It needs a `Camera3d`. Under a 2D camera it draws nothing and warns once.

A world-space `ParticleEmitter` (`referenceSpace: "world"`) is still the right
answer when you want discrete puffs rather than a continuous ribbon.

## Performance

- Particles come from a shared pool, so a steady-state emitter allocates
  nothing. Each emitter is still a `Container` that updates and draws every
  frame, so one busy emitter beats many idle ones.
- `totalParticles` (default 50) is a cap on how many are alive at once in stream
  mode; `burstParticles()` launches that many in one go, or the count you pass.
- `framesToSkip` (default 0) skips n updates between simulation steps — the
  cheapest lever on an emitter with many particles.
- Blending is per particle, set through the `blendMode` setting or by assigning
  `emitter.blendMode` (which reaches the particles already alive as well as
  later ones). Additive is cheap everywhere: fixed-function on both GPU
  backends, native `lighter` on Canvas. The expensive modes are the advanced CSS
  ones (`overlay`, `soft-light`, `color-dodge`, `darken`, …), which on WebGL 2
  and WebGPU cost a destination capture plus a shader composite *per blended
  draw*.

## Symptom → cause

| symptom | cause |
|---|---|
| trail looks flat under a `Camera3d` | `Trail` is 2D; use `Trail3d` |
| particles clutter a minimap or a second camera | every camera draws them: set the emitter's `visibilityLayer` to a layer that camera's `cullMask` leaves out (see `melonjs-camera-and-drawing`) |
| a camera that draws only the emitter's layer shows no particles | before 20.13 particles stayed on layer 1 whatever their emitter was on; update |
| `Trail3d` draws nothing, with a console warning | it needs a `Camera3d`; the app's `cameraClass` is still the 2D default |
| a `Trail` disappears when the game is paused | melonJS older than 20.25 culled it by a small box at the world's origin; update |
| `trail.tint` does nothing | `Trail` cannot be tinted at all; `Trail3d` can |
| a textured trail is invisible towards its tail | the default colour fades to transparent: pass `gradient: ["#fff", "#fff"]` |
| `Trail: region "…" is packed turned in its atlas` | a rotated atlas region cannot be drawn along a trail: pack it unrotated |
| assigning `maxPoints` throws | `Trail3d` sizes its geometry once; pass `length` to the constructor |
| `Trail3d: \`length\` must be a finite number` | a computed `length` came out `NaN`; it is refused rather than silently rendering nothing |
| emitter added but nothing appears | `streamParticles()` / `burstParticles()` never called |
| particles with `minStartScale: 0, maxStartScale: 0` are never seen, whatever their end scale | before 20.26.0 a scale of 0 never grew: update, or start at a small one such as `0.05` |
| the cloud follows a moving emitter | default `referenceSpace: "local"` — use `"world"` for trails |
| particles do not travel far enough | settings tuned pre-20.2, when drawn travel was doubled |
| a trail stays in the world after its `target` was removed, even with `autoDestroyOnComplete` | melonJS older than 20.26 kept following it: update, or set `trail.target = null` when the target goes. A target from a `createPool` is recycled, not destroyed, and still followed: set `trail.target = null` in its `onDeactivateEvent` |
| one-shot emitters, or trails fed by hand, accumulate | missing `autoDestroyOnComplete: true` |
| a streaming emitter with `autoDestroyOnComplete` never goes away | the stream runs on the default `duration` of `Infinity`: give it a `duration`, or call `stopStream()` |
| every particle of an emitter is the same colour all its life | `tint` is one value for the emitter: use `tintOverLife` for a colour that changes as it ages |
| a `tintOverLife` colour's transparency has no effect | the list sets the colour only; opacity is the particle's fade |
| `tintOverLife` colours look muddy | the texture is coloured; author it white so the tints come through as given |
| frame rate drops with many effects | an emitter per event instead of one re-aimed emitter |
| a 3D burst is invisible under a `Camera3d` | before 20.8 a particle was culled at twice its depth; update |
| re-aiming one emitter to another depth takes its particles still in the air with it (under a `Camera3d`) | with the default `"local"`, that is the setting: use `referenceSpace: "world"`. With `"world"`, fixed in 20.23; on an older version, before moving the emitter, take the change off each live particle (`for (const p of emitter.getChildren()) p.depth -= newDepth - emitter.depth;`), reading `emitter.depth` before `pos.set(x, y)`, which puts it back to 0 |
| the whole burst launches from one pixel | `width`/`height` are the spawn area and default to `1` |
| the burst sits down-right of its source | the emitter was moved by setting `pos` to the source: `pos` is the area's top-left corner, so offset by half (only the constructor centres it) |
| the burst sits up-left of its source | the constructor was given the top-left corner: it centres the area on (x, y), so pass the centre |
| the spawn area of a rotated emitter does not turn, or that of a scaled one has the wrong size | before 20.26.0 the rotation and scale were applied twice: update, or give the emitter the `width`/`height` you want instead of turning or scaling it |
| the middle of a burst goes white | additive sprites overlapping — `textureAdditive: false`, or spread them |
| debris chunks look like squares | the default sprite is a filled square; pass your own `image` |
| a ring tilts with the camera instead of staying on a surface | the launch axis is in WORLD axes, not the camera basis |

## Related skills

- `melonjs-renderables` — draw order and blend modes
- `melonjs-effects-and-shaders` — blend mode cost on each backend
