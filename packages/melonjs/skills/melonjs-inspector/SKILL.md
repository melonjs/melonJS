---
name: melonjs-inspector
description: "Use this skill to find out why a running melonJS game does not do what its code says: something is not drawn, is in the wrong place, does not collide, a Tiled or LDtk property is not read, an animation or a shader effect does nothing, an event never fires, the game is slow or holds too much memory. Covers @melonjs/inspector-plugin: the editor view of a running scene (scene tree, properties, a view to move, overlays, profiler, events, assets) and its query API, which gives the same as plain data for a script or a coding assistant driving the page. Triggers on: InspectorPlugin, inspector-plugin, inspector, scene tree, inspect a node, why is my sprite not showing, not drawn, invisible, wrong position, $inspector, $me, inspector.query, overview, find, inspect, pick at a point, watch a value, event log, did the event fire, draw calls, cost by class, asset memory, what is loaded, tile under the click, shader source, uniform value, animation preview, reload on change."
license: MIT
---

# Looking inside a running game

> Reading the code says what a game should do. `@melonjs/inspector-plugin`
> says what it is doing: what is in the scene, where, with which values,
> and how fast. It is a development tool, read-only, for 2D and 3D games.
>
> It has two faces over the same information. A person opens it over the
> game and looks. A script, or a coding assistant driving the page, asks its
> **query API** and gets plain data. **When the game runs in front of you,
> ask it before guessing from the source.**

## Add it

```js
import { InspectorPlugin } from "@melonjs/inspector-plugin";

plugin.register(InspectorPlugin, "inspector");   // before loader.preload
const inspector = plugin.cache.inspector;
```

Register it **before `loader.preload`**: where each asset came from is known
only from seeing it load. It needs melonJS 20.21 or later. Keep it out of a production build:

```js
if (import.meta.env.DEV) {
    const { InspectorPlugin } = await import("@melonjs/inspector-plugin");
    plugin.register(InspectorPlugin, "inspector");
}
```

`I` opens and closes it (`toggleKey` changes the key). Opening it pauses the
game; `pause: false` keeps it running.

## Ask the running game: the query API

`inspector.query` gives what the docks show as plain JSON: numbers, strings,
booleans, lists and records. It reads the game and changes nothing in it,
and it works whether the inspector is open or closed. In the page it is also
the global **`$inspector`**, so a tool that can run a line in the page needs
no reference to the game's own variables:

```js
// with Playwright, as in melonjs-testing
const overview = await page.evaluate(() => $inspector.overview());
const enemies = await page.evaluate(() => $inspector.find({ class: "Enemy" }));
const report = await page.evaluate((id) => $inspector.inspect(id), enemies[0].id);
```

| call | gives |
|---|---|
| `overview()` | where to start: engine version, renderer, `"2d"` or `"3d"`, screen size, paused or not, the level and its format, the cameras, the selection, and `performance()` |
| `tree({ depth, from, limit })` | the scene from the world down, `depth` levels of children (3); `from` an id starts lower |
| `find({ name, class, text, limit })` | the nodes that match, anywhere in the scene: parts of a name or a class, in any case |
| `inspect(id)` | everything about one node: every section of the Inspector dock with its rows, a sprite's `animations`, its `effects` with uniforms and GLSL/WGSL source. Without an id, the selection |
| `at(x, y)` | what is under a point of the game's screen (renderer pixels), the one on top first |
| `select(id)` | selects it in the inspector, outlined over the game, for the person looking; `null` for nothing |
| `events({ filter, limit })` | the engine's events since the plugin was registered, the latest last |
| `assets()` | what is loaded, by kind, with about what each takes in memory |
| `performance()` | one reading: fps, update and draw time, objects and how many are drawn, draw calls, heap, asset memory, and the cost of each class while `inspector.recordCosts(true)` is on |
| `monitor({ seconds, costs })` | a promise of a report over that time: fps, the time of a frame (least, most, average, `p95`), `slowFrames`, draw calls, the heap's growth, asset memory and pools at both ends, and `samples` along the way. `startMonitoring()` / `stopMonitoring()` for a stretch a script ends itself |

A node is `{ id, name, class, detail, kind, children, drawn }`. `id` is given
by the query and stays the same for as long as the node lives, on this
page: pass it back to `inspect`, `tree` or `select`. It means nothing after
a reload. `detail` tells unnamed nodes apart (a
Tiled class, what the body collides as, an id). `drawn` is false for what no
camera shows now.

A row of a section is `{ label, value, raw }`: `value` as the dock writes it
(`"40, 40, 2"`), `raw` the value itself when it is a number, a string or a
boolean. Children come in the order their container keeps them: in a world
sorted on depth, the one drawn on top first.

