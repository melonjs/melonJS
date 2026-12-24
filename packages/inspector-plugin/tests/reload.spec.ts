import { describe, expect, it } from "vitest";
import { FileWatcher } from "../src/index.ts";
import { isLocalAddress } from "../src/reload/fileWatcher.ts";
import { ReloadWatch } from "../src/reload/reloadWatch.ts";

// a server of files, each with what it says identifies its version
function server(
	files: Record<string, Record<string, string> | null | undefined>,
) {
	const asked: string[] = [];
	const fetch = ((url: string) => {
		asked.push(url);
		const headers = files[url];
		return Promise.resolve(
			headers === null || headers === undefined
				? new Response(null, { status: 404 })
				: new Response(null, { status: 200, headers }),
		);
	}) as unknown as typeof globalThis.fetch;
	return { fetch, asked };
}

describe("FileWatcher", () => {
	it("reports a file whose ETag changed, once", async () => {
		const files = {
			"/game.js": { etag: '"a1"' },
			"/level.json": { etag: '"b1"' },
		};
		const { fetch } = server(files);
		const changed: string[] = [];
		const watcher = new FileWatcher({
			fetch,
			urls: () => Object.keys(files),
			onChange: (url) => changed.push(url),
		});
		await watcher.check();
		expect(watcher.watched).toBe(2);
		await watcher.check();
		expect(changed).toEqual([]);
		files["/level.json"] = { etag: '"b2"' };
		await watcher.check();
		expect(changed).toEqual(["/level.json"]);
		// the page is going away: nothing more is asked or told
		files["/game.js"] = { etag: '"a2"' };
		await watcher.check();
		expect(changed).toEqual(["/level.json"]);
	});

	it("goes by the date and the size where there is no ETag", async () => {
		const files = {
			"/hero.png": {
				"last-modified": "Tue, 15 Dec 2026 10:00:00 GMT",
				"content-length": "100",
			},
		};
		const { fetch } = server(files);
		const changed: string[] = [];
		const watcher = new FileWatcher({
			fetch,
			urls: () => ["/hero.png"],
			onChange: (url) => changed.push(url),
		});
		await watcher.check();
		files["/hero.png"] = {
			"last-modified": "Tue, 15 Dec 2026 10:05:00 GMT",
			"content-length": "100",
		};
		await watcher.check();
		expect(changed).toEqual(["/hero.png"]);
	});

	it("leaves unwatched a file the server says nothing of, and asks no more", async () => {
		const files: Record<string, Record<string, string> | null> = {
			"/silent.bin": {},
			"/missing.png": null,
		};
		const { fetch, asked } = server(files);
		const changed: string[] = [];
		const watcher = new FileWatcher({
			fetch,
			urls: () => Object.keys(files),
			onChange: (url) => changed.push(url),
		});
		await watcher.check();
		expect(watcher.watched).toBe(0);
		const before = asked.length;
		files["/silent.bin"] = { etag: '"now"' };
		await watcher.check();
		expect(asked.length).toBe(before);
		expect(changed).toEqual([]);
	});

	it("takes in the files a game loads later, a few at each round", async () => {
		const files: Record<string, Record<string, string>> = {};
		for (let i = 0; i < 10; i++) {
			files[`/asset${String(i)}.png`] = { etag: `"${String(i)}"` };
		}
		const { fetch, asked } = server(files);
		const changed: string[] = [];
		const watcher = new FileWatcher({
			fetch,
			urls: () => Object.keys(files),
			onChange: (url) => changed.push(url),
		});
		await watcher.check();
		// not all at once
		expect(asked.length).toBe(6);
		await watcher.check();
		expect(watcher.watched).toBe(10);
		files["/later.json"] = { etag: '"x"' };
		files["/asset7.png"] = { etag: '"changed"' };
		for (let i = 0; i < 4; i++) {
			await watcher.check();
		}
		expect(changed).toEqual(["/asset7.png"]);
	});

	it("survives a server that cannot be reached", async () => {
		let online = true;
		let etag = '"1"';
		const fetch = (() =>
			online
				? Promise.resolve(new Response(null, { headers: { etag } }))
				: Promise.reject(
						new Error("offline"),
					)) as unknown as typeof globalThis.fetch;
		const changed: string[] = [];
		const watcher = new FileWatcher({
			fetch,
			urls: () => ["/game.js"],
			onChange: (url) => changed.push(url),
		});
		await watcher.check();
		online = false;
		await watcher.check();
		expect(changed).toEqual([]);
		online = true;
		etag = '"2"';
		await watcher.check();
		expect(changed).toEqual(["/game.js"]);
	});

	it("asks again about a file the server could not be asked about", async () => {
		const files = { "/game.js": { etag: '"a1"' } };
		const { fetch } = server(files);
		let offline = true;
		const flaky = ((...args: Parameters<typeof fetch>) =>
			offline
				? Promise.reject(new TypeError("offline"))
				: fetch(...args)) as typeof globalThis.fetch;
		const changed: string[] = [];
		const watcher = new FileWatcher({
			fetch: flaky,
			urls: () => Object.keys(files),
			onChange: (url) => changed.push(url),
		});
		// the first time it is asked, of all times
		await watcher.check();
		expect(watcher.watched).toBe(0);
		offline = false;
		await watcher.check();
		expect(watcher.watched).toBe(1);
		// offline again for a round: what it said before still stands
		offline = true;
		await watcher.check();
		expect(watcher.watched).toBe(1);
		offline = false;
		files["/game.js"] = { etag: '"a2"' };
		await watcher.check();
		expect(changed).toEqual(["/game.js"]);
	});

	it("reports nothing once stopped, also from a round that was under way", async () => {
		const files = { "/game.js": { etag: '"a1"' } };
		const { fetch } = server(files);
		let answer: () => void = () => undefined;
		let held = false;
		// a server that takes its time over the answer
		const slow = ((...args: Parameters<typeof fetch>) =>
			held
				? new Promise<Response>((resolve) => {
						answer = () => {
							resolve(fetch(...args));
						};
					})
				: fetch(...args)) as typeof globalThis.fetch;
		const changed: string[] = [];
		const watcher = new FileWatcher({
			fetch: slow,
			urls: () => Object.keys(files),
			onChange: (url) => changed.push(url),
		});
		await watcher.check();
		files["/game.js"] = { etag: '"a2"' };
		held = true;
		const round = watcher.check();
		// the inspector is destroyed while the server is asked
		watcher.stop();
		answer();
		await round;
		expect(changed).toEqual([]);
	});

	it("checks on a timer once started, and no more once stopped", async () => {
		const files = { "/game.js": { etag: '"a1"' } };
		const { fetch, asked } = server(files);
		const watcher = new FileWatcher({
			fetch,
			interval: 20,
			urls: () => Object.keys(files),
			onChange: () => undefined,
		});
		watcher.start();
		// started twice, it still checks once a round
		watcher.start();
		await new Promise((resolve) => setTimeout(resolve, 110));
		watcher.stop();
		const rounds = asked.length;
		expect(rounds).toBeGreaterThanOrEqual(2);
		expect(rounds).toBeLessThanOrEqual(6);
		await new Promise((resolve) => setTimeout(resolve, 80));
		expect(asked.length).toBe(rounds);
	});

	it("takes a file sent compressed or not for the same one", async () => {
		const files: Record<string, Record<string, string>> = {
			"/game.js": { etag: '"a1"' },
		};
		const changed: string[] = [];
		const watcher = new FileWatcher({
			fetch: server(files).fetch,
			urls: () => Object.keys(files),
			onChange: (url) => changed.push(url),
		});
		await watcher.check();
		files["/game.js"] = { etag: 'W/"a1"' };
		await watcher.check();
		expect(changed).toEqual([]);
		files["/game.js"] = { etag: 'W/"b2"' };
		await watcher.check();
		expect(changed).toEqual(["/game.js"]);
	});
});

