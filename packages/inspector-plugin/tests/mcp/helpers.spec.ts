import { request } from "node:http";
import { afterAll, beforeAll, expect, it } from "vitest";
import { servePages } from "./helpers.ts";

let pages: Awaited<ReturnType<typeof servePages>>;

beforeAll(async () => {
	pages = await servePages();
});

afterAll(() => {
	pages.close();
});

// the status of an address sent as it is: `fetch` would resolve its `..`
const status = (path: string) => {
	return new Promise<number | undefined>((done, failed) => {
		request(pages.url, { path }, (response) => {
			response.resume();
			done(response.statusCode);
		})
			.on("error", failed)
			.end();
	});
};

it("serves the test pages, and no file outside their folder", async () => {
	expect(await status("/")).toBe(200);
	expect(await status("/game.html?a=1")).toBe(200);
	expect(await status("/missing.html")).toBe(404);
	expect(await status("/../helpers.ts")).toBe(404);
	expect(await status("//etc/hosts")).toBe(404);
});
