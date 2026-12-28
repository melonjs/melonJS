import { readdir, readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BrowserOptions } from "../../src/mcp/index.ts";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

/** the test pages, served as a game's dev server serves it */
export async function servePages(): Promise<{
	url: string;
	close: () => void;
}> {
	// only what is in the folder: an address never names another file
	const pages = new Map<string, Buffer>();
	for (const file of await readdir(fixtures)) {
		pages.set(`/${file}`, await readFile(join(fixtures, file)));
	}
	const server: Server = createServer((request, response) => {
		const path = (request.url ?? "/").split("?")[0];
		const body = pages.get(path === "/" ? "/game.html" : path);
		if (body === undefined) {
			response.writeHead(404);
			response.end();
			return;
		}
		response.writeHead(200, { "Content-Type": "text/html" });
		response.end(body);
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
