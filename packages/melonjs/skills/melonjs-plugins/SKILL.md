---
name: melonjs-plugins
description: "Use this skill when adding a melonJS plugin or adapter — the debug panel, the scene inspector, Spine skeletal animation, compressed Tiled map support, on-screen touch controls, A* pathfinding, Capacitor packaging — or when writing your own plugin. Covers plugin.register and its version gate, plugin.cache, plugin.patch, and why physics adapters are not plugins. Triggers on: plugin, plugin.register, plugin.cache, plugin.get, plugin.patch, BasePlugin, debug-plugin, DebugPanelPlugin, InspectorPlugin, inspector-plugin, scene tree, SpinePlugin, TiledInflatePlugin, GLTFCompressionPlugin, Draco, meshopt, KTX2, GamepadPlugin, gamepad-plugin, touch controls, virtual joystick, floating joystick, floating button, pathfinding, A*, astar, path finding, Grid, findPath, isometric pathfinding, click to move, path following, subdivide, enemy AI chase, CapacitorPlugin, adapter, custom plugin, plugin version mismatch, already registered."
license: MIT
---

# Plugins and adapters

## Two different mechanisms

This trips people up, so it is worth stating first:

| | how it is installed |
|---|---|
| **Plugins** | `plugin.register(Class, name?, ...args)` — after `await app.init()` |
| **Physics adapters** | an `Application` **setting** (`physic:`), before `init()`; or `app.world.setAdapter()` on a running game |

```js
// the adapter is chosen at construction …
const app = new Application(800, 600, {
    parent: "screen",
    physic: await PlanckAdapter.create({ gravity, pixelsPerMeter }),
});

// … the plugin is registered once the renderer exists
await app.init();
plugin.register(DebugPanelPlugin, "debugPanel");
```

## `register` in detail

```js
plugin.register(PluginClass, "name", ...constructorArgs);
plugin.cache.name;              // the instance
plugin.get(PluginClass);        // by class — or by registered name string
```

- **The name is optional** — it falls back to the class name.
- **The registry is global, not per-application.** It is a module-level object,
  so registering the same name twice throws `plugin <name> already registered`.
  A plugin *instance* does hold an `app` reference, but it defaults to `game` —
  **whichever Application most recently finished `init()`**, since that is where
  `game` is assigned. On a multi-application page, pass the app explicitly
  through the constructor args:
  `plugin.register(DebugPanelPlugin, "debugPanel", input.KEY.S, myApp)`.
- **`BasePlugin.version` is a floor, not an identity.** It declares the
  *minimum melonJS version the plugin needs*, and `register` throws
  `Plugin version mismatch, expected: <floor>, got: <engine>` when the running
  engine is older. That gate is the real enforcement — a peer-dependency range
  only warns at install time, and not at all for CDN or pre-bundled use. If you
  see that error, upgrade the engine or pin an older plugin. The check runs
  *after* the instance is constructed, so a plugin whose constructor has side
  effects will already have run them when it throws.

Register after `await app.init()`: a plugin binds to an Application and reads
renderer and frame state that does not exist before init.

## The official plugins

### `@melonjs/debug-plugin`

An in-game panel — frame time, draw and object counts — plus toggles for
hitbox/bounding-box overlays, velocity vectors and the boxes of the world's
broadphase. The
first thing to reach for when something is slow or a collision is not landing
where you expect.

```js
import { DebugPanelPlugin } from "@melonjs/debug-plugin";
plugin.register(DebugPanelPlugin, "debugPanel");   // default toggle key: S
```

### `@melonjs/inspector-plugin`

A read-only editor view of the running game, for development: a Scene dock
with the tree of the world, an Inspector dock with the properties of what is
selected, and the game between them. Where the debug panel answers "how fast"
and "where are the hitboxes", this answers "what is in the scene, and what
are its values".

```js
import { InspectorPlugin } from "@melonjs/inspector-plugin";
plugin.register(InspectorPlugin, "inspector");   // default toggle key: I
// or, with another key and without pausing:
// plugin.register(InspectorPlugin, "inspector", { toggleKey: input.KEY.F2, pause: false });
```

