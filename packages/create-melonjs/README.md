# create-melonjs
![melonJS Logo](https://github.com/melonjs/melonJS/raw/master/media/Banner/Banner%20-%20Billboard%20-%20Original%20Logo%20-%20horizontal.png)

[![NPM Package](https://img.shields.io/npm/v/create-melonjs)](https://www.npmjs.com/package/create-melonjs)
[![NPM Downloads](https://img.shields.io/npm/dm/create-melonjs)](https://www.npmjs.com/package/create-melonjs)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/melonjs/melonJS/blob/master/LICENSE.md)
[![Discord](https://img.shields.io/discord/608636676461428758?color=7289da&label=discord)](https://discord.gg/aur7JMk)

Start a [melonJS](https://melonjs.org/) game, 2D or 3D, in one command, add melonJS plugins to it, and give your coding assistant an MCP server that knows melonJS and runs the game.

![create-melonjs in a terminal: the melonJS logo, four questions, and a new game ready to run](https://github.com/melonjs/melonJS/raw/master/packages/create-melonjs/create-melonjs.gif)

## A new game

```bash
npm create melonjs@latest my-game
```

or `pnpm create melonjs my-game`, `yarn create melonjs my-game`, `bun create melonjs my-game`.

It asks whether the game is 2D or 3D, whether to install the dependencies and whether to create a git repository, then makes the game, with the latest melonJS:

- **melonJS, TypeScript and [Vite](https://vite.dev)**: `npm run dev` runs the game and reloads it on each change
- **the [inspector](https://github.com/melonjs/melonJS/tree/master/packages/inspector-plugin#readme)** in development: press `I` in the game to pause it and look inside, the scene tree, the properties, the profiler
- **a production build that works from any folder**: `dist/` goes as it is to itch.io, GitHub Pages or any web server
- **a desktop app** with [Electron](https://www.electronjs.org): `npm run electron:dev`, `npm run electron:dist`

A 2D game starts with a text on the screen. A 3D game starts with a `Camera3d`, a sun and a soft light, a floor, and a cube loaded from a glTF file, turning over its shadow: the places to change to make it yours.

The page, the README and the desktop app take the game's name: `my-cool-game` is "My Cool Game".

| Option | |
| --- | --- |
| `--2d`, `--3d` | a 2D or a 3D game, without asking (2D by default) |
| `-y`, `--yes` | take every default answer, without asking |
| `--no-install` | do not install the dependencies |
| `--no-git` | do not create a git repository (left out by default inside one) |

With npm, options go after `--`: `npm create melonjs@latest my-game -- --3d`. Without a terminal (a script, a coding assistant), nothing is asked: the folder is required, and the answers are the defaults.

## Add a plugin

In the game's folder:

```bash
npm create melonjs@latest add inspector
```

`add` installs plugins at their latest version and registers them in the game's entry file (the module `index.html` loads), after `await app.init()` and before the assets load. Where the file does not read as expected, it is left as it is, and the lines to write are printed. Without a plugin named, it lists them and asks.

| Plugin | | Registered by `add` |
| --- | --- | --- |
| `inspector` | look inside the running game: scene tree, properties, profiler | yes, in development only |
| `debug` | a panel with the frame rate, hitboxes and velocities | yes, in development only |
| `gamepad` | on-screen touch controls, reported as a gamepad | its options are the game's: printed |
| `tiled-inflate` | Tiled maps saved with compressed layers | yes |
| `spine` | Spine skeletal animation | yes |
| `gltf-compression` | compressed glTF models: Draco, meshopt and KTX2 textures | yes |
| `pathfinding` | A* paths on a grid, from a Tiled layer | a class to use: printed |
| `matter`, `planck`, `rapier2d` | physics by Matter.js, Planck.js (Box2D) or Rapier, in place of the built-in one | goes in `new Application()`: printed |
| `rapier3d` | 3D physics by Rapier, for a `Camera3d` game | goes in `new Application()`: printed |
| `capacitor` | a Capacitor app: pause in the background, the back button | needs a Capacitor project: printed |

`--list` lists them, and `--no-install` registers plugins installed already.

## For a coding assistant: the MCP server

`create-melonjs mcp` is an [MCP](https://modelcontextprotocol.io) server, over stdio, that gives an assistant the same commands and what it needs to write melonJS code that works. In Claude Code:

```bash
claude mcp add melonjs -- npx -y create-melonjs@latest mcp
```

For any other MCP client, as its configuration writes it:

```json
{
	"mcpServers": {
		"melonjs": { "command": "npx", "args": ["-y", "create-melonjs@latest", "mcp"] }
	}
}
```

Its tools work in the folder the server starts in (`--project <folder>` sets another), and each takes a `project` of its own.

It runs the game too: `run_game` starts the game's dev server, or uses the one `npm run dev` runs already, and opens the game with the [inspector's MCP server](https://github.com/melonjs/melonJS/tree/master/packages/inspector-plugin#for-a-coding-assistant-the-mcp-server), from the inspector the game installed, in a browser of its own. The inspector's tools then come with this server: the scene tree, the values of any object, screenshots, the console, keys to press, frames to step. There is nothing more to set up, and the game's own version of the inspector answers. An assistant can then write the game, run it and look at it, and the user plays it at the address `run_game` gives. The browser is Playwright's Chromium (`npx playwright install chromium`) or Google Chrome.

| Tool | |
| --- | --- |
| `create_game` | a new game from the template, 2D or 3D, as `npm create melonjs` makes it |
| `list_plugins`, `add_plugins` | the plugins, and `add` |
| `search_docs` | searches melonJS's guides (the skills, one per subsystem) and its API names |
| `read_doc` | a guide, or one of its sections; without one, the list of them |
| `read_example` | an example's code, the complete games and the demos of one feature, at the release the game has installed, with its assets; without one, the list of them |
| `lookup_api` | a class, function or member: its signature, its documentation, whether it is deprecated. `Sprite.addPostEffect` is found on its parent class, `loader.preload` in its namespace, `pool.register` on the pool |
| `check_game` | the game's code, checked for what melonJS runs without reporting: a missing `await app.init()`, renderables built before it, asset paths from the server's root, an audio `src` naming a file, `audio.init()` after the preload, `this.z`, pointer events on a kinematic object, and anything deprecated. A line with `melonjs-check-ignore` on it or above it is left out |
| `run_game` | runs the game on its dev server and opens it with its inspector, whose tools come with this server; `headed` shows the browser's window, `seed` gives the game the same random numbers on every run, `url` opens a game served already |
| `stop_game` | closes the game, and stops the dev server `run_game` started (one that ran already keeps running) |
| `inspect_game` | one of the inspector's tools by its name, for a client that does not list them once the game runs (Claude Code lists them) |

The guides and the API are read from the melonJS the game has installed, so they are those of its version, and need no network. Without melonJS installed, the guides are those of the latest version on npm. The examples are not in the npm package: they are read from GitHub, at the tag of that version.

`--allow-edits` lets the inspector change values in the running game (its `set_value`), to try a fix before writing it.

## The template

The game starts from [`template/`](template/), in this package, and a 3D game has the files of [`template-3d/`](template-3d/) in place of some of them:

```
index.html                  the page, with the game's name
src/
├── index.ts                where the game starts: new Application, await app.init(), the assets, the screens
├── manifest.ts             the assets to load
├── scripts/stage/          the game's screens
├── scripts/renderables/    the game's objects (the turning cube, in 3D)
├── data/                   the assets: images, fonts, maps, sounds, and models in 3D
└── electron/               the desktop app's window
```

It is tested with every change to melonJS: a 2D and a 3D game made by this command, built for the web and for Electron, and run in a browser, where a console error, a deprecated call or a file not found fails it, and the 3D one run by `run_game` and looked at through its inspector.

## Links

- [Documentation](https://melonjs.github.io/melonJS/) and [examples](https://melonjs.github.io/melonJS/examples/)
- [Platformer tutorial](https://melonjs.org/tutorial/)
- [Discord](https://discord.gg/aur7JMk)
