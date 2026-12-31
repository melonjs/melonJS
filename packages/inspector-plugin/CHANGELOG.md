# Changelog

## [0.5.2] - _unreleased_

### Fixed
- Sizes: a size just under 1 MB, from 1048525 bytes up, is shown as `1 MB`. It was rounded after its unit was picked and read `1024 kB`

## [0.5.1] - _2026-12-31_

### Fixed
- Status bar: the update and draw times are averaged over the last frames, with two decimals, as in the profiler. They were those of the last frame alone, which Safari only gives in whole milliseconds

## [0.5.0] - _2026-12-29_

### Added
- Toolbar: the version of the inspector is shown next to its name
- Profiler: a stopped recording of the cost by class stays, averaged over its length, until it is discarded. It can be downloaded as a JSON file

### Changed
- Requires melonJS **20.25.0 or later**, the oldest version all of it works with. It accepted 20.21, where it failed to start
- Pick: it is now on while the game is paused and off while it runs, so that a game played with the mouse or by touch can be played with the inspector open. The button, or `pick: true`, still selects in a running game

### Performance
- Open over a running game, the inspector takes about **40%** less time itself. What is drawn over the game is written only when it changes, and the scene is no longer searched for its lights at every frame

### Fixed
- Memory: the inspector no longer keeps the objects of a level that was unloaded. The Scene dock did once closed, the Animation and Shader sections with nothing selected, the Back button until the next level, and the bookmarks and watches after `destroy()`
- Query: costs recorded with the inspector closed also count what was made since the start
- Narrow screen (a phone): the profiler and the Events panel no longer run over the Scene and Inspector docks, nor squeeze the game. The panel and the docks take turns under the game
- Shortcuts: the ✕ of the list closes it. Clicks went through the list
- Status bar: the Profiler button is no longer cut off when the docks leave little room

## [0.4.1] - _2026-12-27_

### Fixed
- Profiler and query: while the cost by class is recorded, an object that leaves the game is let go of and no longer counted. Each one was kept in memory until the recording stopped, so a class of particles or bullets showed more and more of them

## [0.4.0] - _2026-12-27_

### Added
- Inspector dock and query: a Trail section for a `Trail` and a `Trail3d`: points, thickness, colors, and a 2D one's texture and how it is laid

### Fixed
- Viewport and Scene dock: a click lets go of what is selected: on its row of the Scene dock, or on the game once everything under the pointer was gone through, where it went round to the one on top again and `Esc` was the only way
- Viewport and query: a 2D trail is found where its ribbon is, and outlined there (with melonJS 20.25)

## [0.3.1] - _2026-12-26_

### Fixed
- MCP server: zod, which it bundles to check what each tool is given, is updated to 4.6.7, with its fix to a security flaw: a very large list or text could use up the memory

## [0.3.0] - _2026-12-24_

### Added
- Inspector dock and query: a Vehicle section for a body on wheels (Rapier 3D adapter 1.2): speed, engine force, brake, steering, wheels on the ground and tyre grip
- Inspector dock and query: the Camera section gives the pitch and the roll of a 2D camera too
- Inspector dock and query: an Extrusion section for a sprite that stands up (melonJS 20.24): height, elevation, taper, shade and shadow
- Inspector dock, Scene dock and query: an object placed from a tile in Tiled is told by the class of that tile, which names it when it has no class of its own, and its Tiled object section gives its tileset
- Assets tab and query: XML files (melonJS 20.24), with what they hold
- Pausing the game pauses its sounds too (melonJS 20.24), music and effects: they go on from where they were once it runs again, or the inspector closes

### Fixed
- A game that is online no longer reloads by itself while it is played: `watch`, which loads the page again when one of its files changes, was on there too, so each new version put online did it. Left out, it is now on at a local address alone (`localhost`, or a computer on the same network); `watch: true` watches anywhere
- A file that a server sends compressed at one time and not at another (its `ETag` with and without `W/`) is no longer taken for one that changed
- Overlays: a 3D body's shapes are drawn turned as the body is, and a capsule as its outline instead of the box around it
- Inspector dock: the Physics body section of a planck or Rapier body gives its type, velocity, mass and gravity scale, where it showed `function` or nothing
- Viewport: under a 2D camera that is turned (`roll`, `followRotation`) or leans back (`pitch`, melonJS 20.24), a drag slides the view under the pointer, `F` centres the selection, and the outline of the game's view is where it is; that outline also counts the camera's `offset`
- Query: `collisions()` under a `Camera3d` lists what a body touches, and no longer what stands in front of it or behind
- Query: `overview().loading` stays true until the game has drawn its first frame: read just before it, everything in the scene was `"off camera"`
- Query: a `Light3d` is never `"off camera"`: it shines wherever the camera looks

