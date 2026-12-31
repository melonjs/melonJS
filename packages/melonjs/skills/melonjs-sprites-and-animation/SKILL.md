---
name: melonjs-sprites-and-animation
description: "Use this skill when creating sprites, playing frame animations, or working with texture atlases in melonJS. Covers Sprite construction from a plain image or an atlas region, addAnimation/setCurrentAnimation, TextureAtlas for TexturePacker/ShoeBox/Aseprite, tint, flip, NineSliceSprite, a height, sides and a shadow for a picture seen from above (`extrusion`, sprite stacking), and the centred anchorPoint that offsets naive positioning. Triggers on: Sprite, new Sprite, addAnimation, setCurrentAnimation, isCurrentAnimation, onFrame, onComplete, play, pause, flicker, anchorPoint, TextureAtlas, TexturePacker, Aseprite, ShoeBox, atlas, region, framewidth, frameheight, tint, flipX, flipY, NineSliceSprite, extrusion, sprite stacking, 2.5D, fake 3D, drop shadow, looks flat, animation."
license: MIT
---

# Sprites, animation and atlases

> Creating sprites from images or atlases, driving frame animation, and the
> positioning trap that catches almost everyone.

## `pos` is the centre, not the top-left

`Renderable.anchorPoint` defaults to **`(0.5, 0.5)`**, so a sprite's `pos` is its
**centre**. `Container` forces `(0, 0)` instead, which is why containers and
sprites appear to disagree.

```js
// a 64×64 sprite at (100, 100) covers 68..132, not 100..164
const s = new Sprite(100, 100, { image: "hero", framewidth: 64, frameheight: 64 });

s.anchorPoint.set(0, 0);   // switch to top-left positioning if you prefer

// or in the settings, by name: "top-left", "bottom" (the feet), "center",
// "top", "left", "right", "top-right", "bottom-left", "bottom-right"
const hero = new Sprite(x, y, { image: "hero", anchorPoint: "bottom" });
```

Writing top-left maths against the centred default puts everything half a sprite
off, with no error. It is the most common source of "close but subtly wrong"
placement.

## Constructing a sprite

From a plain image:

```js
const hero = new Sprite(x, y, {
    image: "hero",          // preloaded asset name
    framewidth: 32,
    frameheight: 32,
});
```

From a texture atlas region:

```js
const atlas = new TextureAtlas(loader.getJSON("sprites"), loader.getImage("sprites"));
const coin = new Sprite(x, y, { image: atlas, region: "coin_01.png" });
```

`framewidth` / `frameheight` define the animation grid on a sheet. Omit them and
the whole image is one frame.

## Animation

```js
hero.addAnimation("idle", [0, 1, 2, 3], 100);   // frames, ms per frame
hero.addAnimation("walk", [4, 5, 6, 7]);
hero.addAnimation("die",  [8, 9], 150);

hero.setCurrentAnimation("walk");
hero.setCurrentAnimation("die", "idle");                          // chain to idle when it ends
hero.setCurrentAnimation("die", { loop: false });                 // play once, hold the last frame
hero.setCurrentAnimation("die", { loop: false, onComplete: fn }); // …and call fn when it does
hero.setCurrentAnimation("use", { next: "idle", onComplete: fn }); // call fn, then chain to idle
hero.setCurrentAnimation("run", { onFrame: (frame) => {            // each frame playback reaches
    if (frame === 3 || frame === 8) footstep();
} });

if (hero.isCurrentAnimation("walk")) { /* … */ }
```

Frame indices are into the `framewidth`/`frameheight` grid. With an atlas, use
`atlas.getAnimationSettings([regionNames])` and spread it into the Sprite
settings, or `atlas.createAnimationFromName([regionNames])`, which returns a
ready-made Sprite. On a fixed-cell spritesheet only numeric indices are
accepted — passing region names throws.

The second argument to `setCurrentAnimation` is polymorphic. A **string** chains
to that animation when this one ends. An **options object** takes
`{ loop, next, speed, onComplete, onFrame }`, and only an explicit `loop: false`
stops the looping. A **bare function** is the legacy form: it fires at *every* cycle end,
and only holds the last frame if it returns `false`. Omit the argument entirely
and the animation loops forever. The options type also has a `crossfade`, which
only a 3D `GLTFModel` reads (see `melonjs-3d-assets`); a sprite ignores it.

`onFrame(frame)` is called with frame 0 when the animation starts, then with each
frame playback reaches, so a footstep or a hit lands on its frame without polling
`getCurrentAnimationFrame()`. A long tick reports every frame it goes past. It is
not called for a frame set with `setAnimationFrame`, nor for the frame 0 a
play-once animation would wrap to. Keep the callback in a field when you call
`setCurrentAnimation` every frame: re-selecting keeps the first one anyway.

