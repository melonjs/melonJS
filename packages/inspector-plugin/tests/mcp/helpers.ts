import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { BrowserOptions } from "../../src/mcp/index.ts";

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), "fixtures");

/** the test pages, served as a game's dev server serves it */
export async function servePages(): Promise<{
	url: string;
	close: () => void;
}> {
	const server: Server = createServer((request, response) => {
		const name = (request.url ?? "/").split("?")[0].replace(/^\//, "");
		readFile(resolve(fixtures, name || "game.html"))
			.then((body) => {
				response.writeHead(200, { "Content-Type": "text/html" });
				response.end(body);
			})
			.catch(() => {
				response.writeHead(404);
				response.end();
			});
	});
	await new Promise<void>((done) => {
		server.listen(0, "127.0.0.1", done);
	});
	const address = server.address();
	const port =
		typeof address === "object" && address !== null ? address.port : 0;
	return {
		url: `http://127.0.0.1:${String(port)}`,
		close: () => {
			server.close();
		},
	};
}

/** the browser the tests run the pages in */
export const browser: BrowserOptions = {
	executablePath: process.env.MELONJS_INSPECTOR_BROWSER,
};