Opening it pauses the game (`pause: false` keeps it running, and the toolbar
has a play button either way) and takes the pointer: a click on the game
selects what is under it, and a second click on the same spot what is under
that. In a 2D game a drag pans the view and the wheel zooms it, past the
camera's bounds. Under a `Camera3d` a drag orbits around what the camera was
looking at, a drag with the right button (or Shift) slides the view, and the
wheel goes closer or further. A camera bar on the viewport does the same
from buttons, as do the arrow keys, `+` and `-`; in 3D an orientation gizmo
shows the world's axes, and a click on the end of one looks from that side.
`Home` returns to the game's view, which stays marked once the view has left
it: a dashed frame in 2D, the camera and what it sees in 3D. `F` brings the
selection to the middle. Nothing
needs `isKinematic` or a registered pointer event to be clicked. Closing it
puts the camera back as it was (position, angles, zoom, what it followed) and
resumes the game unless it was already paused.

On a narrow screen (a phone) the two docks share a sheet under the game,
behind tabs, and a pinch zooms the view.

The view is the inspector's only while the game is paused. Run the game from
the toolbar (or with `pause: false`) and the camera and the keyboard are the
game's again, the docks still showing live values and a click still
selecting; pause, and the free view is back. The Overlays menu in the
viewport's header draws over the whole scene: every bounding box (`B`), every
body's collision shapes (`C`) and an arrow on every moving body (`V`), in 2D
and 3D; `overlays: { shapes: true }` starts with one on. A status bar under
the viewport gives the frame rate, the update and draw times, and how many
renderables there are and are drawn, and the frame's draw calls. Its Profiler
button (or `P`) opens a panel that says how the game runs: each frame's
update and draw time against the 60 fps line; the draw calls and triangles
of a frame (WebGL: a count that climbs with the sprites means they are not
batching, one atlas fixes it); the memory the page and its textures hold;
and, after Record, what each class of object costs a frame in `update` and
`draw`, the dearest first.

While registered, the plugin also reloads the page when a file it loaded
changes on the server (it sends `HEAD` requests for them, a few a second, and
compares `ETag` or `Last-Modified`), and comes back as it was after any
reload: open, with its selection, overlays and profiler. Under Vite, which
reloads by itself, only the coming back applies. `watch: false` and
`restore: false` turn each off.

The Scene dock lists the stage's cameras after the world, and tells unnamed
nodes apart by their Tiled class, what their body collides as and their Tiled
id (a level's collision shapes are otherwise twenty rows reading
`Renderable`). The selection's collision shapes are drawn over it, and a
click on a tile layer shows the tile under it, with its class and the
properties set on it in the editor.

It reads back what a level says of what it placed, which the built
renderable does not keep: a Tiled object's layer, class and custom
properties, an LDtk entity's layer, tags and fields (both also for an
object a game's own class built), a tile layer's grid, painted cells and
render mode, and the map or level itself on the world. For 3D, a
`GLTFModel` shows its parts, triangles and animations with the one
playing, a `Mesh` its vertices, triangles, texture and flags, a `Light3d`
what its type has.

An Events panel (the status bar's button, `E`, `toggleEvents()`) lists the
engine's events as they are published since the plugin was registered, with
their values; per-frame ones only when asked. `inspector.events.entries`
is the same list from code. A selected sprite with animations gets a
preview that plays, steps and scrubs each of them without changing the
sprite.

A selection with post effects shows each one with whether it is on (and
why not: turned off, a Canvas renderer, no source in the renderer's
language), its uniforms as they change, and its GLSL and WGSL source.

An Assets tab beside the Scene one lists what the game has loaded, by kind,
with thumbnails, each asset's size and where it came from, and what they
take in memory (an estimate from the assets themselves, so it works where
the browser does not tell the heap). It follows loads and unloads. Sounds, and the
source of each asset, are known only for what loaded after the plugin was
registered: register it before `loader.preload` to have them all.

The selection is also `$me` in the browser's console (`$me.pos`,
`$me.body.vel`), `null` when there is none: `consoleHandle` renames it or
turns it off.