describe("where a page is watched", () => {
	const LOCAL = [
		"localhost",
		"game.localhost",
		"127.0.0.1",
		"192.168.1.20",
		"10.0.0.4",
		"172.16.3.2",
		"172.31.3.2",
		"my-mac.local",
		"[::1]",
		"[fe80::1]",
		"[fd12:3456::1]",
	];
	const ONLINE = [
		"melonjs.github.io",
		"localhost.example.com",
		"10.example.com",
		"172.32.0.1",
		"172.15.0.1",
		"8.8.8.8",
		"[2606:4700::1]",
	];
	// it watches from the moment it is made: stopped at once
	const isWatching = (
		option: ConstructorParameters<typeof ReloadWatch>[0],
		hostname: string,
	) => {
		const reload = new ReloadWatch(option, () => undefined, hostname);
		reload.stop();
		return reload.note !== "";
	};

	it.each(LOCAL)("%s is local", (hostname) => {
		expect(isLocalAddress(hostname)).toBe(true);
	});

	it.each(ONLINE)("%s is not", (hostname) => {
		expect(isLocalAddress(hostname)).toBe(false);
	});

	it("is at a local address alone, unless it is asked for", () => {
		expect(isWatching(undefined, "192.168.1.20")).toBe(true);
		expect(isWatching(undefined, "melonjs.github.io")).toBe(false);
		expect(isWatching(true, "melonjs.github.io")).toBe(true);
		expect(isWatching({ interval: 2000 }, "melonjs.github.io")).toBe(true);
		expect(isWatching(false, "localhost")).toBe(false);
	});
});
