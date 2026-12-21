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
		// what changes values is offered only to a server that allows it
		expect(tools.map((tool) => tool.name)).toEqual(
			TOOLS.filter((tool) => tool.edits !== true).map((tool) => tool.name),
		);
		expect(tools.map((tool) => tool.name)).not.toContain("set_value");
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

	it("clicks the middle of a node, by its id", async () => {
		const { answer, data } = await call("click_game", { node: "n2" });
		expect(answer.isError).toBeFalsy();
		// the middle of its screen rectangle, 20, 30, 16 × 16
		expect(data).toEqual({ clicked: { x: 28, y: 38 } });
		await call("wait", { ms: 20 });
		expect((await call("game_overview")).data).toMatchObject({
			clicks: expect.arrayContaining([{ x: 28, y: 38 }]) as unknown,
		});
		// one half off the screen: the middle of the part on it
		expect((await call("click_game", { node: "n4" })).data).toEqual({
			clicked: { x: 160, y: 175 },
		});
		expect((await call("click_game", { node: "n5" })).text).toContain(
			"Node n5 is off the screen, which is 320 × 200.",
		);
		// a node with no place on the screen, one that is gone, and nothing
		expect((await call("click_game", { node: "n3" })).text).toContain(
			"no place on the screen",
		);
		expect((await call("click_game", { node: "gone" })).text).toContain(
			"No node gone",
		);
		expect((await call("click_game", {})).answer.isError).toBe(true);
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

	it("holds keys down for the frames it runs, the game paused before they go down", async () => {
		const asked = async () =>
			((await call("game_overview")).data as { asked: unknown[] }).asked;
		const before = (await asked()).length;
		expect(
			(await call("step_frames", { frames: 3, keys: ["ArrowRight", "x"] }))
				.data,
		).toMatchObject({ stepped: true, frames: 3 });
		// paused, no frame run, then the frames with both keys down
		expect((await asked()).slice(before)).toEqual([
			{ step: 0, options: { pause: true }, held: [] },
			{
				step: 3,
				options: { pause: true, resume: false },
				held: ["ArrowRight", "x"],
			},
		]);
		// and up again after
		expect((await call("game_overview")).data).toMatchObject({ held: [] });
		// a trace holds them too
		expect(
			(
				await call("trace_values", {
					id: "n2",
					paths: ["pos.y"],
					frames: 5,
					keys: ["ArrowLeft"],
				})
			).data,
		).toMatchObject({ held: ["ArrowLeft"], paused: true });
		expect((await call("game_overview")).data).toMatchObject({ held: [] });
		// released even when the node is not there
		expect(
			(
				await call("trace_values", {
					id: "gone",
					paths: ["pos.y"],
					keys: ["ArrowLeft"],
				})
			).text,
		).toContain("No node gone");
		expect((await call("game_overview")).data).toMatchObject({ held: [] });
	});

	it("refuses a number of frames that makes no sense", async () => {
		for (const frames of [0, -1, 1.5, 601, "many"]) {
			expect((await call("step_frames", { frames })).answer.isError).toBe(true);
		}
		expect((await call("game_overview")).data).toMatchObject({ frame: 36 });
	});

	// the width and height a PNG says it has
	const sizeOf = (base64: string) => {
		const bytes = Buffer.from(base64, "base64");
		return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
	};
	const imageOf = (answer: Answer) =>
		answer.content.find((part) => part.type === "image")?.data ?? "";

	it("pictures a node or an area, in renderer pixels, enlarged when asked", async () => {
		// the canvas is 320 × 200, shown at twice that size: the pictures are
		// in renderer pixels all the same
		expect(sizeOf(imageOf((await call("screenshot")).answer))).toEqual([
			640, 400,
		]);
		const hero = await call("screenshot", { node: "n2", margin: 0 });
		expect(sizeOf(imageOf(hero.answer))).toEqual([16, 16]);
		expect(hero.text).toContain("x 20, y 30, 16 × 16");
		const larger = await call("screenshot", { node: "n2", scale: 4 });
		// a margin of 8 round it, four times larger
		expect(sizeOf(imageOf(larger.answer))).toEqual([128, 128]);
		const area = await call("screenshot", {
			rect: { x: 300, y: 190, width: 50, height: 50 },
		});
		// cut to the screen, and the note gives the area taken
		expect(sizeOf(imageOf(area.answer))).toEqual([20, 10]);
		expect(area.text).toContain("x 300, y 190, 20 × 10");
		// a node reaching past the screen's edges: the part on it
		const floor = await call("screenshot", { node: "n4", margin: 0 });
		expect(sizeOf(imageOf(floor.answer))).toEqual([320, 50]);
		expect(floor.text).toContain("x 0, y 150, 320 × 50");
		expect(
			(
				await call("screenshot", {
					rect: { x: 400, y: 0, width: 10, height: 10 },
				})
			).text,
		).toContain("off the screen");
	});

	it("measures colours, of a node or at a point", async () => {
		expect((await call("read_pixels", { node: "n2" })).data).toEqual({
			rect: { x: 20, y: 30, width: 16, height: 16 },
			count: 256,
			mean: [255, 0, 0, 255],
			min: [255, 0, 0, 255],
			max: [255, 0, 0, 255],
		});
		// #246 round the hero
		expect((await call("read_pixels", { x: 5, y: 5 })).data).toMatchObject({
			count: 1,
			mean: [34, 68, 102, 255],
		});
		expect((await call("read_pixels", {})).answer.isError).toBe(true);
	});

	it("says what changed between two pictures, and where", async () => {
		await call("screenshot", { keep: "before" });
		expect(
			(await call("compare_screenshots", { before: "before" })).data,
		).toMatchObject({ changed: 0, rect: null, largest: 0 });
		await session.ask("paint", 100, 100, 10, 10);
		expect(
			(await call("compare_screenshots", { before: "before" })).data,
		).toMatchObject({
			changed: 100,
			total: 64000,
			rect: { x: 100, y: 100, width: 10, height: 10 },
		});
		await call("screenshot", { keep: "after" });
		expect(
			(
				await call("compare_screenshots", {
					before: "before",
					after: "after",
					rect: { x: 0, y: 0, width: 50, height: 50 },
				})
			).data,
		).toMatchObject({ changed: 0, total: 2500 });
		expect(
			(await call("compare_screenshots", { before: "never" })).text,
		).toContain('No picture kept as "never"');
	});

	it("passes the new probes their arguments, and says when a node is not there", async () => {
		expect(
			(
				await call("trace_values", {
					id: "n2",
					paths: ["pos.y", "body.vel.y"],
					frames: 5,
				})
			).data,
		).toMatchObject({ paths: ["pos.y", "body.vel.y"], ran: 5 });
		expect(
			(await call("trace_values", { id: "gone", paths: ["pos.y"] })).text,
		).toContain("No node gone");
		expect(
			(await call("trace_values", { id: "n2", paths: [] })).answer.isError,
		).toBe(true);
		expect((await call("check_collisions", { id: "n2" })).data).toMatchObject({
			body: { type: ["PLAYER_OBJECT"] },
		});
		expect(
			(await call("check_collisions", { id: "n2", with: "n3" })).data,
		).toMatchObject({ canCollide: false, asked: ["n2", "n3"] });
		expect((await call("check_collisions", { id: "gone" })).text).toContain(
			"no physics body",
		);
		expect(
			(await call("cast_ray", { from: "n2", to: "n3" })).data,
		).toMatchObject({ reaches: false, asked: ["n2", "n3"] });
		expect((await call("cast_ray", { from: "gone", to: "n3" })).text).toContain(
			"casts no rays",
		);
		expect(
			(
				await call("move_view", {
					node: "n2",
					closer: 2,
					overlays: { bounds: true },
				})
			).data,
		).toEqual({
			readout: "100%",
			asked: { node: "n2", closer: 2 },
			paused: true,
			overlays: { bounds: true, shapes: false, velocity: false, lights: false },
		});
		expect((await call("move_view", { node: "gone" })).text).toContain(
			"No node gone",
		);
		expect((await call("close_inspector")).data).toEqual({ closed: true });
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
		const errors = (await call("console_messages")).data as {
			kind: string;
			stack: string[];
		}[];
		expect(errors.map((message) => message.kind)).toEqual([
			"error",
			"exception",
		]);
		const all = (await call("console_messages", { warnings: true }))
			.data as unknown[];
		expect(all).toHaveLength(3);
		expect(
			(await call("console_messages", { level: "warnings" })).data,
		).toHaveLength(3);
	});

	it("gives where each message was said, and the game's logs when asked", async () => {
		const [error, exception] = (await call("console_messages")).data as {
			text: string;
			stack: string[];
		}[];
		// the console call's own stack, from the page's own file
		expect(error.text).toBe("a failed asset");
		expect(error.stack.length).toBeGreaterThan(0);
		expect(error.stack[0]).toContain("/game.html:");
		// the page's own address is left out
		expect(error.stack[0]).not.toContain("http://");
		expect(exception.stack.length).toBeGreaterThan(0);
		const everything = (await call("console_messages", { level: "all" }))
			.data as { kind: string; text: string }[];
		// a log written as the console writes it: %c and its style dropped
		expect(everything.find((message) => message.kind === "log")?.text).toBe(
			"melonJS ready 42",
		);
		expect(everything.map((message) => message.kind)).toEqual([
			"log",
			"warning",
			"error",
			"exception",
		]);
	});

	it("says a message in a console group with the group's title: the engine's deprecations", async () => {
		await session.ask("deprecate");
		const warnings = (
			(await call("console_messages", { level: "warnings" })).data as {
				kind: string;
				text: string;
			}[]
		).filter((message) => message.kind === "warning");
		expect(warnings.slice(-2).map((message) => message.text)).toEqual([
			"melonJS: old() is deprecated since version 10.4.4, please use new(): Error\n    at warning",
			// the group closed: a message after it is its own
			"after the group",
		]);
		// the title is a log of its own too
		const logs = (
			(await call("console_messages", { level: "all" })).data as {
				kind: string;
				text: string;
			}[]
		).filter((message) => message.kind === "log");
		expect(logs.at(-1)?.text).toBe(
			"melonJS: old() is deprecated since version 10.4.4, please use new()",
		);
	});

	it("draws the same random numbers from the same seed", async () => {
		const first = await call("open_game", {
			url: `${pages.url}/game.html`,
			seed: 42,
		});
		expect(first.data).toMatchObject({ seed: 42 });
		const a = await session.ask("random");
		await call("open_game", { url: `${pages.url}/game.html`, seed: 42 });
		expect(await session.ask("random")).toBe(a);
		await call("open_game", { url: `${pages.url}/game.html`, seed: 7 });
		expect(await session.ask("random")).not.toBe(a);
		await call("open_game", { url: `${pages.url}/game.html` });
	});

	it("closes the game", async () => {
		expect((await call("close_game")).data).toEqual({ closed: true });
		expect((await call("game_overview")).answer.isError).toBe(true);
	});
});