With both `next` and `onComplete`, the callback runs first and the chained
animation starts with none of its own, so a one-off action (a pickup, an
attack) needs no manual switch back to idle.

The callback may also select the animation itself, for a choice made when this one
ends: `onComplete: () => hero.setCurrentAnimation(hurt ? "limp" : "idle")`. The
same goes for `onended`. Before 20.25.1 an animation selected that way did not play.

Any of these callbacks may call `pause()`, to hold the frame just reached (the
wind-up of an attack, say) until `play()`, or `stop()`, to go back to the first one.

`sprite.onended = fn` is the one callback that is not tied to an animation: it
is called at every cycle end, whichever animation is playing, and when a video
sprite reaches the end of its video. `Sprite3d` and `GLTFModel` have the same
one. It is a property, `undefined` until set. A subclass written in TypeScript
sets it as one (`override onended = () => { … };`); a JavaScript subclass may
also define an `onended()` method.

Re-selecting the animation that is already current is a no-op, so calling
`setCurrentAnimation` every frame is safe, and an `isCurrentAnimation` check
around it adds nothing. **The exception is a `loop: false` run that has
finished**: selecting it again plays it again, so a death animation selected
every frame replays forever. Select a play-once animation once, on the event
that starts it. An unknown id throws.

A frame can carry its own delay, as `{ name, delay }` in place of the index or
region name: `[{ name: 3, delay: 200 }, { name: 4, delay: 100 }]`.
`play(name?, options?)` switches and plays (or, with no name, resumes),
`pause()` freezes the current frame and `stop()` rewinds to the first one and
pauses there; the options are `setCurrentAnimation`'s.

`addAnimation` with an id that exists replaces it, which is how you change an
animation's frames or speed (`hero.addAnimation("walk", [4, 5, 6, 7], 200)`).
Redefining the one that is playing takes effect at once: the playing frame is
kept if the new strip still has it, playback restarts on frame 0 if not, a
finished `loop: false` run holds the new last frame, and the
`setCurrentAnimation` options stay. Before 20.13 it kept the old frame count, so
a shorter strip threw on the next `update()` and a longer one never reached its
new frames.

Since 20.14, a frame the texture does not have (a number past the end of the
sheet, a name the atlas does not hold) is left out with a console warning
naming it, and the frames that exist play in order; `addAnimation` returns how
many it kept.

## Texture atlases

`TextureAtlas` reads several formats:

| source | how |
|---|---|
| TexturePacker / Free Texture Packer JSON, "JSON (Array)" or "JSON (Hash)" | `new TextureAtlas(loader.getJSON(name), loader.getImage(name))` |
| Aseprite **JSON export** | same as TexturePacker — the format is detected from `meta.app` . Each tag is an animation, with the duration of each of its frames, and plays in the direction set in the tag (reverse and ping-pong since 20.26; before, all played forward, so drop a `reverseAnimation()` that made up for it) |
| another tool writing either layout (spritesheet.dev, your own exporter) | same call. Since 20.18 an unknown `meta.app` is recognised from the file's structure: `meta.frameTags` reads as Aseprite, frames with a `frame` rectangle as TexturePacker. Before, it threw `Unknown texture atlas format` |
| an XML description, `<TextureAtlas>` with a `<SubTexture>` per frame, as Kenney's packs have beside each sheet (20.24) | asset type `"xml"`, then `new TextureAtlas(loader.getXML(name), loader.getImage(name))`. The regions keep the names of the file, its `.png` included: `"car_red_1.png"` |
| Aseprite **`.aseprite` / `.ase` binary** | loader type `"aseprite"`, which stores the composited image *and* a JSON sidecar under the one asset name. The layers are drawn together as in Aseprite: opacity, blend modes, groups, the z-index of a cel. Hidden and reference layers are left out. A file with a tilemap layer fails to load: convert it to a normal layer in Aseprite |
| ShoeBox | JSON export using the melonJS exporter settings file; same call as TexturePacker |
| fixed-cell spritesheet | `new TextureAtlas({ framewidth, frameheight, anchorPoint }, loader.getImage(name))` |
| multi-page | pass an array of atlas JSON objects as the first argument |

Helpers: `createSpriteFromName(name)`, `createAnimationFromName([names])`,
`getAnimationSettings([names])`.

