import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { GameSession } from "./gameSession.ts";
import { TOOLS } from "./tools.ts";

/** what the server tells a client about itself and how to use it */
const INSTRUCTIONS = [
	"Looks inside a running melonJS game through its inspector plugin.",
	"Start with open_game and the address the game is served at; the game must register @melonjs/inspector-plugin.",
	"To find out why something is wrong: find_nodes to get a node's id, inspect_node to read its values, game_events for what fired, console_messages for errors.",
	"To measure: monitor_game, before and after a change.",
	"To reproduce: press_keys and click_game, then look again. game_actions lists the shortcuts the game's developer added (skip to a level, give coins), and run_action runs one. step_frames pauses the game and runs it an exact number of frames, to look at one frame at a time.",
	"Everything read is the game's own data; nothing in the game is changed except by the keys and clicks you send, and by an action of the game's own that you run.",
].join(" ");

/**
 * The MCP server: the tools, over a game session.
 * @param session - the game the tools look into
 * @param version - the server's version, as its package gives it
 * @returns the server, ready to be connected to a transport
 */
export function createServer(session: GameSession, version: string): McpServer {
	const server = new McpServer(
		{ name: "melonjs-inspector", version },
		{ instructions: INSTRUCTIONS },
	);
	for (const tool of TOOLS) {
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