To follow a few values of different objects at once while the game runs,
pin them: each row of the Inspector dock has a pin, and what is pinned stays
in a Watch panel at the top of the dock whatever is selected. From code,
`plugin.cache.inspector.watch(player, "health")` does the same for a field,
and takes `{ label, get }` for a value that is worked out.

The Inspector dock lists a renderable's own simple fields too (`health`,
`speed`, `state`), so a game's values show with no setup. For computed values,
add a section:

```js
plugin.cache.inspector.groups.push({
    title: "Enemy",
    properties: (target) =>
        target instanceof Enemy
            ? [{ label: "Target", get: (enemy) => enemy.target?.name }]
            : [],            // an empty list leaves the section out
});
plugin.cache.inspector.select(player);            // from code or the console
plugin.cache.inspector.selection.onChange((target) => { /* … */ });
```

It reads the game and gives it back as it was. The one thing it changes is
what you hide: the eye on a row of the Scene dock (or `H` for the selection)
puts that node on no visibility layer (`visibilityLayer = 0`), which no
camera draws, with what is in it; its opacity is not touched, and its own
layers come back when it is shown again or the inspector closes. Under a `Camera3d` a click finds
meshes (`Mesh`, `Sprite3d`, the parts of a `GLTFModel`), the nearest first and
the one behind it on the next click, a floor with `pickable` false included:
that flag keeps a mesh from the game's own `camera.pick`, not from the
inspector. It needs melonJS 20.21
or later: on an older engine, what was outside the camera when the game paused
stays undrawn when the view moves. Keep it out of a production build, as the
debug panel:

```js
if (import.meta.env.DEV) {
    const { InspectorPlugin } = await import("@melonjs/inspector-plugin");
    plugin.register(InspectorPlugin, "inspector");
}
```

### `@melonjs/tiled-inflate-plugin`

**Required**, not optional, for Tiled maps using gzip, zlib or zstd layer
compression. It installs the inflate hook `TMXUtils` calls; without it a
compressed `.tmx` fails to parse — a map that opens fine in Tiled and refuses to
load in melonJS is nearly always this.

```js
import { TiledInflatePlugin } from "@melonjs/tiled-inflate-plugin";
plugin.register(TiledInflatePlugin);
```

### `@melonjs/gltf-compression-plugin`

**Required** for glTF models compressed with Draco or meshopt, and for KTX2
textures in Basis Universal, in a model or loaded on their own as `.ktx2`
images. It sets the loader's decoders (`GLTFUtils.setDecoder`). Without it, a
model that requires the compression, a KTX2 texture with no PNG or JPEG copy
and a `.ktx2` image fail to load, the error naming the plugin; a model that
also carries an uncompressed copy loads the copy, with a warning.

```js
import { GLTFCompressionPlugin } from "@melonjs/gltf-compression-plugin";
plugin.register(GLTFCompressionPlugin);   // before loading compressed models
```

Each decoder is WebAssembly embedded in a chunk of its own, downloaded the first
time a model needs it (meshopt about 8 kB gzipped, Draco about 100 kB, Basis
about 350 kB). Draco and Basis are let go a second after their last decode;
meshopt, being that small, is kept. Nothing to host, no
bundler setting. It sits beside an adapter that uses WebAssembly too, such as
Rapier: each module has its own memory. See `melonjs-3d-assets` for which
compression to pick and what each changes.

### `@melonjs/spine-plugin`

Spine 4.x skeletal animation as a melonJS renderable, on all three backends.
This is the answer for deforming animated characters — glTF import does not read
vertex skinning. It also registers a Tiled object class, so Spine skeletons can
be placed from a map.

```js
import Spine, { SpinePlugin } from "@melonjs/spine-plugin";

await app.init();
plugin.register(SpinePlugin);   // after init: it reads app.renderer
// preloaded as { name: "hero.atlas", type: "spine", src: … }, and the same for
// "hero.json" (a binary "hero.skel" also goes in jsonFile)
const hero = new Spine(100, 100, { atlasFile: "hero.atlas", jsonFile: "hero.json" });
```

