import { z } from "zod";
import type { GameSession } from "./gameSession.ts";

/** what a tool gives back: data to print, or a picture */
export type ToolResult =
	| { data: unknown }
	| { image: string; mimeType: string; note: string };

/** a tool of the server: what it is called, what it takes, what it does */
export interface Tool {
	name: string;
	title: string;
	description: string;
	/** its arguments, each a schema */
	input: z.ZodRawShape;
	/** true for a tool that only reads */
	readOnly: boolean;
	run: (
		session: GameSession,
		args: Record<string, unknown>,
	) => Promise<ToolResult>;
}

const id = z
	.string()
	.describe("A node's id, as find_nodes, scene_tree or nodes_at gave it.");

// a tool that asks the inspector's query one thing, and gives its answer
function asks(
	name: string,
	title: string,
	description: string,
	method: string,
	input: z.ZodRawShape = {},
	args: (given: Record<string, unknown>) => unknown[] = (given) =>
		Object.keys(given).length === 0 ? [] : [given],
): Tool {
	return {
		name,
		title,
		description,
		input,
		readOnly: true,
		run: async (session, given) => ({
			data: await session.ask(method, ...args(given)),
		}),
	};
}

/**
 * The tools, in the order a client lists them: open a game, look inside it,
 * measure it, then play it: keys, clicks, the actions the game added, and
 * its frames one at a time.
 */
