import type { Tag } from "./tags";

/**
 * One step `pnpm thumbnails` takes before it captures an example: wait, press
 * a key (a Playwright key name such as "Enter", "Space" or "ArrowRight"),
 * click, or move the pointer. Positions are fractions of the canvas.
 */
export type ThumbnailStep =
	| { wait: number }
	| { key: string; hold?: number }
	| { click: [number, number] }
	| { move: [number, number] };

/**
 * What the gallery and the example's own page know about an example. Each
 * folder in `src/examples/` has a `meta.ts` whose default export is one of
 * these, or a list of them when the folder holds more than one example.
 */
export interface ExampleMeta {
	/** the name on the card and in the page title */
	title: string;
	/** one or two sentences: the card, the page's description and its link previews */
	description: string;
	/** the page's address, `<base><slug>/` */
	slug: string;
	/** the file in this folder that exports the example's component */
	module: string;
	/** the name that file exports the component under */
	component: string;
	/** folders of `src/examples/` holding code it shares with another example: the code panel lists it too */
	shared?: string[];
	/** one type (Game, Demo or Tool), at least one dimension, then any other tag that applies */
	tags: Tag[];
	/** when the example was added (YYYY-MM-DD): the "Newest" order, and a "New" badge for a month */
	added: string;
	/**
	 * How `pnpm thumbnails` gets to a moment worth showing: by default it waits
	 * 5 seconds. A game should show play, not its title screen.
	 */
	thumbnail?: { wait?: number; steps?: ThumbnailStep[] };
	/** earlier slugs that still lead here */
	aliases?: string[];
}
