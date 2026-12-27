# melonJS Spine Plugin

A [Spine](http://en.esotericsoftware.com/spine-in-depth) 4.x runtime integration for the [melonJS](http://www.melonjs.org) game engine, on its WebGPU, WebGL and Canvas renderers, using the official [@esotericsoftware/spine-webgl](https://www.npmjs.com/package/@esotericsoftware/spine-webgl), [@esotericsoftware/spine-canvas](https://www.npmjs.com/package/@esotericsoftware/spine-canvas) and [@esotericsoftware/spine-core](https://www.npmjs.com/package/@esotericsoftware/spine-core) runtimes.

![melonjs-spine-gif](https://github.com/melonjs/spine-plugin/assets/4033090/dc259c8e-def6-419e-83a9-cda374715686)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/melonjs/melonJS/blob/master/packages/spine-plugin/LICENSE)
[![NPM Package](https://img.shields.io/npm/v/@melonjs/spine-plugin)](https://www.npmjs.com/package/@melonjs/spine-plugin)
[![Spine Runtime](https://img.shields.io/badge/spine--runtime-4.3-orange)](http://esotericsoftware.com/spine-runtimes)

[Live Example](https://melonjs.github.io/melonJS/examples/spine/) — 18 official Spine characters including spineboy, raptor, owl, dragon, and more

## Features
-------------------------------------------------------------------------------
- **WebGPU rendering** via `WebGPUSpineBatcher`, with two-color tinting, one indexed draw per texture and blend mode
- **WebGL rendering** via `WebGLSpineBatcher`, a melonJS batcher with two-color tinting and indexed drawing
- **Canvas rendering** with full mesh, clipping, tinting, and blend mode support. Export the atlas without premultiplied alpha for a game that may run on Canvas: a 2D canvas draws the half-transparent parts of a premultiplied page darker, as it does with the Spine runtime's own canvas renderer
- **Spine physics** support — native Y-down handling via the official `Skeleton.yDown` runtime switch, including physics force direction vectors (`windX/Y`, `gravityX/Y`)
- **Two-color tinting** (dark/light color) using Spine's official shader, on WebGL and WebGPU
- **Blend modes** (Normal, Additive, Multiply, Screen), with premultiplied alpha on WebGL and WebGPU
- **Clipping attachments**, inverse ones included, via a clip path on the 2D context (Canvas) and Spine's SkeletonClipping (WebGL, WebGPU)
- **Skin support** including mix-and-match skin combining via `setCombinedSkin()`
- **Animation state events** (start, end, complete, event, interrupt, dispose)
- **Skeleton introspection** — `findBone()`, `findSlot()`, `findConstraint()`, `getAnimationNames()`, `getSkinNames()`
- **Spine 4.3 Slider constraints** — full runtime support; all constraint classes (`Slider`/`SliderData`/`SliderTimeline`/`SliderMixTimeline`, plus `IkConstraint`, `TransformConstraint`, `PathConstraint`, `PhysicsConstraint`) re-exported for one-import `instanceof` narrowing of `findConstraint()` results
- **Animation queuing** — `setAnimation()`, `addAnimation()`, `setEmptyAnimation()`
- **Debug rendering** (`spine.debugRendering = true`) for bones, regions, meshes, bounding boxes, paths and clipping areas: Spine's own debug renderer on WebGL, and the same outlines on Canvas and WebGPU
- **3D scenes**: under a `Camera3d`, on WebGL and WebGPU, a skeleton is hidden by the meshes in front of it, sorted with the other see-through objects, and in the fog, with a soft shadow on the ground (`castGroundShadow`, `shadowGroundY`)
- **Billboards under a `Camera3d`** (`billboard: "cylindrical"` or `"spherical"`, as on a `Sprite3d`), on WebGL and WebGPU: the skeleton turns around its position to face a camera that orbits or pitches, upright or on all axes
- **Auto-detection** of mesh attachments for optimized canvas rendering (fast path for region-only skeletons)
- **Binary skeleton** (.skel) and JSON skeleton loading via melonJS preloader, from files or from base64 data URIs
- **Integrated** with melonJS batcher system — no manual GL state management

## Installation
-------------------------------------------------------------------------------
This plugin is already bundled with the required Spine [4.x runtime](package.json#dependencies), so there is no need to install it separately.
>Note: this plugin requires melonJS version 20.25.0 or higher.

To install the plugin using npm:

`$ npm install @melonjs/spine-plugin`

Then import and use the plugin in your project. For example:
```JavaScript
import Spine, { SpinePlugin } from '@melonjs/spine-plugin';
import * as me from 'melonjs';

// prepare/declare assets for the preloader
const DataManifest = [
    {
        "name": "alien-ess.json",
        "type": "spine",
        "src": "data/spine/alien-ess.json"
    },
    {
        "name": "alien.atlas",
        "type": "spine",
        "src": "data/spine/alien.atlas"
    },
];

// create a new Application
const app = new me.Application(800, 600, {
    parent: "screen",
    renderer: me.video.AUTO,
});

// mandatory since melonJS 20.0: the renderer is built here
await app.init();

// register the plugin, once the renderer exists: it sets up Spine's
// asset manager on it
me.plugin.register(SpinePlugin, "SpinePlugin", app);

// preload assets
me.loader.preload(DataManifest, function() {

    // create a new Spine Renderable
    let spineAlien = new Spine(100, 100, {atlasFile: "alien.atlas", jsonFile: "alien-ess.json"});

    // set default animation
    spineAlien.setAnimation(0, "death", true);

    // add it to the game world
    app.world.addChild(spineAlien);

});
```
>Note: use "spine" as a value for the `type` property to indicate which assets are actual Spine assets and to be loaded using the plugin

A Spine object asks for its assets by file name (`atlasFile: "alien.atlas"`), whichever folder each was preloaded from. When two folders hold the same file name, the asset used is the one under the asset manager's path prefix (`me.plugin.get(SpinePlugin).assetManager.setPrefix("hero/")` before creating the object), else the one loaded last.

### Assets as data URIs

An asset can also be given as a base64 data URI, for a game shipped as a single file. A data URI has no file name, so the `name` of the entry is the file name: `.atlas`, `.json` or `.skel`, and for a page image (a `data:image/…` URI), the name the atlas gives it. Every page image of the atlas goes in the same preload, as a `"spine"` asset too.
```JavaScript
me.loader.preload([
    { name: "alien.atlas",    type: "spine", src: "data:text/plain;base64,YWxpZW4ucG5n..." },
    { name: "alien-ess.json", type: "spine", src: "data:application/json;base64,eyJza2VsZXRvbiI6..." },
    // the page named in alien.atlas
    { name: "alien.png",      type: "spine", src: "data:image/png;base64,iVBORw0KGgo..." },
], function () {
    const spineAlien = new Spine(100, 100, { atlasFile: "alien.atlas", jsonFile: "alien-ess.json" });
});
```

## Settings
-------------------------------------------------------------------------------
`new Spine(x, y, settings)` takes these. The skeleton stands with its root bone at `x`, `y`.

| Setting | Default | Description |
|---|---|---|
| `atlasFile` | | File name of the preloaded atlas (`.atlas`) |
| `jsonFile` | | File name of the preloaded skeleton (`.json`, or `.skel` for a binary one). Left out, call `setSkeleton()` later |
| `mixTime` | `0.2` | Time to blend from one animation to the next, in seconds, unless set for the two with `setTransitionMixTime()` |
| `z` | | Depth of the object, when it is not given to `addChild()` |
| `billboard` | `false` | Under a `Camera3d`: how the skeleton turns to face the camera, see [below](#in-a-3d-scene) |
| `castGroundShadow` | the application's | Under a `Camera3d`: whether a soft shadow lies on the ground under it |
| `shadowGroundY` | its lowest point | Under a `Camera3d`: the world `y` of the floor the shadow lies on |
| `shadowOpacity` | `0.45` | Under a `Camera3d`: how dark the shadow is, from 0 to 1 |
| `shadowScale` | `1` | Under a `Camera3d`: how large the shadow is, `1` being as wide as the skeleton |

`mixTime`, `billboard` and the shadow settings are also properties. `billboard` and the shadow's can be changed at any time (`hero.billboard = "spherical"`); for the mix time, call `setDefaultMixTime()`.

## In a 3D scene
-------------------------------------------------------------------------------
Under a `Camera3d`, on WebGL and WebGPU, a Spine object stands in the 3D world at its `depth`: larger as it comes closer, hidden by the meshes in front of it, in the fog, and with a shadow on the ground.

A skeleton is flat, so a camera that turns around it would see it edge-on. `billboard` renders it as a billboard instead, always turned to the camera. It is the `billboard` of melonJS's own `Sprite3d`: the same values turn both the same way, so sprites and Spine characters can share a scene:

| `billboard` | The skeleton |
|---|---|
| `false` or `"none"` (default) | stays flat in the world's XY plane. For a camera that only looks straight ahead |
| `true` or `"cylindrical"` | faces the camera and stays upright. For characters, trees, anything that stands on the ground |
| `"spherical"` | faces the camera on all axes, also from above or below. For a coin, a pickup, an effect |

```JavaScript
const app = new me.Application(1280, 720, {
    parent: "screen",
    renderer: me.video.AUTO,
    cameraClass: me.Camera3d,
});
await app.init();
me.plugin.register(SpinePlugin, "SpinePlugin", app);
// ... preload the assets, as above

const FLOOR = 0; // y goes down: what is above the floor is below 0

const hero = new Spine(0, FLOOR, {
    atlasFile: "raptor-pma.atlas",
    jsonFile: "raptor-pro.json",
    billboard: "cylindrical",
    // the shadow stays on the floor when it jumps, and fades as it rises
    shadowGroundY: FLOOR,
});
hero.scale(0.36);
hero.setAnimation(0, "walk", true);
// the second argument is its depth: how far into the scene it stands
app.world.addChild(hero, 200);
```

- Any other string is read as `"spherical"`, as on a `Sprite3d`.
- `scale()` sizes a billboard, as on a `Sprite3d`. `rotate()` rolls it as it faces the camera, where a `Sprite3d` billboard ignores it.
- A Spine object that is `floating`, or has a `mask`, is drawn as in 2D: over the scene, without fog or shadow. A `floating` one does not turn either.
- It is not lit by the scene's lights. To darken it with the scene, set its `tint`.
- `billboard` and the shadow do nothing under a 2D camera, where a Spine object is drawn as before, nor on the Canvas renderer, which has no `Camera3d`.

## API
-------------------------------------------------------------------------------

### Animation
| Method | Description |
|---|---|
| `setAnimation(trackIndex, name, loop)` | Set the current animation for a track |
| `setAnimationByIndex(trackIndex, index, loop)` | Set animation by index |
| `addAnimation(trackIndex, name, loop, delay)` | Queue an animation after the current one |
| `setEmptyAnimation(trackIndex, mixDuration)` | Clear a track with optional mix out |
| `isCurrentAnimation(name)` | Check if a specific animation is playing |
| `setDefaultMixTime(mixTime)` | Set default mix duration between animations |
| `setTransitionMixTime(from, to, mixTime)` | Set mix duration between two specific animations |
| `addAnimationListener(listener)` | Register animation event callbacks |
| `removeAnimationListener(listener)` | Remove a registered listener |
| `getAnimationNames()` | Get list of available animation names |

### Skins
| Method | Description |
|---|---|
| `setSkinByName(skinName)` | Set a skin by name |
| `setCombinedSkin(name, ...skinNames)` | Combine multiple skins (mix-and-match) |
| `getSkinNames()` | Get list of available skin names |

### Skeleton
| Method | Description |
|---|---|
| `findBone(boneName)` | Find a bone by name |
| `findSlot(slotName)` | Find a slot by name |
| `findConstraint(constraintName)` | Find a constraint by name (IK / Transform / Path / Physics / **Slider**) — added in 3.1.0 |
| `getConstraintNames()` | Get the list of constraint names available in the skeleton — added in 3.1.0 |
| `setToSetupPose()` | Reset skeleton to setup pose |
| `setSkeleton(atlasFile, jsonFile)` | Load a skeleton (if not set via constructor) |

### Spine 4.3 Slider constraints

Spine 4.3 introduced [Slider constraints](https://esotericsoftware.com/blog/Spine-4.3-released#slider-constraints) — a pre-baked animation indexed by a numeric `time` value, optionally driven by a bone's rotation. The plugin re-exports the Spine runtime's Slider classes (and the four pre-existing constraint classes) alongside the default `Spine` export so consumers can do `instanceof Slider` (or `instanceof IkConstraint`, etc.) without a second import from `@esotericsoftware/spine-core`:

```javascript
import Spine, {
    // 4.3 Slider classes
    Slider, SliderData, SliderTimeline, SliderMixTimeline,
    // other constraint classes — for narrowing findConstraint() results
    IkConstraint, TransformConstraint, PathConstraint, PhysicsConstraint,
} from "@melonjs/spine-plugin";

const diamond = new Spine(750, 600, { atlasFile: "diamond-pma.atlas", jsonFile: "diamond-pro.json" });
diamond.setAnimation(0, "idle-rotating", true);

// query the "rotation" Slider constraint
const slider = diamond.findConstraint("rotation");
if (slider instanceof Slider) {
    // scrub a slider manually (disable bone auto-driving first)
    slider.bone = null;
    slider.pose.time = 1.0;   // jump to t=1s in the slider's animation
    slider.pose.mix = 1.0;    // 0..1 — how much of the slider pose to apply
}
```

See the [diamond example](https://melonjs.github.io/melonJS/examples/spine/) for an interactive demo.

### Transform
| Method | Description |
|---|---|
| `flipX(flip)` | Flip horizontally |
| `flipY(flip)` | Flip vertically |
| `scale(x, y)` | Scale the skeleton |
| `rotate(angle)` | Rotate the skeleton |

## Compatibility
-------------------------------------------------------------------------------

| @melonjs/spine-plugin | melonJS | spine-runtime |
|---|---|---|
| v4.2.x | v20.25.0 (or higher) | v4.3.x |
| v4.0.x, v4.1.x | v20.0.0 (or higher) | v4.3.x |
| v3.x.x | v19.7.1 (or higher) | v4.3.x |
| v2.2.x | v18.3.0 (or higher) | v4.2.x |
| v2.1.x | v18.3.0 (or higher) | v4.2.x |
| v2.0.x | v18.2.1 (or higher) | v4.2.x |
| v2.0.0 | v18.2.0 (or higher) | v4.2.x |
| v1.5.x | v15.12.0 (or higher)| v4.1, v4.2-beta |

> **Note:** skeleton data is editor-version locked — plugin 3.x and 4.x require assets exported from a Spine **4.3** editor; 4.2 exports will not load (and vice-versa on plugin 2.x).

## Questions, need help ?
-------------------------------------------------------------------------------
If you need technical support, you can contact us through the following channels:
* Chat: come and chat with us on [discord](https://discord.gg/aur7JMk)
* We tried to keep our [wiki](https://github.com/melonjs/melonJS/wiki) up-to-date with useful links, tutorials, and anything related to melonJS.
