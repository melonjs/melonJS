import { Store } from "../util/store.ts";
import { DockLayout } from "./docks/dockLayout.ts";
import {
	INSPECTOR_WIDTH,
	installTheme,
	SCENE_WIDTH,
	STATUS_HEIGHT,
	TOOLBAR_HEIGHT,
} from "./theme.ts";
import { ViewportFit } from "./viewport/viewportFit.ts";

/** under this width, in CSS pixels, the docks go under the game */
const COMPACT_WIDTH = 760;

/** what the workspace is made of */
export interface WorkspaceOptions {
	/** the canvas the game draws to, shown in the room the rest leaves */
	canvas: HTMLCanvasElement;
	/**
	 * The room the panel under the viewport takes, in CSS pixels.
	 * @param compact - whether the screen is a narrow one
	 */
	panelHeight: (compact: boolean) => number;
}

/**
 * Where everything is on the page: the element that holds the inspector,
 * how much room the docks take on each side of the game (or under it, on a
 * narrow screen), and the game's canvas shown in the room they leave. It
 * knows nothing of what a dock or a bar holds.
 *
 * The element is the inspector's one foothold in the page, and the game's
 * canvas is the game's own: both are handled here by hand, and what is
 * drawn inside the element is React's. It tells whoever listens each time
 * the game was fitted again: what is drawn to measure is drawn again then.
 */
export class Workspace extends Store {
	/** where the docks are, and how much room they take */
	readonly layout: DockLayout;
	/** the element everything of the inspector is drawn in */
	readonly root: HTMLElement;
	private readonly fit: ViewportFit;
	private readonly panelHeight: (compact: boolean) => number;
	private readonly stopListening: () => void;
	private showing = false;

	/** @param options - what to lay out */
	constructor(options: WorkspaceOptions) {
		super();
		installTheme();
		this.panelHeight = options.panelHeight;
		this.fit = new ViewportFit(options.canvas);
		this.root = document.createElement("div");
		this.root.className = "mji";
		this.root.hidden = true;
		this.layout = new DockLayout({
			scene: SCENE_WIDTH,
			inspector: INSPECTOR_WIDTH,
		});
		this.apply();
		// a dock resized, hidden or shown: the game has another room
		this.stopListening = this.layout.subscribe(() => {
			this.apply();
			if (this.showing) {
				this.show();
			}
		});
		// on <html>, not in the body: the engine watches the body for changes
		// to resize the canvas, and the docks are none of its business
		document.documentElement.appendChild(this.root);
	}

	/** whether the inspector is on the page */
	get isShowing(): boolean {
		return this.showing;
	}

	/**
	 * Show the game between the docks, under the toolbar: when the
	 * inspector opens, and again when the window, the canvas, a dock or the
	 * panel under the viewport changes size.
	 */
	show(): void {
		this.showing = true;
		this.root.hidden = false;
		// too narrow for a dock on each side: they go under the game
		// (the screen's own width too: a phone lays a page that overflows out
		// wider than it is, and shows it smaller)
		this.layout.setCompact(
			Math.min(globalThis.innerWidth, globalThis.screen.width) < COMPACT_WIDTH,
		);
		const widths = this.layout.widths();
		this.fit.apply({
			top: TOOLBAR_HEIGHT,
			left: widths.scene,
			right: widths.inspector,
			bottom:
				this.layout.bottom() +
				STATUS_HEIGHT +
				this.panelHeight(this.layout.isCompact),
		});
		this.changed();
	}

	/** hide everything, and put the canvas back where the page has it */
	hide(): void {
		this.showing = false;
		this.root.hidden = true;
		this.fit.restore();
	}

	/** take everything off the page */
	destroy(): void {
		this.stopListening();
		this.hide();
		this.root.remove();
		this.forgetListeners();
	}

	// the sizes the style sheet lays the docks, the bars and the gizmo out by
	private apply(): void {
		const layout = this.layout;
		const widths = layout.widths();
		const style = this.root.style;
		const sheet = layout.sheetHeight();
		this.root.classList.toggle("mji-compact", layout.isCompact);
		style.setProperty("--mji-scene-width", `${String(widths.scene)}px`);
		style.setProperty("--mji-inspector-width", `${String(widths.inspector)}px`);
		style.setProperty("--mji-bottom", `${String(layout.bottom())}px`);
		style.setProperty("--mji-sheet-height", `${String(sheet)}px`);
		// where the row of tabs sits: on the sheet, or at the foot of the
		// screen once the sheet is lowered
		style.setProperty(
			"--mji-tabs-bottom",
			`${String(layout.isSheetUp ? sheet : 0)}px`,
		);
	}
}
