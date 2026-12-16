import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, GameSession, TOOLS } from "../../src/mcp/index.ts";
import { browser, servePages } from "./helpers.ts";

interface Answer {
	isError?: boolean;
	content: { type: string; text?: string; data?: string; mimeType?: string }[];
}

describe("the MCP server", () => {
	let pages: Awaited<ReturnType<typeof servePages>>;
	let session: GameSession;
	let client: Client;

	// call a tool as a client does, and read its answer
	const call = async (name: string, args: Record<string, unknown> = {}) => {
		const answer = (await client.callTool({ name, arguments: args })) as Answer;
		const text =
			answer.content.find((part) => part.type === "text")?.text ?? "";
		let data: unknown = text;
		try {
			data = JSON.parse(text);
		} catch {
			// a plain message
		}
		return { answer, text, data };
	};

	beforeAll(async () => {
		pages = await servePages();
		session = new GameSession(browser);
		const server = createServer(session, "0.0.0-test");
		const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
		await server.connect(serverSide);
		client = new Client({ name: "test", version: "0" });
		await client.connect(clientSide);
	});
	afterAll(async () => {
		await client.close();
		await session.close();
		pages.close();
	});

	it("lists its tools, each described and with what it takes", async () => {
		const { tools } = await client.listTools();
		expect(tools.map((tool) => tool.name)).toEqual(
			TOOLS.map((tool) => tool.name),
		);
		for (const tool of tools) {
			expect(tool.description?.length ?? 0).toBeGreaterThan(40);
			expect(tool.inputSchema.type).toBe("object");
		}
		const inspect = tools.find((tool) => tool.name === "inspect_node");
		expect(inspect?.inputSchema.required).toEqual(["id"]);
		expect(inspect?.annotations?.readOnlyHint).toBe(true);
		expect(
			tools.find((tool) => tool.name === "press_keys")?.annotations
				?.readOnlyHint,
		).toBe(false);
		expect(client.getInstructions()).toContain("open_game");
	});

	it("tells the model what to do when no game is open, as an answer", async () => {
		const { answer, text } = await call("game_overview");
		expect(answer.isError).toBe(true);
		expect(text).toContain("Call open_game first");
	});

	it("opens a game and answers with its overview", async () => {
		const { answer, data } = await call("open_game", {
			url: `${pages.url}/game.html`,
		});
		expect(answer.isError).toBeFalsy();
		expect(data).toMatchObject({ engine: "20.21.0", camera: "2d" });
	});

	it("passes each tool's arguments on as the query takes them", async () => {
		expect((await call("scene_tree", { depth: 2 })).data).toMatchObject({
			asked: { depth: 2 },
		});
		expect((await call("scene_tree")).data).toMatchObject({ asked: null });
		expect((await call("find_nodes", { name: "nobody" })).data).toEqual([]);
		expect((await call("inspect_node", { id: "n2" })).data).toMatchObject({
			node: { name: "hero" },
		});
		expect((await call("inspect_node", { id: "gone" })).data).toBeNull();
		expect((await call("nodes_at", { x: 10, y: 10 })).data).toHaveLength(1);
		expect((await call("nodes_at", { x: 300, y: 10 })).data).toEqual([]);
		expect((await call("game_events", { filter: "level" })).data).toMatchObject(
			[{ name: "LEVEL_LOADED", filter: "level" }],
		);
		expect((await call("game_assets")).data).toMatchObject({ bytes: 4096 });
		expect((await call("game_performance")).data).toMatchObject({ fps: 60 });
		expect(
			(await call("monitor_game", { seconds: 0.2, costs: true })).data,
		).toMatchObject({ frames: 6, asked: { seconds: 0.2, costs: true } });
	});

	it("refuses arguments that make no sense, before the game is asked", async () => {
		const { answer } = await call("inspect_node", {});
		expect(answer.isError).toBe(true);
		expect((await call("monitor_game", { seconds: 5000 })).answer.isError).toBe(
			true,
		);
	});

	it("plays the game, then reads what happened", async () => {
		await call("press_keys", { keys: ["ArrowLeft"], hold_ms: 10 });
		await call("click_game", { x: 100, y: 50 });
		await call("wait", { ms: 20 });
		expect((await call("game_overview")).data).toMatchObject({
			keys: ["ArrowLeft"],
			clicks: [{ x: 100, y: 50 }],
		});
	});

	it("lists the game's own actions, and runs one by its label", async () => {
		const { tools } = await client.listTools();
		const list = tools.find((tool) => tool.name === "game_actions");
		const run = tools.find((tool) => tool.name === "run_action");
		// one only reads; the other runs the game's code, and says so
		expect(list?.annotations?.readOnlyHint).toBe(true);
		expect(run?.annotations?.readOnlyHint).toBe(false);
		expect(run?.inputSchema.required).toEqual(["label"]);
		expect((await call("game_actions")).data).toEqual([
			{ label: "Give 100 coins", group: "", origin: "code" },
			{ label: "Skip to level 9", group: "Levels", origin: "code" },
		]);
		expect(
			(await call("run_action", { label: "Give 100 coins" })).data,
		).toEqual({ ran: true, error: null });
		expect((await call("game_overview")).data).toMatchObject({ coins: 100 });
	});

	it("says what became of an action that failed, as an answer and not an error", async () => {
		const failed = await call("run_action", { label: "Skip to level 9" });
		expect(failed.answer.isError).toBeFalsy();
		expect(failed.data).toEqual({ ran: false, error: "no such level" });
		expect((await call("run_action", { label: "Nothing" })).data).toEqual({
			ran: false,
			error: 'There is no action "Nothing".',
		});
		// a call without a label is refused before the game is asked
		expect((await call("run_action", {})).answer.isError).toBe(true);
		expect((await call("run_action", { label: "" })).answer.isError).toBe(true);
		expect((await call("game_overview")).data).toMatchObject({ coins: 100 });
	});

	it("runs the game an exact number of frames, and leaves it paused", async () => {
		const { tools } = await client.listTools();
		const step = tools.find((tool) => tool.name === "step_frames");
		// it lets the game run: not a reading
		expect(step?.annotations?.readOnlyHint).toBe(false);
		expect(step?.inputSchema.required ?? []).toEqual([]);
		// one frame unless told, and a running game is paused for it
		expect((await call("step_frames")).data).toEqual({
			stepped: true,
			frames: 1,
			paused: true,
		});
		expect((await call("game_overview")).data).toMatchObject({
			frame: 1,
			paused: true,
		});
		expect((await call("step_frames", { frames: 30 })).data).toMatchObject({
			stepped: true,
			frames: 30,
		});
		expect((await call("game_overview")).data).toMatchObject({ frame: 31 });
		// and run again after, when asked
		expect(
			(await call("step_frames", { frames: 2, resume: true })).data,
		).toEqual({ stepped: true, frames: 2, paused: false });
		expect((await call("game_overview")).data).toMatchObject({
			frame: 33,
			paused: false,
		});
	});

	it("refuses a number of frames that makes no sense", async () => {
		for (const frames of [0, -1, 1.5, 601, "many"]) {
			expect((await call("step_frames", { frames })).answer.isError).toBe(true);
		}
		expect((await call("game_overview")).data).toMatchObject({ frame: 33 });
	});

	it("gives a picture as a picture", async () => {
		const { answer } = await call("screenshot");
		const image = answer.content.find((part) => part.type === "image");
		expect(image?.mimeType).toBe("image/png");
		expect(
			Buffer.from(image?.data ?? "", "base64")
				.subarray(1, 4)
				.toString(),
		).toBe("PNG");
	});

	it("reports the page's errors, and its warnings when asked", async () => {
		const errors = (await call("console_messages")).data as { kind: string }[];
		expect(errors.map((message) => message.kind)).toEqual([
			"error",
			"exception",
		]);
		const all = (await call("console_messages", { warnings: true }))
			.data as unknown[];
		expect(all).toHaveLength(3);
	});

	it("closes the game", async () => {
		expect((await call("close_game")).data).toEqual({ closed: true });
		expect((await call("game_overview")).answer.isError).toBe(true);
	});
});