## [0.2.0] - _2026-12-22_

### Added
- Query: each node says where it is on the screen (`screen`) and why it is not drawn (`notDrawn`), and `overview().loading` says the loading screen is still up
- Query: `trace()` reads values of a node frame after frame; `collisions()`, `collides()` and `ray()` say what a body touches, why two bodies collide or not, and what stands between two nodes; `view()`, `overlays()` and `closeInspector()` open and move the inspector's view, `view()` saying where it stands and which way it looks; `picture()` gives the frame as the renderer draws it; `set()` changes one value
- MCP server: `screenshot` of a node or an area, enlarged, and kept for `compare_screenshots`; `read_pixels`, `trace_values`, `check_collisions`, `cast_ray`, `move_view` and `close_inspector`; `open_game` takes a `seed`, `click_game` a node, and `console_messages` gives each message's stack and, with `level`, the game's logs; `step_frames` and `trace_values` hold `keys` down for the frames they run; `set_value` with `--allow-edits`
- Profiler: draw calls and triangles are counted on WebGPU as on WebGL, and for the time of a `monitor()` with the inspector closed
- Lights, as a 3D editor shows them: an icon where each `Light3d` and `Light2d` stands, in its colour, a spot's pointing where it shines; a directional light as a sun on the orientation gizmo, where its light comes from. Selected, a point light shows its range as a sphere, a spot its cone, a 2D light its radius. A click on an icon selects its light. On by default, from the Overlays menu, `L`, `overlays: { lights }` or `toggleOverlay("lights")`. The Scene dock and the query give each 3D light's type (point, spot, directional or ambient) as its detail
- Scene dock and query: a text without a name is told apart by the words it shows, given as its detail
- Keys: `?`, or the toolbar's `?` button, lists the inspector's keys over the view; Escape puts the list away
- Actions tab: a deleted action can be put back with Undo, for ten seconds, where it was in the list (`userActions.undoRemove()`)
- Actions tab: an action's JavaScript is written in a field of code, coloured as it is typed as a shader's source is, where Tab indents and Enter keeps the indent
- Status bar: the renderer (WebGPU, WebGL 2 or Canvas) and what the sounds play through (Web Audio or HTML5 Audio, and whether the browser holds them back); a click on the renderer loads the page again on another (`reloadOn()`), and `overview().audio` gives the audio backend

### Changed
- A button in the game's bottom-left corner opens the inspector while it is closed, the way in on a phone or a tablet; `button: false` leaves it out, as does a browser a script drives (`navigator.webdriver`)
- Look: melonJS's own mark and colours, where the inspector was blue: its logo beside the name in the title, grays round its charcoal, its red for what is selected, pressed or in focus, and its green for a game that runs; text in either is light enough to read at 4.5:1 or more, and 3D nodes are violet, so that red means what is selected. A red ring shows what the keyboard is on, the Scene dock's arrows, eyes and stars are targets of 20 pixels at least, and its badges' letters are larger

### Fixed
- Overlays: a mesh the camera stands in or beside, such as a floor or a wall, is outlined when selected and has its box drawn by the bounds overlay, where both were left out
- Inspector dock: a 3D light shows its Light section without the size, transform and display rows, which do not apply to it, and without its values listed again as fields of its own
- Inspector dock: a 2D light's intensity, and a game's own `intensity` or `range` field, are listed, where they were hidden
- Inspector: open on a loading screen, or reopened by a reload before the game's own loading screen, it lets the game load and pauses it once it shows, where the game ran on, or stayed on its loading screen
- Inspector: a selected node the game destroys while it runs under the open inspector, such as an enemy stomped on, is let go of, where the next frame threw
- Profiler and status bar: their figures keep their place as they change, in fixed decimals and a room of their own, where the words after them moved
- MCP server: a console message inside a console group gives the group's title, which holds the message of the engine's deprecation warnings, where the stack alone was given

## [0.1.0] - _2026-12-18_

