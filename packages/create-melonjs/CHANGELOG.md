# Changelog

## 2.0.1 - _unreleased_

### Fixed
- MCP server: `read_example` gives the code an example shares with another along with its own, and a folder of shared code is no longer listed as an example

## 2.0.0 - _2026-12-22_

### Added
- `add <plugin...>` installs melonJS plugins at their latest version in the game of the current folder (the inspector, the debug panel, touch controls, compressed Tiled maps, Spine, compressed glTF, pathfinding, the physics adapters, Capacitor), and registers them in its entry file where that is safe; for the others it prints the lines to write. `--list` lists them
- The melonJS logo, and questions: the project's name, whether to install the dependencies (with the package manager that ran the command: npm, pnpm, yarn or bun), whether to create a git repository. `--yes`, `--no-install` and `--no-git` answer them; without a terminal nothing is asked
- A new game gets the latest melonJS and inspector, looked up when it is made, rather than the versions the template was last updated with
- The page, the README and the desktop app take the game's name: `my-cool-game` is "My Cool Game"
- A 3D starter: asked, or chosen with `--3d`. The game starts with a `Camera3d`, a sun and a soft light, a floor, and a cube loaded from a glTF file, turning over its shadow
- `create-melonjs mcp`: an MCP server for a coding assistant. `create_game`, `list_plugins` and `add_plugins` do what the command does; `search_docs`, `read_doc` and `lookup_api` answer from the guides and the API of the melonJS version the game installed, its deprecations included, and `read_example` gives the code of an example at that version; `check_game` finds what melonJS runs without reporting (a missing `await app.init()`, asset paths from the server's root, an audio `src` naming a file, deprecated calls...); `run_game` runs the game on its dev server, or the one `npm run dev` runs already, and opens it with the inspector's MCP server, whose tools (the scene tree, screenshots, the console, keys, frames) it then offers too, and `stop_game` stops it

### Changed
- The template ships with the command rather than being downloaded from the `typescript-boilerplate` repository, and is tested against every change to melonJS
- A new game loads the inspector in development, in place of the debug panel (`add debug` adds that)
- The dependencies are installed, and a git repository created, unless told not to; inside a git repository none is created by default
- Node.js 22.12 or later

### Fixed
- The production build works from any folder (itch.io, GitHub Pages, a subfolder of a site): the assets were looked up at the server's root
- The desktop build starts: Electron stopped at launch on `__dirname`, and its preload script did not load
- The template calls no deprecated melonJS API: `pool.register()` printed a deprecation warning in every new game
- The page shows its icon, and a new game's `.gitignore` no longer leaves out `package-lock.json` and `public/`

## 1.0.1

### Bug Fixes
- Switched from `execSync` with template-literal commands to `spawnSync` with argument arrays, so project paths containing spaces or shell metacharacters are no longer subject to shell interpolation
- Replaced the `rm -rf` / `rmdir` shell-out used to clean the cloned `.git` directory with `fs.rmSync({ recursive: true, force: true })` for a fully cross-platform, shell-free path
- The `git clone` fallback now reports an error and exits non-zero on failure instead of silently continuing into a missing `package.json`

## 1.0.0

- Initial release
