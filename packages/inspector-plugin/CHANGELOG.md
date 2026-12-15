# Changelog

## [0.1.0] - _unreleased_

### Added
- First version: a read-only editor view of a running game, opened with a key (`I` by default) or `open()`. A Scene dock lists everything in the world as a tree, with a filter; an Inspector dock shows the properties of what is selected, in sections, read again a few times a second; the game is shown between the two, with a toolbar to run or pause it
- A click on the game selects what is under the pointer, and a second click on the same spot what is under that. Nothing needs registering for pointer events, a tile layer is only hit where it has a tile, and in 3D a mesh that opted out of the game's picking (a floor) is selected too. While the inspector is open, the pointer does not reach the game
- 2D: a drag slides the view and the wheel zooms it around the pointer, past the camera's bounds. 3D (`Camera3d`): a drag orbits around what the camera looks at, a drag with the right button or Shift slides the view, and the wheel goes closer or further. `F` centres the view on the selection. Closing the inspector puts the camera back as it was
- A camera bar on the viewport: closer, further, back to the game's view, and under a `Camera3d` the front, back, left, right, top and bottom views. The arrow keys move the view (in 3D they orbit, and slide with Shift), `+` and `-` zoom, `Home` goes back to the game's view
- 2D: a dashed frame shows what the game's own camera sees, once the inspector's view has moved away from it
- The selection is outlined on the game, in 2D and in 3D, on every renderer
- A renderable's own simple fields (`health`, `speed`, `state`) are listed with no setup; `groups` takes sections of a game's own (`InspectorGroup`, `InspectorProperty`)
- `selection` to read, set and listen to what is selected; `pick(x, y)` and `pickAll` for what is under a point of the screen