### Added
- First version: a read-only editor view of a running game, opened with a key (`I` by default) or `open()`. A Scene dock lists everything in the world as a tree, with a filter; an Inspector dock shows the properties of what is selected, in sections, read again a few times a second; the game is shown between the two, with a toolbar to run or pause it
- A click on the game selects what is under the pointer, and a second click on the same spot what is under that. Nothing needs registering for pointer events, a tile layer is only hit where it has a tile, and in 3D a mesh that opted out of the game's picking (a floor) is selected too. While the inspector is open, the pointer does not reach the game, unless Pick is turned off
- A Pick button in the toolbar says who the pointer on the game belongs to. On, the default, a click selects and a drag moves the view. Off, clicks, drags, the wheel and touches go to the game, as with the inspector closed: a game played with the mouse, or with on-screen touch controls, is played with the docks showing its values, and the Scene dock still selects. It stays in the top bar on a narrow screen, and is remembered across a reload. Also the `pick` option, `togglePick` and `isPicking`
- Back and forward through what was selected, as a browser goes through its pages: two buttons of the toolbar, `[` and `]`, `selectionBack` and `selectionForward`. A node that left the scene is passed over, and a selection made after going back drops what was ahead
- Marks at the end of a row of the Scene dock say what its node has, without selecting it: `B` a physics body, `fx` shader effects, `A` animations, `L` placed by the level (a Tiled object, an LDtk entity)
- The Scene dock draws the lines of its tree, each node linked to what holds it, and has two buttons beside its filter to open every container and to close them all
- Bookmarks: the star on a row of the Scene dock keeps that node in a list under the tree; a click on a bookmark selects its node and brings it into view, its cross lets it go, and one whose node left the scene is dropped. They are kept for each page across reloads, as the way down the tree to each node. Also `bookmarks` from code
- A filter at the top of the Inspector dock keeps the rows whose name or value holds what is typed, `a|b` for either, and hides the sections left empty
- The Node section has a Path row, the way to the node from the root (`rootContainer / HUD / score`), each part a click on that ancestor
- A value that is another renderable has an arrow that selects it, and a plain object or a list opens in place to show what is in it, one level down
- Actions: a game adds its own debug buttons with `addAction(label, run, { group })`, and takes one away with `removeAction(label)`. They are listed in an Actions tab beside the Inspector; one that throws is marked as failed, with its error, and the inspector carries on. A program lists and runs them with `query.actions()` and `query.runAction(label)`, an assistant with the MCP server's `game_actions` and `run_action`
- An action can be written in the Actions tab itself: a name, an optional heading and a few lines of JavaScript, run as the body of a function given `$me` (the selection, or `undefined`) and `inspector` (the plugin). They are listed apart from the game's own, changed and deleted from their row, kept for each page across reloads (unless `restore` is off), and one that throws is reported as any failed action. The game's own action of the same label wins, which the form says. `query.actions()` tells them apart (`origin`: `"code"` or `"user"`) and `runAction` runs them; nothing in the query API or the MCP server writes one. Also `userActions` from code (`UserActions`, `UserAction`, `UserActionStorage`)
- A Step button beside Play, and the `N` key, run one frame of the paused game and leave it paused (the engine's `state.step()`); the key held runs one frame after the other. The game runs the frame with its own camera, the inspector's view is back where it was after, and the docks read the game again. Also `step(frames)` from code, `query.step(frames, { pause, resume })` for a program, and the MCP server's `step_frames`
- The selection's outline is turned off and on from the first line of the Overlays menu, with `O`, the `outline` option or `toggleOutline`, for when it is in the way of what it surrounds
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
- A layout for narrow screens (under 760 CSS pixels: a phone, a narrow frame): the docks share a sheet under the game, behind Scene and Inspector tabs, the top bar keeps to the play control and the Pick button, and rows and buttons are sized for a finger. A tap on the game brings the Inspector forward
- Touch: a pinch zooms the view (or goes closer in 3D) around the middle of the two fingers, and two fingers moved together slide it
- The docks are resized from their edge and hidden from the toolbar, and the layout is remembered
- A pane moves into a browser window of its own, to put on another screen: the Scene, the Assets, the Inspector (with its Watch list), the Actions, the Profiler and the Events, from a button at the end of a dock's tabs or of a panel, or `popOut(pane)`. It is as live there as in the inspector, and the inspector's keys work in its window. Its Dock button, closing the window or `dock(pane)` puts it back; `poppedOut` lists the panes that are out. Where each window was is remembered for the page, the windows close and open with the inspector, and after a reload a pane that was out is found again in the same window. Where the browser opens no window (a pop-up blocker, a sandboxed frame) the pane stays docked and its dock says why. Not on a narrow screen. `InspectorPane` names the panes
- An Assets panel, behind a tab of the left dock: what the game has loaded, by kind, with thumbnails and a filter; a click shows an asset larger, with its size (and what an image costs as a texture), what a map or a model holds, and where it was loaded from
- The Assets panel says what the loaded assets take in memory, an estimate that works in every browser: the total, a bar by kind, a graph over time, and each asset's own. The profiler's memory graph shows it where the browser does not tell the heap (Safari, Firefox), with a warning that it is an estimate
- The Assets panel follows the game: an asset that is unloaded leaves the list, and it is read again as soon as a preload finishes or a level is loaded
- The selected renderable is kept in a global for the browser's console, `$me` (`null` for none), and the Inspector dock shows the name. The `consoleHandle` option renames it or turns it off; a name the page already uses is left alone
- A watch list: a pin on each row of the Inspector dock keeps that value in a Watch panel at the top of the dock, whatever is selected, labelled with its owner and read again as the game runs. A click on one selects its owner. Also `watch`, `unwatch` and `watches` from code, for a field or a worked-out value; what was pinned comes back after a reload
- An eye on each row of the Scene dock hides that node and everything in it, and shows it again as it was; `H` does it for the selection, Shift and `H` shows everything. Also `hide`, `show`, `showAll` and `isHidden`. A hidden node is put on no visibility layer, so no camera draws it and its opacity is left alone; what was hidden shows again when the inspector closes
- An Overlays menu in the viewport's header draws over the whole scene, in 2D and in 3D: every bounding box (`B`), every body's collision shapes (`C`, a 3D box by its edges and a sphere by its rings), and an arrow on every moving body (`V`). Also the `overlays` option and `toggleOverlay`
- The page is loaded again when one of the files it loaded changes on the server: the plugin asks about each in turn (`HEAD`, a few a second) and compares its `ETag`, or its `Last-Modified` and size. Left to the development server where one already reloads (Vite). The `watch` option turns it off or sets the interval; `FileWatcher` is exported
- The inspector comes back as it was when the page is loaded again in the same tab: open or closed, paused or running, with its selection, overlays and profiler. It is kept for each page, so another game served from the same place starts as its options say. `restore: false` turns that off
- The Transform section says what a renderable's transform does to it: where it ends up once its containers have moved it, its rotation (in 3D, an angle about an axis), its scale (negative for a mirror), a skew, a flip, a move held by the matrix rather than by its position, and the matrix itself when it is not the identity
- A query API, `inspector.query` (`$inspector` in the page): what the docks show as plain data, for a test, a script or a coding assistant driving the page. `overview`, `tree`, `find`, `inspect`, `at`, `select`, `events`, `assets`, `actions` and `performance`; it reads only, but for `runAction` and `step`, and works with the inspector closed. `monitor()` follows the game for a while and reports its frame times (average, 95th percentile, slow frames), draw calls and memory (heap growth, assets, pools) over that time
- An MCP server comes with the package (`npx @melonjs/inspector-plugin`, or `melonjs-inspector-mcp` where it is installed): a coding assistant looks inside a running game through the query API. It opens the game in a browser it drives and offers nineteen tools: `open_game`, `game_overview`, `scene_tree`, `find_nodes`, `inspect_node`, `nodes_at`, `game_events`, `game_assets`, `game_actions`, `game_performance`, `monitor_game`, `press_keys`, `click_game`, `run_action`, `step_frames`, `wait`, `screenshot`, `console_messages` and `close_game`. `--headed` shows the browser. `GameSession`, from `@melonjs/inspector-plugin/mcp`, does the same from a script
- A selection with post effects, a camera included, shows them: each effect with whether it is on and, when it is not, why (turned off, a Canvas renderer, no source in the renderer's language), the uniforms it was given as they change, the textures it samples, and its source in GLSL and WGSL, with syntax highlighting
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
- A renderable's own fields are listed with no setup, in an Own fields section that comes first after Node: the simple ones (`health`, `speed`, `state`), those that are another renderable, and those that are a plain object or a list of simple values. `groups` takes sections of a game's own (`InspectorGroup`, `InspectorProperty`). A value that is a renderable is shown by its class and its name; one that cannot be read says so in its row, and the rest of the dock is still read
- A key typed in a field is not a shortcut: in a filter of the inspector, which `Enter` or `Esc` leaves, or in a field of the game's own page
- `selection` to read, set and listen to what is selected; `pick(x, y)` and `pickAll` for what is under a point of the screen
