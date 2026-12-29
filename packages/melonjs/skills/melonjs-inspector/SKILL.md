---
name: melonjs-inspector
description: "Use this skill to find out why a running melonJS game does not do what its code says: something is not drawn, is in the wrong place, does not collide, a Tiled or LDtk property is not read, an animation or a shader effect does nothing, an event never fires, the game is slow or holds too much memory. Covers @melonjs/inspector-plugin: the editor view of a running scene (scene tree, properties, a view to move, overlays, profiler, events, assets) and its query API, which gives the same as plain data for a script or a coding assistant driving the page. Triggers on: InspectorPlugin, inspector-plugin, inspector, scene tree, inspect a node, why is my sprite not showing, not drawn, invisible, wrong position, $inspector, $me, inspector.query, overview, find, inspect, pick at a point, watch a value, addAction, debug button, cheat, bookmark, event log, did the event fire, draw calls, cost by class, asset memory, what is loaded, tile under the click, shader source, uniform value, animation preview, reload on change."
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

A game made with `npm create melonjs` has it so already. In another Vite
game, `npm create melonjs@latest add inspector` installs it and writes that
block, before the assets load.

`I` opens and closes it (`toggleKey` changes the key), and so does the
**Inspector** button it puts in the game's bottom-left corner, the way in on a
phone; `button: false` leaves the button out, for a game with its own (it is
also left out where a script drives the browser). Opening it pauses the game
and its sounds; `pause: false` keeps it running.

## Ask the running game: the query API