export const TOOLS: Tool[] = [
	{
		name: "open_game",
		title: "Open a game",
		description:
			"Open a melonJS game in a browser and connect to its inspector. Call this first, with the address the game is served at (its dev server, e.g. http://localhost:5173). The game must register @melonjs/inspector-plugin. Returns an overview: engine version, renderer, 2D or 3D, the level, what is in the scene, how fast it runs. Opening another game closes the one open.",
		input: {
			url: z.string().url().describe("Where the game is served."),
			width: z
				.number()
				.int()
				.min(200)
				.max(4000)
				.optional()
				.describe("Window width in CSS pixels (1280)."),
			height: z
				.number()
				.int()
				.min(200)
				.max(4000)
				.optional()
				.describe("Window height in CSS pixels (800)."),
		},
		readOnly: false,
		run: async (session, given) => {
			await session.open(String(given.url), {
				width: typeof given.width === "number" ? given.width : 1280,
				height: typeof given.height === "number" ? given.height : 800,
			});
			return { data: await session.ask("overview") };
		},
	},
	asks(
		"game_overview",
		"Overview of the game",
		"What is running now: engine version, renderer, 2D or 3D camera, screen size, paused or not, the loaded level and its format, the cameras, the inspector's selection, and a performance reading. The place to start, and to check the state after an action.",
		"overview",
	),
	asks(
		"scene_tree",
		"The scene as a tree",
		"The scene from the world down, as nested nodes. Each node has an id, a name, a class, a detail that tells it from others of its class, how many children it has, and whether a camera draws it. Use depth 1 or 2 first on a large scene, then `from` a node's id to go deeper.",
		"tree",
		{
			depth: z
				.number()
				.int()
				.min(0)
				.max(12)
				.optional()
				.describe("Levels of children to give (3)."),
			from: id
				.optional()
				.describe("Start from this node instead of the world."),
			limit: z
				.number()
				.int()
				.min(1)
				.max(5000)
				.optional()
				.describe("Most nodes to give (500)."),
		},
	),
	asks(
		"find_nodes",
		"Find nodes",
		"Find nodes anywhere in the scene by a part of their name, of their class, or of either and their detail (case does not matter). Every part given must match. An empty result means no such node is in the scene: it was never added, or was removed.",
		"find",
		{
			name: z.string().optional().describe("A part of the node's name."),
			class: z
				.string()
				.optional()
				.describe('The node\'s class, or a part of it: "Enemy", "Sprite".'),
			text: z
				.string()
				.optional()
				.describe("A part of its name, class or detail."),
			limit: z
				.number()
				.int()
				.min(1)
				.max(5000)
				.optional()
				.describe("Most nodes to give (500)."),
		},
	),
	asks(
		"inspect_node",
		"Inspect a node",
		"Everything the inspector knows of one node, as sections of rows (label, value): Node, Transform, Display (opacity, visibility layer, in viewport), Physics body, what its Tiled map or LDtk level says of it with its custom properties, Sprite, Mesh, Model, Light, the game's own fields. Also a sprite's animations with the one playing, and its shader effects with whether each is on, its uniforms and its GLSL/WGSL source. Use it to see why something is not drawn, is misplaced, does not collide, or did not read a level property.",
		"inspect",
		{ id },
		(given) => [given.id],
	),
	asks(
		"nodes_at",
		"What is at a point",
		"The nodes under a point of the game's screen, the one on top first: what a click there would hit. Coordinates are in renderer pixels, from the top left of the game's screen (see `screen` in game_overview).",
		"at",
		{
			x: z.number().describe("x on the game's screen, in renderer pixels."),
			y: z.number().describe("y on the game's screen, in renderer pixels."),
		},
		(given) => [given.x, given.y],
	),
	asks(
		"game_events",
		"The engine's events",
		"The events the engine published since the game started, the latest last, each with its name (as `event.STATE_PAUSE` spells it), its time in milliseconds, its values, and how many times in a row it fired. Use it to see whether something fired, and in what order: a level loaded, a state changed, a key went down. Events fired every frame are not kept.",
		"events",
		{
			filter: z
				.string()
				.optional()
				.describe("A part of an event's name or values."),
			limit: z
				.number()
				.int()
				.min(1)
				.max(500)
				.optional()
				.describe("Most events to give, the latest (50)."),
		},
	),
	asks(
		"game_assets",
		"The loaded assets",
		"What the game has loaded, by kind (images, maps, models, sounds, JSON...), each with where it came from and about what it takes in memory, and the total. The sizes are estimates. Call it before and after a level change to see what was freed.",
		"assets",
	),
	asks(
		"game_actions",
		"The game's own actions",
		"The debug actions the game itself added with inspector.addAction(): shortcuts its developer wrote to reach a state without playing up to it (give coins, skip to a level, spawn an enemy). Each has a label, the group it is listed under, and an origin: `code` for one the game registered, `user` for one its developer wrote in the inspector's Actions tab. An empty list means there is none. Run one with run_action; there is no tool that writes one.",
		"actions",
	),
	asks(
		"game_performance",
		"A performance reading",
		"One reading of how the game runs now: frames a second, the time of the last update and draw, how many objects are in the scene and how many are drawn, the heap where the browser tells it, about what the assets take, and the engine's pooled objects. For a figure worth comparing, use monitor_game instead.",
		"performance",
	),
	asks(
		"monitor_game",
		"Monitor performance and memory",
		"Follow the game for some seconds and report what was measured: frames a second, the time of a frame (least, most, average, 95th percentile), how many frames missed a sixtieth of a second, the heap's growth, the assets' memory and the pools at both ends, and readings along the way. With `costs`, also what each class of object cost a frame in update and draw, the dearest first. The game must be running. The call takes as long as it monitors. Run it before and after a change to compare.",
		"monitor",
		{
			seconds: z
				.number()
				.min(0.2)
				.max(120)
				.optional()
				.describe("How long to monitor (5)."),
			costs: z
				.boolean()
				.optional()
				.describe(
					"Also record what each class costs; slows the game a little (false).",
				),
		},
	),
	{
		name: "press_keys",
		title: "Press keys",
		description:
			'Press keys as a player does: all of them down together, held for a time, then released. Use it to move a character, jump, or go through a menu, then look at the result with inspect_node, game_events or screenshot. Keys are named as on a keyboard: "ArrowRight", "ArrowUp", "Space", "Enter", "a", "Shift".',
		input: {
			keys: z
				.array(z.string())
				.min(1)
				.max(6)
				.describe("The keys to hold together."),
			hold_ms: z
				.number()
				.int()
				.min(0)
				.max(10000)
				.optional()
				.describe("How long they are held, in milliseconds (150)."),
		},
		readOnly: false,
		run: async (session, given) => {
			const keys = given.keys as string[];
			const held = typeof given.hold_ms === "number" ? given.hold_ms : 150;
			await session.press(keys, held);
			return { data: { pressed: keys, heldMs: held } };
		},
	},
	{
		name: "click_game",
		title: "Click the game",
		description:
			"Click the game at a point of its screen, as a player does. Coordinates are in renderer pixels, from the top left of the game's screen. Use nodes_at first to know what is there.",
		input: {
			x: z.number().describe("x on the game's screen, in renderer pixels."),
			y: z.number().describe("y on the game's screen, in renderer pixels."),
		},
		readOnly: false,
		run: async (session, given) => {
			await session.click(Number(given.x), Number(given.y));
			return { data: { clicked: { x: given.x, y: given.y } } };
		},
	},
	{
		name: "run_action",
		title: "Run one of the game's actions",
		description:
			"Run a debug action of the game, by its label as game_actions gives it: the same as a click on its button in the inspector's Actions tab. It runs the code its developer registered or wrote under that label, and so changes the game; it runs nothing else. Returns whether it ran, and the error it threw when it did not. Look at the result with inspect_node, game_events or screenshot.",
		input: {
			label: z
				.string()
				.min(1)
				.describe("The action's label, exactly as game_actions gives it."),
		},
		readOnly: false,
		run: async (session, given) => ({
			data: await session.ask("runAction", String(given.label)),
		}),
	},
	{
		name: "step_frames",
		title: "Run the game frame by frame",
		description:
			"Run the game for an exact number of frames, then leave it paused: each frame is updated and drawn as a frame of the running game, one logic step long (a sixtieth of a second unless the game says otherwise). A running game is paused first. Use it to catch what lasts one frame (a collision, the first frame of an animation), or to drive the game the same way on every run where `wait` lets a different number of frames go by. It changes the game, by letting it run. Returns whether the frames ran: not while the game is loading. Pass `resume` to let the game run again afterwards; without it the game stays paused, and `wait`, `press_keys` and `monitor_game` see a game that does not move.",
		input: {
			frames: z
				.number()
				.int()
				.min(1)
				.max(600)
				.optional()
				.describe("How many frames to run (1); at most 600."),
			resume: z
				.boolean()
				.optional()
				.describe(
					"Run the game again once the frames are done (false: it stays paused).",
				),
		},
		readOnly: false,
		run: async (session, given) => {
			const frames = typeof given.frames === "number" ? given.frames : 1;
			const resume = given.resume === true;
			const stepped = await session.ask("step", frames, {
				pause: true,
				resume,
			});
			return {
				data: { stepped: stepped === true, frames, paused: !resume },
			};
		},
	},
	{
		name: "wait",
		title: "Let the game run",
		description:
			"Let the game run for a time before the next call: for an animation to finish, a level to load, something to fall.",
		input: {
			ms: z
				.number()
				.int()
				.min(0)
				.max(30000)
				.describe("How long, in milliseconds."),
		},
		readOnly: true,
		run: async (session, given) => {
			await session.wait(Number(given.ms));
			return { data: { waitedMs: given.ms } };
		},
	},
	{
		name: "screenshot",
		title: "A picture of the game",
		description:
			"A picture of the game as it is drawn now. Use it to check what a player sees; use inspect_node and find_nodes to know why.",
		input: {},
		readOnly: true,
		run: async (session) => ({
			image: await session.screenshot(),
			mimeType: "image/png",
			note: "The game's canvas, as drawn now.",
		}),
	},
	{
		name: "console_messages",
		title: "What the page reported",
		description:
			"Errors, uncaught exceptions and warnings the page reported since the game was opened, the latest last, each with its time in milliseconds. Read it when something does not work: a failed asset, an exception in an update, an engine warning.",
		input: {
			warnings: z
				.boolean()
				.optional()
				.describe("Include warnings too (false: errors and exceptions only)."),
		},
		readOnly: true,
		run: async (session, given) => {
			if (!session.isOpen) {
				await session.ask("overview");
			}
			return {
				data: session.said(
					given.warnings === true
						? ["error", "exception", "warning"]
						: ["error", "exception"],
				),
			};
		},
	},
	{
		name: "close_game",
		title: "Close the game",
		description: "Close the game and the browser it runs in.",
		input: {},
		readOnly: false,
		run: async (session) => {
			await session.close();
			return { data: { closed: true } };
		},
	},
];
