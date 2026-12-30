# melonJS Inspector Plugin
![melonJS Logo](https://github.com/melonjs/melonJS/raw/master/media/Banner/Banner%20-%20Billboard%20-%20Original%20Logo%20-%20horizontal.png)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/melonjs/melonJS/blob/master/LICENSE)
[![NPM Package](https://img.shields.io/npm/v/@melonjs/inspector-plugin)](https://www.npmjs.com/package/@melonjs/inspector-plugin)

A read-only editor view of a running [melonJS](https://melonjs.org/) game.

![the inspector open on the 2D platformer example: the scene tree on the left, the game paused in the middle with the player's collision shapes drawn, and on the right its walk animation playing in the preview, with the profiler under the game](inspector-2d.png)

![the inspector open on the 3D platformer example: the view turned away from the game's camera, which is drawn in the scene, and the hero's glTF model selected with its parts, triangles and animations](inspector-3d.png)

Both are examples of this repository as they are, the [platformer](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/platformer) and the [3D platformer](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/platformer3d), with the inspector added by one line. See [Try it on the examples](#try-it-on-the-examples).

Press a key and the game pauses between two docks, as in a scene editor: the tree of everything in the world on one side, the properties of whatever you click on the other. Move the view around the level, or orbit a 3D scene, without the game knowing. Close it and the game carries on where it was.

- **Scene dock**: the world as a tree, as containers hold it, then the stage's cameras, with a filter by name, class or detail. A node without a name shows what tells it from the others: the words a text shows, a 3D light's type, its Tiled class, what its body collides as, its Tiled id. Lines link each node to what holds it, and two buttons open the whole tree or close it again
- **what each node has**, as small marks at the end of its row, so that the nodes worth opening are told from the others without selecting each: `B` a physics body, `fx` shader effects, `A` animations, `L` placed by the level (a Tiled object, an LDtk entity)
- **bookmarks**: the star on a row keeps that node in a list under the tree, a click away however deep it is, and still there after a reload
- **Assets panel**, behind a tab of the same dock: everything the game has loaded, by kind (images, maps, models, sounds, JSON...), with thumbnails and a filter. A click shows an asset larger with what is known of it: an image's size, a map's size in tiles and its layers, a model's meshes, what it takes in memory, where it was loaded from. At the top, what all of it takes in memory: the total, a bar by kind, and a graph over time, which steps up and down as levels are loaded and unloaded
- **hide and show** any node from the eye on its row, or `H` for the selection: a layer, a HUD, a whole container, to see what is behind. What was hidden shows again when the inspector closes
- **Inspector dock**: the renderable's own fields first (`health`, `speed`, `state`), then position, size, bounds, opacity, tint, the sprite's frame, the physics body, read again a few times a second. A filter at the top keeps the rows whose name or value holds what is typed (`pos|vel` for either)
- **values that lead somewhere**: the way to the node (`rootContainer / HUD / score`), each part a click on that ancestor; a field that is another renderable, with an arrow to go to it; a plain object or a list, opened in place
- **back and forward** through what was selected, as a browser goes through its pages: two buttons of the toolbar, or `[` and `]`
- **what the transform does**: where a renderable ends up once its containers have moved it, its rotation (in 3D, an angle about an axis: `90° about Y`), its scale (negative for a mirror), a skew, a flip, a move held by the matrix rather than by its position, and the matrix itself when it is not the identity
- **click to select**: what is under the pointer, then on the next click what is under that; nothing needs registering for pointer events
- **or play the game**: press Play, and the pointer and touches are the game's again, so a game played with the mouse or with on-screen touch controls is played with the docks showing its values; pause it, and a click selects
- **actions**: a game's own debug buttons (`inspector.addAction("Give 100 coins", ...)`), in an Actions tab beside the Inspector, where one can also be written on the spot, as a few lines of JavaScript the browser keeps for the page: see [Actions](#actions)
- **a view of your own**: in 2D, drag to slide and wheel to zoom, past the camera's bounds; in 3D, drag to orbit, right-drag (or Shift) to slide, wheel to go closer
- **a camera bar** on the viewport: closer, further, back to the game's view; the arrow keys, `+` and `−` move the view too
- **an orientation gizmo** in 3D: the world's three axes in the corner of the viewport, turning with the camera. Click the end of an axis to look from that side, drag it to turn the view
- **the game's own view, always in sight** once the inspector's view has left it: a dashed frame in 2D, the camera and what it sees in 3D
- **collision shapes** of the selection drawn over it (2D), as the physics adapter gives them
- **the tile under the click** on a tile layer: its cell, id and tileset, its class, its animation and the properties set on it in the editor
- **what the level says** of what it placed, whether it was made with Tiled, LDtk or as a glTF scene: see [Levels and models](#levels-and-models)
- **cameras** are in the tree too: zoom, bounds, what a 2D one sees, a 3D one's lens and angles
- **docks you can resize** from their edge and hide from the toolbar; the layout is remembered
- **panes on another screen**: the Scene, the Assets, the Inspector, the Actions, the Profiler and the Events each move into a browser window of their own, as live there as in the inspector, and come back by a button or by closing the window: see [Panes in their own window](#panes-in-their-own-window)
- **an outline** around the selection, in 2D and in 3D, turned off from the Overlays menu (`O`) when it is in the way
- **play and pause** from the toolbar, to watch values change while the game runs. While it runs, the camera and the keyboard are the game's; pause, and the free view is back
- **a frame at a time**: the **Step** button beside Play, or `N`, runs one frame of the paused game and stops again, to catch what lasts a frame; hold the key to let it run slowly
- **overlays** over the whole scene, from the Overlays menu in the viewport's header: every bounding box (`B`), every body's collision shapes (`C`), an arrow on every moving body (`V`), in 2D and in 3D, and the lights (`L`, on by default): an icon where each one stands, in its colour, a directional light as a sun on the orientation gizmo, and the selected light's range, cone or radius; a click on an icon selects its light
- **`$me` in the console**: the selected object, within reach of the browser's own console, as devtools keep the selected element in `$0`
- **a watch list**: pin any value from the Inspector dock and it stays in a Watch panel at the top of the dock, whatever is selected, read again as the game runs. A few values of a few objects, side by side
- **reload on change**: the page is loaded again when one of the files it loaded changes on the server (a script, a map, an image, a model), and the inspector comes back as it was: open, with the same selection, overlays and profiler
- **a profiler** in a panel under the viewport, from the status bar or `P`, to understand how a game runs:
  - **frame times**: a graph of what each frame's update and draw took, against the 60 frames a second line, with how many frames were slow
  - **draw calls and triangles**: what each frame asks of the graphics card (WebGL and WebGPU), the number that tells whether batching is working
  - **memory**: a graph of what the page holds where the browser tells (Chromium ones), and of what the loaded assets take where it does not (Safari, Firefox), with the pooled objects
  - **cost by class**: press Record, and the `update` and the `draw` of every object are timed and summed by class, the dearest first, each with its own time and not its children's. A click on a class lists its instances in the Scene panel. Stopped, the average over the recording stays in the table, to be downloaded (⤓) or discarded (✕)
- **a status bar** under the viewport: frame rate, the time an update and a draw take (averaged over the last frames), how many renderables there are and how many are drawn, the draw calls of the last frame, the renderer (WebGPU, WebGL 2 or Canvas) and what the sounds play through (Web Audio or HTML5 Audio, with "suspended" while the browser holds them back until a click). A click on the renderer lists the others, to load the page again on one of them: see [Another renderer](#another-renderer)
- works on the WebGPU, WebGL and Canvas renderers, and draws nothing into the game's frame
- it reads the game and leaves it as it was: the camera, the pause, the pointer and whatever was hidden are given back when it closes. The exception is an action the game itself added, which does what the game wrote it to do

It complements the [debug plugin](https://www.npmjs.com/package/@melonjs/debug-plugin), which shows frame times and hitboxes.

## Install

```sh
npm install melonjs @melonjs/inspector-plugin
```

It needs melonJS 20.25 or later.

## Use

```js
import { Application, plugin } from "melonjs";
import { InspectorPlugin } from "@melonjs/inspector-plugin";

const app = new Application(800, 600, { parent: "screen" });
await app.init();

// once app.init() is done
plugin.register(InspectorPlugin, "inspector");
```

Press `I` to open it, and `I` again to close it, or click the **Inspector** button in the game's bottom-left corner, the way in on a phone or a tablet. The button is left out with `button: false`, for a game that opens the inspector itself, and in a browser a script drives (`navigator.webdriver`: a test, a screenshot tool, the MCP server), where `button: true` shows it all the same.

Keep it out of a production build:

```js
if (import.meta.env.DEV) {
    const { InspectorPlugin } = await import("@melonjs/inspector-plugin");
    plugin.register(InspectorPlugin, "inspector");
}
```

To ship it on purpose, in a demo for instance, have the build keep the names of classes. A bundler shortens them, and the Scene dock and the query then show `x` for a `Car`. With Vite 8:

```js
// vite.config.js
export default {
    build: { rolldownOptions: { output: { keepNames: true } } },
};
```

## Layout

Laid out as scene editors are: the play control in the middle of the top bar, with the Step button and the Pick toggle beside it and the way back through the selections on the left; on the left a dock with the Scene and the Assets behind tabs, on the right a dock with the Inspector and the game's Actions behind tabs, each resizable; the game between them, with a header for the view and the Overlays menu, an orientation gizmo in its top right corner in 3D, and under it a status bar, with the profiler's panel opening above that. Any of the docks' tabs, and the panels under the game, can be moved to a window of its own: see [Panes in their own window](#panes-in-their-own-window).

On a narrow screen (a phone, or a narrow frame, under 760 CSS pixels) there is no room for a dock on each side of the game: the docks share a sheet under it, one at a time behind Scene and Inspector tabs. A tap on the tab in front lowers the sheet, and a tap on the paused game brings the Inspector forward. The profiler and the Events panel take the sheet's place, and raising the sheet puts them away. Rows and buttons are larger, for a finger. The top bar keeps to the play control, the Pick toggle and the way out: press Play to play a game with its touch controls. The buttons that go back and forward through the selections are left out, for want of room.

## Panes in their own window

With a second screen, the game can have the first to itself. Six panes move out, each into a browser window of its own: the four tabs of the docks (**Scene**, **Assets**, **Inspector**, **Actions**) and the two panels under the viewport (**Profiler**, **Events**). The Watch list goes with the Inspector it is part of, and the bookmarks with the Scene. The game's view, the toolbar and the status bar stay where they are.

- The **⧉** button at the end of a dock's tabs moves the tab in front out; the Profiler and the Events have theirs at the end of their own heading. From code, `inspector.popOut("profiler")`.
- A pane in its window is the same pane, drawn from the same inspector: it follows the game, a click in it selects, and the inspector's keys work while its window has the keyboard.
- **⇲ Dock**, in the window's bar, puts the pane back; so does closing the window, and `inspector.dock("profiler")`. A dock with both its tabs out gives its room to the game.
- The windows close when the inspector closes, and open again with it. Where each one was, and its size, is remembered for the page.
- After a reload, a pane that was out is out again, **in the same window**: the page leaves its windows open for a few seconds when it goes, and the next load takes them over by their name, which a browser allows without a click. A window nobody comes back for closes itself. With `restore: false`, the windows close with the page.
- A browser opens a window for a click or a key, not for a script on its own. Where it opens none (a pop-up blocker, a sandboxed frame), the pane stays in its dock, `popOut` returns `false`, and the dock, the status bar and the button say why. Some hosts (an app's web view) give one window and refuse a second: put a pane back to move another out. Nothing is thrown.
- Not on a narrow screen: the buttons are left out there, and a pane that was out comes back when the screen becomes one.

## Controls

| | 2D | 3D (`Camera3d`) |
|---|---|---|
| click | select what is under the pointer; again on the same spot, what is under that, and nothing after the last | the same, among meshes |
| drag | slide the view | orbit around what the camera looks at |
| right-drag, or Shift and drag | slide the view | slide the view |
| wheel, or a pinch | zoom, around the pointer | go closer or further |
| two fingers moved together | slide the view | slide the view |
| `+` / `−`, or the camera bar | zoom in and out, about the middle of the view | go closer or further |
| arrow keys | slide the view | orbit; with Shift, slide |
| the orientation gizmo | | click the end of an axis to look from that side; drag it to orbit |
| `Home`, or the camera bar's readout | back to the game's view | the same |
| `F` | centre the view on the selection | the same |
| `H` | hide the selection, or show it again; with Shift, show everything hidden | the same |
| `N`, or the toolbar's Step | run one frame of the paused game; held, one frame after the other | the same |
| `P` | show or hide the profiler | the same |
| `E` | show or hide the Events panel | the same |
| `B`, `C`, `V`, `L` | draw every bounding box, every collision shape, every velocity, the lights | the same |
| `O` | outline the selection, or stop | the same |
| `[` / `]`, or the toolbar's arrows | back to what was selected before, and forward again | the same |
| `Esc` | clear the selection (or put the list of keys away) | the same |
| `?`, or the toolbar's `?` | list these keys over the view | the same |
| click on a row of the Scene dock | select it, or let go of it when it is selected | the same |
| double click on a row of the Scene dock | select it and centre the view on it | the same |

A 2D trail is found on its ribbon, not in the empty part of its box. In a 3D scene a click finds meshes (`Mesh`, `Sprite3d`, the parts of a `GLTFModel`), and a floor that set `pickable` to false too: that flag keeps a mesh from the game's own picking, not from the inspector.

**Pick**, in the toolbar, is on while the game is paused and off while it runs. Pressed, it changes that for the one or the other: turn it on in a running game to select what moves. With it off, none of the rows about the pointer apply: clicks, drags, the wheel and touches go to the game, and a node is selected from the Scene dock. The view is moved with the keys and the camera bar.

While the game runs, the keyboard is the game's: of all these keys, only the one that opens and closes the inspector is read.

What the keyboard is on (reached with Tab) is ringed in red. A key typed in a field is not a shortcut: in a filter of the inspector, where `Enter` or `Esc` gives the keyboard back, or in a field of the game's own page.

## Options

```js
plugin.register(InspectorPlugin, "inspector", {
    toggleKey: input.KEY.F2,   // the key that opens and closes it (default: I)
    pause: false,              // keep the game running when it opens (default: true)
    open: true,                // open as soon as it is registered (default: false)
    button: false,             // no button in the game's corner to open it (default: true)
    profiler: true,               // open with the profiler showing (default: false)
    events: true,                 // open with the Events panel showing (default: false)
    consoleHandle: "$me",         // the selection's name in the console, or false (default: "$me")
    watch: true,                  // reload the page when a file it loaded changes (default: at a local address only)
    restore: true,                // come back as it was after a reload (default: true)
    overlays: { shapes: true },   // drawn over the scene: bounds, shapes, velocity, lights; one left out keeps its default (default: the lights only)
    outline: false,               // leave the selection without its outline (default: true)
    pick: false,                  // always leave the pointer and touches to the game; true: never (default: only while it runs)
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
inspector.selectionBack();           // what was selected before; selectionForward() to come back

inspector.step();                    // one frame of the paused game; step(30) for thirty
inspector.reloadOn("webgpu");        // the page again on another renderer ("webgl", "canvas"); null for the game's choice
inspector.pick(x, y);                // what is under a point of the screen, front to back
inspector.registerClassNames({ PlayerEntity });   // for a minified build
inspector.watch(player, "health");   // keep a value in view: see "Watching values"
inspector.addAction("Give 100 coins", () => { game.coins += 100; });   // see "Actions"
inspector.userActions.entries;       // the actions written in the Actions tab: set(action), remove(label), undoRemove()
inspector.bookmarks.add(player);     // and remove(player), has(player), entries, clear()
inspector.togglePick(false);         // the pointer is the game's, paused or running; togglePick(true) takes it back
inspector.isPicking;                 // whether a click selects now
inspector.hide(hud);                 // and show(hud), showAll(), isHidden(hud)
inspector.recordCosts(true);         // time every object's update and draw, by class; false stops, and keeps the recording in the profiler
inspector.toggleProfiler();          // or toggleProfiler(true) / toggleProfiler(false)
inspector.toggleEvents();            // the Events panel, the same way
inspector.popOut("profiler");        // a pane in its own window: true when it is; call it from a click
inspector.dock("profiler");          // and back; inspector.poppedOut lists the panes that are out
inspector.events.entries;            // the engine's events so far: name, time, detail, count
inspector.toggleOverlay("shapes");   // "bounds", "shapes", "velocity" or "lights"; a second argument sets it on or off
inspector.toggleOutline(false);      // the selection's outline, off or on
inspector.frameSelection();
inspector.resetView();
inspector.destroy();
```

## How a game runs

The profiler answers the three questions a slow game raises.

**Is it the game's logic, or its drawing?** The frame graph stacks each frame's update (blue) on its draw (orange). The dashed line is a sixtieth of a second: a frame over it is counted slow.

**Is it asking too much of the graphics card?** The engine batches what it draws, so what matters is not how many things are drawn but how many times the card is asked: the draw calls. A number that climbs with the number of sprites means they are not batching, usually because they come from different images rather than one atlas. Counted on WebGL and WebGPU, by listening in on the renderer while the inspector is open and while a monitoring runs; a Canvas renderer has none.

**Which objects is it?** Press Record in the profiler. Every object's `update` and `draw` are timed and summed by class, each class with its own time (what a container spends in its children is theirs). Recording slows the game a little, so it is something to turn on to look and off again, and the page's clock is coarse (a tenth of a millisecond in most browsers), so a figure is an average over many calls: good for telling what is expensive from what is not. `inspector.recordCosts(true)` does the same from code.

Press Record again to stop. The table then shows the average over the whole recording, which stays until it is discarded (✕), or until another is started. ⤓ downloads it as a JSON file, to keep or to compare with one made after a change: the versions and the renderer it was made with, `duration` in milliseconds, `frames`, `costs` (for each class, the most there were at once, and its `update` and `draw` in milliseconds a frame), and `samples`, the same four times a second along the way. These are times of the page's own code: what the graphics card then takes is told by the draw calls and the triangles.

Memory is the last panel: what the page holds over time (a sawtooth is the garbage collector, a line that only climbs is a leak), and what the loaded assets take, which the Assets panel breaks down kind by kind and asset by asset.

### Another renderer

The status bar names the renderer drawing the game. A click on it lists the others, to see whether a slow frame or a wrong colour is the game's or one renderer's: the page is loaded again with `#webgpu`, `#webgl` or `#canvas` in its address, the flags the engine reads at start, its other flags kept. The game starts over, paused, and the inspector opens as it was, even where the game was running. Where the address already asks for one, the menu also offers the game's own choice, which takes the flag out. A renderer this browser cannot give is listed but not offered (no WebGPU adapter, no WebGL 2), and Canvas is not offered to a game with a 3D camera, which it does not draw. `inspector.reloadOn("webgpu")` does the same from code.

## From a script: the query API

Everything the docks show is also given as plain data, for a test, a script or a coding assistant driving the page: `inspector.query`, which is `$inspector` in the page. It returns only numbers, strings, booleans, lists and records of those, so a result can be logged, compared or sent as it is. It reads the game and changes nothing in it, but for the calls that say so: `runAction`, which runs an action the game itself added; `step` and `trace`, which run the game for some frames; `view`, `overlays` and `closeInspector`, which open, move and close the inspector's view (the game paused while it is open); and `set`, which changes one value. It works with the inspector closed.

Everything is named the same way throughout: a node by its `id`; a place on the screen in renderer pixels from its top left corner (`at`, a node's `screen`, a click); a value of a node by its dotted path on it, as its code names it (`pos.y`, `body.vel.y`, `alpha`).

```js
$inspector.overview();                          // what is running: renderer, camera, level, performance
$inspector.find({ class: "Enemy" });            // the nodes that match, anywhere in the scene
$inspector.inspect(id);                         // every section of one node, as rows of label and value
```

| call | gives |
|---|---|
| `overview()` | the engine's version, the renderer, `"2d"` or `"3d"`, the screen's size, paused or not, `loading` (the loading screen is up, or the game has not drawn a frame since), the level and its format, the cameras, the selection, and `performance()` |
| `tree({ depth, from, limit })` | the scene from the world down, `depth` levels of children (3 unless given), or from the node `from` names |
| `find({ name, class, text, limit })` | the nodes whose name, class, or any of what names them holds the text, in any case |
| `inspect(id)` | one node: each section of the Inspector dock with its rows, a sprite's `animations`, its shader `effects` with their uniforms and source. Without an id, the selection |
| `at(x, y)` | what is under a point of the game's screen, in renderer pixels, the one on top first: what a click there selects |
| `select(id)` | selects the node in the inspector, for the person looking; `null` for nothing |
| `actions()` | the actions of the Actions tab: each one's `label`, `group` and `origin`, `"code"` for one the game added with `addAction`, `"user"` for one written in the tab |
| `runAction(label)` | runs one, as a click on its button does; a promise of `{ ran, error }`: whether it ran, and the error it threw when it did not |
| `step(frames, { pause, resume })` | not a reading: runs the paused game for whole frames (1 unless given) and leaves it paused; `true` once they ran, `false` when the game is not paused or is loading. `pause: true` pauses a running game first, `resume: true` runs it again after |
| `trace(id, paths, frames)` | not a reading: runs the game `frames` frames (60 unless given, at most 600) as `step` does, a running game paused first, and reads up to 8 values of one node after each: `{ paths, frames: [{ frame, values }], ran }`, frame 0 as found. A value that is an object is written as the dock writes it; one that is not there is `null` |
| `collisions(id)` | a node's body: its `collisionType` and `collisionMask`, as bit masks and by the names of `collision.types`, and the bodies whose boxes overlap it now, each with whether the two masks let them collide. `null` for a node with no body |
| `collides(a, b)` | whether two nodes' bodies can collide (each one's mask holds a type of the other), `why` not, in words naming the bit, and whether their bounds overlap now |
| `ray(from, to)` | casts a ray through the physics from the middle of one node to the middle of another: what it meets first (`hit`), whether that is the node it was cast to (`reaches`), and where. The node it starts from is not met. `null` when the physics casts no rays |
| `view({ node, along, closer, reset })` | opens the inspector's view (the game paused, its camera lent) and moves it: `node` to the middle, whole; `along` a world axis (`"x"`, `"-y"`...) in 3D; `closer` notches, negative for further; `reset` back to the game's view first. Gives `{ readout, at, looking }`: how far in it is, where it stands in world units (in 3D the camera's eye, in 2D the middle of what it shows) and, in 3D, which way it looks, of length 1 (`y` grows downward, so `0, 1, 0` is straight down) |
| `overlays({ bounds, shapes, velocity, lights })` | shows (`true`) or hides (`false`) the overlays drawn over the game while the view is open; gives which are shown |
| `closeInspector()` | closes the view: the camera goes back to the game, which runs again unless it was paused before |
| `picture()` | the frame as the renderer draws it, a PNG in base64: its own pixels, at its own size, without the overlays. What a colour is measured on |
| `set(id, path, value)` | changes one value of a node, as an assignment in its code would: a property it has already, to a number, a string or a boolean, the kind it holds. `{ set, before, after, error }`, as `runAction` gives `{ ran, error }` |
| `events({ filter, limit })` | the engine's events, the latest last |
| `assets()` | what is loaded, by kind, with about what each takes in memory |
| `performance()` | one reading: frame rate, update and draw time, objects and how many are drawn, draw calls (while the inspector is open), heap, asset memory, and what each class costs while `recordCosts(true)` is on |
| `monitor({ seconds, interval, costs })` | a stretch of time, as a promise: see below |
| `startMonitoring()` / `stopMonitoring()` | the same, for a stretch that ends on something happening rather than on a clock |

A node is `{ id, name, class, detail, kind, children, drawn, notDrawn, screen }`. Its `id` is given by the query and stays the same for as long as the node lives, on this page: it is what `inspect`, `tree`, `select` and the other calls take. `notDrawn` says why `drawn` is false: `"transparent"`, `"layer"` (its visibility layer is off), `"off camera"`, or `"parent"` (a container it is in is not drawn); `null` when drawn. `screen` is where it is on the screen, through the game's main camera, in renderer pixels: `{ x, y, width, height }`, whole, not cut to the screen, `null` for a camera or what has no size. In 3D, a box the camera stands in or beside (a floor, a wall, water) is measured from where the camera starts to draw, and can reach far past the screen's edges; one wholly behind the camera is `null`. The MCP tools click, crop and measure the part of a node that is on the screen. It means nothing after a reload. A row is `{ label, value, raw }`: the value as the dock writes it, and the value itself when it is a number, a string or a boolean. A game's own sections (see [Your own sections](#your-own-sections)) are in `inspect()` too.

**Monitoring.** `performance()` is one reading; `monitor()` follows the game for a while and says what it measured, as a figure to compare with the next run's:

```js
const run = await $inspector.monitor({ seconds: 10 });
run.fps;                     // frames a second over the ten
run.frameMs.p95;             // 95 frames in 100 took less than this, update and draw together
run.slowFrames;              // how many missed a sixtieth of a second
run.heap?.growthPerSecond;   // bytes a second: climbing all along a long run is a leak
run.assets;                  // what the loaded assets took, at the start and at the end
```

The report has every frame's update and draw time summed up (least, most, average), the slow frames counted, draw calls and triangles (counted for the time of the monitoring, on WebGL and WebGPU), the heap where the browser tells it (start, end, least, most, growth), the assets' memory and the pools at both ends, and `samples`: what was read at each interval, in order, for a graph or to see when a figure moved. With `costs: true` it also records what each class costs over that time, and turns the recording off again after.

**A frame at a time.** `step()` is the engine's `state.step()` (melonJS 20.21): each frame is updated and drawn as a frame of the running game is, one logic step long whatever the time it takes, and the call returns once they are done. A script that pauses the game and steps it gets the same game on every run, where waiting some milliseconds lets a different number of frames go by:

```js
$inspector.step(1, { pause: true });    // stop the game, one frame on
$inspector.step(30);                    // half a second of it
$inspector.inspect(id);                 // the node as those frames left it
```

For monitoring, the game has to be running: a paused game draws no frame of its own, and the report then counts none. For a stretch a script drives itself:

```js
$inspector.startMonitoring();
// ... play the level through ...
const run = $inspector.stopMonitoring();
```

From Playwright, or any tool that runs a line in the page:

```js
const stuck = await page.evaluate(() => $inspector.find({ name: "player" })[0]);
const report = await page.evaluate((id) => $inspector.inspect(id), stuck.id);
```

`consoleHandle: false` leaves the global out; `plugin.cache.inspector.query` is the same object.

For a coding assistant, the same API comes as an MCP server: see [the next section](#for-a-coding-assistant-the-mcp-server).

## For a coding assistant: the MCP server

The package comes with a [Model Context Protocol](https://modelcontextprotocol.io) server, so that a coding assistant can look inside the running game: what is in the scene, the values of any object, what fired, how fast it runs and what it holds in memory. It can also press keys and click, to reproduce a problem and look again. An assistant reading a game's source knows what the game should do; with this it sees what the game is doing.

It is a thin layer over the query API above: the server opens the game in a browser it drives, and asks the inspector in the page. The game needs nothing beyond registering the plugin.

**The assistant is given the server.** For Claude Code:

```sh
claude mcp add melonjs-inspector -- npx -y @melonjs/inspector-plugin
```

For any other MCP client, as its configuration writes it:

```json
{
	"mcpServers": {
		"melonjs-inspector": {
			"command": "npx",
			"args": ["-y", "@melonjs/inspector-plugin"]
		}
	}
}
```

In a project that already has the plugin installed, `npx melonjs-inspector-mcp` runs the same program without downloading anything.

**A browser.** The server uses, in this order: the one named with `--browser` or `MELONJS_INSPECTOR_BROWSER`, the Chromium that Playwright installed (`npx playwright install chromium`), or Google Chrome.

Then start the game's dev server and ask: "open the game at http://localhost:5173 and tell me why the player does not collide with the crates".

### Tools

| tool | what it does |
|---|---|
| `open_game` | opens the game at an address and connects to its inspector; returns the overview (`loading: true` while the loading screen is up). Call it first. With `seed`, `Math.random` draws the same numbers on every run |
| `game_overview` | engine version, renderer, 2D or 3D, the level and its format, the cameras, a performance reading |
| `scene_tree` | the scene from the world down, as deep as asked, or from one node; each node with why it is not drawn and where it is on the screen |
| `find_nodes` | the nodes matching a part of a name or a class, anywhere in the scene |
| `inspect_node` | everything about one node: transform, display, physics body, what its Tiled map or LDtk level says of it, animations, shader effects with their uniforms and source |
| `nodes_at` | what is under a point of the game's screen, the one on top first |
| `game_events` | the engine's events since the game started, in order, with their values |
| `game_assets` | what is loaded, by kind, with about what each takes in memory |
| `game_actions` | the debug actions of the game (see [Actions](#actions)), those it added and those written in the Actions tab: their labels, groups and origin |
| `game_performance` | one reading: frame rate, update and draw time, objects, heap, asset memory |
| `monitor_game` | follows the game for some seconds: frame times (average, 95th percentile, slow frames), draw calls and triangles, heap growth, asset memory, and optionally what each class costs |
| `press_keys` | holds keys down for a time, as a player does |
| `click_game` | clicks the game at a point of its screen, or in the middle of the part of a node on the screen |
| `run_action` | runs one of those actions by its label, and says whether it ran or what it threw |
| `step_frames` | pauses the game and runs it an exact number of frames (1 unless given, at most 600), to look at one frame at a time; `keys` are held down for every frame; `resume` lets it run again after |
| `trace_values` | runs the game an exact number of frames and reads values of one node after each, by their paths (`pos.y`, `body.vel.y`): a jump, a landing, a flag that flips; `keys` are held down for every frame, so a jump is traced from the frame it starts |
| `check_collisions` | a node's body: what it collides as and with what, and what overlaps it now; with `with`, whether two nodes can collide and which bit stops them |
| `cast_ray` | what stands first between two nodes, through the physics, and where |
| `move_view` | opens the inspector's view and moves it onto a node, along an axis, closer or further, with the overlays asked for (bounds, shapes, velocity, lights), and says where it stands and which way it looks; the game is paused |
| `close_inspector` | closes the view: the camera back to the game, which runs again unless it was paused before |
| `set_value` | only with `--allow-edits`: changes one value of a node (a number, a string or a boolean it holds), to try a fix before writing it |
| `wait` | lets the game run before the next call |
| `screenshot` | a picture of the game as drawn now: the whole screen, a node or an area, enlarged up to 8 times; `keep` keeps the frame under a name for `compare_screenshots` |
| `read_pixels` | the colours of a node's area, an area or a point, as numbers: each channel's average, least and most |
| `compare_screenshots` | how many pixels changed between a kept frame and another or now, the rectangle round the changes, and the largest difference |
| `console_messages` | the errors and exceptions the page reported, with `level` its warnings or everything it logged too, each with its stack, and the title of the console group it was said in (where the engine says what is deprecated) |
| `close_game` | closes the game and the browser |

The tools that look are read-only: they change nothing in the game. `press_keys` and `click_game` are what a player could do, `step_frames` and `trace_values` let the game run its own frames, `move_view` lends the game's camera to the inspector while the game is paused (`close_inspector` gives it back), and `run_action` runs what the game's own developer put behind a button, in the game's code or in the Actions tab. `set_value`, which changes a value, is offered only to a server started with `--allow-edits`. There is no tool that runs code of the assistant's in the page, and none that writes an action.

Colours are measured on the frame as the renderer draws it (the query's `picture()`): its own pixels, at its own size. `screenshot` shows the canvas as the page shows it, larger or smaller and smoothed, with the inspector's overlays when its view is open; `read_pixels` and `compare_screenshots` do not judge from that.

Node ids come from `find_nodes`, `scene_tree` and `nodes_at`, and are good for as long as the game stays open.

### Options

```
melonjs-inspector-mcp [--headed] [--browser <path>] [--channel <name>] [--browser-arg <arg>]... [--allow-edits]
```

| option | |
|---|---|
| `--headed` | show the browser's window, to watch what the assistant does, or to play the game yourself between two of its calls |
| `--browser <path>` | the browser's program; also `MELONJS_INSPECTOR_BROWSER` |
| `--channel <name>` | an installed browser by name: `chrome`, `msedge` |
| `--browser-arg <arg>` | one more argument for the browser's command line; may be repeated |
| `--allow-edits` | offer `set_value`, which changes values in the game: for trying a fix before writing it |

### What to know

- **The game runs in the server's own browser**, not in the tab you have open: it is a second copy of the game, started from the same address. With `--headed` you can see it.
- **A headless browser may have no GPU**, and then runs the game on a software renderer: correct, but slow. Frame rates measured there say how one run compares with another, not how the game runs for a player. `--headed`, on a machine with a display, uses the real one.
- **The heap is only told by Chromium browsers**, which is what the server uses.
- **It opens whatever address it is given.** It is meant for a game's own dev server.
- **The same run twice** takes a `seed` (the game draws the same random numbers) and `step_frames` or `trace_values` rather than `wait` (the same number of frames, where waiting lets a different number go by). `compare_screenshots` then shows only what a change of code changed.

### From a script

The piece that drives the browser can be used without MCP, for a test or a script of your own:

```js
import { GameSession } from "@melonjs/inspector-plugin/mcp";

const game = new GameSession();
await game.open("http://localhost:5173", { width: 1280, height: 800 }, { seed: 1 });
const [player] = await game.ask("find", { name: "player" });
await game.press(["ArrowRight"], 500);
const report = await game.ask("inspect", player.id);
// a picture kept, a frame run, and what changed between the two
await game.screenshot({ keep: "before" });
await game.ask("step", 30, { pause: true });
const changed = await game.compare("before");
const colours = await game.pixels(player.screen);
await game.close();
```

## Events

The Events button of the status bar (or the E key) opens a list of the engine's events as they are published, the latest at the bottom: a state change, a stage reset, a level loaded, a key going down, a resize, a lost context. Each with when it happened, since the page loaded, and what it was published with. It answers "did that fire, and in what order?" without a `console.log` in each listener.

- The log starts with the plugin, not with the panel: opening it shows what happened at boot too. It keeps the last 500.
- An event published again with the same values is counted (`×3`) rather than repeated.
- What the engine publishes every frame (`GAME_UPDATE`, `GAME_BEFORE_DRAW`, `POINTERMOVE`, `WORLD_STEP`...) is left out, or the list would hold nothing else. The "every frame" box keeps them too.
- The filter keeps the events whose name or values hold what is typed; Pause stops the list to read it, Clear empties it.

These are the events of the engine's `event` module. A game's own events, published under names of its own, are not listed. The panel takes the profiler's place under the viewport, and the profiler takes its own back.

From code the log is `inspector.events`: its `entries` (`name`, `time`, `detail`, `count`), `pause()`, `clear()`, `includeEveryFrame()`.

## Actions

Some states take minutes of play to reach: the third level, a full inventory, the boss at its last life. A game adds a button for each to the inspector, and they are a click away in the **Actions** tab, beside the Inspector:

```js
const inspector = plugin.cache.inspector;

inspector.addAction("Give 100 coins", () => { game.coins += 100; });
inspector.addAction("Skip to level 3", () => level.load("level3"), { group: "Levels" });
inspector.removeAction("Give 100 coins");
```

- An action is named by its label: adding one of the same label replaces the first, `removeAction(label)` takes it away. `group` is the heading it is listed under.
- An action that throws, or whose promise is rejected, does not break the inspector: its button is marked as failed, with the error under it, until it is run again. One that returns a promise shows as running until it settles.
- Once an action is done the game is drawn again and the docks read it again, so what it changed shows even while the game is paused.
- A program runs them too: `inspector.query.actions()` lists them (`label`, `group`, `origin`), and `await inspector.query.runAction(label)` runs one and returns `{ ran, error }`. The MCP server has them as `game_actions` and `run_action`: an assistant asked to check the third level goes there the way the developer does.

The list itself is `inspector.actions` (`entries`, `get`, `add`, `remove`, `run`, `clear`, `onChange`).

### Written in the tab

An action does not have to be in the game's code. **+ New action**, at the bottom of the tab, opens a form: a name, a heading to list it under (optional), and a few lines of JavaScript, coloured as they are typed. Tab indents and Enter keeps the indent, as in an editor; Escape leaves the field.

```js
// "Full health", with a renderable selected
$me.health = $me.maxHealth;

// "Select the player": a snippet may return a promise, which is waited for
inspector.select(inspector.app.world.getChildByName("player")[0]);
```

- The snippet is the body of a function given two names: **`$me`**, the selected renderable (`undefined` when nothing is selected), and **`inspector`**, the plugin. It sees the page's globals as any script does, and nothing of the game's modules: what a game wants its snippets to reach, it puts within reach (`inspector.app`, a global of its own).
- They are listed under **Written here**, after the game's own, each with a button to change it (✎) and one to delete it (✕); a deleted one can be put back with **Undo** for ten seconds. The game's own have neither: they are changed in the game's code.
- A snippet that throws is a failed action like any other: marked, with its error, and the game's loop never sees the error. One that cannot be read as JavaScript is not saved, and the form says what is wrong with it.
- They are kept in the browser's local storage, for each page, and are back after a reload, and the next day. `restore: false` keeps none.
- **The game's own wins**: when the game registers an action under the label of one written here, the game's is the one listed and run, and the form says so. The one written here is kept, greyed, and runs again if the game's is removed.
- A program lists and runs them as the others (`origin: "user"`). It cannot write one: neither the query API nor the MCP server takes code as text, so an assistant driving the inspector runs what the developer wrote, and nothing of its own.

From code they are `inspector.userActions`: `entries` (`label`, `group`, `code`), `set(action, replacing)`, `remove(label)`, `isShadowed(label)`, `check(code)`.

Running an action is, with stepping, the way a program driving the inspector changes the game's own state, and it runs the code its developer registered or wrote under that label, nothing else.

## Around a large scene

**Marks on the rows.** At the end of a row of the Scene dock, before the eye: `B` the node has a physics body, `fx` shader effects (with how many when the pointer rests on it), `A` a sprite with animations, `L` it was placed by the level, as an object of a Tiled map or an entity of an LDtk level. They are read at most once a second for each node, and again when a level is loaded.

**Bookmarks.** The star on a row (it shows when the pointer is on the row, and stays once lit) adds the node to the Bookmarks list under the tree. A click on a bookmark selects its node and brings it to the middle of the view; its cross lets it go. A bookmark whose node left the scene is dropped. Bookmarks are kept in the browser's local storage for each page, as the way down the tree to each node, so they are found again after a reload, and the next day. `restore: false` keeps none.

**Back and forward.** The two arrows on the left of the toolbar, or `[` and `]`, go back through what was selected and forward again. A node that left the scene is passed over; selecting something else after going back drops what was ahead, as a browser does. After `Esc`, back leads to what was selected.

**The whole tree.** The two buttons beside the Scene dock's filter open every container (the first 500, from the top, in a tree larger than that) and close them all again.

## Animations

A selected sprite with animations gets an Animation section: the frame it is on, drawn from its own picture, with each animation by name and its number of frames. The one the sprite plays is marked.

By default the preview follows the sprite as the game runs. Clicking an animation plays that one instead, each frame for its own delay, on the preview's own clock, so it plays while the game is paused. The arrows step a frame at a time, the slider scrubs, and Live goes back to what the sprite shows. Under it: the animation, the frame of how many, its delay and its size.

It only reads: the sprite keeps the animation and the frame it had. A sprite of one picture has no such section, and a `GLTFModel` lists its clips in its Model section, without a preview.

## Shaders

A selection with post effects (`addPostEffect`), a camera included, gets two sections.

**Effects** lists them in the order they are applied, each with whether it is on, and when it is not, why:

- `off`: the game turned it off (`effect.enabled = false`)
- `off: this renderer runs no shader (Canvas)`: effects need WebGL or WebGPU, and do nothing without saying so on the Canvas renderer
- `off: it has no WGSL source` (or GLSL): the effect is not written in the language this renderer runs
- `shared` marks an effect several renderables use, which is one draw for all of them

Under each, the values it was given with `setUniform`, read again as the game changes them (so a uniform can be pinned to the Watch panel like any other value), and the extra textures it samples, with their size.

**Shader source** has a line for each effect in each language it is written in, with how long it is and whether it is the one this renderer runs. Click one to read the code, as its author wrote it, colored by what each word is: keywords, types, numbers, functions, comments, and the names the engine gives every effect (`apply`, `screen_texture`, `ME_...`).

It reads the effects and changes none: turning one on or off stays the game's.

## Levels and models

A renderable built from a level keeps little of what its author gave it: a name, an id. The inspector reads the rest back from the level the engine holds, so a selection shows what the editor shows.

**Tiled** (and Sprite Fusion, loaded the same way):

- an object: its id, its object layer, its class (or that of its tile) and shape, the tileset it was placed from, where the map placed it, and its custom properties, with those it takes from its tile. This holds for an object built by a game's own class, which kept none of them
- a tile layer: its grid, its tile size, how many of its cells hold a tile, its tilesets, how it is drawn (`shader`, `prerender` or `perTile`, which is what drawing it costs), and its custom properties
- an image layer: how it repeats, how it scrolls against the camera
- the map, on the world and on each layer: the Tiled version, size, orientation, render order, background, how many layers and objects, and its custom properties

**LDtk:**

- an entity: its identifier, iid, layer, level and tags, and its fields, read back from the project for an entity a game's own class built. A list is written out, a reference to another entity names it (`→ Door in Triggerables`), a point of the grid is shown as one
- a wall built from an IntGrid layer: the layer and the value it stands for, with the value's name
- a tile layer: the same as for Tiled, with LDtk's layer type; a click also shows the IntGrid value under it
- the level, or the world: the LDtk version, the project, the world layout, where the level sits and what its neighbours are, its IntGrid layers, its own fields, and for a world which levels are loaded

**glTF and 3D:**

- a model (`GLTFModel`): its parts, its vertices and triangles in all, its nodes and skinned parts, its animations with how long each lasts, and what it is playing now and where in it
- a mesh: its vertices and triangles, how many instances are drawn, the model it is part of and the joints that bend it, its texture and its size, and how it is drawn (lit, double sided, transparent, emissive, fog, depth test, ground shadow)
- a light: its type, color and intensity, and what that type has: a direction, a place, a range, a cone
- a vehicle of the Rapier 3D adapter: its speed, engine force, brake and steering, how many of its wheels are on the ground, and how its tyres hold
- the scene, on the world: nodes, meshes, vertices, triangles, textures, animations, skins, lights and cameras

Not everything survives loading, and the inspector shows what does: the engine keeps no id for a Tiled layer, no custom properties (`extras`) and no material names for a glTF.

## Assets

The list follows the game: an asset that is unloaded leaves it, with its level or on its own, and the panel reads the loader again as soon as a preload finishes or a level is loaded.

**Memory.** A page is not told what its objects take, and only Chromium browsers tell the size of the heap at all. So the inspector works out an estimate from the assets themselves, which any browser can do: a picture as the texture it becomes (four bytes a pixel), a buffer by its length, a map, a model or a JSON file by what it holds. It is an estimate, for telling a megabyte from a kilobyte and one level from another. The Assets panel shows the total, by kind and over time; the profiler's memory graph shows the heap where the browser tells it, and this where it does not, with a warning that says so: the estimate leaves out the game's own objects, so it cannot show a leak. Look for one in Chrome or Edge.

The Assets tab lists what the loader holds, read from the loader itself (`loader.getAssetList`): every type, sounds, Aseprite files, LDtk projects, scripts and a plugin's own types included. What the inspector saw load since it was registered adds where each asset came from, which the loader does not keep: register the plugin before `loader.preload` to have the source of everything.

## The selection in the console

A game is drawn in a canvas, so the browser's console has no handle on what is in it. While something is selected, the inspector keeps it in a global, `$me`:

```js
$me.pos                       // in the browser's console
$me.body.vel
$me.setCurrentAnimation("walk")
```

It is `null` when nothing is selected, and removed when the inspector is destroyed. `consoleHandle: "picked"` gives it another name, `consoleHandle: false` none; a name the page already uses is left alone.

## Watching values

Every row of the Inspector dock has a pin at its end. Pinned, the value is kept in the **Watch** panel at the top of the dock, labelled with the name of what it belongs to, whatever is selected afterwards: the player's velocity next to an enemy's state next to the camera's zoom, all read a few times a second while the game runs. A click on a watched value selects its owner; its cross lets it go, and Clear lets them all go. A value whose owner has left the game reads `(gone)`.

From code, for a field or a value that is worked out:

```js
const inspector = plugin.cache.inspector;
inspector.watch(player, "health");
inspector.watch(player, {
    label: "speed",
    get: (target) => Math.hypot(target.body.vel.x, target.body.vel.y),
});
inspector.unwatch(player, "health");
inspector.watches.clear();
```

What was pinned from the dock comes back after a reload, with the rest of the inspector.

## Reload on change

Save a script, a map, an image, a sound or a model, and the page is loaded again with it, for as long as the plugin is registered, whether the inspector is open or closed. The `watch` option says when:

| `watch` | the page is watched |
|---|---|
| left out | at a local address only: `localhost`, a `.local` name, or a computer on the same network (`192.168.x.x`, `10.x.x.x`...), as when a phone opens the game from yours |
| `true` | anywhere, a game that is online included |
| `false` | never |
| `{ interval, reload }` | anywhere, with settings: `interval` is the time between two rounds of checks, in milliseconds (1000), and `reload` is called with the address of the changed file, in place of the reload |

```js
plugin.register(InspectorPlugin, "inspector", {
    watch: { interval: 2000 },   // a round of checks every two seconds
    // watch: false,             // no watching
    // restore: false,           // start as the options say on every load
});
```

**A game that is online** is not watched unless you ask for it: each new version you put there would load the page again under whoever is playing, as if the game had crashed. Up to 0.2 it was watched there too: upgrade, or pass `watch: false`.

**How it knows.** A page cannot watch the disk, so the plugin asks the server: at each round it sends a `HEAD` request for the next few files the page has loaded from its own address, and compares what the server says of each (its `ETag`, or its `Last-Modified` and size) with what it said before. A server that sends neither for a file leaves that file unwatched.

- The status bar says how many files are watched, `reloads with the dev server` where a development server does it already (Vite), and nothing where the page is not watched.
- `reload` is called once, for the first file found changed: the watching ends there, as the page is expected to load again.
- The inspector comes back as it was after a reload, in the same tab: open or closed, paused or running, with its selection (found again by its place in the tree), what was watched, its overlays, whether it picks and outlines, and its profiler. `restore: false` turns that off. What it was is kept for each page: another game served from the same place starts as its own options say.
- The option is not the `watch()` method, which keeps a value in the Watch panel.

## Your own sections

The Inspector dock already lists a renderable's own fields, in the **Own fields** section, directly after Node: those whose value reads on one line (a number, a string, a boolean, a vector or a color), those that are another renderable (`this.target = player`), shown with an arrow that selects it, and those that are a plain object or a list of simple values (`this.stats = { hp: 3, speed: 2 }`), which open in place. An object of other objects, or an instance of a class, is left out. For anything computed, add a section:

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

A `get` that returns `undefined` leaves its row out. A number, a string, a boolean, a vector, a color and a box are shown as such, a renderable by its class and its name, with an arrow to go to it while it is in the scene, a list by how many it holds, any other object by its class. A plain object or a list has a mark that opens it in place: its values one level down, the first 24, each on a line; what is in those is named and not followed. A `get` that throws shows `(could not be read)` in its row, and a `properties` that throws leaves its section out: the rest of the dock is still read.

## Minified builds

The docks show a node's class when it has no name, and a minified build shortens every class name to a letter or two. The engine's own classes are recovered from what it exports. Name a game's own:

```js
plugin.cache.inspector.registerClassNames({ PlayerEntity, CoinEntity, SlimeEnemyEntity });
```

A development build needs none of this.

## What it does to the game

- **The game is paused** with `state.pause()` when the inspector opens, and resumed when it closes, unless it was already paused.
- **Its sounds are paused with it** (melonJS 20.24), music and effects, by the Pause button, a step or a trace too, and go on from where they were once the game runs again. A sound a stepped frame starts waits with them. A game that had paused itself keeps its own sounds, such as its menu's music.
- **The game's own camera is moved**, not replaced, and only while the game is paused: its position, angles, zoom and what it followed are put back when the game runs again or the inspector closes. Its bounds are never changed.
- **A step runs the game**: the Step button, `N`, `inspector.step()` or a program's `query.step()` run whole frames of the paused game, which moves on as it would running. The game has its own camera for those frames, where the last one left it, and the inspector's view is put back after.
- **While the game runs** with the inspector open (the play button, or `pause: false`), the camera is the game's and so is the keyboard: the view keys do nothing, so that a game whose arrows walk the hero is not also sliding the view. Only the key that closes the inspector is read.
- **The pointer does not reach the game** while the inspector is open and **Pick** is on: a click selects. It is on while the game is paused and off while it runs, unless changed (the toolbar's button, the `pick` option, `togglePick()`). With Pick off, the inspector listens to nothing on the canvas: clicks, drags, the wheel and touches are the game's, as with the inspector closed. It is remembered across a reload.
- **An action runs the game's own code**: what a game added with `addAction`, or what was written in the Actions tab, when its button is clicked or a program calls `runAction`. What it changes is the game's business, and is not put back on closing.
- **Hiding a node** uses the engine's own way of keeping something off a camera: it is put on no visibility layer (`visibilityLayer = 0`), which no camera draws, with everything in it. Its opacity is not touched, it is not drawn at all, and it still updates, collides and receives pointer events. Its own layers are put back when it is shown again or the inspector closes. It is the one thing the inspector changes in the scene.
- **It listens to the engine's events** from the moment it is registered, to list them in the Events panel: a listener on each, which keeps a line of text. Those published every frame are not listened to unless asked for.
- **A pane moved out is a browser window** the inspector opened (`window.open`), blank but for the pane: it loads nothing, and runs none of the game's code. It is closed with the inspector.
- **The canvas is shown between the docks** by a CSS transform, taken off on closing. Its size does not change, so the engine sees no resize.

## Try it on the examples

The plugin has two pages of its own, each running an example of `packages/examples` with the inspector added to it:

```sh
pnpm install
pnpm build                                   # the engine and the plugins the examples use
pnpm -F @melonjs/inspector-plugin visual
```

| page | example | what to look at |
|---|---|---|
| `/` | the platformer | a Tiled map with its layers and objects, sprites with animations, post effects and their shaders, the level trigger's custom properties |
| `/3d.html` | the 3D platformer | a `Camera3d` to orbit, glTF models with their animations, instanced meshes, lights, the game's camera drawn in the scene |

Press `I`, or the Inspector button, to open it.

The examples are not copied: each page imports the example's `createGame` from `packages/examples` and its assets are served from there. The inspector is added from this package alone, in [`visual/attach.ts`](visual/attach.ts), which is all a game needs: `plugin.register(InspectorPlugin, "inspector")`. Nothing in the examples knows of it.

## Development

```sh
pnpm -F @melonjs/inspector-plugin test      # browser tests, 2D and 3D
pnpm -F @melonjs/inspector-plugin test:mcp  # the MCP server's tests alone: they run in Node and start a browser
pnpm -F @melonjs/inspector-plugin visual    # the example pages: see "Try it on the examples"
pnpm -F @melonjs/inspector-plugin sweep     # every example of packages/examples with the inspector added (needs `pnpm -F examples dev` running)
node visual/measure.mjs                     # what a refresh of the docks costs, on the platformer page (needs `BUILT=1 pnpm visual` running, after `pnpm build`)
```

`build/index.js`, what a game loads, is minified and comes without a source map: it is there to look at a game, not to be stepped through, and a map would be several times its size. Classes and functions keep their names in it (`keepNames`), as the engine registers a plugin under its class's name when given none. To work on the inspector itself, run it from its source: the example pages and the tests do. The MCP server (`build/mcp/`), a Node program, is built as written, with its map.

The source is one folder a concern. `plugin.ts` holds the parts and the public API: each part does one thing, is given what it needs when it is made, and knows nothing of the others.

| folder | what is in it |
|---|---|
| `scene/` | what is in the game and how it is found: the selection and its history, what is under a point, what a node is called and what it has (the marks of its row), what was hidden, what was bookmarked |
| `properties/` | what a selection says of itself: the sections of the Inspector dock, the rows they are made of, the filter over them, the values that lead to another object, shader effects, a sprite's animations, the watch list |
| `levels/` | what a Tiled map, an LDtk level and a glTF scene say of what they placed |
| `geometry/` | where things are on the screen: the canvas and the page, bounds, the overlays' lines |
| `view/` | the camera while the inspector holds it: one control for a 2D camera, one for a 3D one; and what is drawn over the game and who its pointer belongs to (the overlays, the outline, Pick) |
| `input/` | the pointer on the canvas, and the keys |
| `actions/`, `assets/`, `events/`, `perf/`, `reload/` | the actions a game added and those written in the tab; the asset catalog; the log of the engine's events; the frame meter, the draw counter, the cost recorder and the figures the profiler shows; the file watcher and what is kept across a reload (the session, the bookmarks, the actions written in the tab) |
| `ui/` | what is drawn in the page, in React: `inspector.tsx` is the whole tree and `root.tsx` where React starts and stops; then `docks/` (with the Inspector dock's own `sections/`), `panels/` under the viewport, `bars/`, what is laid over the `viewport/`, `popout/` for the panes moved to a window of their own, and the `widgets/` and hooks they are all made of. A `.tsx` file draws; beside it, a `…Model.ts` is what it draws, read from the game and kept with no React in it |
| `util/` | reading and formatting values; `store.ts`, what every piece of the inspector's state is kept in |
| `mcp/` | the MCP server, which runs in Node and not in the game: `gameSession.ts` drives the browser and asks the inspector, `tools.ts` says what each tool is, `server.ts` puts them on a server, `cli.ts` is the program |

The page is drawn with React 19, which is inside the built plugin (`build/index.js`, about 426 kB and 133 kB gzipped, of which the plugin's own code is about 212 kB and 66 kB): a game installs nothing for it, and a React of the page's own is another copy that the inspector never meets. What the inspector knows is not in React. It is kept in stores (`util/store.ts`: the selection, the watches, the bookmarks, where the docks are, what each dock last read of the scene), which the query API and `inspector.*` use with no page at all, and which components read through `useSyncExternalStore`. A change to a store is on the page when the call that made it returns: React is told to draw at once (`flushSync`, in `ui/root.tsx` and nowhere else), since `inspector.select(node)` is followed by a reading of the page. The scene is read again four times a second, and that must stay cheap with hundreds of rows in sight: a dock's model reads everything once and gives each row a stamp of what it shows, and each row asks only for its own stamp, so the rows that are drawn again are those whose text changed. What moves at each frame is not React's: the graphs, the thumbnails, the animation preview, the gizmo and the lines over the game are drawn by hand, on a canvas or an SVG a component owns; so is the game's own canvas, fitted between the docks by a CSS transform.

A pane moved to its own window is still in the one tree: `ui/popout/pane.tsx` draws it through a portal into the window's document, which `ui/popout/popouts.ts` opened and got ready (the style sheet, the `mji` class on its body). So a component of a pane cannot take the game's window for its own: it reaches its document and its window from an element (`ownerDocument`, `defaultView`) for anything it listens to or measures against, the pixel ratio of a canvas and the clock of an animation included, and tells an element by its tag rather than by `instanceof`, which is false for an element of another window.

The tests run in a browser. `tests/*.spec.ts` (and `.tsx`) drive the whole plugin on a real game, as a person does; `tests/unit/` test one part at a time; `tests/helpers/` has what both share: reading the docks back, real pointer and key events, drawing one component on its own, cleaning up after a test.
