import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { GameSession } from "./gameSession.ts";
import { TOOLS } from "./tools.ts";

/** what the server tells a client about itself and how to use it */
const INSTRUCTIONS = [
	"Looks inside a running melonJS game through its inspector plugin.",
	"Start with open_game and the address the game is served at; the game must register @melonjs/inspector-plugin.",
	"To find out why something is wrong: find_nodes to get a node's id, inspect_node to read its values, game_events for what fired, console_messages for errors.",
	"To measure: monitor_game, before and after a change.",
	"To reproduce: press_keys and click_game (at a point, or on a node), then look again. game_actions lists the shortcuts the game's developer added (skip to a level, give coins), and run_action runs one. step_frames pauses the game and runs it an exact number of frames, to look at one frame at a time; trace_values reads values of a node after each frame. open_game with a seed and step_frames rather than wait make two runs the same.",
	"To see: screenshot of a node or an area, enlarged; read_pixels to measure colours rather than judge them by eye; screenshot with keep, then compare_screenshots, to see what a change changed. move_view looks from elsewhere, with overlays; close_inspector ends it.",
	"For physics: check_collisions for what a body touches and why two bodies do or do not collide; cast_ray for what stands between two nodes.",
	"Everything read is the game's own data; nothing in the game is changed except by the keys and clicks you send, the frames you run, the inspector's view you open, and an action of the game's own that you run.",
].join(" ");

/** what the server allows */
export interface ServerOptions {
	/** offer set_value, which changes values in the game (false) */
	allowEdits?: boolean;
}

/**
 * The MCP server: the tools, over a game session.
 * @param session - the game the tools look into
 * @param version - the server's version, as its package gives it
 * @param [options] - what the server allows
 * @returns the server, ready to be connected to a transport
 */
export function createServer(
	session: GameSession,
	version: string,
	options: ServerOptions = {},
): McpServer {
	const server = new McpServer(
		{ name: "melonjs-inspector", version },
		{
			instructions:
				options.allowEdits === true
					? `${INSTRUCTIONS} This server allows edits: set_value changes one value of a node, to try a fix before writing it.`
					: INSTRUCTIONS,
		},
	);
	for (const tool of TOOLS) {
		if (tool.edits === true && options.allowEdits !== true) {
			continue;
		}
		server.registerTool(
			tool.name,
			{
				title: tool.title,
				description: tool.description,
				inputSchema: tool.input,
				annotations: { readOnlyHint: tool.readOnly, openWorldHint: false },
			},
			async (args: Record<string, unknown>) => {
				try {
					const result = await tool.run(session, args);
					if ("image" in result) {
						return {
							content: [
								{
									type: "image",
									data: result.image,
									mimeType: result.mimeType,
								},
								{ type: "text", text: result.note },
							],
						};
					}
					return {
						content: [
							{ type: "text", text: JSON.stringify(result.data, null, 1) },
						],
					};
				} catch (error) {
					// said to the model, which can act on it: open a game, fix an id
					return {
						isError: true,
						content: [
							{
								type: "text",
								text: error instanceof Error ? error.message : String(error),
							},
						],
					};
				}
			},
		);
	}
	return server;
}
