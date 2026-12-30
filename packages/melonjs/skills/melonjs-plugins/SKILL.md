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
quick check when something is slow or a collision is not landing where you
expect. To look further (which object, which of its values, which part of the
frame), use `@melonjs/inspector-plugin` below.

```js
import { DebugPanelPlugin } from "@melonjs/debug-plugin";
plugin.register(DebugPanelPlugin, "debugPanel");   // default toggle key: S
```

### `@melonjs/inspector-plugin`

A read-only editor view of the running game, for development: the scene as
a tree, the properties of what is selected, a view to move in 2D and 3D,
overlays, a profiler, the engine's events, the loaded assets, and a game's
own debug buttons (`inspector.addAction`). The debug panel is the quick
performance check; this is for inspecting the game further. The same is given
as plain data by its query API, for a script or a coding assistant, and
through its MCP server.

```js
import { InspectorPlugin } from "@melonjs/inspector-plugin";
plugin.register(InspectorPlugin, "inspector");   // before loader.preload; toggle key: I
```

It needs melonJS 20.25 or later, and stays out of a production build, as
the debug panel does. **`melonjs-inspector` covers it**: what to look at for
each kind of problem, the query API, its options and its symptoms.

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

`atlasFile` and `jsonFile` are file names, whichever folder each asset was
preloaded from. When two folders hold the same file name, the one under the
asset manager's path prefix is used, else the one loaded last. Set the prefix
before `new Spine`:

```js
plugin.get(SpinePlugin).assetManager.setPrefix("hero/");
```

Under a `Camera3d` (4.2.0 and later, WebGL and WebGPU) a Spine object is
drawn in perspective at its `depth` (the `z` given to `addChild`), flat in
its XY plane: a camera that orbits or pitches sees it edge-on. `billboard`
turns it around its position to face the camera, exactly as the `billboard`
of a `Sprite3d` does, with the same values:

```js
const hero = new Spine(x, y, { atlasFile: "hero.atlas", jsonFile: "hero.json",
                               billboard: "cylindrical" });
app.world.addChild(hero, 120);
```

| `billboard` | behaviour |
|---|---|
| `false` (default) / `"none"` | flat in the world's XY plane |
| `true` / `"cylindrical"` | faces the camera, stays upright (a character in a 2.5D scene) |
| `"spherical"` | faces the camera on all axes |

It can be changed at any time (`hero.billboard = false`), and any other
string is spherical, as on a `Sprite3d`. The skeleton turns whole, meshes
and clipped attachments included, inside its own transform: `scale()` sizes
it and, unlike a `Sprite3d` billboard, `rotate()` rolls it in the plane that
faces the camera (around another axis than Z, by an angle or a quaternion,
it leans out of that plane). A container that is itself rotated turns it
away from the camera. Under a 2D camera, or when it is `floating` or in a
floating container, it is drawn flat. Its bounds stay those of the flat
skeleton, and a `mask` is not turned with it.

In that 3D scene it takes its place as a see-through mesh does: hidden by
what is in front of it, sorted by its position with the other see-through
objects, and in the camera's fog. Its shaders are built with the assets, so
load those through `loader.preload` rather than the asset manager. Two cases
are drawn as in 2D instead, in the world's sort order with no depth test and
no fog: a Spine object that is `floating`, and one with a `mask`, its own or
a container's. It is not lit by the scene's lights, like a `Sprite3d` that is
not `lit`.

It casts the ground shadow of a mesh, unless the application or its own
`castGroundShadow` says no. For a character that jumps, name the floor, or
the shadow goes up with its feet:

```js
new Spine(x, 0, { atlasFile, jsonFile, billboard: "cylindrical", shadowGroundY: 0 });
```

`shadowOpacity` and `shadowScale` are those of a mesh too.

`spine.debugRendering = true` draws a skeleton's outlines over it (bones,
regions, meshes, bounding boxes, paths, clip polygons): Spine's debug
renderer on WebGL, and from 4.1.0 the same outlines on Canvas and WebGPU.

An asset may also be a base64 data URI (4.1.0 and later), for a game shipped
as one file. Its `name` is then the file name, and each page image of the
atlas (a `data:image/…` URI) goes in the same preload under the name the atlas
gives it:

```js
await loader.preload([
    { name: "hero.atlas", type: "spine", src: "data:text/plain;base64,…" },
    { name: "hero.json", type: "spine", src: "data:application/json;base64,…" },
    { name: "hero.png", type: "spine", src: "data:image/png;base64,…" },
]);
```

### `@melonjs/gamepad-plugin`

