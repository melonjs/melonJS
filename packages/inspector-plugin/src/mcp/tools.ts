import { z } from "zod";
import type { GameSession, PictureRect } from "./gameSession.ts";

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
	/** true for a tool offered only when the server allows edits (`--allow-edits`) */
	edits?: boolean;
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

const rect = z
	.object({
		x: z.number(),
		y: z.number(),
		width: z.number().positive(),
		height: z.number().positive(),
	})
	.describe(
		"An area of the game's screen, in renderer pixels from its top left.",
	);

/**
 * Where a node is on the game's screen: its `screen` rectangle.
 * @param session - the open game
 * @param node - the node's id
 * @returns the rectangle, in renderer pixels
 */
async function screenOf(
	session: GameSession,
	node: string,
): Promise<PictureRect> {
	const found = (await session.ask("tree", { from: node, depth: 0 })) as {
		screen: PictureRect | null;
	} | null;
	if (found === null) {
		throw new Error(`No node ${node} in the scene: find it again.`);
	}
	if (found.screen === null) {
		throw new Error(
			`Node ${node} has no place on the screen: it has no size, or is behind the camera.`,
		);
	}
	return found.screen;
}

/** keys held down for the frames a tool runs */
const heldKeys = z
	.array(z.string().min(1))
	.min(1)
	.max(8)
	.optional()
	.describe(
		'Keys held down for every frame it runs, as press_keys names them: ["ArrowRight"], ["Space"]; released after.',
	);

/**
 * Run frames of the game with keys held down for all of them, as a player
 * holds them: the game is paused before the keys go down, so that no frame
 * of the running game takes a press first (a jump bound to fire once per
 * press would be spent), then the keys are held while the frames run.
 * @param session - the open game
 * @param keys - the keys, or nothing for none
 * @param run - what runs the frames
 * @returns what it gave
 */
async function withKeys<T>(
	session: GameSession,
	keys: unknown,
	run: () => Promise<T>,
): Promise<T> {
	if (!Array.isArray(keys) || keys.length === 0) {
		return run();
	}
	// pauses the game, and runs no frame
	await session.ask("step", 0, { pause: true });
	return session.holding(keys as string[], run);
}

/**
 * The part of an area that is on the game's screen, in whole renderer
 * pixels. A node's `screen` is whole, not cut to the screen: one half off
 * it keeps its size, and a floor the camera stands over reaches far past it.
 * What is clicked, cropped and measured is the part a player sees.
 * @param session - the open game
 * @param area - the area, in renderer pixels
 * @param what - what the area is, for the error: "That area", "Node n5"
 * @returns the part on the screen
 */
async function onScreen(
	session: GameSession,
	area: PictureRect,
	what: string,
): Promise<PictureRect> {
	const { screen } = (await session.ask("overview")) as {
		screen: { width: number; height: number };
	};
	const x = Math.max(0, Math.floor(area.x));
	const y = Math.max(0, Math.floor(area.y));
	const right = Math.min(screen.width, Math.ceil(area.x + area.width));
	const bottom = Math.min(screen.height, Math.ceil(area.y + area.height));
	if (right <= x || bottom <= y) {
		throw new Error(
			`${what} is off the screen, which is ${String(screen.width)} × ${String(screen.height)}.`,
		);
	}
	return { x, y, width: right - x, height: bottom - y };
}

/**
 * The middle of the part of a node on the game's screen.
 * @param session - the open game
 * @param node - the node's id
 * @returns the point, in renderer pixels
 */
async function middleOf(
	session: GameSession,
	node: string,
): Promise<{ x: number; y: number }> {
	const seen = await onScreen(
		session,
		await screenOf(session, node),
		`Node ${node}`,
	);
	return {
		x: Math.floor(seen.x + seen.width / 2),
		y: Math.floor(seen.y + seen.height / 2),
	};
}

