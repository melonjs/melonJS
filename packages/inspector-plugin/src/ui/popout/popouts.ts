import type { InspectorPane } from "../../types.ts";
import { Store } from "../../util/store.ts";
import { installTheme } from "../theme.ts";
import { PANE_TITLES, PANES } from "./panes.ts";

/** where a window is on the screen, and its size, in CSS pixels */
export interface PopoutPlace {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** where the place of each pane's window is kept from one visit to the next */
export interface PopoutStorage {
	/** the places that were kept */
	load: () => Partial<Record<InspectorPane, PopoutPlace>>;
	/** keep these, in place of what was kept */
	save: (places: Partial<Record<InspectorPane, PopoutPlace>>) => void;
}

/** what the windows are made with */
export interface PopoutsOptions {
	/**
	 * The panes to move out again the next time the inspector shows: those
	 * that were out when the page was last left.
	 */
	wanted?: readonly InspectorPane[];
	/** where the windows' places are kept; left out, nothing is kept */
	storage?: PopoutStorage;
	/**
	 * Whether a window is left open for a moment when the page goes away,
	 * for the next load of the page to take it over (a reload). Otherwise
	 * the windows close with the page.
	 */
	linger?: boolean;
	/** how long such a window waits, in milliseconds ({@link LINGER}) */
	lingerFor?: number;
	/**
	 * Why no pane can be moved out now, in words, or `null` when one can:
	 * a narrow screen, where the docks share a sheet.
	 */
	refusal?: () => string | null;
	/**
	 * A window was opened: what has to listen to it (the inspector's keys).
	 * @param view - the window
	 * @returns what stops the listening
	 */
	onWindow?: (view: Window) => () => void;
}

/** the size a window opens at, when none was kept for its pane */
const DEFAULT_SIZES: Record<InspectorPane, { width: number; height: number }> =
	{
		scene: { width: 340, height: 640 },
		assets: { width: 360, height: 640 },
		inspector: { width: 380, height: 640 },
		actions: { width: 380, height: 480 },
		profiler: { width: 900, height: 260 },
		events: { width: 760, height: 320 },
	};

/**
 * How long a window waits for the next load of the page to take it over,
 * in milliseconds, before it closes itself.
 */
export const LINGER = 5000;

/** how many times this load of the page left its windows */
let departures = 0;

// A number that is another for each time a page leaves its windows, this
// load of the page or another: a window that was left, taken over and left
// again does not close on the first leaving's clock.
function departure(): number {
	return Date.now() * 1000 + (departures++ % 1000);
}

/** a window of a pane, and what stops listening to it */
interface Popout {
	view: Window;
	stops: (() => void)[];
}

/**
 * The name the window of a pane goes by: the same for a page from one load
 * to the next, so that the page finds its window again after a reload, and
 * another for another page, whose panes are its own.
 * @param pane - the pane
 * @returns the name `window.open` is given
 */
export function popoutName(pane: InspectorPane): string {
	return `melonjs-inspector-${pane}:${globalThis.location.pathname}`;
}

/**
 * The panes that were moved out of the inspector, each into a browser
 * window of its own, to put on another screen. It opens and closes the
 * windows, gets each one's document ready for what is drawn in it (the
 * style sheet, the root class), and keeps where each was; it draws
 * nothing. A component draws a pane in its window, as part of the same
 * tree as the rest, so what it shows is live.
 *
 * A pane is out for as long as its window is open: closing the window puts
 * the pane back in its dock. The windows are closed while the inspector is
 * hidden, and opened again with it. A browser that refuses a window (a
 * pop-up blocker, a sandboxed frame) leaves the pane where it is, and
 * {@link Popouts#problem} says so.
 */
export class Popouts extends Store {
	private readonly options: PopoutsOptions;
	/** the panes that are to be out while the inspector shows */
	private readonly wantedPanes = new Set<InspectorPane>();
	/** those that are: each with its window */
	private readonly open = new Map<InspectorPane, Popout>();
	private readonly places: Partial<Record<InspectorPane, PopoutPlace>>;
	/** whether the inspector is showing: no window is open while it is not */
	private showing = false;
	private gone = false;
	private trouble: string | null = null;

	/** @param [options] - what was out before, and where places are kept */
	constructor(options: PopoutsOptions = {}) {
		super();
		this.options = options;
		this.places = options.storage?.load() ?? {};
		for (const pane of options.wanted ?? []) {
			if (PANES.includes(pane)) {
				this.wantedPanes.add(pane);
			}
		}
		globalThis.addEventListener("pagehide", this.leave);
	}