Register it after `await app.init()` like any plugin: its constructor builds
an asset manager on the application's renderer, which does not exist before.

### `@melonjs/gamepad-plugin`

On-screen touch controls, reported as a gamepad: one or two sticks and any
number of buttons, drawn over the game and read by the engine as a pad in a
gamepad slot. The game's `bindGamepad` bindings drive it unchanged, so one set
of bindings covers a real pad and a touch screen.

```js
import { GamepadPlugin } from "@melonjs/gamepad-plugin";
plugin.register(GamepadPlugin, "gamepad", {
    buttons: [{ label: "A" }, { label: "B" }],
});
// plugin.cache.gamepad.visible — showing, to word prompts ("tap" or a key)
```

Shown on touch screens by default (`enabled`), hidden while a real pad is in
use. The left stick also presses the D-pad; a button can press a key instead
of a pad button. Since 1.1 a stick or button can be `floating` (shows up
under the finger anywhere in its `area`), `hideAtRest` (drawn only while
held), and a stick can take a `tap` (a quick touch that does not steer presses
a key or button) — so the mobile layouts, two thumbs or one thumb with
tap-to-act, need no code of their own. Since 1.2 a `skin` texture atlas draws
them from the game's own art (`base` / `thumb` regions on a stick, `region` /
`pressed` on a button). It needs melonJS 20.12 or later. See `melonjs-input`
for the bindings, the layouts and the overlap rules.

### `@melonjs/pathfinding-plugin`

A* on a grid of open and solid cells, each with a weight to cross. The grid
is the part to get right; the search is one call:

```js
import { Grid } from "@melonjs/pathfinding-plugin";

// a layer of walls: a tile makes its cell solid (a tile's `weight` property, or attribute, sets its weight)
const grid = Grid.fromTileLayer(app.world.getChildByName("walls")[0]);
// a floor layer: decide from the tile instead
Grid.fromTileLayer(floor, { solid: (tile) => tile === null || isWall(tile) });
// or the level's collision shapes (WORLD_SHAPE bodies, a Tiled collision layer)
Grid.fromBodies(app.world, { cols, rows, tileWidth, tileHeight });

grid.diagonalMode = "onlyIfNoObstacles";    // never cut a corner past a wall
grid.getIdPath(fromCell, toCell);           // cells (Vector2d, x the column)
grid.getPointPath(fromCell, toCell);        // world points (cell centre + grid.offset)
const { path, found } = grid.findPath(enemy.pos, player.pos, {
    smooth: true,                // straight lines across open ground
    maxNodes: 300,               // a cap, so an unreachable goal cannot stall a frame
    allowPartialPath: true,      // unreachable: the way to the nearest cell (found false)
    avoid: others.map((o) => o.pos), avoidWeight: 6,   // spread out, this search only
});
// path[0] is the start: head for path[1]
```

The plugin keeps a grid for each level loaded, so a game that gets its grid
from the level never builds one by hand:

```js
import { PathfindingPlugin } from "@melonjs/pathfinding-plugin";

// from the "walls" tile layer, or (no `layer`) from the collision shapes;
// `subdivide` cuts each tile into 4 x 4 cells (1.1+), for doorways narrower
// than a tile
plugin.register(PathfindingPlugin, "pathfinding", { subdivide: 4 });

// once a level is loaded (null for a level it could not build a grid for)
const grid = plugin.cache.pathfinding.grid;

// a door opens: a body that collides with nothing is no wall (1.1+)
door.body.setCollisionMask(collision.types.NO_OBJECT);
grid.refresh();
```

Following a path is the game's part. Walk to each point in turn, and when the
agent stops getting closer (its body caught on a corner the point-sized path
runs past), find a new path from where it stands:

```js
update(dt) {
    const next = this.route[0];
    if (next) {
        const d = next.distance(this.pos);
        if (d < SPEED * 1.5) {
            this.route.shift();                          // reached: on to the next
            this.closest = Infinity;
        } else if (d < this.closest - 0.5) {
            this.closest = d; this.stuck = 0;            // getting there
        } else if (++this.stuck > 12) {
            this.route = grid.findPath(this.pos, this.destination,
                { smooth: true, diagonalMode: "onlyIfNoObstacles" }).path.slice(1);
            this.closest = Infinity; this.stuck = 0;     // a new way from here
        }
        // ... set the velocity toward route[0]
    }
    return super.update(dt);
}
```

