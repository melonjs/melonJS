# Changelog

## [0.1.0] - _unreleased_

### Added
- First version: a read-only editor view of a running game, opened with a key (`I` by default) or `open()`. A Scene dock lists everything in the world as a tree, with a filter; an Inspector dock shows the properties of what is selected, in sections, read again a few times a second; the game is shown between the two, with a toolbar to run or pause it
- A click on the game selects what is under the pointer, and a second click on the same spot what is under that. Nothing needs registering for pointer events, a tile layer is only hit where it has a tile, and in 3D a mesh that opted out of the game's picking (a floor) is selected too. While the inspector is open, the pointer does not reach the game
- 2D: a drag slides the view and the wheel zooms it around the pointer, past the camera's bounds. 3D (`Camera3d`): a drag orbits around what the camera looks at, a drag with the right button or Shift slides the view, and the wheel goes closer or further. `F` centres the view on the selection. Closing the inspector puts the camera back as it was
- A camera bar on the viewport: closer, further, and back to the game's view. The arrow keys move the view (in 3D they orbit, and slide with Shift), `+` and `-` zoom, `Home` goes back to the game's view
- 3D: an orientation gizmo in the corner of the viewport, the world's three axes turning with the camera: a click on the end of an axis looks from that side, a drag turns the view
- The game's own view stays in sight once the inspector's view has moved away from it: a dashed frame in 2D, the camera and the corners it sees in 3D
- The stage's cameras are listed in the Scene dock, with a Camera section: zoom, bounds, what a 2D camera sees, a 3D camera's projection, field of view, clip planes, angles and fog
- A node without a name shows what tells it from others of its class: its Tiled class, what its body collides as, and its Tiled id. The filter searches these too
- The collision shapes of the selection are drawn over it, in 2D and in 3D, as the physics adapter gives them
- A click on a tile layer shows the tile under it: its cell, id, tileset and flips, with its class, its animation and the properties set on it in the editor
- Tiled: an object shows what the map says of it (layer, class, shape, custom properties), also when a game's own class built it; a tile or image layer shows its grid, how many cells are painted, how it is drawn and its custom properties; the world shows the map
- LDtk: an entity shows its layer, tags and fields, read back from the project when a game's own class built it, with references to other entities named; a wall shows its IntGrid value; the world shows the level or the world
- glTF and 3D: a model shows its parts, triangles and animations, and what it is playing; a mesh shows its vertices, triangles, instances, texture and how it is drawn; a light shows what its type has
- A layout for narrow screens (under 760 CSS pixels: a phone, a narrow frame): the docks share a sheet under the game, behind Scene and Inspector tabs, the top bar keeps to the play control, and rows and buttons are sized for a finger. A tap on the game brings the Inspector forward
- Touch: a pinch zooms the view (or goes closer in 3D) around the middle of the two fingers, and two fingers moved together slide it
- The docks are resized from their edge and hidden from the toolbar, and the layout is remembered
- An Assets panel, behind a tab of the left dock: what the game has loaded, by kind, with thumbnails and a filter; a click shows an asset larger, with its size (and what an image costs as a texture), what a map or a model holds, and where it was loaded from
- The Assets panel says what the loaded assets take in memory, an estimate that works in every browser: the total, a bar by kind, a graph over time, and each asset's own. The profiler's memory graph shows it where the browser does not tell the heap (Safari, Firefox), with a warning that it is an estimate
- The Assets panel follows the game: an asset that is unloaded leaves the list, and it is read again as soon as a preload finishes or a level is loaded
- The selected renderable is kept in a global for the browser's console, `$me` (`null` for none), and the Inspector dock shows the name. The `consoleHandle` option renames it or turns it off; a name the page already uses is left alone
- A watch list: a pin on each row of the Inspector dock keeps that value in a Watch panel at the top of the dock, whatever is selected, labelled with its owner and read again as the game runs. A click on one selects its owner. Also `watch`, `unwatch` and `watches` from code, for a field or a worked-out value; what was pinned comes back after a reload
- An eye on each row of the Scene dock hides that node and everything in it, and shows it again as it was; `H` does it for the selection, Shift and `H` shows everything. Also `hide`, `show`, `showAll` and `isHidden`. A hidden node is put on no visibility layer, so no camera draws it and its opacity is left alone; what was hidden shows again when the inspector closes
- An Overlays menu in the viewport's header draws over the whole scene, in 2D and in 3D: every bounding box (`B`), every body's collision shapes (`C`, a 3D box by its edges and a sphere by its rings), and an arrow on every moving body (`V`). Also the `overlays` option and `toggleOverlay`
- The page is loaded again when one of the files it loaded changes on the server: the plugin asks about each in turn (`HEAD`, a few a second) and compares its `ETag`, or its `Last-Modified` and size. Left to the development server where one already reloads (Vite). The `watch` option turns it off or sets the interval; `FileWatcher` is exported
- The inspector comes back as it was when the page is loaded again in the same tab: open or closed, paused or running, with its selection, overlays and profiler. `restore: false` turns that off
- An Events panel under the viewport (the status bar's Events button, `E`, the `events` option, `toggleEvents`): the engine's events as they are published, since the plugin was registered, each with its time and values; repeats are counted, per-frame events are left out unless asked for, with a filter, pause and clear. The log is `inspector.events`
- A selected sprite shows its animations: the frame it is on drawn from its picture, each animation by name, and a preview that plays, steps and scrubs any of them on its own clock, without changing the sprite
- A profiler, in a panel under the viewport (the status bar's Profiler button, `P`, the `profiler` option, `toggleProfiler`): a graph of the time each frame's update and draw took, with the 60 frames a second line, and a graph of the memory the page holds where the browser tells it, with the number of pooled objects
- The profiler counts what each frame asks of the graphics card on WebGL, draw calls and triangles, and how many of the last frames took longer than a sixtieth of a second; its memory panel adds what the loaded assets take
- The profiler's Record button, or `recordCosts`, times the `update` and the `draw` of every object and lists the classes by what they cost a frame, each with its own time; a click on a class lists its instances in the Scene panel
- A status bar under the viewport: the frame rate, how long the last update and the last draw took, how many renderables are in the world and how many are drawn, and the draw calls of the last frame
- The play control is in the middle of the top bar, as editors have it
- While the game runs with the inspector open, the camera and the keyboard are the game's: the view is the inspector's to move only while the game is paused, so a game that places its camera every frame, or whose arrow keys move the hero, does not fight the inspector over them
- `registerClassNames` names a game's classes for a minified build, which shortens them; the engine's own are recovered from its exports
- The selection is outlined on the game, in 2D and in 3D, on every renderer
- A renderable's own simple fields (`health`, `speed`, `state`) are listed with no setup; `groups` takes sections of a game's own (`InspectorGroup`, `InspectorProperty`)
- `selection` to read, set and listen to what is selected; `pick(x, y)` and `pickAll` for what is under a point of the screen