	/** the panes that are in a window of their own now */
	get out(): readonly InspectorPane[] {
		return PANES.filter((pane) => this.open.has(pane));
	}

	/**
	 * The panes that are out, or will be when the inspector shows again:
	 * what is kept for the next load of the page.
	 */
	get wanted(): readonly InspectorPane[] {
		return PANES.filter((pane) => this.wantedPanes.has(pane));
	}

	/**
	 * Why the last pane asked for was not moved out, in words: `null` once
	 * one was, or when none was refused.
	 */
	get problem(): string | null {
		return this.trouble;
	}

	/**
	 * Whether a pane is in a window of its own.
	 * @param pane - the pane
	 */
	/** Forget the last refusal, once it was read. */
	dismissProblem(): void {
		if (this.trouble !== null) {
			this.trouble = null;
			this.changed();
		}
	}

	isOut(pane: InspectorPane): boolean {
		return this.open.has(pane);
	}

	/**
	 * The window a pane is in.
	 * @param pane - the pane
	 * @returns its window, or `null` while it is in its dock
	 */
	windowOf(pane: InspectorPane): Window | null {
		return this.open.get(pane)?.view ?? null;
	}

	/**
	 * Move a pane into a window of its own. Called from a click, as a
	 * browser only opens a window for one.
	 * @param pane - the pane
	 * @returns whether it is out: false when the browser gave no window, or
	 * while the inspector is hidden or on a narrow screen
	 */
	popOut(pane: InspectorPane): boolean {
		if (this.open.has(pane)) {
			this.open.get(pane)?.view.focus();
			return true;
		}
		if (this.gone || !this.showing) {
			return false;
		}
		const refusal = this.options.refusal?.() ?? null;
		if (refusal !== null) {
			this.fail(refusal);
			return false;
		}
		if (!this.openWindow(pane)) {
			this.fail(
				this.open.size > 0
					? `No window for ${PANE_TITLES[pane]}: this browser gave one and refuses another. Put a pane back to move this one out.`
					: `No window for ${PANE_TITLES[pane]}: the browser refused it. Allow pop-ups for this page.`,
			);
			return false;
		}
		this.wantedPanes.add(pane);
		this.trouble = null;
		this.changed();
		return true;
	}

	/**
	 * Put a pane back in its dock, and close its window.
	 * @param pane - the pane
	 */
	dock(pane: InspectorPane): void {
		const had = this.wantedPanes.delete(pane);
		if (this.closeWindow(pane) || had) {
			this.changed();
		}
	}

	/** put every pane back in its dock */
	dockAll(): void {
		for (const pane of this.wanted) {
			this.dock(pane);
		}
	}

	/**
	 * The inspector shows: the panes that were out are moved out again. One
	 * the browser gives no window for (this is not always a click) goes
	 * back to its dock.
	 */
	show(): void {
		if (this.showing || this.gone) {
			return;
		}
		this.showing = true;
		let changed = false;
		for (const pane of this.wanted) {
			if (
				(this.options.refusal?.() ?? null) === null &&
				this.openWindow(pane)
			) {
				changed = true;
			} else {
				this.wantedPanes.delete(pane);
				changed = true;
			}
		}
		if (changed) {
			this.changed();
		}
	}

	/** the inspector is hidden: its windows close, to open again with it */
	hide(): void {
		if (!this.showing) {
			return;
		}
		this.showing = false;
		let changed = false;
		for (const pane of this.out) {
			changed = this.closeWindow(pane) || changed;
		}
		if (changed) {
			this.changed();
		}
	}

	/**
	 * Look for windows that were closed without telling: a pane whose
	 * window is gone goes back to its dock.
	 */
	sweep(): void {
		for (const pane of this.out) {
			if (this.open.get(pane)?.view.closed === true) {
				this.dock(pane);
			}
		}
	}

	/** close every window, and stop listening: the inspector is going */
	destroy(): void {
		if (this.gone) {
			return;
		}
		this.hide();
		this.gone = true;
		globalThis.removeEventListener("pagehide", this.leave);
		this.forgetListeners();
	}