describe("the MCP server, allowed to edit", () => {
	let pages: Awaited<ReturnType<typeof servePages>>;
	let session: GameSession;
	let client: Client;

	beforeAll(async () => {
		pages = await servePages();
		session = new GameSession(browser);
		const server = createServer(session, "0.0.0-test", { allowEdits: true });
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

	it("offers set_value, says so, and passes it its arguments", async () => {
		const { tools } = await client.listTools();
		const set = tools.find((tool) => tool.name === "set_value");
		expect(set?.annotations?.readOnlyHint).toBe(false);
		expect(client.getInstructions()).toContain("set_value");
		await client.callTool({
			name: "open_game",
			arguments: { url: `${pages.url}/game.html` },
		});
		const answer = (await client.callTool({
			name: "set_value",
			arguments: { id: "n2", path: "alpha", value: 0.5 },
		})) as Answer;
		expect(JSON.parse(answer.content[0].text ?? "")).toEqual({
			set: true,
			before: 1,
			after: 0.5,
			error: null,
			asked: ["n2", "alpha", 0.5],
		});
		// a value that is no number, string or boolean is refused before
		const refused = (await client.callTool({
			name: "set_value",
			arguments: { id: "n2", path: "alpha", value: { x: 1 } },
		})) as Answer;
		expect(refused.isError).toBe(true);
	});
});
