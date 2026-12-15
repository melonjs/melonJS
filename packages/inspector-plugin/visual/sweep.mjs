/**
 * Run every example of `packages/examples` with the inspector added to it,
 * and report what goes wrong only with the inspector there.
 *
 * Each example is loaded twice from the examples' own dev server: once as it
 * is, for the errors that are its own, and once with the inspector attached
 * and put through its paces (every node selected, clicks and drags on the
 * game, the overlays, the profiler, the events, the assets, play and pause,
 * hide and show, close and open again). An example fails on an error the
 * first load did not have, a value the inspector could not read, a step that
 * threw, or something not put back on closing.
 *
 *   pnpm -F examples dev                         # in another terminal
 *   pnpm -F @melonjs/inspector-plugin sweep      # every example
 *   pnpm -F @melonjs/inspector-plugin sweep platformer spine
 *
 * `PORT` is the dev server's port (4321). The inspector is attached after an
 * example has loaded, so assets the loader keeps no list of (sounds, a
 * plugin's own types) are not seen by it here.
 */
// runs in Node, and hands functions to the page to run there
/* global process, console, document, setTimeout, getComputedStyle */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const examples = resolve(here, "../../examples/src/examples");
const port = process.env.PORT ?? "4321";
// the page loads the inspector from this package's own source
const ATTACH = `/@fs${resolve(here, "attach.ts")}`;

// every example's address, from its meta.ts
function allSlugs() {
	const slugs = [];
	for (const entry of readdirSync(examples, { withFileTypes: true })) {
		if (entry.isDirectory()) {
			const meta = readFileSync(
				resolve(examples, entry.name, "meta.ts"),
				"utf8",
			);
			const slug = /slug:\s*"([^"]+)"/.exec(meta)?.[1];
			if (slug !== undefined) {
				slugs.push(slug);
			}
		}
	}
	return slugs;
}