Atlases matter for performance: the GPU batchers bind several textures at once
(up to `renderer.maxTextures`), so a handful of separate images still batch —
but once a frame crosses that many distinct textures the batch has to flush.
Packing into one atlas keeps everything on a single binding.

## Visual properties

```js
sprite.setTint("#ff8000");   // multiply tint
sprite.alpha = 0.5;
sprite.flipX(true);                   // mirror horizontally
sprite.flipY(true);
sprite.blendMode = "additive";        // see the effects skill for the full list
sprite.scale(2, 2);                   // ← multiplicative, see below
sprite.flicker(1000, function () {    // blink for a second, then…
    this.ancestor.removeChild(this);  // …`this` is the sprite; the flicker has ended
});
```

**A tint multiplies, so it can only darken.** It cannot turn a red sprite blue,
or flash it white. For one sprite drawn in several palettes (a team colour, an
elite enemy, a frozen one) use a `GradientMapEffect`, which redraws it from its
brightness in the colours you list; for a white hit flash, a `FlashEffect`. Both
are in `melonjs-effects-and-shaders`.

```js
// the same art as a second team
enemy.addPostEffect(new GradientMapEffect(app.renderer, {
    colors: [[0.1, 0.05, 0.3], [0.3, 0.4, 0.9], [0.8, 0.9, 1]],
}));
```

**`scale()` is multiplicative, not absolute.** Calling it every frame compounds.
For absolute scaling reset first:

```js
sprite.currentTransform.identity();
sprite.currentTransform.scale(s, s, 1);
```

This bites hardest with pooled sprites, which arrive carrying their previous
life's transform.

## A height, sides and a shadow: `extrusion` (20.24)

A game seen from above, under a camera that leans back (`viewport.pitch`, see
`melonjs-camera-and-drawing`), still looks like a carpet if everything lies on
the ground. `extrusion` stands a picture up: a tent, a tree, a car, a wall.

```js
const tent = new Sprite(x, y, {
    image: "tent",
    extrusion: { height: 40, taper: 0.8 },
});
tent.extrusion.height = 60;       // each setting can be changed, or tweened
tent.extrusion = null;            // lying down again
```

| setting | |
|---|---|
| `height` | how tall, in world units (the only one needed) |
| `elevation` (0) | how far its bottom is above the ground: a canopy, a plane, a jump |
| `taper` (0) | how much its top narrows: 0 for a box or a car, 0.3 for a tree, 0.8 for a tent, 1 for a point |
| `shade` (0.45) | how dark its sides are at the bottom |
| `shadowOpacity` (0.25), `shadowOffset` (`{ x: 0.5, y: 0.5 }`) | its shadow, moved by so much for each unit of height, in the world's axes: it falls the same way whichever way the sprite or the view turns |
| `layers` (one every 3 units, 32 at most) | a quality hint, how many times the picture is drawn: leave it out, or set more for something tall under a camera zoomed in, when its sides show steps |

The picture is drawn once per layer, so its sides take the colours of its edge.
Things to know:

- **A jump is a tween on `elevation`:** the shadow stays on the ground.
  `new Tween(car.extrusion).to({ elevation: 60 }).yoyo(true).repeat(1).start()`.
- **The body, the bounds and the pointer stay with the picture on the ground.**
- **What stands in front must be drawn later.** Put the tall things in one
  layer (the same `z`) and set `world.sortOn = "y"`: it goes down the screen,
  also while the view turns. Sorting is by `pos`, so anchor them the same way:
  by their middle, sprites placed from Tiled included.
- It costs one draw of the picture per layer, batched as any sprite is, and
  nothing for what is out of the view. With hundreds of them on the screen at
  once, set fewer `layers`.
- Fading one (`alpha` under 1) shows its layers through each other.
- A floating sprite, or one under a `Camera3d`, is drawn flat.

From Tiled, give the tile custom properties and read them in the factory:

```js
registerObjectFactory("Prop", (settings) => {
    const { x, y, z } = settings;
    const prop = settings.tile.getRenderable(settings);
    prop.setPosition(x, y, z);
    const { tall, taper } = settings.resolvedProperties();
    prop.extrusion = { height: tall, taper };
    return prop;
});
```

## `NineSliceSprite`

For panels and dialogue boxes that stretch without distorting their corners:

```js
new NineSliceSprite(x, y, {
    image: "panel", width: 300, height: 120,
    insetx: 12, insety: 12,     // lowercase x/y — `insetX` is silently ignored
});
```

`width` and `height` are mandatory and the constructor throws without them.
The insets default to a quarter of the frame.

## Pooling

Frequently spawned sprites should be pooled:

