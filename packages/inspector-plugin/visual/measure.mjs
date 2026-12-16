/**
 * Time the inspector's refresh on the platformer page (`pnpm visual`, then
 * `node visual/measure.mjs`): the game running, the Scene tree opened
 * everywhere and a node selected, which is the most a refresh reads and
 * draws. Prints what a refresh takes, in milliseconds.
 *
 * `PORT` is the visual server's port (5173).
 */
// runs in Node, and hands functions to the page to run there
/* global process, console, document, performance, requestAnimationFrame */
import { chromium } from "playwright";

const port = process.env.PORT ?? "5173";
const browser = await chromium.launch({
	args: [
		"--use-angle=swiftshader",
		"--enable-unsafe-swiftshader",
		"--ignore-gpu-blocklist",
	],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", (error) => {
	console.log("PAGEERROR", error.message);
});
await page.goto(`http://localhost:${port}/`);
await page.waitForFunction(() => globalThis.inspector !== undefined, null, {
	timeout: 60000,
});
await page.waitForTimeout(1500);
const result = await page.evaluate(async () => {
	const inspector = globalThis.inspector;
	inspector.open();
	// the tree opened everywhere, and the player selected
	const world = inspector.app.world;
	// as many rows as a middling game has: about 150
	// the engine's classes, from the world: World, a Container, a Renderable
	const Container = Object.getPrototypeOf(world.constructor);
	const Renderable = Object.getPrototypeOf(Container);
	const bench = new Container(0, 0, 10, 10);
	bench.name = "bench";
	for (let i = 0; i < 100; i++) {
		const node = new Renderable(i * 4, 0, 4, 4);
		node.name = `bench${String(i)}`;
		bench.addChild(node);
	}
	world.addChild(bench);
	const find = (node) => {
		if (/Player/.test(node.constructor.name)) {
			return node;
		}
		for (const child of node.getChildren?.() ?? []) {
			const found = find(child);
			if (found) {
				return found;
			}
		}
		return null;
	};
	inspector.select(find(world) ?? world.getChildren()[0]);
	document.querySelector('.mji-scene [aria-label="Expand all"]').click();
	// Play: values change from one refresh to the next
	document.querySelector(".mji-run").click();
	const frame = () =>
		new Promise((resolve) => {
			requestAnimationFrame(resolve);
		});
	const samples = [];
	for (let i = 0; i < 200; i++) {
		// a few frames of the game between two refreshes
		await frame();
		const start = performance.now();
		inspector.refresh();
		// what the refresh left for the browser to do before the next task
		await Promise.resolve();
		samples.push(performance.now() - start);
	}
	samples.sort((a, b) => a - b);
	const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
	return {
		treeRows: document.querySelectorAll(".mji-scene .mji-row").length,
		propertyRows: document.querySelectorAll(".mji-inspector .mji-prop").length,
		selected: document.querySelector(".mji-head .mji-name")?.textContent,
		mean: mean.toFixed(3),
		median: samples[100].toFixed(3),
		p95: samples[190].toFixed(3),
		max: samples[199].toFixed(3),
	};
});
console.log(JSON.stringify(result, null, 2));
await browser.close();