const asked = process.argv.slice(2);
const slugs = asked.length > 0 ? asked : allSlugs();
// what a headless browser says of itself, whatever the page
const NOISE =
	/ERR_TUNNEL_CONNECTION_FAILED|favicon|404 \(|GPU stall|No available adapters|Automatic fallback to software|GL Driver Message|AudioContext|autoplay|play\(\) failed|\[vite\]|Download the React DevTools/i;
const browser = await chromium.launch({
	args: [
		"--use-angle=swiftshader",
		"--enable-unsafe-swiftshader",
		"--ignore-gpu-blocklist",
	],
});
async function visit(slug, withInspector) {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	const errors = [];
	page.on("pageerror", (e) =>
		errors.push(
			"PAGEERROR " +
				(e.stack ?? String(e))
					.split("\n")
					.slice(0, 6)
					.join(" < ")
					.slice(0, 900),
		),
	);
	page.on("console", (m) => {
		if (m.type() === "error" && !NOISE.test(m.text()))
			errors.push("CONSOLE " + m.text().slice(0, 400));
	});
	const out = { slug, withInspector, errors, steps: {} };
	const step = async (name, fn) => {
		try {
			out.steps[name] = (await fn()) ?? "ok";
		} catch (e) {
			out.steps[name] = "FAILED " + String(e).slice(0, 300);
		}
	};
	try {
		await page.goto(`http://localhost:${port}/${slug}/`, {
			waitUntil: "commit",
		});
		await page.waitForSelector("canvas", { timeout: 30000 });
		await page.waitForTimeout(4500);
	} catch (e) {
		errors.push("NAV " + String(e).slice(0, 200));
	}
	if (withInspector && !errors.some((e) => e.startsWith("NAV"))) {
		await step("attach", () =>
			page.evaluate(async (url) => {
				const m = await import(url);
				m.attachInspector();
				const i = globalThis.inspector;
				return `${i.app.renderer.constructor.name} ${i.app.viewport.constructor.name}`;
			}, ATTACH),
		);
		await step("open", () =>
			page.evaluate(async () => {
				const i = globalThis.inspector;
				i.open();
				await new Promise((r) => setTimeout(r, 600));
				return `open=${i.isOpen} rows=${document.querySelectorAll(".mji-scene .mji-row").length}`;
			}),
		);
		// every node of the scene, selected in turn: every section is read for each
		await step("selectAll", () =>
			page.evaluate(async () => {
				const i = globalThis.inspector;
				const seen = new Set();
				let n = 0;
				const kinds = new Set();
				const failedRows = [];
				const walk = async (c, d) => {
					for (const t of c.getChildren()) {
						const k = t.constructor.name;
						if (n < 400 && (!seen.has(k) || n < 60)) {
							seen.add(k);
							i.select(t);
							n++;
							kinds.add(k);
							for (const row of document.querySelectorAll(
								".mji-inspector .mji-prop",
							))
								if (row.textContent.includes("could not be read"))
									failedRows.push(
										k + ":" + row.querySelector(".mji-prop-label").textContent,
									);
						}
						if (typeof t.getChildren === "function" && d < 4)
							await walk(t, d + 1);
					}
				};
				await walk(i.app.world, 0);
				i.select(i.app.world);
				i.select(i.app.viewport);
				return (
					`${n} selected, ${kinds.size} classes` +
					(failedRows.length
						? " UNREADABLE " + [...new Set(failedRows)].slice(0, 8).join(", ")
						: "")
				);
			}),
		);
		await step("clicks", async () => {
			const box = await page.locator("canvas").first().boundingBox();
			for (const [x, y] of [
				[0.5, 0.5],
				[0.5, 0.5],
				[0.3, 0.7],
				[0.7, 0.3],
				[0.2, 0.2],
				[0.8, 0.8],
			]) {
				await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
				await page.waitForTimeout(120);
			}
			await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
			await page.mouse.down({ button: "right" });
			await page.mouse.move(
				box.x + box.width * 0.4,
				box.y + box.height * 0.42,
				{ steps: 4 },
			);
			await page.mouse.up({ button: "right" });
			await page.mouse.down();
			await page.mouse.move(
				box.x + box.width * 0.6,
				box.y + box.height * 0.55,
				{ steps: 4 },
			);
			await page.mouse.up();
			await page.mouse.wheel(0, -240);
			await page.mouse.wheel(0, 240);
		});
		await step("panels", () =>
			page.evaluate(async () => {
				const i = globalThis.inspector;
				for (const o of ["bounds", "shapes", "velocity"])
					i.toggleOverlay(o, true);
				i.toggleProfiler(true);
				i.recordCosts(true);
				await new Promise((r) => setTimeout(r, 500));
				i.toggleEvents(true);
				await new Promise((r) => setTimeout(r, 300));
				for (const t of document.querySelectorAll(".mji .mji-tab"))
					if (t.textContent.includes("Assets")) t.click();
				await new Promise((r) => setTimeout(r, 300));
				const rows = document.querySelectorAll(
					".mji-assets .mji-row, .mji-asset",
				);
				for (const r of rows) r.click();
				await new Promise((r) => setTimeout(r, 200));
				for (const t of document.querySelectorAll(".mji .mji-tab"))
					if (t.textContent.includes("Scene")) t.click();
				return `assets=${rows.length} events=${i.events.entries.length}`;
			}),
		);
		await step("keys", async () => {
			for (const k of [
				"f",
				"Home",
				"b",
				"c",
				"v",
				"h",
				"Shift+H",
				"ArrowLeft",
				"ArrowUp",
				"+",
				"-",
			])
				await page.keyboard.press(k);
		});
		await step("play", () =>
			page.evaluate(async () => {
				const i = globalThis.inspector;
				const btn = () =>
					Array.from(document.querySelectorAll(".mji button")).find((n) =>
						/Play|Pause/.test(n.textContent),
					);
				btn().click();
				await new Promise((r) => setTimeout(r, 1800));
				const running = btn().textContent.includes("Pause");
				btn().click();
				await new Promise((r) => setTimeout(r, 300));
				i.recordCosts(false);
				return `ran=${running}`;
			}),
		);
		await step("hide", () =>
			page.evaluate(() => {
				const i = globalThis.inspector;
				const kids = i.app.world.getChildren();
				for (const k of kids.slice(0, 5)) i.hide(k);
				i.showAll();
				return `children=${kids.length}`;
			}),
		);
		await step("close", () =>
			page.evaluate(async () => {
				const i = globalThis.inspector;
				const cam = i.app.viewport;
				i.close();
				await new Promise((r) => setTimeout(r, 800));
				const canvas = i.app.renderer.getCanvas();
				return `transform=${getComputedStyle(canvas).transform} wrapped=${[cam, i.app.world].filter((o) => Object.prototype.hasOwnProperty.call(o, "update") || Object.prototype.hasOwnProperty.call(o, "draw")).length}`;
			}),
		);
		await step("reopen", () =>
			page.evaluate(async () => {
				const i = globalThis.inspector;
				i.open();
				await new Promise((r) => setTimeout(r, 400));
				i.close();
				await new Promise((r) => setTimeout(r, 400));
				i.destroy();
				return "destroyed";
			}),
		);
		await page.waitForTimeout(1200);
	} else {
		await page.waitForTimeout(3000);
	}
	out.errors = [...new Set(errors)];
	await page.close();
	return out;
}
const queue = [...slugs];
let failed = 0;
await Promise.all(
	Array.from({ length: 3 }, async () => {
		for (;;) {
			const slug = queue.shift();
			if (slug === undefined) {
				return;
			}
			const base = await visit(slug, false);
			const withIt = await visit(slug, true);
			const own = new Set(base.errors);
			const problems = withIt.errors.filter((error) => !own.has(error));
			for (const [name, said] of Object.entries(withIt.steps)) {
				if (/FAILED|UNREADABLE/.test(String(said))) {
					problems.push(`${name}: ${String(said)}`);
				}
			}
			const closed = String(withIt.steps.close ?? "");
			if (closed !== "" && !/transform=none wrapped=0/.test(closed)) {
				problems.push(`not put back on closing: ${closed}`);
			}
			if (Object.keys(withIt.steps).length === 0) {
				problems.push("the example did not load");
			}
			if (problems.length > 0) {
				failed++;
				console.log(`FAIL ${slug}`);
				for (const problem of problems.slice(0, 5)) {
					console.log(`     ${problem}`);
				}
			} else {
				console.log(`ok   ${slug}  (${String(withIt.steps.selectAll)})`);
			}
		}
	}),
);
await browser.close();
console.log(`\n${String(slugs.length - failed)}/${String(slugs.length)} clean`);
process.exit(failed > 0 ? 1 : 0);