```js
import { createPool } from "melonjs";

const bulletPool = createPool((x, y) => {    // me.pool is deprecated
    const instance = new Bullet(x, y);
    return { instance, reset: (x, y) => instance.onResetEvent(x, y) };
});
const b = bulletPool.get(x, y);             // new Bullet(x, y), or reset(x, y) on a reused one
world.removeChild(b);                       // returns it to bulletPool automatically
```

Two consequences:

- A recyclable class's `onResetEvent` must reset **everything** its lifetime
  mutates — alpha, tint, scale, animation state. Anything you forget carries
  over to the next use.
- Pool-recycled objects do **not** fire `onDestroyEvent` on removal. Pair event
  subscriptions with `onActivateEvent` / `onDeactivateEvent` instead.

## Symptom → cause

| symptom | cause |
|---|---|
| everything offset by half a sprite | top-left maths against the centred `anchorPoint` |
| sprite grows every frame | `scale()` is multiplicative — reset the transform |
| a recycled sprite keeps its old look | `onResetEvent` does not restore every mutated property |
| event handlers leak on pooled objects | bound in the constructor rather than `onActivateEvent` |
| animation never advances | no `framewidth`/`frameheight`, so the sheet is one frame |
| animation plays once and stops | `{ loop: false }`, or a callback that returned `false` |
| a `loop: false` animation keeps replaying | `setCurrentAnimation` called every frame: a finished play-once run is restarted by selecting it again |
| a one-frame animation never calls its `onComplete` | a looping one-frame animation does not step; play it with `loop: false` or `next` (before 20.12 even those never completed) |
| a sprite paused from `onFrame` or `onended` sometimes stops a frame or more too late, or `stop()` in the `onComplete` of a `loop: false` animation leaves it on the last frame | before 20.26.1 the rest of a long tick was still played, and the last frame held; update |
| `TypeError` reading `offset` or `delay` in `update()` after re-adding the playing animation with fewer frames, or a longer one never shows its new frames | before 20.13 redefining the current animation kept its old frame count; upgrade |
| a console warning `addAnimation("walk"): no frame … in the texture`, or a `TypeError` reading `delay` / `offset` on an older melonJS | a frame number or name the sheet or atlas does not have (often an atlas re-exported without one of its images): fix the frame list or re-export the atlas |
| `this` is wrong in a `flicker(ms, callback)` callback, or a flicker started from it stops at once | before 20.13.0 the callback ran on an internal object and the flicker was stopped after it; now `this` is the sprite and the flicker has already ended |
| sprites do not batch | more distinct textures in one frame than `renderer.maxTextures` |
| TypeScript: `Class 'Sprite' defines instance member property 'onended', but extended class … defines it as instance member function` | from 20.19 `onended` is declared, as a property: write `override onended = () => { … };` in the subclass, or assign it |
| TypeScript: `Property 'onended' does not exist on type 'Sprite'` (or `'GLTFModel'`) | before 20.19 the callback was not declared; update, or assign through a cast |
| nine-slice corners stretch anyway | `insetX`/`insetY` instead of `insetx`/`insety` |
| an atlas animation blinks: the sprite vanishes on some of its frames (before 20.17) | the frames the packer stored rotated were drawn off the screen unless the sprite was at (0, 0); a nine-slice sprite from a rotated frame was stretched along the wrong axis. Update; on an older version, turn rotation off in the packer |
| `Unknown texture atlas format: <name or URL>` from `new TextureAtlas` | before 20.18, an atlas whose `meta.app` named a tool the engine did not know, even in the TexturePacker or Aseprite layout (and `ShoeBox`, matched in lowercase only); since 20.18, a file that is in neither layout: no `meta.size`, a frame with no `frame` rectangle, or a list of frames with no `filename` |
| `frames.forEach is not a function` from `new TextureAtlas` | before 20.18, a TexturePacker "JSON (Hash)" export; re-export as "JSON (Array)" or update |
| a frame of an Aseprite JSON export is not found by its name | exported as "Array": the frames are then named by their position (`"0"`, `"1"`…); export as "Hash" to keep the names |
| a game seen from above looks flat even with `viewport.pitch` | nothing has a height: give the sprites an `extrusion` (20.24) |
| a tall sprite is drawn over one that stands in front of it | they are in the order they were added: `world.sortOn = "y"`, with the two at the same `z` |
| a tint will not turn the sprite the colour asked for, only a darker one | a tint multiplies the art's own colours: recolour with a `GradientMapEffect`, flash with a `FlashEffect` |

## Related skills

- `melonjs-renderables` — anchors, draw order, custom draw
- `melonjs-getting-started` — preloading images and atlases