`inspector.query` gives what the docks show as plain JSON: numbers, strings,
booleans, lists and records. It reads the game and changes nothing in it
(but for `runAction` and `step`, below), and it works whether the inspector
is open or closed. In the page it is also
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
| `overview()` | where to start: engine version, renderer, audio backend (`"webaudio"`, `"html5"` or `"none"`), `"2d"` or `"3d"`, screen size, paused or not, `loading` (wait while it is true: the scene is the loading screen's, or the game has not drawn a frame yet), the level and its format, the cameras, the selection, and `performance()` |
| `tree({ depth, from, limit })` | the scene from the world down, `depth` levels of children (3); `from` an id starts lower |
| `find({ name, class, text, limit })` | the nodes that match, anywhere in the scene: parts of a name or a class, in any case |
| `inspect(id)` | everything about one node: every section of the Inspector dock with its rows, a sprite's `animations`, its `effects` with uniforms and GLSL/WGSL source. Without an id, the selection |
| `at(x, y)` | what is under a point of the game's screen (renderer pixels), the one on top first |
| `select(id)` | selects it in the inspector, outlined over the game, for the person looking; `null` for nothing |
| `actions()` | the debug actions: each one's `label`, `group` and `origin` (`"code"`: added with `inspector.addAction`; `"user"`: written in the Actions tab) |
| `runAction(label)` | runs one, as its button does: a promise of `{ ran, error }`. It changes the game, by running the game's own code |
| `step(frames, { pause, resume })` | not a reading: runs the paused game `frames` whole frames (1) and leaves it paused, each one logic step long. `true` once they ran; `false` when the game is not paused. `pause: true` pauses a running game first, `resume: true` runs it again after |
| `trace(id, paths, frames)` | not a reading: runs the game `frames` frames (60) as `step` does, paused first, and reads up to 8 values of the node after each, by dotted path (`"pos.y"`, `"body.vel.y"`): `{ paths, frames: [{ frame, values }], ran }` |
| `collisions(id)` | the node's body: `collisionType` and `collisionMask` as bits and by name, and the bodies whose boxes overlap it now, each with `canCollide`. `null`: no body |
| `collides(a, b)` | whether two bodies can collide, `why` not (the bit, in words), and whether they overlap now |
| `ray(from, to)` | what the physics meets first between the middles of two nodes, `reaches` when that is the second one, and where; the first one is not met. `null`: no raycasts in this physics |
| `view({ node, along, closer, reset })`, `overlays({...})`, `closeInspector()` | open the inspector's view (the game paused, its camera lent), move it onto a node, along an axis (3D), closer or further, show the overlays (`bounds`, `shapes`, `velocity`, `lights`); close it to give both back. `view()` gives `{ readout, at, looking }`: where the view stands in world units and, in 3D, which way it looks (`y` grows downward) |
| `picture()` | the frame as the renderer draws it, a PNG in base64: its own pixels, without overlays. Measure colours on this, not on the canvas as the page shows it, which is scaled and smoothed |
| `set(id, path, value)` | changes one plain value the node has (number, string or boolean, the kind it holds), by dotted path: `{ set, before, after, error }`. To try a fix before writing it |
| `events({ filter, limit })` | the engine's events since the plugin was registered, the latest last |
| `assets()` | what is loaded, by kind, with about what each takes in memory |
| `performance()` | one reading: fps, update and draw time, objects and how many are drawn, draw calls, heap, asset memory, and the cost of each class while `inspector.recordCosts(true)` is on |
| `monitor({ seconds, costs })` | a promise of a report over that time: fps, the time of a frame (least, most, average, `p95`), `slowFrames`, draw calls and triangles (counted while it runs, on WebGL and WebGPU), the heap's growth, asset memory and pools at both ends, and `samples` along the way. `startMonitoring()` / `stopMonitoring()` for a stretch a script ends itself |

A node is `{ id, name, class, detail, kind, children, drawn, notDrawn, screen }`.
`id` is given by the query and stays the same for as long as the node lives,
on this page: pass it back to `inspect`, `tree`, `select` and the rest. It
means nothing after a reload. `detail` tells unnamed nodes apart (the
words a text shows, a 3D light's type, a Tiled class, what the body collides
as, an id). `drawn` is false for what no camera shows now, and `notDrawn`
says why: `"transparent"`, `"layer"`, `"off camera"`, or `"parent"` (a
container it is in is not drawn). `screen` is where it is on the screen
through the main camera, `{ x, y, width, height }` in renderer pixels, the
units of `at` and of a click; not cut to the screen, and `null` for a
camera. In 3D, a floor or a wall the camera stands over or beside is
measured from where the camera starts to draw, and can reach far past the
screen's edges; the MCP tools click, crop and measure the part on the
screen.

A row of a section is `{ label, value, raw }`: `value` as the dock writes it
(`"40, 40, 2"`), `raw` the value itself when it is a number, a string or a
boolean. Children come in the order their container keeps them: in a world
sorted on depth, the one drawn on top first.

`consoleHandle: false` leaves out both globals, `$inspector` and `$me`.

### As MCP tools

The package comes with an MCP server over this API, for an assistant that
has no browser tool of its own, or would rather be given the calls as tools.
It opens the game in a browser it drives and offers `open_game` (with a
`seed`, the same random numbers every run), `game_overview`, `scene_tree`,
`find_nodes`, `inspect_node`, `nodes_at`, `game_events`, `game_assets`,
`game_actions`, `game_performance`, `monitor_game`; to play the game
`press_keys`, `click_game` (a point, or a node), `run_action` (one of the
game's own actions, by its label), `step_frames`, `trace_values` and `wait`;
to see, `screenshot` (a node or an area, enlarged, `keep` for later),
`read_pixels`, `compare_screenshots`, `move_view` and `close_inspector`; for
physics, `check_collisions` and `cast_ray`; and `console_messages` (with
`level`, warnings or every log, each with its stack). `set_value` changes a
value, only on a server started with `--allow-edits`.

```sh
claude mcp add melonjs-inspector -- npx -y @melonjs/inspector-plugin
```

The create-melonjs MCP server (`melonjs-deployment`) runs this one for a
game: its `run_game` starts the game's dev server (or uses the one
`npm run dev` runs already, which `stop_game` leaves running), opens the game
with the inspector the game installed, and offers these tools as its own
(`open_game` and `close_game` are its `run_game` and `stop_game`). With that
server set up, this one needs no setup of its own.

It runs the game in its own browser, not the tab a person has open, and a
headless browser without a GPU renders in software: frame rates there
compare one run with another, not with what a player gets. `--headed` shows
its window.

## What to look at, by problem

Each row names where a person looks, and what to ask for the same.

| the problem | look at | ask |
|---|---|---|
| something is not drawn | its **Display** section: `Opacity` 0, `Visibility layer` 0, `In viewport` false, and the camera's **Camera** section (`Sees`) against its `Position` | `find` it, read `notDrawn`, then `inspect(id)` |
| it is drawn, but not where its bounds say, or not at all there | the selection outline against what is drawn | `read_pixels` on its `screen`: the background's colour there means nothing is drawn where its bounds are (a `draw()` that ignores `this.pos`, say) |
| it is not in the scene at all | the Scene dock's filter: no row means it was never added, or was removed | `find({ name })` returns `[]` |
| it is in the wrong place, turned or stretched | **Transform**: `Position` is relative to its parent (named in **Node**), `World position` is where it ends up once its containers moved it; then `Anchor`, `Rotation`, `Scale` (negative for a mirror), `Skew`, `Flipped`, `Moved by transform` (a `translate()` on the transform, which `Position` does not show), the `Matrix` itself and `Bounds`. `F` brings it to the middle of the view | `inspect(id)`, section `Transform` |
| which object is this on screen | click it; click again for the one under it | `at(x, y)` |
| it does not collide | the Shapes overlay (`C`): no outline means no body. Then **Physics body**: `Type`, `Sensor`, `Collision type`, `Collision mask` | `collides(a, b)`: `why` names the mask bit that keeps them apart; `collisions(id)` for what overlaps it now; `null` means no body |
| a car does not drive, slides, or takes off | **Vehicle** (Rapier 3D adapter): `Wheels on the ground`, `Engine force` and `Brake`, `Steering`, `Side friction` and `Friction slip`; the Shapes overlay for a body that touches the ground | `inspect(id)`, section `Vehicle`; `trace` for the frames around a jump |
| something hits through a wall, or a shot or a sight line is blocked | the Shapes overlay along the way | `ray(from, to)`: `hit` and `reaches` |
| a Tiled or LDtk property is not read | **Tiled object** or **LDtk entity** on the object: what the level says it has, also for an object a game's own class built. A missing row means the level does not have it; a row there and not on the object means the class did not read it | `inspect(id)`, those sections |
| the wrong tile, or a tile's property | click the tile layer: **Tile under the click** gives its cell, ids, class and properties | `at(x, y)` then `inspect` |
| a sprite that should stand up looks flat, or is too tall | **Extrusion** (melonJS 20.24): no such section means it has none; `Height`, `Elevation`, `Taper`, and the camera's `Pitch`, 0 on a view that does not lean | `set(id, "extrusion.height", 40)` to try another, live |
| a trail does not show, or not as it should | **Trail**: `Points` (under two, there is nothing to draw), `Thickness`, `Colors` from head to tail (the last one is often transparent), and for a 2D one `Texture` and `Texture mode` (melonJS 20.25) | `find({ name })`, then `inspect(id)` |
| an animation does not play | the **Animation** preview: the one marked is the one playing; **Sprite** has `Animation paused` | `inspect(id).animations` |
| a shader effect does nothing | **Effects**: `off: this renderer runs no shader (Canvas)`, `off: it has no WGSL source`, or just `off`; then its uniforms | `inspect(id).effects[n].status` |
| a sound does not play | the Assets tab, Sounds: a clip not listed never loaded, and the console says why (`failed loading <name>: <reason>`). A listed clip silent until the first click or key press is waiting for it, by the autoplay policy, and starts on it (`melonjs-audio`) | `assets()`; through the MCP server, `console_messages` for `failed loading` or `could not play` |
| an event never fires, or fires twice | the Events panel (`E`): the engine's events in order, with their values | `events({ filter })` |
| the game is slow | the Profiler (`P`): update against draw time. Then Record: what each class costs. Stopped, the average stays: ⤓ downloads it as JSON, to compare before and after a change | `await monitor({ seconds: 5, costs: true })`: `frameMs.p95`, `slowFrames`, then `costs` |
| a change made it slower, or not | the same run before and after | `monitor()` twice: compare `fps`, `frameMs.average` and `p95` |
| memory keeps growing | the profiler's memory graph: a line that only climbs | `monitor({ seconds: 30 })`: `heap.growthPerSecond`, and `assets` at both ends |
| too many draw calls | the status bar's draw calls, climbing with the number of sprites: they are not batching (several images, not one atlas) | `monitor({ seconds })`, its `drawCalls` and `triangles` (WebGL and WebGPU), or `performance().drawCalls` with the inspector open |
| too much memory, or a level not freed | the Assets tab: the total, by kind, and the graph stepping at each load and unload | `assets()` before and after |
| something lasts one frame: a flicker, a collision's response, the first frame of an animation | pause, then **Step** in the toolbar (or `N`): one frame at a time, the docks read again after each | `step(1, { pause: true })`, `inspect(id)`, `step()`, `inspect(id)` |
| a script reads a different value on each run | it waited some milliseconds, a different number of frames each time, or the game draws random numbers | `step(n, { pause: true })` runs exactly `n` frames; through the MCP server, `open_game` with a `seed` too |
| a jump, a fall or a landing goes wrong | pause, then Step and read the values | `trace(id, ["pos.y", "body.vel.y", "body.falling"], 60)`; over MCP, `trace_values` with `keys: ["Space"]` holds the jump from its first frame |
| did a change change anything on screen, and where | the same view before and after | through the MCP server, `screenshot` with `keep`, change, then `compare_screenshots`: `changed` and its `rect` |
| a colour, a shadow or a light looks off | the view, by eye, which a scaled and smoothed canvas misleads | through the MCP server, `read_pixels` on the area: numbers |
| a fix to try before writing it | change the value in code and reload | through an MCP server started with `--allow-edits`, `set_value`; or `set(id, path, value)` from a script |
| a value that changes too fast to read | pin its row: it stays in the Watch panel whatever is selected | read it twice with `inspect` |
| a value lost among fifty rows | the filter at the top of the Inspector dock: `health`, or `pos\|vel` for either | `inspect(id)`, then the rows whose `label` matches |
| which object another one points at (`this.target`) | **Own fields**: the arrow beside the value selects it; `[` comes back | `inspect(id)`, section `Own fields` |
| where a node is in the tree | **Node**, `Path`: each part selects that ancestor | `inspect(id)`: `Path`, and `parent` |
| which nodes have a body, an effect, animations, or come from the level | the marks at the end of the rows of the Scene dock: `B`, `fx`, `A`, `L` | `inspect(id)`: the sections it has |
| a state that takes minutes of play to reach | the **Actions** tab, once the game added a button for it | `actions()`, then `await runAction(label)` |
| play the game with the inspector open (mouse, touch controls) | press Play: the pointer is the game's while it runs | `state.resume()` |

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

**A frame at a time.** With the game paused, the toolbar's **Step** (or `N`,
held for one frame after the other) runs one frame and stops: the engine's
`state.step()`. The game runs it with its own camera; a view moved away
from it is put back after. `inspector.step(30)` from code.