`consoleHandle: false` leaves out both globals, `$inspector` and `$me`.

### As MCP tools

The package comes with an MCP server over this API, for an assistant that
has no browser tool of its own, or would rather be given the calls as tools.
It opens the game in a browser it drives and offers `open_game`,
`game_overview`, `scene_tree`, `find_nodes`, `inspect_node`, `nodes_at`,
`game_events`, `game_assets`, `game_performance`, `monitor_game`, and to
play the game `press_keys`, `click_game`, `wait`, `screenshot` and
`console_messages`.

```sh
claude mcp add melonjs-inspector -- npx -y @melonjs/inspector-plugin
```

It runs the game in its own browser, not the tab a person has open, and a
headless browser without a GPU renders in software: frame rates there
compare one run with another, not with what a player gets. `--headed` shows
its window.

## What to look at, by problem

Each row names where a person looks, and what to ask for the same.

| the problem | look at | ask |
|---|---|---|
| something is not drawn | its **Display** section: `Opacity` 0, `Visibility layer` 0, `In viewport` false, and the camera's **Camera** section (`Sees`) against its `Position` | `find` it, read `drawn`, then `inspect(id)` |
| it is not in the scene at all | the Scene dock's filter: no row means it was never added, or was removed | `find({ name })` returns `[]` |
| it is in the wrong place, turned or stretched | **Transform**: `Position` is relative to its parent (named in **Node**), `World position` is where it ends up once its containers moved it; then `Anchor`, `Rotation`, `Scale` (negative for a mirror), `Skew`, `Flipped`, `Moved by transform` (a `translate()` on the transform, which `Position` does not show), the `Matrix` itself and `Bounds`. `F` brings it to the middle of the view | `inspect(id)`, section `Transform` |
| which object is this on screen | click it; click again for the one under it | `at(x, y)` |
| it does not collide | the Shapes overlay (`C`): no outline means no body. Then **Physics body**: `Type`, `Sensor`, `Collision type`, `Collision mask` | `inspect(id)`, section `Physics body`; no such section means no body |
| a Tiled or LDtk property is not read | **Tiled object** or **LDtk entity** on the object: what the level says it has, also for an object a game's own class built. A missing row means the level does not have it; a row there and not on the object means the class did not read it | `inspect(id)`, those sections |
| the wrong tile, or a tile's property | click the tile layer: **Tile under the click** gives its cell, ids, class and properties | `at(x, y)` then `inspect` |
| an animation does not play | the **Animation** preview: the one marked is the one playing; **Sprite** has `Animation paused` | `inspect(id).animations` |
| a shader effect does nothing | **Effects**: `off: this renderer runs no shader (Canvas)`, `off: it has no WGSL source`, or just `off`; then its uniforms | `inspect(id).effects[n].status` |
| an event never fires, or fires twice | the Events panel (`E`): the engine's events in order, with their values | `events({ filter })` |
| the game is slow | the Profiler (`P`): update against draw time. Then Record: what each class costs | `await monitor({ seconds: 5, costs: true })`: `frameMs.p95`, `slowFrames`, then `costs` |
| a change made it slower, or not | the same run before and after | `monitor()` twice: compare `fps`, `frameMs.average` and `p95` |
| memory keeps growing | the profiler's memory graph: a line that only climbs | `monitor({ seconds: 30 })`: `heap.growthPerSecond`, and `assets` at both ends |
| too many draw calls | the status bar's draw calls, climbing with the number of sprites: they are not batching (several images, not one atlas) | `performance().drawCalls` (WebGL, inspector open) |
| too much memory, or a level not freed | the Assets tab: the total, by kind, and the graph stepping at each load and unload | `assets()` before and after |
| a value that changes too fast to read | pin its row: it stays in the Watch panel whatever is selected | read it twice with `inspect` |

For frame times and memory over a longer run, `melonjs-performance`. For
driving the page and reading its console, `melonjs-testing`.

## Using it by hand

**The view.** While the game is paused the camera is the inspector's: in 2D
a drag pans and the wheel zooms, past the camera's bounds; under a
`Camera3d` a drag orbits, a right or Shift drag slides, the wheel goes
closer. The arrow keys, `+` and `-` do the same; in 3D a gizmo shows the
axes, and a click on the end of one looks from that side. `Home` returns to
the game's view, `F` frames the selection. While the game runs (the toolbar's
play button, or `pause: false`) the camera and the keyboard are the game's
again; the docks still show live values.

**Selecting.** A click on the game selects what is under it, and a second
click on the same spot what is under that. Nothing needs `isKinematic` or a
registered pointer event. Under a `Camera3d` meshes are found too, a floor
with `pickable: false` included. The Scene dock lists the world as a tree,
with a filter, and the stage's cameras after it.

