/**
 * Every example, read from its folder's `meta.ts`, with its screenshots and
 * the renderers it runs on. Used at build time by the gallery and by each
 * example's page.
 */
import renderers from "../thumbnails/renderers.json";
import { RENDERER_TAGS, type RendererTag, TAG_GROUPS, type Tag } from "./tags";
import type { ExampleMeta } from "./types";

/** where the examples are published: canonical addresses and link previews */
export const SITE_URL = "https://melonjs.github.io/melonJS/examples/";

/** how long an example keeps its "New" badge */
const NEW_FOR_DAYS = 30;

export interface Example extends ExampleMeta {
	/** its folder in `src/examples/` */
	folder: string;
	/** the renderers it starts on without an error */
	renderers: RendererTag[];
	/** its screenshot for the gallery card, 640×360 (empty in dev until `pnpm thumbnails` ran) */
	card: string;
	/** its screenshot for link previews, 1200×630 */
	preview: string;
	/** added in the last month */
	isNew: boolean;
}

const metas = import.meta.glob<ExampleMeta | ExampleMeta[]>(
	"../examples/*/meta.ts",
	{ eager: true, import: "default" },
);
const cards = import.meta.glob<string>("../thumbnails/*.webp", {
	eager: true,
	query: "?url",
	import: "default",
});
const previews = import.meta.glob<string>("../thumbnails/og/*.jpg", {
	eager: true,
	query: "?url",
	import: "default",
});

const known = new Set<string>(TAG_GROUPS.flatMap((g) => g.tags));
const types = new Set<string>(TAG_GROUPS[0].tags);
const dimensions = new Set<string>(TAG_GROUPS[1].tags);
const found = renderers as Record<string, string[]>;
const problems: string[] = [];
const taken = new Set<string>();

const list: Example[] = Object.entries(metas).flatMap(([path, meta]) => {
	const folder = path.split("/")[2];
	return (Array.isArray(meta) ? meta : [meta]).map((m) => {
		const where = `src/examples/${folder}/meta.ts (${m.slug})`;
		for (const slug of [m.slug, ...(m.aliases ?? [])]) {
			if (!/^[a-z0-9-]+$/i.test(slug)) {
				problems.push(`${where}: "${slug}" is not a valid slug`);
			}
			if (taken.has(slug)) {
				problems.push(`${where}: "${slug}" is used twice`);
			}
			taken.add(slug);
		}
		const unknown = m.tags.filter((t) => !known.has(t));
		if (unknown.length) {
			problems.push(`${where}: unknown tags ${unknown.join(", ")}`);
		}
		if (m.tags.filter((t) => types.has(t)).length !== 1) {
			problems.push(`${where}: needs exactly one of Game, Demo or Tool`);
		}
		if (!m.tags.some((t) => dimensions.has(t))) {
			problems.push(`${where}: needs 2D or 3D`);
		}
		if (!/^Example\w+\.tsx?$/.test(m.module)) {
			// the page loads it through `import.meta.glob("../examples/*/Example*")`
			problems.push(`${where}: module must be an Example*.ts(x) file`);
		}
		if (!/^\d{4}-\d{2}-\d{2}$/.test(m.added)) {
			problems.push(`${where}: added must be YYYY-MM-DD`);
		}
		const card = cards[`../thumbnails/${m.slug}.webp`] ?? "";
		const preview = previews[`../thumbnails/og/${m.slug}.jpg`] ?? "";
		if (import.meta.env.PROD && (!card || !preview)) {
			problems.push(
				`${where}: no screenshot, run \`pnpm -F examples thumbnails ${m.slug}\``,
			);
		}
		return {
			...m,
			folder,
			renderers: RENDERER_TAGS.filter((r) => (found[m.slug] ?? []).includes(r)),
			card,
			preview,
			isNew: Date.now() - Date.parse(m.added) < NEW_FOR_DAYS * 24 * 3600 * 1000,
		};
	});
});

if (problems.length) {
	throw new Error(`Examples catalog:\n  ${problems.join("\n  ")}`);
}

const typeOrder = (e: Example) =>
	TAG_GROUPS[0].tags.findIndex((t) => e.tags.includes(t));

/** games first, then demos, then tools; the newest first within each */
export const examples: Example[] = list.sort(
	(a, b) =>
		typeOrder(a) - typeOrder(b) ||
		b.added.localeCompare(a.added) ||
		a.title.localeCompare(b.title),
);

/** the filter groups beside the gallery: every group but Type, then Renderer */
export const FILTER_GROUPS: { name: string; tags: readonly string[] }[] = [
	...TAG_GROUPS.slice(1),
	{ name: "Renderer", tags: RENDERER_TAGS },
];

/** an earlier slug → the slug it moved to */
export const ALIASES: Record<string, string> = Object.fromEntries(
	examples.flatMap((e) => (e.aliases ?? []).map((a) => [a, e.slug])),
);

/** the gallery's own link preview, made by `pnpm thumbnails` from the newest games */
export const GALLERY_PREVIEW = previews["../thumbnails/og/_gallery.jpg"] ?? "";

export type { Tag };