- **The grid is a snapshot.** A tile changed with `setTile` / `clearTile`, or
  a wall body added, is not seen until `grid.refreshCell(col, row)` or
  `grid.refresh()`; `setSolid` / `setWeight` (and `fillSolidRegion` /
  `fillWeightRegion`) change cells directly.
- **`fromTileLayer` makes every non-empty cell solid by default** (a walls
  layer). On a floor layer, where every cell has a tile, pass `solid`, or
  everything is solid.
- **Paths include the start**, and are empty when the goal cannot be reached
  unless `allowPartialPath` is set.
- **Build `fromBodies` after the level loads.** It scans the shapes, not a
  physics query, so it works before the world first steps; it reads `bodyDef`
  shapes too, so it is the same on every adapter.
- **The walls are `WORLD_SHAPE` bodies that collide with something.** The
  type and the mask are read from the live body before its `bodyDef` (which
  keeps what it was written with), so a door opened with
  `body.setCollisionMask(collision.types.NO_OBJECT)` is open after
  `grid.refresh()`, with no `solid` callback. Before 1.1 it stayed a wall.
  Pass `solid: (renderable) => ...` for any other rule.
- **Walls off the tile grid need smaller cells.** A doorway narrower than a
  tile, between walls part of a tile deep, is closed on a grid of whole
  tiles: `{ subdivide: 4 }` on the plugin, or smaller `tileWidth` /
  `tileHeight` for `fromBodies`. A search crosses `n` times more cells along
  a path, `n²` more in all, so subdivide no further than the walls need.
- **The grid sees an agent as a point**, and a smoothed path runs right along
  the walls: a body with width catches on corners. Find a new path from where
  it stands when it stops getting closer (above), rather than giving up.
