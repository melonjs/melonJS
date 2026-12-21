/**
 * What search engines read about each page beyond its visible text: the title
 * and description of its search result, its structured data (schema.org
 * JSON-LD), and the examples it links to.
 */
import { type Example, examples, SITE_URL } from "./index";

const HOST = "https://melonjs.github.io";
const ENGINE = "melonJS, the open source HTML5 game engine";

/** a path on this site, or an absolute URL, as an absolute URL */
export const absolute = (path: string) =>
	path ? new URL(path, HOST).href : "";

/** a description without the backticks around code names */
export const plainText = (text: string) => text.replaceAll("`", "");

export const pageUrl = (e: Example) => `${SITE_URL}${e.slug}/`;

export const isGame = (e: Example) => e.tags.includes("Game");

/** the search result's title: what the page is, and melonJS */
export const pageTitle = (e: Example) =>
	isGame(e)
		? `${e.title} · HTML5 game made with melonJS`
		: `${e.title} · melonJS example`;

/** "A 3D game", "A 2D example", "A tool" */
const kind = (e: Example) => {
	const dimension = e.tags
		.filter((t) => t === "2D" || t === "3D")
		.join(" and ");
	const noun = isGame(e)
		? "game"
		: e.tags.includes("Tool")
			? "tool"
			: "example";
	return `A ${dimension} ${noun}`;
};

/** one sentence on what the page is, shown on the page and used below */
/** "WebGPU, WebGL and Canvas" */
const list = (items: string[]) =>
	items.length > 1
		? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`
		: (items[0] ?? "");

export const kindSentence = (e: Example) =>
	`${kind(e)} made with ${ENGINE}${
		e.renderers.length ? `. It runs on ${list(e.renderers)}` : ""
	}.`;

/** the search result's description: the example's own, completed when short */
export const pageDescription = (e: Example) => {
	const text = plainText(e.description);
	return text.length < 110
		? `${text} ${kind(e)} made with ${ENGINE}, running in your browser with its source code.`
		: text;
};

// the tags that say nothing about what an example is about
const GENERIC = new Set(["Game", "Demo", "Tool", "WebGPU", "WebGL", "Canvas"]);

/** the examples that share the most tags with this one, newest first on a tie */
export const related = (e: Example, count = 4) =>
	examples
		.filter((other) => other !== e)
		.map((other) => ({
			other,
			shared: other.tags.filter((t) => !GENERIC.has(t) && e.tags.includes(t))
				.length,
		}))
		.filter(({ shared }) => shared > 1)
		.sort(
			(a, b) =>
				b.shared - a.shared || b.other.added.localeCompare(a.other.added),
		)
		.slice(0, count)
		.map(({ other }) => other);

const publisher = {
	"@type": "Organization",
	name: "melonJS",
	url: "https://melonjs.org",
	logo: `${SITE_URL}favicon.png`,
};

/** an example page: where it sits (breadcrumbs), and what it is: a game, or code to learn from */
export const exampleJsonLd = (e: Example, github: string) => {
	const common = {
		name: e.title,
		description: plainText(e.description),
		url: pageUrl(e),
		image: absolute(e.preview),
		keywords: e.tags.join(", "),
		datePublished: e.added,
		author: publisher,
		publisher,
	};
	return {
		"@context": "https://schema.org",
		"@graph": [
			{
				"@type": "BreadcrumbList",
				itemListElement: [
					{
						"@type": "ListItem",
						position: 1,
						name: "melonJS examples",
						item: SITE_URL,
					},
					{ "@type": "ListItem", position: 2, name: e.title, item: pageUrl(e) },
				],
			},
			isGame(e)
				? {
						"@type": "VideoGame",
						...common,
						genre: e.tags.filter((t) =>
							[
								"Platformer",
								"Shooter",
								"Runner",
								"Arcade",
								"Adventure",
							].includes(t),
						),
						gamePlatform: "Web browser",
						applicationCategory: "Game",
						operatingSystem: "Any",
						isAccessibleForFree: true,
						offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
					}
				: {
						"@type": "SoftwareSourceCode",
						...common,
						codeRepository: github,
						programmingLanguage: "TypeScript",
						runtimePlatform: "Web browser",
					},
		],
	};
};

/**
 * the gallery: a collection page listing every example, with its picture
 * (the 1200×630 one its link previews show) and each example's, so that a
 * parser of the page finds them as the sitemap gives them
 */
export const galleryJsonLd = (
	name: string,
	description: string,
	preview: { image: string; caption: string },
) => {
	const picture = {
		"@type": "ImageObject",
		url: absolute(preview.image),
		width: 1200,
		height: 630,
		caption: preview.caption,
	};
	return {
		"@context": "https://schema.org",
		"@type": "CollectionPage",
		name,
		description,
		url: SITE_URL,
		image: picture,
		primaryImageOfPage: picture,
		publisher,
		mainEntity: {
			"@type": "ItemList",
			numberOfItems: examples.length,
			itemListElement: examples.map((e, i) => ({
				"@type": "ListItem",
				position: i + 1,
				url: pageUrl(e),
				name: e.title,
				image: absolute(e.preview),
			})),
		},
	};
};
