/**
 * Take each example's screenshots for the gallery, and find the renderers it
 * runs on.
 *
 * For each example, opens its page in Google Chrome (a real window: headless
 * Chrome has no GPU, so WebGPU and 3D would not look right), plays the steps
 * of its `meta.ts` `thumbnail` (a game should show play, not its title
 * screen), and captures the canvas as:
 *   src/thumbnails/<slug>.webp     640×360, the gallery card
 *   src/thumbnails/og/<slug>.jpg   1200×630, the link preview
 * and, from the six newest games, src/thumbnails/og/_gallery.jpg, the
 * gallery's own link preview.
 * It then opens the page with `#webgl` and `#canvas` and records, in
 * src/thumbnails/renderers.json, the renderers the example starts on without
 * an error (WebGPU being the one it gets with no flag).
 *
 * Usage (from packages/examples, with `pnpm dev` running):
 *   pnpm thumbnails                       every example
 *   pnpm thumbnails platformer-3d slingshot
 *   pnpm thumbnails --url http://localhost:4321/ --jobs 3
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = resolve(ROOT, "src/thumbnails");

const args = process.argv.slice(2);
const option = (name, fallback) => {
	const i = args.indexOf(name);
	return i === -1 ? fallback : args.splice(i, 2)[1];
};
const base = option("--url", "http://localhost:4321/").replace(/\/?$/, "/");
const jobs = Number(option("--jobs", "3"));
const only = new Set(args);

// every example, from the meta.ts files (Node runs them, stripping the types)
const examples = [];
for (const folder of readdirSync(resolve(ROOT, "src/examples"), {
	withFileTypes: true,
})) {
	const file = resolve(ROOT, "src/examples", folder.name, "meta.ts");
	// a folder without one is code that examples share
	if (!folder.isDirectory() || !existsSync(file)) {
		continue;
	}
	const meta = (await import(pathToFileURL(file).href)).default;
	examples.push(...(Array.isArray(meta) ? meta : [meta]));
}
const todo = examples.filter((e) => !only.size || only.has(e.slug));
if (only.size && todo.length !== only.size) {
	const known = new Set(examples.map((e) => e.slug));
	console.error(
		`unknown: ${[...only].filter((s) => !known.has(s)).join(", ")}`,
	);
	process.exit(1);
}

const launch = async () => {
	const flags = [
		"--window-size=1280,900",
		"--mute-audio",
		// windows that overlap must keep drawing
		"--disable-backgrounding-occluded-windows",
		"--disable-renderer-backgrounding",
		"--disable-background-timer-throttling",
	];
	try {
		return await chromium.launch({
			channel: "chrome",
			headless: false,
			args: flags,
		});
	} catch {
		console.warn("Google Chrome not found: using Playwright's Chromium");
		return chromium.launch({ headless: false, args: flags });
	}
};
const browser = await launch();

/** open an example, the canvas 1280×720 under the 41px top bar */
const open = async (slug, flag) => {
	const context = await browser.newContext({
		viewport: { width: 1280, height: 761 },
	});
	const page = await context.newPage();
	const seen = { renderer: "", errors: [] };
	page.on("pageerror", (e) => seen.errors.push(e.message.split("\n")[0]));
	page.on("console", (m) => {
		const banner = m.text().match(/^(WebGPU|WebGL\d*|Canvas) renderer/i);
		if (banner && !seen.renderer) {
			seen.renderer = banner[1];
		}
	});
	await page.goto(`${base}${slug}/${flag ? `#${flag}` : ""}`);
	await page.waitForSelector("#screen canvas", { timeout: 60000 });
	return { context, page, seen };
};

const play = async (page, steps) => {
	const canvas = page.locator("#screen canvas").first();
	const at = async ([fx, fy]) => {
		const box = await canvas.boundingBox();
		return [box.x + fx * box.width, box.y + fy * box.height];
	};
	for (const step of steps) {
		if ("wait" in step) {
			await page.waitForTimeout(step.wait);
		} else if ("key" in step) {
			await page.keyboard.down(step.key);
			await page.waitForTimeout(step.hold ?? 120);
			await page.keyboard.up(step.key);
		} else if ("click" in step) {
			await page.mouse.click(...(await at(step.click)));
		} else if ("move" in step) {
			await page.mouse.move(...(await at(step.move)), { steps: 8 });
		}
	}
};

// the shot → a 640×360 WebP and a 1200×630 JPEG, both cropped to fill
const convertPage = await (await browser.newContext()).newPage();
const resize = (png, width, height, type, quality) =>
	convertPage.evaluate(
		async ({ src, width, height, type, quality }) => {
			const image = new Image();
			image.src = src;
			await image.decode();
			const scale = Math.max(width / image.width, height / image.height);
			const w = image.width * scale;
			const h = image.height * scale;
			const canvas = new OffscreenCanvas(width, height);
			const ctx = canvas.getContext("2d");
			ctx.imageSmoothingQuality = "high";
			ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
			const blob = await canvas.convertToBlob({ type, quality });
			const bytes = new Uint8Array(await blob.arrayBuffer());
			let s = "";
			for (const b of bytes) {
				s += String.fromCharCode(b);
			}
			return btoa(s);
		},
		{
			src: `data:image/png;base64,${png.toString("base64")}`,
			width,
			height,
			type,
			quality,
		},
	);

const renderers = JSON.parse(
	readFileSync(resolve(OUT, "renderers.json"), "utf8"),
);
const failed = [];

const shoot = async (example) => {
	const { slug } = example;
	const pose = example.thumbnail ?? {};
	const found = [];
	const problems = [];
	// the screenshot, on the renderer the example picks by itself
	try {
		const { context, page, seen } = await open(slug, "");
		await page.waitForTimeout(pose.wait ?? 5000);
		await play(page, pose.steps ?? []);
		// a canvas far narrower than 16:9 (a portrait board) is shown whole,
		// with the page around it, rather than cropped to its middle
		const canvas = page.locator("#screen canvas").first();
		const box = await canvas.boundingBox();
		const png = await (box.width / box.height < 1.3
			? page.locator("#stage")
			: canvas
		).screenshot();
		const card = await resize(png, 640, 360, "image/webp", 0.8);
		const og = await resize(png, 1200, 630, "image/jpeg", 0.82);
		writeFileSync(resolve(OUT, `${slug}.webp`), Buffer.from(card, "base64"));
		writeFileSync(resolve(OUT, `og/${slug}.jpg`), Buffer.from(og, "base64"));
		if (/^WebGPU$/i.test(seen.renderer) && !seen.errors.length) {
			found.push("WebGPU");
		}
		problems.push(...seen.errors.map((e) => `auto: ${e}`));
		await context.close();
	} catch (e) {
		problems.push(`auto: ${String(e.message).split("\n")[0]}`);
		failed.push(slug);
	}
	// then each other renderer it may run on
	for (const [flag, name] of [
		["webgl", "WebGL"],
		["canvas", "Canvas"],
	]) {
		try {
			const { context, page, seen } = await open(slug, flag);
			await page.waitForTimeout(3500);
			if (seen.renderer.toLowerCase().startsWith(flag) && !seen.errors.length) {
				found.push(name);
			}
			problems.push(...seen.errors.map((e) => `${flag}: ${e}`));
			await context.close();
		} catch (e) {
			problems.push(`${flag}: ${String(e.message).split("\n")[0]}`);
		}
	}
	renderers[slug] = found;
	console.log(
		`${slug.padEnd(28)} ${found.join(", ").padEnd(22)} ${problems.join(" | ").slice(0, 150)}`,
	);
};

// a few examples at a time, each in its own window
const queue = [...todo];
await Promise.all(
	Array.from({ length: Math.min(jobs, queue.length) }, async () => {
		while (queue.length) {
			await shoot(queue.shift());
		}
	}),
);

// the gallery's own link preview: the six newest games, side by side
const newest = examples
	.filter((e) => e.tags.includes("Game"))
	.sort((a, b) => b.added.localeCompare(a.added))
	.slice(0, 6)
	.map((e) => resolve(OUT, `${e.slug}.webp`))
	.filter((file) => existsSync(file));
if (newest.length === 6) {
	const collage = await convertPage.evaluate(
		async (sources) => {
			const canvas = new OffscreenCanvas(1200, 630);
			const ctx = canvas.getContext("2d");
			ctx.fillStyle = "#151715";
			ctx.fillRect(0, 0, 1200, 630);
			const gap = 6;
			const w = (1200 - gap * 4) / 3;
			const h = (630 - gap * 3) / 2;
			for (const [i, src] of sources.entries()) {
				const image = new Image();
				image.src = src;
				await image.decode();
				const scale = Math.max(w / image.width, h / image.height);
				const sw = w / scale;
				const sh = h / scale;
				ctx.drawImage(
					image,
					(image.width - sw) / 2,
					(image.height - sh) / 2,
					sw,
					sh,
					gap + (i % 3) * (w + gap),
					gap + Math.floor(i / 3) * (h + gap),
					w,
					h,
				);
			}
			const blob = await canvas.convertToBlob({
				type: "image/jpeg",
				quality: 0.82,
			});
			const bytes = new Uint8Array(await blob.arrayBuffer());
			let s = "";
			for (const b of bytes) {
				s += String.fromCharCode(b);
			}
			return btoa(s);
		},
		newest.map(
			(file) =>
				`data:image/webp;base64,${readFileSync(file).toString("base64")}`,
		),
	);
	writeFileSync(
		resolve(OUT, "og/_gallery.jpg"),
		Buffer.from(collage, "base64"),
	);
}
await browser.close();

// one line per example, as Biome formats it
const lines = Object.entries(renderers)
	.sort(([a], [b]) => a.localeCompare(b))
	.map(
		([slug, list]) =>
			`\t${JSON.stringify(slug)}: [${list.map((r) => JSON.stringify(r)).join(", ")}]`,
	);
writeFileSync(
	resolve(OUT, "renderers.json"),
	lines.length ? `{\n${lines.join(",\n")}\n}\n` : "{}\n",
);
if (failed.length) {
	console.error(`no screenshot for: ${failed.join(", ")}`);
	process.exit(1);
}