On-screen touch controls, reported as a gamepad: one or two sticks and any
number of buttons, drawn over the game and read by the engine as a pad in a
gamepad slot. The game's `bindGamepad` bindings drive it unchanged, so one set
of bindings (made for `"any"` pad) covers a real pad and a touch screen, and
`input.getVector` reads how far its stick leans.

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
synchronous duration of your replacement — it is set before the call and put
back straight after — so call it inline, never after an `await`.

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
| `this._patched is not a function` in a `plugin.patch` replacement | called after an `await`. Before 20.26 also after a call to another patched method of the same object; update |
| `Cannot assign to read only property 'draw'` (or any method) once a plugin patched it | before 20.26 `plugin.patch` left an inherited method read-only; update |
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
| a changed file does not reload the page | the server sends neither `ETag` nor `Last-Modified` for it (the status bar says how many files are watched), it was never loaded by the page, or the page is not at a local address (`watch: true` watches it anywhere) |
| plugin setup never runs | setup written in an `init()` method — there is no such hook |
| `Plugin should extend the BasePlugin Class !` when registering an adapter | adapters are a construction setting (or `world.setAdapter()`), not a plugin |
| `PlanckAdapter.create is not a function` (or `MatterAdapter`) | planck-adapter < 1.7 or matter-adapter < 1.6; upgrade, or `new PlanckAdapter(options)` |
| `TypeError` reading `renderer` from `plugin.register(SpinePlugin)` | registered before `await app.init()`; the plugin's `app` is still unset |
| physics behaves differently after adding an adapter | expected — units and force scales differ; re-tune |
| a Spine object slides off screen when the camera moves, or ignores its container (WebGL / WebGPU) | spine-plugin < 4.0.1 drew without the camera's and the parents' transform; upgrade |
| a Spine object ignores `setOpacity()` / `alpha` | spine-plugin < 4.0.1; upgrade |
| a part of a Spine skeleton under a clipping attachment is missing, or a mesh is not clipped (Canvas) | spine-plugin < 4.1.0 set the clip polygon inside the attachment's own transform, and never on a mesh; upgrade |
| every Spine object vanishes on WebGL once `debugRendering` has been on, or `debugRendering` shows nothing on WebGPU | spine-plugin < 4.1.0; upgrade |
| after `scale()` (WebGL, WebGPU), `rotate()` or a flip, a part of a Spine skeleton is the wrong size or the wrong way round for the rest | spine-plugin < 4.1.0 went through the root bone, which a bone that does not inherit scale, rotation or reflection ignores; upgrade |
| a Spine object is not drawn under a `Camera3d` (WebGL, WebGPU) | spine-plugin < 4.2.0 sent its vertices with no depth, on the camera's own plane; upgrade |
| a Spine object is black on WebGL next to a mesh, or a mesh or a sprite takes the image of a Spine object | spine-plugin < 4.2.0 did not tell the engine of the texture unit it used; upgrade |
| a Spine object shows through a mesh in front of it, is covered by the ground, or ignores the fog (`Camera3d`) | it has a `mask`, or is `floating`: those are drawn with no depth. Without either, spine-plugin < 4.2.0; upgrade |
| `new Spine()` makes the game stutter (WebGL) | spine-plugin < 4.2.0 compiled a shader for each object; upgrade, and preload the assets with `loader.preload` |
| a Spine character goes thin, then edge-on, as a `Camera3d` orbits or pitches | it is flat in the world's XY plane by default; `billboard: "cylindrical"` for a camera that orbits, `"spherical"` for one that also pitches (spine-plugin 4.2.0 and later) |
| `billboard` does nothing on a Spine object | a 2D camera draws the frame, the object is `floating` or in a floating container, or the renderer is Canvas: it needs a `Camera3d` on WebGL or WebGPU |
| the half-transparent parts of a Spine skeleton are darker and fainter on WebGPU than on WebGL | spine-plugin < 4.1.0 multiplied an atlas page exported with premultiplied alpha (`pma: true`) by its alpha a second time; upgrade |
| the half-transparent parts of a Spine skeleton are darker and fainter on Canvas than on WebGL | its atlas is exported with premultiplied alpha (`pma: true`), which a 2D canvas cannot draw as it is (the Spine runtime's canvas renderer has the same limit); for a game that may run on Canvas, export the atlas without premultiplied alpha |
| a `mask` set on a Spine object only cuts its first slot (Canvas) | spine-plugin < 4.1.0 cleared the mask after every slot; upgrade |
| `Asset not found: …` from `new Spine(...)`, or an atlas image fails to load from the wrong folder | spine-plugin < 4.1.0 with Spine assets preloaded from more than one folder; upgrade |
| `unknown extension "data:…"` when preloading a Spine asset | spine-plugin < 4.1.0 took no data URI; upgrade |
| `a spine asset given as a data URI is named after its file` | the entry's `name` lacks `.atlas`, `.json` or `.skel` (or a page image is not a `data:image/…` URI); a data URI has no file name to read it from |
| the preload rejects with the cause `Couldn't load texture hero.atlas page image: hero.png`, the atlas given as a data URI | its page image is not in the same preload, as a `"spine"` entry with a `data:image/…` URI, named as the atlas names it |
| the wrong skeleton shows, two folders holding the same file names (`hero/skeleton.json`, `boss/skeleton.json`) | assets go by file name, and the last loaded wins; set the asset manager's path prefix to the folder wanted before `new Spine` |
| a game paused from its menu is running again after the app comes back from the background | capacitor-plugin < 1.0.1 resumed on every return; upgrade |
| touch controls miss the finger after browser zoom or a move to another screen | gamepad-plugin < 1.2.1; upgrade |

## Related skills

- `melonjs-physics` — the adapters and their behavioural differences
- `melonjs-tilemaps` — where the inflate plugin becomes mandatory
- `melonjs-performance` — using the debug panel to measure
- `melonjs-inspector` — the inspector: finding out why a running game does not
  do what its code says
- `melonjs-platforms` — Capacitor and native packaging, and the other platforms
- `melonjs-3d-assets` — why skeletal characters go through Spine, and which
  glTF compression to pick