**Selecting.** A click on the game selects what is under it, and a second
click on the same spot what is under that; after the last, a click lets go of
the selection, as does one on its row of the Scene dock, or `Esc`. Nothing needs `isKinematic` or a
registered pointer event. Under a `Camera3d` meshes are found too, a floor
with `pickable: false` included. The Scene dock lists the world as a tree,
with a filter, and the stage's cameras after it. `[` and `]` (or the
toolbar's arrows) go back and forward through what was selected.

**Playing with it open.** The toolbar's **Pick** button says who the pointer
belongs to. It is on while the game is paused: a click selects. It is off
while the game runs: clicks, drags and touches go to the game, so one played
with the mouse or with on-screen touch controls is played while the docks show
its values, and the Scene dock still selects. Press Pick in a running game to
select what moves. `pick: true` always selects, `pick: false` never does.

**A large scene.** Marks at the end of a row say what its node has: `B` a
body, `fx` shader effects, `A` animations, `L` placed by the level. The star
on a row bookmarks the node: it stays in a list under the tree, kept across
reloads. The two buttons beside the filter open the whole tree and close it.

**Reading values.** The game's own fields come first, in **Own fields**. A
filter over the dock keeps the rows whose name or value holds what is typed
(`a|b` for either). A field that is another renderable has an arrow that
selects it; a plain object or a list opens in place.