**Overlays** (the viewport's menu): every bounding box (`B`), every body's
collision shapes (`C`), an arrow on every moving body (`V`), in 2D and 3D.

**Hiding.** The eye on a row (or `H`) takes a node off every camera, with
what is in it, to see what is behind; `Shift+H` shows everything again.

**The console.** The selection is `$me` (`$me.pos`, `$me.body.vel`), `null`
when there is none.

**Reload.** While registered it reloads the page when a file the page loaded
changes on the server, and comes back as it was: open, with its selection,
overlays and panels. Under Vite, which reloads by itself, only the coming
back applies. `watch: false` and `restore: false` turn each off.

On a narrow screen the docks share a sheet under the game, behind tabs, and
a pinch zooms.

## A game's own values

The Inspector dock lists a renderable's own simple fields (`health`,
`speed`, `state`) with no setup. For a value that is worked out, add a
section; it shows in the dock and in `inspect()` alike:

```js
inspector.groups.push({
    title: "Enemy",
    properties: (target) =>
        target instanceof Enemy
            ? [{ label: "Target", get: (enemy) => enemy.target?.name }]
            : [],            // an empty list leaves the section out
});

inspector.watch(player, "health");                 // kept in the Watch panel
inspector.select(player);                          // from code
inspector.selection.onChange((target) => { /* … */ });
inspector.events.entries;                          // the event log
```

In a minified build class names are letters. The engine's are recovered; a
game's need naming once:

```js
inspector.registerClassNames({ PlayerEntity, Enemy, Coin });
```

## What it does to the game

It reads, and gives the game back as it was on closing: the camera where it
was, the game resumed unless it was already paused. Two things to know:

- **Hiding a node** sets its `visibilityLayer` to 0 until it is shown again
  or the inspector closes. It is the one thing it changes in the scene.
- **It listens from the moment it is registered**: to the engine's events,
  for the log, and to assets as they load. Events published every frame are
  not listened to unless asked for.

What does not survive loading cannot be shown: the engine keeps no id for a
Tiled layer, and no custom properties (`extras`) or material names for a
glTF.

## Symptom → cause

| symptom | cause |
|---|---|
| `$inspector` is not defined | the plugin is not registered on this page, `consoleHandle: false` was passed, or the page already had a global of that name: use `plugin.cache.inspector.query` |
| `inspect(id)` returns `null` for an id that worked a moment ago | the node left the scene (removed, or its level unloaded): `find` it again |
| `performance().drawCalls` is `null` | they are counted on WebGL while the inspector is open: not on Canvas or WebGPU, and not while it is closed |
| `performance().costs` is empty | costs are recorded on demand: `inspector.recordCosts(true)`, let some frames run, read, then turn it off |
| `monitor()` reports 0 frames | the game is paused (the inspector pauses it on opening) or its tab is hidden: resume it, or pass `pause: false` |
| `performance().heapBytes` is `null` | only Chromium browsers tell the heap; `assetBytes` is an estimate that works everywhere |
| the tree shows classes as `e`, `IF`, `pz` | a minified build: `inspector.registerClassNames({ PlayerEntity, … })` |
| the Assets tab shows no source for an asset | it loaded before the plugin was registered: register it before `loader.preload` |
| the page reloads by itself during development | a loaded file changed on the server: that is `watch`, on by default; `watch: false` turns it off |
| the inspector opens by itself on page load | it was open when this page was last loaded in this tab: `restore`, on by default |
| the game stopped and the toolbar shows Play, though nobody paused it | the window, or the frame the game is in, lost focus: the engine pauses on blur. Click back in the game |
| with the inspector open, dragging and the arrow keys do not move the view | the game is running: the camera is the game's until it is paused |
| the inspector's key does nothing | a text field has the keyboard (one of its filters, or one of the page's), or the game uses `I`: pass `toggleKey`, or call `inspector.open()` |
| on a touch screen the game cannot be played with the inspector open | it takes every touch on the canvas to select: close it to play |
| zooming out shows nothing beyond the game's view | melonJS before 20.21: a paused world kept the culling of the frame it paused on; upgrade |
| a click selects a large invisible zone or a background first | it is on top there: click the same spot again to go one deeper, or pick the row in the Scene dock |
| a Tiled layer shows another layer's custom properties | two layers share a name: the level keeps no id for a layer, so they are told apart by name |

## Related skills

- `melonjs-testing` — running the game headless, reading its console and
  driving its input: where the query API is called from
- `melonjs-performance` — what to do about what the profiler shows
- `melonjs-plugins` — registering plugins, and the debug panel for a quick
  look at frame rate and hitboxes
- `melonjs-tilemaps` — what a Tiled or LDtk level gives its objects
- `melonjs-effects-and-shaders` — why an effect is off on Canvas
