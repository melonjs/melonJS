# melonJS inspector MCP server
![melonJS Logo](https://github.com/melonjs/melonJS/raw/master/media/Banner/Banner%20-%20Billboard%20-%20Original%20Logo%20-%20horizontal.png)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/melonjs/melonJS/blob/master/LICENSE)
[![NPM Package](https://img.shields.io/npm/v/@melonjs/inspector-mcp)](https://www.npmjs.com/package/@melonjs/inspector-mcp)

A [Model Context Protocol](https://modelcontextprotocol.io) server that lets a coding assistant look inside a running [melonJS](https://github.com/melonjs/melonJS) game: what is in the scene, the values of any object, what fired, how fast it runs and what it holds in memory. It can also press keys and click, to reproduce a problem and look again.

An assistant reading a game's source knows what the game should do. With this it can see what the game is doing, and stop guessing why a sprite does not show.

It is a thin layer over the query API of [`@melonjs/inspector-plugin`](https://github.com/melonjs/melonJS/tree/master/packages/inspector-plugin): the server opens the game in a browser it drives, and asks the inspector in the page. Nothing is added to the game beyond that plugin.

## Set up

**1. The game registers the inspector plugin**, in development:

```js
import { InspectorPlugin } from "@melonjs/inspector-plugin";

plugin.register(InspectorPlugin, "inspector");   // before loader.preload
```

**2. The assistant is given the server.** For Claude Code:

```sh
claude mcp add melonjs-inspector -- npx -y @melonjs/inspector-mcp
```

For any other MCP client, the same as its configuration writes it:

```json
{
	"mcpServers": {
		"melonjs-inspector": {
			"command": "npx",
			"args": ["-y", "@melonjs/inspector-mcp"]
		}
	}
}
```

**3. A browser.** The server uses, in this order: the one named with `--browser` or `MELONJS_INSPECTOR_BROWSER`, the Chromium that Playwright installed (`npx playwright install chromium`), or Google Chrome.

Then start the game's dev server and ask: "open the game at http://localhost:5173 and tell me why the player does not collide with the crates".

## Tools

| tool | what it does |
|---|---|
| `open_game` | opens the game at an address and connects to its inspector; returns the overview. Call it first |
| `game_overview` | engine version, renderer, 2D or 3D, the level and its format, the cameras, a performance reading |
| `scene_tree` | the scene from the world down, as deep as asked, or from one node |
| `find_nodes` | the nodes matching a part of a name or a class, anywhere in the scene |
| `inspect_node` | everything about one node: transform, display, physics body, what its Tiled map or LDtk level says of it, animations, shader effects with their uniforms and source |
| `nodes_at` | what is under a point of the game's screen, the one on top first |
| `game_events` | the engine's events since the game started, in order, with their values |
| `game_assets` | what is loaded, by kind, with about what each takes in memory |
| `game_performance` | one reading: frame rate, update and draw time, objects, heap, asset memory |
| `monitor_game` | follows the game for some seconds: frame times (average, 95th percentile, slow frames), heap growth, asset memory, and optionally what each class costs |
| `press_keys` | holds keys down for a time, as a player does |
| `click_game` | clicks the game at a point of its screen |
| `wait` | lets the game run before the next call |
| `screenshot` | a picture of the game as drawn now |
| `console_messages` | the errors, exceptions and warnings the page reported |
| `close_game` | closes the game and the browser |

The tools that look are read-only: they change nothing in the game. `press_keys` and `click_game` are what a player could do. There is no tool that runs code in the page.

Node ids come from `find_nodes`, `scene_tree` and `nodes_at`, and are good for as long as the game stays open.

## Options

```
melonjs-inspector-mcp [--headed] [--browser <path>] [--channel <name>] [--browser-arg <arg>]...
```

| option | |
|---|---|
| `--headed` | show the browser's window, to watch what the assistant does, or to play the game yourself between two of its calls |
| `--browser <path>` | the browser's program; also `MELONJS_INSPECTOR_BROWSER` |
| `--channel <name>` | an installed browser by name: `chrome`, `msedge` |
| `--browser-arg <arg>` | one more argument for the browser's command line; may be repeated |

## What to know

- **The game runs in the server's own browser**, not in the tab you have open: it is a second copy of the game, started from the same address. With `--headed` you can see it.
- **A headless browser may have no GPU**, and then runs the game on a software renderer: correct, but slow. Frame rates measured there say how one run compares with another, not how the game runs for a player. `--headed`, on a machine with a display, uses the real one.
- **The heap is only told by Chromium browsers**, which is what the server uses.
- **It opens whatever address it is given.** It is meant for a game's own dev server.

## From code

The same pieces can be used without MCP, for a test or a script of your own:

```js
import { GameSession } from "@melonjs/inspector-mcp";

const game = new GameSession();
await game.open("http://localhost:5173");
const [player] = await game.ask("find", { name: "player" });
await game.press(["ArrowRight"], 500);
const report = await game.ask("inspect", player.id);
await game.close();
```

## Development

```sh
pnpm -F @melonjs/inspector-mcp build
pnpm -F @melonjs/inspector-mcp test      # needs a Chromium: see "A browser" above
```

`gameSession.ts` drives the browser and asks the inspector, and knows nothing of MCP; `tools.ts` says what each tool is called, takes and does; `server.ts` puts the tools on an MCP server; `cli.ts` is the program.
