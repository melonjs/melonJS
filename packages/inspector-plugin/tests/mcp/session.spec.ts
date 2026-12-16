import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GameSession } from "../../src/mcp/index.ts";
import { browser, servePages } from "./helpers.ts";

describe("a game session", () => {
	let pages: Awaited<ReturnType<typeof servePages>>;
	let session: GameSession;

	beforeAll(async () => {
		pages = await servePages();
		session = new GameSession(browser);
	});
	afterAll(async () => {
		await session.close();
		pages.close();
	});

	it("says a game has to be opened first", async () => {
		expect(session.isOpen).toBe(false);
		await expect(session.ask("overview")).rejects.toThrow(/open_game first/);
	});

	it("opens a game and asks its inspector", async () => {
		await session.open(`${pages.url}/game.html`);
		expect(session.isOpen).toBe(true);
		expect(await session.ask("overview")).toMatchObject({
			renderer: "WebGLRenderer",
			screen: { width: 320, height: 200 },
		});
		// arguments go as they are, and a promise is waited for
		expect(await session.ask("tree", { depth: 1 })).toMatchObject({
			asked: { depth: 1 },
		});
		expect(await session.ask("monitor", { seconds: 0.1 })).toMatchObject({
			frames: 6,
		});
		// nothing found is `null`, not an error
		expect(await session.ask("inspect", "no such id")).toBeNull();
		expect(await session.ask("select", "n2")).toBeNull();
	});

	it("says so when the inspector has no such method", async () => {
		await expect(session.ask("teleport")).rejects.toThrow(
			/no teleport\(\): update @melonjs\/inspector-plugin/,
		);
	});

	it("presses keys and clicks the game where its screen says", async () => {
		await session.press(["ArrowRight", "Space"], 20);
		// the canvas is shown at twice its size: the click lands on its own pixel
		await session.click(40, 150);
		expect(await session.ask("overview")).toMatchObject({
			keys: ["ArrowRight", " "],
			clicks: [{ x: 40, y: 150 }],
		});
	});

	it("takes a picture of the game", async () => {
		const png = Buffer.from(await session.screenshot(), "base64");
		expect(png.subarray(1, 4).toString()).toBe("PNG");
		expect(png.length).toBeGreaterThan(100);
	});

	it("runs one of the game's own actions and waits for what became of it", async () => {
		expect(await session.ask("actions")).toHaveLength(2);
		expect(await session.ask("runAction", "Give 100 coins")).toEqual({
			ran: true,
			error: null,
		});
		expect(await session.ask("runAction", "Skip to level 9")).toEqual({
			ran: false,
			error: "no such level",
		});
		expect(await session.ask("overview")).toMatchObject({ coins: 100 });
	});

	it("keeps what the page reported", async () => {
		await session.wait(50);
		const errors = session.said(["error", "exception"]);
		expect(errors.map((message) => message.kind)).toEqual([
			"error",
			"exception",
		]);
		expect(errors[0].text).toBe("a failed asset");
		expect(errors[1].text).toContain("an exception in an update");
		expect(session.said(["warning"])[0].text).toBe("a warning from the game");
	});

	it("explains a page without the inspector, with what the page reported", async () => {
		const other = new GameSession(browser);
		// not thirty seconds: the page is there, the inspector never will be
		const opening = other.open(`${pages.url}/bare.html`);
		await expect(opening).rejects.toThrow(/has no melonJS inspector/);
		await expect(opening).rejects.toThrow(/plugin\.register\(InspectorPlugin/);
		await expect(opening).rejects.toThrow(/the plugin is missing/);
		await other.close();
	}, 50000);

	it("closes, and can open again", async () => {
		await session.close();
		expect(session.isOpen).toBe(false);
		await session.open(`${pages.url}/game.html`);
		expect(await session.ask("performance")).toMatchObject({ fps: 60 });
	});
});