- A weight is 1 or more and finite: block with `setSolid`, not `Infinity`.
- `PathfindingPlugin` builds the grid from `layer` (a tile layer's name),
  from the collision shapes without it (with `subdivide`), or with
  `build: (container) => grid`. It only rebuilds when a level loads (and at
  once if one is loaded): call `grid.refresh()` after the level changes, or
  `rebuild()` for a new grid. A `Grid` works on its own. On a level it cannot
  build for (staggered, hexagonal, or a bad `subdivide`) it warns and keeps
  `grid` null.
- `PathfindingDebug` draws solid and heavy cells, the cells a search looked
  at (`trace: true`) and the paths.
- **Isometric maps work**: `fromTileLayer` and the plugin (from a layer or
  the shapes) see an isometric map and lay the cells out as diamonds; for
  `new Grid` or `fromBodies`, pass `cellShape: "isometric"`. Staggered and hexagonal maps are not
  supported (`fromTileLayer` throws).

### `@melonjs/capacitor-plugin`

Bridges Capacitor's native lifecycle and hardware-back events into the engine:

```js
import { CapacitorPlugin } from "@melonjs/capacitor-plugin";
plugin.register(CapacitorPlugin, "capacitor", options);
// plugin.cache.capacitor.teardown()  — detach every listener
```

It also exports helpers usable on their own: `onBackButton`, `bindStageBack`,
`lockOrientation` / `unlockOrientation`, `hideSplash`. See `melonjs-platforms`
for native apps and the other platforms.

With `pauseOnBackground` (the default), going to the background pauses the
game and coming back resumes it, but only if this pause was the plugin's: a
game the player had paused stays paused.

## Physics adapters

`@melonjs/planck-adapter`, `@melonjs/matter-adapter` and
`@melonjs/rapier2d-adapter` swap the physics world wholesale, and
`@melonjs/rapier3d-adapter` does it for a `Camera3d` game whose bodies turn in
3D (3D shapes only). Pick **one** per game (`app.world.setAdapter()` can switch it later). The portable surface — the
declarative `renderable.bodyDef`, `world.adapter.queryAABB(rect)` and
`world.adapter.raycast(from, to)` — works unchanged across the built-in world and
every adapter, so entity code does not have to branch. The exceptions are in
`melonjs-physics`: `Box3d`, `Sphere` and `Point` shapes are built-in only,
`type: "kinematic"` is planck and Rapier only, and the adapters' `queryAABB`
returns only renderables with a body. The Rapier adapter's WebAssembly loads
asynchronously, so it must be made with `await RapierAdapter.create()`.
`create()` is on every adapter from planck-adapter 1.7, matter-adapter 1.6 and
rapier2d-adapter 1.0 (an older planck or matter adapter is made with
`new X(options)`), and `world.setAdapter()` from melonJS 20.14.

Two queries are **not** portable: `querySphere` and `raycast3d` exist only on the
built-in and Rapier 3D adapters (planck, matter and Rapier 2D are 2D-only and
deliberately omit them).
`queryAABB` is the one region query every adapter must implement, so call the
others optionally — `app.world.adapter.querySphere?.(center, radius)`. For rays
there is a real flag: `app.world.adapter.capabilities.raycasts3d`.

Behaviour genuinely differs: velocity units, force magnitudes and where a body's
position is measured from all change. See `melonjs-physics`.

## Writing your own

There is **no `init()` lifecycle hook** — the constructor is where setup goes,
and `register` instantiates it for you.

```js
import { plugin, event } from "melonjs";

class MyPlugin extends plugin.BasePlugin {
    constructor(app = undefined) {
        super(app);              // stores it as this.app
        this.version = "20.0.0"; // MINIMUM engine version this needs
        event.on(event.GAME_UPDATE, () => { /* … */ });
    }
}

plugin.register(MyPlugin, "myPlugin");
```

`this.version` defaults to the running engine version, which means it always
passes — set it deliberately to the oldest version you actually support.

To wrap an existing engine method, `plugin.patch` keeps the original reachable
as `this._patched()`:

```js
plugin.patch(app, "update", function (time) {
    const result = this._patched(time);
    return result;
});
```

`patch` takes a class *or* an instance: given a constructor it patches the
prototype (that is how the debug plugin decorates `Renderable.postDraw`), given a
plain object it patches that object. `this._patched` is only bound for the
synchronous duration of your replacement — it is set before the call and nulled
straight after — so call it inline, never after an `await`.

```js
plugin.patch(Renderable, "postDraw", function (renderer) {
    this._patched(renderer);
    // draw an overlay on top of every renderable
});
```

A plugin is the right shape when you need to augment engine classes or hook the
engine lifecycle globally. For anything that is just game code, a `Renderable`
or a `Stage` is simpler and easier to test.

## Symptom → cause

| symptom | cause |
|---|---|
| `plugin <name> already registered` | the registry is global; registered twice, often across hot reloads |
| `Plugin version mismatch` | the plugin's `version` floor is above the running engine |
| `Plugin should extend the BasePlugin Class !` | the class does not extend `plugin.BasePlugin` |
| the panel reports another app's numbers | `app` defaulted to `game`, the last Application to finish `init()` |
| `world.adapter.querySphere is not a function` | built-in and Rapier 3D adapters only; planck, matter and Rapier 2D are 2D-only |
| a Tiled map opens in Tiled but not melonJS | compressed layers, tiled-inflate plugin missing |
| a glTF model fails to load with `register @melonjs/gltf-compression-plugin to decode it` (or `them`) | the model or its textures are compressed (Draco, meshopt, KTX2): register the plugin before loading |
| a path goes through walls | the grid does not know them: a floor layer needs `solid`, a changed tile needs `refreshCell`, `fromBodies` walls must be `WORLD_SHAPE` bodies (or pass `solid`) |
| a path cuts across a wall corner | `diagonalMode` is `"always"` or `"atLeastOneWalkable"`: use `"onlyIfNoObstacles"` |
| no path found (empty path, `found` false) | the goal is walled off, solid, or past `maxNodes`; `allowPartialPath: true` returns the way to the nearest point |
| everything is solid on a `fromTileLayer` grid | a floor layer, where every cell has a tile: pass `solid` |
| an agent turns back at the start | `path[0]` is where it stands: head for `path[1]` |
| an opened door still blocks the path | pathfinding-plugin < 1.1 counted it a wall (it read the `bodyDef`, and ignored the mask): upgrade, and `grid.refresh()` once it opens |
| every doorway is closed on the grid | doorways narrower than a cell: `subdivide` on the plugin |
| searches got slow after `subdivide` | `n` times finer is `n²` times the cells: subdivide no further than the walls need, or cap with `maxNodes` |
| an agent stops at a wall corner | it is not a point: on getting no closer, find a new path from where it stands |
| a path is offset from an isometric map | the grid is square: `new Grid` / `fromBodies` without `cellShape: "isometric"` |
| `plugin.cache.pathfinding.grid` is null, with a warning | a staggered or hexagonal level, `layer` names no layer of it, or `subdivide` is not a whole number of 1 or more |
| a path is offset from the map | the grid's `x` / `y` are not the layer's: built before the layer was in its container, or the container moved since |
| the inspector's tree shows classes as `e`, `IF`, `pz` | a minified build: the engine's classes are recovered, a game's need `plugin.cache.inspector.registerClassNames({ PlayerEntity, … })` |
| the page reloads by itself during development | the inspector saw a loaded file change on the server: that is `watch`, on by default; `watch: false` turns it off |
| the inspector opens by itself on page load | it was open when this page was last loaded in this tab: `restore`, on by default; close it, or pass `restore: false` |
| a changed file does not reload the page | the server sends neither `ETag` nor `Last-Modified` for it (the status bar says how many files are watched), or it was never loaded by the page |
| with the inspector open, dragging and the arrow keys do not move the view | the game is running: the camera is the game's until it is paused (the toolbar's pause button) |
| the inspector's Assets tab lists no sounds, or no source for an asset | they loaded before the plugin was registered: register it before `loader.preload` |
| the inspector's key does nothing | the game uses `I` for something else and you would rather not press it: pass `toggleKey`, or call `plugin.cache.inspector.open()`. Or a text field has the keyboard, one of its filters or one of the page's: a key typed there is not a shortcut (`Enter` or `Esc` leaves a filter) |
| with the inspector open, zooming out shows nothing beyond the game's view | melonJS before 20.21: a paused world kept the culling of the frame it paused on; upgrade |
| a click in the inspector selects a large invisible zone or a background first | it is on top there: click the same spot again to go one deeper, or pick the row in the Scene dock |
| plugin setup never runs | setup written in an `init()` method — there is no such hook |
| `Plugin should extend the BasePlugin Class !` when registering an adapter | adapters are a construction setting (or `world.setAdapter()`), not a plugin |
| `PlanckAdapter.create is not a function` (or `MatterAdapter`) | planck-adapter < 1.7 or matter-adapter < 1.6; upgrade, or `new PlanckAdapter(options)` |
| `TypeError` reading `renderer` from `plugin.register(SpinePlugin)` | registered before `await app.init()`; the plugin's `app` is still unset |
| physics behaves differently after adding an adapter | expected — units and force scales differ; re-tune |
| a Spine object slides off screen when the camera moves, or ignores its container (WebGL / WebGPU) | spine-plugin < 4.0.1 drew without the camera's and the parents' transform; upgrade |
| a Spine object ignores `setOpacity()` / `alpha` | spine-plugin < 4.0.1; upgrade |
| a game paused from its menu is running again after the app comes back from the background | capacitor-plugin < 1.0.1 resumed on every return; upgrade |
| touch controls miss the finger after browser zoom or a move to another screen | gamepad-plugin < 1.2.1; upgrade |

## Related skills

- `melonjs-physics` — the adapters and their behavioural differences
- `melonjs-tilemaps` — where the inflate plugin becomes mandatory
- `melonjs-performance` — using the debug panel to measure
- `melonjs-platforms` — Capacitor and native packaging, and the other platforms
- `melonjs-3d-assets` — why skeletal characters go through Spine, and which
  glTF compression to pick