	/**
	 * The page is going away, for good or to be loaded again: what its
	 * `pagehide` calls. A window is left for a moment, for the next load of
	 * the page to take over under its name; nobody coming for it, it closes
	 * itself. Without `linger`, the windows close at once.
	 */
	readonly leave = (): void => {
		const token = departure();
		const wait = this.options.lingerFor ?? LINGER;
		for (const pane of this.out) {
			const popout = this.open.get(pane);
			if (popout === undefined) {
				continue;
			}
			this.remember(pane, popout.view);
			for (const stop of popout.stops) {
				stop();
			}
			this.open.delete(pane);
			if (!(this.options.linger === true && linger(popout.view, token, wait))) {
				popout.view.close();
			}
		}
		this.showing = false;
	};

	private fail(reason: string): void {
		this.trouble = reason;
		this.changed();
	}

	// Open the window of a pane, or take over the one a load of before
	// left, and get its document ready to be drawn in.
	private openWindow(pane: InspectorPane): boolean {
		const size = DEFAULT_SIZES[pane];
		const place = this.places[pane];
		const features = [
			"popup=yes",
			`width=${String(Math.round(place?.width ?? size.width))}`,
			`height=${String(Math.round(place?.height ?? size.height))}`,
		];
		if (place !== undefined) {
			features.push(
				`left=${String(Math.round(place.x))}`,
				`top=${String(Math.round(place.y))}`,
			);
		}
		let view: Window | null;
		try {
			view = globalThis.open("", popoutName(pane), features.join(","));
			if (view !== null) {
				prepare(view, pane);
			}
		} catch {
			// a frame that may open nothing, or a window of another origin
			// under that name: no window to draw in
			view = null;
		}
		if (view === null) {
			return false;
		}
		const opened = view;
		const closed = (): void => {
			// closed by its own cross: the pane goes back where it was
			if (this.open.get(pane)?.view === opened) {
				this.remember(pane, opened);
				this.dock(pane);
			}
		};
		const resized = (): void => {
			this.remember(pane, opened);
		};
		opened.addEventListener("pagehide", closed);
		opened.addEventListener("resize", resized);
		const stops = [
			() => {
				opened.removeEventListener("pagehide", closed);
				opened.removeEventListener("resize", resized);
			},
		];
		const stopListening = this.options.onWindow?.(opened);
		if (stopListening !== undefined) {
			stops.push(stopListening);
		}
		this.open.set(pane, { view: opened, stops });
		return true;
	}

	// close the window of a pane: whether it had one
	private closeWindow(pane: InspectorPane): boolean {
		const popout = this.open.get(pane);
		if (popout === undefined) {
			return false;
		}
		this.open.delete(pane);
		for (const stop of popout.stops) {
			stop();
		}
		this.remember(pane, popout.view);
		try {
			popout.view.close();
		} catch {
			// gone already
		}
		return true;
	}

	// keep where a window is, for the next time its pane is moved out
	private remember(pane: InspectorPane, view: Window): void {
		try {
			if (view.closed || view.innerWidth <= 0 || view.innerHeight <= 0) {
				return;
			}
			this.places[pane] = {
				x: view.screenX,
				y: view.screenY,
				width: view.innerWidth,
				height: view.innerHeight,
			};
			this.options.storage?.save(this.places);
		} catch {
			// a window that tells nothing of itself any more
		}
	}
}

// Get the document of a window ready for a pane: its title, the
// inspector's style sheet, and the root class the style applies under.
// Also for a window taken over, which held another load's pane.
function prepare(view: Window, pane: InspectorPane): void {
	const page = view.document;
	page.title = `${PANE_TITLES[pane]} · melonJS Inspector`;
	installTheme(page);
	page.body.replaceChildren();
	page.body.className = "mji mji-popout";
	// claimed: it no longer waits for a page to come back
	Reflect.set(view, LEFT, 0);
}

/** the name a window keeps what it waits for under */
const LEFT = "__melonjsInspectorLeft";

// Leave a window open for the next load of the page, and have it close
// itself when none takes it over. The page that opened it will be gone by
// then, with everything it could have run: the window is given the code as
// text, to run on its own. A page that allows no such thing (its content
// security policy) cannot leave a window behind: false, and it is closed.
function linger(view: Window, token: number, wait: number): boolean {
	try {
		Reflect.set(view, LEFT, token);
		view.setTimeout(
			`if (window.${LEFT} === ${String(token)}) { window.close(); }`,
			wait,
		);
		// refused without a word where text may not be run: asked outright
		const probe = (
			view as unknown as { Function: FunctionConstructor }
		).Function("return 1");
		return probe() === 1;
	} catch {
		return false;
	}
}