/**
 * The area a tool is given, cut to the screen: a node's rectangle with a
 * margin round it, an area, a point as an area of one pixel, or `undefined`
 * for the whole screen.
 * @param session - the open game
 * @param given - the tool's arguments
 * @param margin - the margin round a node, in renderer pixels
 * @returns the area, in renderer pixels
 */
async function areaOf(
	session: GameSession,
	given: Record<string, unknown>,
	margin: number,
): Promise<PictureRect | undefined> {
	if (typeof given.node === "string") {
		const screen = await screenOf(session, given.node);
		return onScreen(
			session,
			{
				x: screen.x - margin,
				y: screen.y - margin,
				width: screen.width + margin * 2,
				height: screen.height + margin * 2,
			},
			`Node ${given.node}`,
		);
	}
	if (typeof given.rect === "object" && given.rect !== null) {
		return onScreen(session, given.rect as PictureRect, "That area");
	}
	if (typeof given.x === "number" && typeof given.y === "number") {
		return onScreen(
			session,
			{ x: given.x, y: given.y, width: 1, height: 1 },
			"That point",
		);
	}
	return undefined;
}

// the answer of a query call that gives `null` for something not there
function found<T>(value: T, missing: string): T {
	if (value === null) {
		throw new Error(missing);
	}
	return value;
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
			"Open a melonJS game in a browser and connect to its inspector. Call this first, with the address the game is served at (its dev server, e.g. http://localhost:5173). The game must register @melonjs/inspector-plugin. Returns an overview: engine version, renderer, 2D or 3D, the level, what is in the scene, how fast it runs. `loading: true` means the loading screen is still up: `wait` before reading the scene. Opening another game closes the one open.",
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
			seed: z
				.number()
				.int()
				.optional()
				.describe(
					"Draw Math.random from this seed: the game gets the same random numbers on every run. With step_frames rather than wait, two runs then go the same, and compare_screenshots shows only what a change of code changed.",
				),
		},
		readOnly: false,
		run: async (session, given) => {
			const seed = typeof given.seed === "number" ? given.seed : undefined;
			await session.open(
				String(given.url),
				{
					width: typeof given.width === "number" ? given.width : 1280,
					height: typeof given.height === "number" ? given.height : 800,
				},
				{ seed },
			);
			const overview = (await session.ask("overview")) as Record<
				string,
				unknown
			>;
			return { data: seed === undefined ? overview : { ...overview, seed } };
		},
	},
	asks(
		"game_overview",
		"Overview of the game",
		"What is running now: engine version, renderer, audio backend (webaudio, html5 or none), 2D or 3D camera, screen size, paused or not, the loaded level and its format, the cameras, the inspector's selection, and a performance reading. The place to start, and to check the state after an action.",
		"overview",
	),
	asks(
		"scene_tree",
		"The scene as a tree",
		"The scene from the world down, as nested nodes. Each node has an id, a name, a class, a detail that tells it from others of its class, how many children it has, whether a camera draws it and why not (`notDrawn`), and `screen`: where it is on the game's screen, in renderer pixels. Use depth 1 or 2 first on a large scene, then `from` a node's id to go deeper.",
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
		"Find nodes anywhere in the scene by a part of their name, of their class, or of either and their detail (case does not matter). Every part given must match. Each node comes with `screen`, where it is on the game's screen, for click_game or a screenshot of it. An empty result means no such node is in the scene: it was never added, or was removed.",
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
		"Follow the game for some seconds and report what was measured: frames a second, the time of a frame (least, most, average, 95th percentile), how many frames missed a sixtieth of a second, the draw calls and triangles a frame asked of the graphics card (WebGL and WebGPU: whether batching and instancing work), the heap's growth, the assets' memory and the pools at both ends, and readings along the way. With `costs`, also what each class of object cost a frame in update and draw, the dearest first. The game must be running. The call takes as long as it monitors. Run it before and after a change to compare.",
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
			"Click the game as a player does: at a point of its screen, in renderer pixels from its top left, or in the middle of what a player sees of a node, by its id. Use nodes_at first to know what is at a point.",
		input: {
			x: z
				.number()
				.optional()
				.describe("x on the game's screen, in renderer pixels."),
			y: z
				.number()
				.optional()
				.describe("y on the game's screen, in renderer pixels."),
			node: id
				.optional()
				.describe("Click the middle of this node instead of a point."),
		},
		readOnly: false,
		run: async (session, given) => {
			const point =
				typeof given.node === "string"
					? await middleOf(session, given.node)
					: { x: Number(given.x), y: Number(given.y) };
			if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
				throw new Error("Give a point (x and y) or a node to click.");
			}
			await session.click(point.x, point.y);
			return { data: { clicked: point } };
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
			"Run the game for an exact number of frames, then leave it paused: each frame is updated and drawn as a frame of the running game, one logic step long (a sixtieth of a second unless the game says otherwise). A running game is paused first. Use it to catch what lasts one frame (a collision, the first frame of an animation), or to drive the game the same way on every run where `wait` lets a different number of frames go by. With `keys`, they are held down for every frame, as a player holds them: a walk of exactly 30 frames. It changes the game, by letting it run. Returns whether the frames ran: not while the game is loading. Pass `resume` to let the game run again afterwards; without it the game stays paused, and `wait`, `press_keys` and `monitor_game` see a game that does not move.",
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
			keys: heldKeys,
		},
		readOnly: false,
		run: async (session, given) => {
			const frames = typeof given.frames === "number" ? given.frames : 1;
			const resume = given.resume === true;
			const stepped = await withKeys(session, given.keys, () =>
				session.ask("step", frames, { pause: true, resume }),
			);
			return {
				data: { stepped: stepped === true, frames, paused: !resume },
			};
		},
	},
	{
		name: "trace_values",
		title: "Follow values frame by frame",
		description:
			'Run the game an exact number of frames, as step_frames does, and read values of one node after each: its position over a jump, its velocity as it lands, a flag that flips. Values are dotted paths on the node, as its code names them: `pos.y`, `body.vel.y`, `alpha`, `renderable.currentAnimation`. Frame 0 is the game as found. The game is paused first and stays paused. With `keys`, they are held down for every frame: a jump traced from the frame it starts (`keys: ["Space"]`), a walk with the arrow held. A value that is an object is written as the inspector writes it; one that is not there is null.',
		input: {
			id,
			paths: z
				.array(z.string().min(1))
				.min(1)
				.max(8)
				.describe('The values to read: "pos.y", "body.vel.y".'),
			frames: z
				.number()
				.int()
				.min(1)
				.max(600)
				.optional()
				.describe("How many frames to run (60)."),
			keys: heldKeys,
		},
		readOnly: false,
		run: async (session, given) => ({
			data: found(
				await withKeys(session, given.keys, () =>
					session.ask(
						"trace",
						given.id,
						given.paths,
						typeof given.frames === "number" ? given.frames : 60,
					),
				),
				`No node ${String(given.id)} in the scene.`,
			),
		}),
	},
	{
		name: "check_collisions",
		title: "Why something collides or not",
		description:
			"A node's physics body: what it collides as and with what (collisionType and collisionMask, as bit masks and by the names of collision.types), and the bodies whose boxes overlap it now, each marked whether the two masks let them collide. With `with`, about two nodes: whether they can collide, what bit stops them, and whether they overlap now. Use it when something passes through what it should hit, or hits what it should not.",
		input: {
			id,
			with: id
				.optional()
				.describe("Another node: whether the two can collide."),
		},
		readOnly: true,
		run: async (session, given) => ({
			data: found(
				typeof given.with === "string"
					? await session.ask("collides", given.id, given.with)
					: await session.ask("collisions", given.id),
				"No such node, or it has no physics body.",
			),
		}),
	},
	{
		name: "cast_ray",
		title: "What stands between two nodes",
		description:
			"Cast a ray through the physics from the middle of one node to the middle of another, and say what it meets first, and where: whether anything stands between them (line of sight, a shot, a wall). `reaches` is true when what it meets first is the node it was cast to. The node it starts from is not met.",
		input: {
			from: id.describe("The node it starts from."),
			to: id.describe("The node it goes to."),
		},
		readOnly: true,
		run: async (session, given) => ({
			data: found(
				await session.ask("ray", given.from, given.to),
				"No such node, or this game's physics casts no rays.",
			),
		}),
	},
	{
		name: "move_view",
		title: "Look from elsewhere",
		description:
			"Open the inspector's view and move it: onto a node, whole, in the middle; along a world axis (3D); closer or further. Opening it pauses the game and lends its camera to the inspector, until close_inspector. `overlays` draws over the game every bounding box, every body's collision shapes, an arrow on every moving body, or the lights. It answers where the view stands (`at`, in world units) and, in 3D, which way it looks (`looking`, of length 1; `y` grows downward, so 0, 1, 0 looks straight down). Then take a screenshot: it is that view. Use it to look at something the game's camera does not show well.",
		input: {
			node: id.optional().describe("Bring this node to the middle, whole."),
			along: z
				.enum(["x", "-x", "y", "-y", "z", "-z"])
				.optional()
				.describe("Look along a world axis, from that end of it (3D)."),
			closer: z
				.number()
				.int()
				.min(-20)
				.max(20)
				.optional()
				.describe("Notches closer, or further when negative."),
			reset: z
				.boolean()
				.optional()
				.describe("Back to the game's own view first."),
			overlays: z
				.object({
					bounds: z.boolean().optional(),
					shapes: z.boolean().optional(),
					velocity: z.boolean().optional(),
					lights: z.boolean().optional(),
				})
				.optional()
				.describe("Overlays to show (true) or hide (false)."),
		},
		readOnly: false,
		run: async (session, given) => {
			const { overlays, ...move } = given;
			const view = found(
				(await session.ask("view", move)) as {
					readout: string;
					at: { x: number; y: number; z?: number };
					looking: { x: number; y: number; z: number } | null;
				} | null,
				`No node ${String(given.node)} in the scene.`,
			);
			const shown =
				overlays === undefined
					? undefined
					: await session.ask("overlays", overlays);
			return { data: { ...view, paused: true, overlays: shown ?? null } };
		},
	},
	{
		name: "close_inspector",
		title: "Close the inspector's view",
		description:
			"Close the inspector's view: the game gets its camera back, and runs again unless it was paused before the view opened.",
		input: {},
		readOnly: false,
		run: async (session) => ({
			data: { closed: await session.ask("closeInspector") },
		}),
	},
	{
		name: "set_value",
		title: "Change a value",
		description:
			"Change one value of a node, as an assignment in its code would: a property it has already, by its dotted path (`alpha`, `pos.x`, `shadowGroundY`, `body.gravityScale`), to a number, a string or a boolean, the kind it holds. For trying a fix before writing it in code. Returns whether it changed, the value before and after, and why not. Offered only when the server was started with --allow-edits.",
		input: {
			id,
			path: z.string().min(1).describe('The property: "alpha", "pos.x".'),
			value: z
				.union([z.number(), z.string(), z.boolean()])
				.describe("The new value."),
		},
		readOnly: false,
		edits: true,
		run: async (session, given) => ({
			data: await session.ask("set", given.id, given.path, given.value),
		}),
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
			"A picture of the game as it is drawn now: the whole screen, a node with a margin round it, or an area, enlarged up to 8 times to see small things (each pixel a square). `keep` keeps the whole picture under a name for compare_screenshots. With the inspector's view open (move_view), the picture is that view, with its overlays. Use it to check what a player sees; read_pixels to measure a colour rather than judge it by eye; inspect_node and find_nodes to know why.",
		input: {
			node: id.optional().describe("Picture this node, with a margin."),
			rect: rect.optional(),
			margin: z
				.number()
				.int()
				.min(0)
				.max(400)
				.optional()
				.describe("The margin round a node, in renderer pixels (8)."),
			scale: z
				.number()
				.int()
				.min(1)
				.max(8)
				.optional()
				.describe("How many times larger (1)."),
			keep: z
				.string()
				.min(1)
				.max(40)
				.optional()
				.describe("Keep the whole picture under this name."),
		},
		readOnly: true,
		run: async (session, given) => {
			const area = await areaOf(
				session,
				given,
				typeof given.margin === "number" ? given.margin : 8,
			);
			const scale = typeof given.scale === "number" ? given.scale : 1;
			const keep = typeof given.keep === "string" ? given.keep : undefined;
			return {
				image: await session.screenshot({ rect: area, scale, keep }),
				mimeType: "image/png",
				note: `The game's canvas, as drawn now${area === undefined ? "" : `: x ${String(area.x)}, y ${String(area.y)}, ${String(area.width)} × ${String(area.height)} renderer pixels`}${scale === 1 ? "" : `, ${String(scale)} times larger`}${keep === undefined ? "" : `; kept as "${keep}"`}.`,
			};
		},
	},
	{
		name: "read_pixels",
		title: "Measure colours",
		description:
			"The colours of an area of the game as it is drawn now, as numbers: each channel's average, least and most, 0 to 255 (red, green, blue, alpha). A node's area, an area, or one point. Use it instead of judging a screenshot by eye: whether a shadow darkens the floor, a light reaches a wall, something is drawn at all.",
		input: {
			node: id.optional().describe("The area of this node."),
			rect: rect.optional(),
			x: z.number().optional().describe("x of one point, in renderer pixels."),
			y: z.number().optional().describe("y of one point, in renderer pixels."),
		},
		readOnly: true,
		run: async (session, given) => {
			const area = await areaOf(session, given, 0);
			if (area === undefined) {
				throw new Error("Give a node, an area (rect), or a point (x and y).");
			}
			return { data: await session.pixels(area) };
		},
	},
	{
		name: "compare_screenshots",
		title: "Compare two pictures",
		description:
			"How two pictures of the game differ, pixel by pixel: how many pixels changed, the rectangle round the changes (crop it with screenshot), and the largest difference. `before` is a picture kept by screenshot; `after` another, or the game as drawn now. Use it to know whether a change changed anything, and where: keep a picture, change something (a key, a step, set_value, new code and a reload), compare.",
		input: {
			before: z.string().min(1).describe("The name a picture was kept under."),
			after: z
				.string()
				.min(1)
				.optional()
				.describe("Another kept picture (the game as drawn now)."),
			rect: rect.optional(),
			tolerance: z
				.number()
				.int()
				.min(0)
				.max(255)
				.optional()
				.describe(
					"How much a channel may differ and still count as the same (8).",
				),
		},
		readOnly: true,
		run: async (session, given) => ({
			data: await session.compare(
				String(given.before),
				typeof given.after === "string" ? given.after : undefined,
				{
					rect: given.rect as PictureRect | undefined,
					tolerance: typeof given.tolerance === "number" ? given.tolerance : 8,
				},
			),
		}),
	},
	{
		name: "console_messages",
		title: "What the page reported",
		description:
			"What the page reported since the game was opened, the latest last, each with its time in milliseconds and its stack: where it was said, the innermost call first. Errors and uncaught exceptions; with `level` `warnings` warnings too, with `all` what the game logged as well (console.log, info, debug). Read it when something does not work: a failed asset, an exception in an update, an engine warning, or the game's own logs.",
		input: {
			level: z
				.enum(["errors", "warnings", "all"])
				.optional()
				.describe(
					"errors: errors and exceptions (the default); warnings: those and warnings; all: everything, logs included.",
				),
			warnings: z
				.boolean()
				.optional()
				.describe("The same as level `warnings`."),
		},
		readOnly: true,
		run: async (session, given) => {
			if (!session.isOpen) {
				await session.ask("overview");
			}
			const level =
				given.level ?? (given.warnings === true ? "warnings" : "errors");
			return {
				data: session.said(
					level === "all"
						? ["error", "exception", "warning", "log"]
						: level === "warnings"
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
