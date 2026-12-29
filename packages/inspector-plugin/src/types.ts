import type { Renderable } from "melonjs";
import type { OverlayName } from "./geometry/sceneOverlays.ts";

/**
 * One value the inspector shows for a renderable.
 *
 * Read-only for now: a property is described rather than drawn, so that a
 * later version can add a way to write it without changing what describes it.
 */
export interface InspectorProperty {
	/** the name shown beside the value */
	label: string;
	/**
	 * Read the value. `undefined` leaves the row out; anything else is
	 * formatted for display (numbers, strings, booleans, vectors, colors and
	 * bounds are shown as such, a renderable by its class and its name, other
	 * objects by their class name).
	 */
	get: (target: Renderable) => unknown;
}

/**
 * A titled section of the Inspector dock.
 * @example
 * // show a game's own values for its enemies
 * plugin.cache.inspector.groups.push({
 *     title: "Enemy",
 *     properties: (target) =>
 *         target instanceof Enemy
 *             ? [
 *                     { label: "Health", get: (enemy) => (enemy as Enemy).health },
 *                     { label: "State", get: (enemy) => (enemy as Enemy).state },
 *                 ]
 *             : [],
 * });
 */
export interface InspectorGroup {
	/** the section's heading */
	title: string;
	/**
	 * The properties this section shows for a renderable: none when the
	 * section does not apply to it, and the section is then left out.
	 */
	properties: (target: Renderable) => InspectorProperty[];
}

/**
 * A pane of the inspector that can be moved into a browser window of its
 * own ({@link InspectorPlugin#popOut}): a tab of one of the two docks, or
 * one of the two panels under the viewport. The Watch list goes with the
 * Inspector it is part of, and the bookmarks with the Scene.
 */
export type InspectorPane =
	"scene" | "assets" | "inspector" | "actions" | "profiler" | "events";

/** The options of the {@link InspectorPlugin}. */
export interface InspectorPluginOptions {
	/**
	 * The key that opens and closes the inspector, an `input.KEY` code.
	 * @default input.KEY.I
	 */
	toggleKey?: number;
	/**
	 * Pause the game while the inspector is open. The toolbar's play button
	 * runs it again without closing the inspector.
	 * @default true
	 */
	pause?: boolean;
	/**
	 * Open the inspector as soon as it is registered.
	 * @default false
	 */
	open?: boolean;
	/**
	 * Show a button in the game's bottom-left corner while the inspector is
	 * closed, which opens it: the way in on a phone or a tablet, where there
	 * is no key to press. `false` for a game that opens it itself. Left out,
	 * it is shown, except in a browser driven by automation
	 * (`navigator.webdriver`: a test, a screenshot tool, the MCP server),
	 * where `true` shows it all the same.
	 * @default true
	 */
	button?: boolean;
	/**
	 * What is drawn over the whole scene while the inspector is open: every
	 * bounding box (`bounds`), every body's collision shapes (`shapes`), an
	 * arrow on every moving body (`velocity`), an icon where each light
	 * stands (`lights`, with a directional light's direction on the
	 * orientation gizmo). The viewport's Overlays menu turns each on and off;
	 * one left out keeps its default, so `{ shapes: true }` draws the shapes
	 * and the lights.
	 * @default the lights only
	 */
	overlays?: Partial<Record<OverlayName, boolean>>;
	/**
	 * Show the profiler, the panel of frame-time and memory graphs under the
	 * viewport, as soon as the inspector opens. The status bar's Profiler
	 * button shows and hides it.
	 * @default false
	 */
	profiler?: boolean;
	/**
	 * Show the Events panel, the list of the engine's events as they are
	 * published, under the viewport as soon as the inspector opens. The
	 * status bar's Events button shows and hides it. The profiler, when it
	 * is asked for too, is the one shown.
	 * @default false
	 */
	events?: boolean;
	/**
	 * Reload the page when one of the files it loaded changes on the server:
	 * a script, a map, an image, a sound, a model.
	 *
	 * - left out: at a local address only (`localhost`, or a computer on the
	 *   same network). Online, each new version would load the page again
	 *   under whoever is playing.
	 * - `true`: anywhere, a game that is online included.
	 * - `false`: never.
	 * - an object: anywhere. `interval` is the time between two rounds of
	 *   checks, in milliseconds (1000); `reload` is called once, with the
	 *   address of the file that changed, in place of the reload.
	 *
	 * The plugin asks the server about each file in turn (a `HEAD` request, a
	 * few a second), so it needs one that sends an `ETag` or a
	 * `Last-Modified`, as most do. Where a development server already reloads
	 * the page (Vite), it is left to it.
	 * @example
	 * plugin.register(InspectorPlugin, "inspector", {
	 *     watch: { interval: 2000 },
	 * });
	 */
	watch?: boolean | { interval?: number; reload?: (url: string) => void };
	/**
	 * Come back as it was when the page is loaded again in the same tab:
	 * open, with the same selection, overlays and profiler. What makes a
	 * reload on a changed file worth having. `false` also keeps no
	 * bookmark from one load to the next.
	 * @default true
	 */
	restore?: boolean;
	/**
	 * The name the selection goes by in the browser's console: the selected
	 * renderable is kept in a global of that name, `null` when nothing is
	 * selected, as devtools keep the selected element in `$0`. `false` for
	 * no global. A name the page already uses is left alone.
	 *
	 * With it comes `$inspector`, the inspector's query
	 * ({@link InspectorPlugin#query}): `$inspector.overview()`. `false`
	 * leaves that one out too.
	 * @default "$me"
	 */
	consoleHandle?: string | false;
	/**
	 * Whether a click on the game selects while the inspector is open: the
	 * toolbar's Pick button. Left out, it does while the game is paused, and
	 * the pointer and touches are the game's while it runs. `true` selects
	 * while it runs too, and `false` always leaves them to the game; the Scene
	 * dock still selects.
	 */
	pick?: boolean;
	/**
	 * Whether the selection is outlined over the game: the Overlays menu's
	 * first line.
	 * @default true
	 */
	outline?: boolean;
	/** called when another renderable, or none, is selected */
	onSelect?: (target: Renderable | null) => void;
}
