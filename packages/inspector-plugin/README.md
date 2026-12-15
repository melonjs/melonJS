# melonJS Inspector Plugin
![melonJS Logo](https://github.com/melonjs/melonJS/raw/master/media/Banner/Banner%20-%20Billboard%20-%20Original%20Logo%20-%20horizontal.png)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/melonjs/melonJS/blob/master/LICENSE)
[![NPM Package](https://img.shields.io/npm/v/@melonjs/inspector-plugin)](https://www.npmjs.com/package/@melonjs/inspector-plugin)

A read-only editor view of a running [melonJS](https://melonjs.org/) game.

![the inspector open on a game: the scene tree on the left, the game in the middle with the hero outlined, its properties on the right](inspector.png)

Press a key and the game pauses between two docks, as in a scene editor: the tree of everything in the world on one side, the properties of whatever you click on the other. Move the view around the level, or orbit a 3D scene, without the game knowing. Close it and the game carries on where it was.

- **Scene dock**: the world as a tree, as containers hold it, with a filter by name or class
- **Inspector dock**: position, size, bounds, opacity, tint, the sprite's frame, the physics body, and the renderable's own fields (`health`, `speed`, `state`), read again a few times a second
- **click to select**: what is under the pointer, then on the next click what is under that; nothing needs registering for pointer events
- **a view of your own**: in 2D, drag to slide and wheel to zoom, past the camera's bounds; in 3D, drag to orbit, right-drag (or Shift) to slide, wheel to go closer
- **a camera bar** on the viewport: closer, further, back to the game's view, and in 3D the six side views; the arrow keys, `+` and `−` move the view too
- **the game's own view, framed** in 2D once the inspector's view has left it, so you always see what the player sees
- **an outline** around the selection, in 2D and in 3D
- **play and pause** from the toolbar, to watch values change while the game runs
- works on the WebGPU, WebGL and Canvas renderers, and draws nothing into the game's frame
- it reads, and changes nothing: the camera, the pause and the pointer are given back as they were

It complements the [debug plugin](https://www.npmjs.com/package/@melonjs/debug-plugin), which shows frame times and hitboxes.

## Install

```sh
npm install melonjs @melonjs/inspector-plugin
```

It needs melonJS 20.21 or later.

## Use

```js
import { Application, plugin } from "melonjs";
import { InspectorPlugin } from "@melonjs/inspector-plugin";

const app = new Application(800, 600, { parent: "screen" });
await app.init();

// once app.init() is done
plugin.register(InspectorPlugin, "inspector");
```

Press `I` to open it, and `I` again to close it.

Keep it out of a production build:

```js
if (import.meta.env.DEV) {
    const { InspectorPlugin } = await import("@melonjs/inspector-plugin");
    plugin.register(InspectorPlugin, "inspector");
}
```

## Controls

| | 2D | 3D (`Camera3d`) |
|---|---|---|
| click | select what is under the pointer; again on the same spot, what is under that | the same, among meshes |
| drag | slide the view | orbit around what the camera looks at |
| right-drag, or Shift and drag | slide the view | slide the view |
| wheel | zoom, around the pointer | go closer or further |
| `+` / `−`, or the camera bar | zoom in and out, about the middle of the view | go closer or further |
| arrow keys | slide the view | orbit; with Shift, slide |
| the camera bar's views | | from the front, back, left, right, top or bottom, in one step |
| `Home`, or the camera bar's readout | back to the game's view | the same |
| `F` | centre the view on the selection | the same |
| `Esc` | clear the selection | the same |
| double click on a row of the Scene dock | select it and centre the view on it | the same |

In a 3D scene a click finds meshes (`Mesh`, `Sprite3d`, the parts of a `GLTFModel`), and a floor that set `pickable` to false too: that flag keeps a mesh from the game's own picking, not from the inspector.

## Options

```js
plugin.register(InspectorPlugin, "inspector", {
    toggleKey: input.KEY.F2,   // the key that opens and closes it (default: I)
    pause: false,              // keep the game running when it opens (default: true)
    open: true,                // open as soon as it is registered (default: false)
    onSelect: (target) => {},  // called when the selection changes
});
```

A second argument names the application, on a page with several: `plugin.register(InspectorPlugin, "inspector", options, app)`.

## From code

```js
const inspector = plugin.cache.inspector;

inspector.open();
inspector.close();
inspector.toggle();
inspector.isOpen;

inspector.select(player);            // or null
inspector.selection.target;          // what is selected
inspector.selection.onChange((target) => {});

inspector.pick(x, y);                // what is under a point of the screen, front to back
inspector.frameSelection();
inspector.resetView();
inspector.destroy();
```

## Your own sections

The Inspector dock already lists a renderable's own fields when their value reads on one line: a number, a string, a boolean, a vector or a color. For anything computed, add a section:

```js
plugin.cache.inspector.groups.push({
    title: "Enemy",
    // the properties to show for this renderable: none leaves the section out
    properties: (target) =>
        target instanceof Enemy
            ? [
                    { label: "Target", get: (enemy) => enemy.target?.name },
                    { label: "Path length", get: (enemy) => enemy.path.length },
                ]
            : [],
});
```

A `get` that returns `undefined` leaves its row out.

## What it does to the game

- **The game is paused** with `state.pause()` when the inspector opens, and resumed when it closes, unless it was already paused.
- **The game's own camera is moved**, not replaced: its position, angles, zoom and what it followed are put back when the inspector closes. Its bounds are never changed.
- **The pointer does not reach the game** while the inspector is open. The keyboard still does: a paused game reads no key, but a running one (`pause: false`, or the play button) does.
- **The canvas is shown between the docks** by a CSS transform, taken off on closing. Its size does not change, so the engine sees no resize.

## Development

```sh
pnpm -F @melonjs/inspector-plugin test      # browser tests, 2D and 3D
pnpm -F @melonjs/inspector-plugin visual    # a test page: / is a 2D scene, /3d.html a 3D one
```