**Overlays** (the viewport's menu): every bounding box (`B`), every body's
collision shapes (`C`), an arrow on every moving body (`V`), in 2D and 3D.
Its first line turns the selection's own outline off (`O`). The lights (`L`)
are on by default, as a 3D editor shows them: an icon where each `Light3d` or
`Light2d` stands, in its colour (a spot's ticked where it shines), and a
directional light as a sun on the orientation gizmo, where its light comes
from. Select one (its icon takes a click) to see its reach: a point light's
range as a sphere, a spot's cone, a 2D light's radius.

**Hiding.** The eye on a row (or `H`) takes a node off every camera, with
what is in it, to see what is behind; `Shift+H` shows everything again.

**The console.** The selection is `$me` (`$me.pos`, `$me.body.vel`), `null`
when there is none.

**A second screen.** The `⧉` button at the end of a dock's tabs moves the
tab in front into a browser window of its own, to drag to another screen:
Scene, Assets, Inspector (with its Watch list) or Actions; the Profiler and
the Events have the same button. The pane is as live there, and the
inspector's keys work in its window. Its `⇲ Dock` button, or closing the
window, puts it back. `inspector.popOut("profiler")` (true when it is out;
from a click, as a browser opens a window for nothing less),
`inspector.dock("profiler")`, `inspector.poppedOut`. The windows close
with the inspector and come back with it, where they were, a reload
included.

**Reload on change.** While registered, open or closed, it loads the page again
when a file the page loaded changes on the server (a script, a map, an image),
and comes back as it was: open, with its selection, overlays and panels
(`restore: false` for a fresh start). Under Vite, which reloads by itself, only
the coming back applies. The `watch` option says when:

| `watch` | the page is watched |
|---|---|
| left out | at a local address only: `localhost`, or a computer on the same network, so a phone that opens the game from it follows too |
| `true` | anywhere |
| `false` | never |
| `{ interval, reload }` | anywhere: `interval` between two rounds of checks in ms (1000); `reload(url)` called once, in place of the reload |

```js
plugin.register(InspectorPlugin, "inspector", { watch: { interval: 2000 } });
```

**Never pass `watch: true` to a game that is online**: each new version put
there reloads the page under whoever is playing, which looks like a crash. Up
to inspector-plugin 0.2 that was the default: upgrade, or pass `watch: false`.
The server must send an `ETag` or a `Last-Modified`; the status bar says how
many files are watched, and nothing where none are. The option is not
`inspector.watch(node, path)`, which keeps a value in the Watch panel.

On a narrow screen the docks share a sheet under the game, behind tabs, and
a pinch zooms. Press Play, and a phone's game is played with its touch
controls. The profiler and the Events panel take the sheet's place, and raising
the sheet puts them away.

## A game's own values

The Inspector dock lists a renderable's own fields with no setup, in **Own
fields**, first after Node: the simple ones (`health`, `speed`, `state`),
another renderable it points at (`target`), a plain object or a list of
simple values (`stats`). For a value that is worked out, add a section; it
shows in the dock and in `inspect()` alike:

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

### Debug buttons: actions

A state that takes minutes to reach by playing gets a button. Actions are
listed in the Actions tab beside the Inspector, and a script or an assistant
runs them through the query (`actions()`, `runAction(label)`) or the MCP
tools `game_actions` and `run_action`:

```js
inspector.addAction("Give 100 coins", () => { game.coins += 100; });
inspector.addAction("Skip to level 3", () => level.load("level3"), { group: "Levels" });
inspector.removeAction("Give 100 coins");
```

The label names the action: adding one of the same label replaces it. One
that throws, or rejects, is reported (`{ ran: false, error }`, and marked in
the tab) and breaks nothing. Add them where the plugin is registered, under
the same `import.meta.env.DEV` test, so that none ships.

A person can also write one in the tab, without touching the game's code:
**+ New action**, a name, an optional heading, and JavaScript that runs as
the body of a function given `$me` (the selection, `undefined` for none)
and `inspector` (the plugin):

```js
$me.health = $me.maxHealth;                  // typed in the form
```

Those are kept by the browser for the page (not with `restore: false`),
listed under "Written here" with a button to change and one to delete, and
show in `actions()` with `origin: "user"`. An action the game registered
under the same label wins. A snippet sees the page's globals, not the
game's modules. **Only a person writes one**: the query API and the MCP
server list and run actions, and have no call that takes code. When an
action is missing, add it to the game's code with `addAction`.

In a minified build class names are letters. The engine's are recovered; a
game's need naming once:

```js
inspector.registerClassNames({ PlayerEntity, Enemy, Coin });
```

## What it does to the game

It reads, and gives the game back as it was on closing: the camera where it
was, the game resumed unless it was already paused. What to know:

- **The sounds stop with the game** (melonJS 20.24), whatever paused it here:
  opening, Pause, a step, a trace. They go on from where they were when it
  runs again. Paused by its own menu, the game keeps the sounds it plays.
- **Hiding a node** sets its `visibilityLayer` to 0 until it is shown again
  or the inspector closes. It is the one thing it changes in the scene.
- **The pointer on the canvas is the inspector's** while it is open and Pick
  is on: while the game is paused, by its own menu too, unless changed. Pick
  off, it listens to nothing there.
- **A step runs the game** for whole frames, and leaves it paused where
  they took it. Nothing is put back: it is the game moving on.
- **An action runs the game's own code**, when its button is clicked or
  `runAction` is called. What it changes is not put back on closing.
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
| in a built game the classes are `x` or `t`, and `find({ class: "Player" })` finds nothing | the bundler shortened their names: with Vite 8, `build: { rolldownOptions: { output: { keepNames: true } } }` |
| `inspect(id)` returns `null` for an id that worked a moment ago | the node left the scene (removed, or its level unloaded): `find` it again |
| `performance().drawCalls` is `null` | they are counted on WebGL and WebGPU while the inspector is open: not on Canvas, and not while it is closed (`monitor()` counts them either way) |
| `performance().costs` is empty | costs are recorded on demand: `inspector.recordCosts(true)`, let some frames run, read, then turn it off |
| `monitor()` reports 0 frames | the game is paused (the inspector pauses it on opening) or its tab is hidden: resume it, or pass `pause: false` |
| `performance().heapBytes` is `null` | only Chromium browsers tell the heap; `assetBytes` is an estimate that works everywhere |
| the tree shows classes as `e`, `IF`, `pz` | a minified build: `inspector.registerClassNames({ PlayerEntity, … })` |
| the Assets tab shows no source for an asset | it loaded before the plugin was registered: register it before `loader.preload` |
| the page reloads by itself during development | a loaded file changed on the server: that is `watch`, on by default at a local address; `watch: false` turns it off |
| a game that is online reloads by itself while it is played, as if it had crashed | before inspector-plugin 0.3 `watch` was on there too, and a new version put online reloaded the page: upgrade, or `watch: false` |
| an `extrusion` or a scene of many sprites adds no draw calls | what shares a texture is sent to the graphics card in one call; `triangles`, in the Profiler and `monitor()`, counts every layer |
| the inspector opens by itself on page load | it was open when this page was last loaded in this tab: `restore`, on by default |
| the game stopped and the toolbar shows Play, though nobody paused it | the window, or the frame the game is in, lost focus: the engine pauses on blur. Click back in the game |
| with the inspector open, dragging and the arrow keys do not move the view | the game is running: the camera is the game's until it is paused |
| the inspector's key does nothing | a text field has the keyboard (one of its filters, or one of the page's), or the game uses `I`: pass `toggleKey`, or call `inspector.open()` |
| on a touch screen, or with the mouse, the game cannot be played with the inspector open | the game is paused (press Play), or Pick was turned on for the running game: turn it off in the toolbar. Before inspector 0.5.0, Pick stayed on while the game ran |
| a click on the game selects nothing, and the view cannot be dragged | Pick is off, as it is while the game runs: pause it, turn Pick on in the toolbar, or select from the Scene dock |
| `step()` returns `false`, or the Step button is greyed | the game is not paused (pause it, or `step(n, { pause: true })`), or it is loading or its loop is stopped (`state.stop()`): `melonjs-scenes-and-state` |
| after `step_frames`, `wait` and `monitor_game` see nothing move | the step left the game paused: pass `resume: true`, or keep stepping |
| the `⧉` button does nothing, or `popOut()` returns `false` | the browser opened no window: its pop-up blocker (allow pop-ups for the page), a sandboxed frame, a host that gives only one window (an app's web view: put a pane back first), or `popOut` called with no click behind it. The dock and the status bar say which. Also false while the inspector is closed, and on a narrow screen |
| a pane's window closes by itself | the inspector closed (its windows go with it and come back with it), or the page that opened it went away and no reload came for it within a few seconds |
| a pane's window is blank for a moment after a reload | the new page has not registered the plugin yet: the window is taken over when it does, and closes itself after five seconds if it does not |
| `runAction(label)` resolves to `{ ran: false, error: 'There is no action "…".' }` | no action of that exact label: read `actions()`; the game adds them with `inspector.addAction`, after the plugin is registered |
| an action's button shows a cross and a message | the action threw: the message is its error. The inspector is unaffected; fix the action |
| an action written in the tab fails with `Cannot read properties of undefined` | its snippet uses `$me` with nothing selected: select a node first, or test `if ($me)` |
| an action written in the tab says `player is not defined` | a snippet sees `$me`, `inspector` and the page's globals, not the game's modules: reach the game through `inspector.app`, or a global the game sets |
| an action written in the tab is greyed, and another runs under its name | the game registered one with that label, and its own wins: rename the one written in the tab |
| an action written in the tab is gone on another machine, or another page | they are kept in the browser's local storage, for one page: put the ones worth keeping in the game's code with `addAction` |
| a field of the game's is missing from **Own fields** | its value is an instance of a class, or an object holding other objects: add a section with `inspector.groups.push`, or select the object it leads to |
| a bookmark is gone | its node left the scene (removed, or its level unloaded): a bookmark is dropped with its node |
| the selection has no outline over the game | the outline was turned off: Overlays menu, first line, or `O` |
| a light lights the whole level, or does not reach what it should | select it: the sphere or cone drawn is its `range`, which glTF lamps take from their exported `range` (Blender's Custom Distance) |
| a directional light shows no icon in the scene | it stands nowhere: it is the sun on the orientation gizmo (3D views only) |
| zooming out shows nothing beyond the game's view | melonJS before 20.21: a paused world kept the culling of the frame it paused on; upgrade |
| a click selects a large invisible zone or a background first | it is on top there: click the same spot again to go one deeper, or pick the row in the Scene dock |
| a Tiled layer shows another layer's custom properties | two layers share a name: the level keeps no id for a layer, so they are told apart by name |
| the view snaps back as soon as it is moved, and the orientation gizmo does nothing | the game places its camera in its `Stage`'s `update()`, which runs through a pause: skip that while `state.isPaused()` |

## Related skills

- `melonjs-testing` — running the game headless, reading its console and
  driving its input: where the query API is called from
- `melonjs-performance` — what to do about what the profiler shows
- `melonjs-plugins` — registering plugins, and the debug panel for a quick
  look at frame rate and hitboxes
- `melonjs-tilemaps` — what a Tiled or LDtk level gives its objects
- `melonjs-effects-and-shaders` — why an effect is off on Canvas
