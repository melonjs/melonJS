import { DockLayout, type DockSide } from "./docks/dockLayout.ts";
import {
	INSPECTOR_WIDTH,
	installTheme,
	SCENE_WIDTH,
	STATUS_HEIGHT,
	TOOLBAR_HEIGHT,
} from "./theme.ts";
import { ViewportFit } from "./viewport/viewportFit.ts";
import { el } from "./widgets/dom.ts";

/** under this width, in CSS pixels, the docks go under the game */
const COMPACT_WIDTH = 760;

/** what the workspace is made of */
export interface WorkspaceOptions {
	/** the canvas the game draws to, shown in the room the rest leaves */
	canvas: HTMLCanvasElement;
	/** the dock on each side of the game */
	docks: Record<DockSide, HTMLElement>;
	/**
	 * Everything laid over the page, the docks included, in the order it is
	 * stacked: the first at the bottom.
	 */
	parts: HTMLElement[];
	/**
	 * The room the panel under the viewport takes, in CSS pixels.
	 * @param compact - whether the screen is a narrow one
	 */
	panelHeight: (compact: boolean) => number;
	/** called when the room left for the game has changed */
	onChange: () => void;
}

/**
 * Where everything is on the page: the element that holds the inspector,
 * the docks on each side of the game (or under it, on a narrow screen), and
 * the game's canvas shown in the room they leave. It knows nothing of what
 * a dock or a bar holds.
 */
export class Workspace {
	/** where the docks are, and how much room they take */
	readonly layout: DockLayout;
	private readonly root: HTMLElement;
	private readonly fit: ViewportFit;
	private readonly panelHeight: (compact: boolean) => number;

	/** @param options - what to lay out */
	constructor(options: WorkspaceOptions) {
		installTheme();
		this.panelHeight = options.panelHeight;
		this.fit = new ViewportFit(options.canvas);
		this.root = el("div", "mji");
		this.root.hidden = true;
		this.root.append(...options.parts);
		this.layout = new DockLayout(
			this.root,
			options.docks,
			{ scene: SCENE_WIDTH, inspector: INSPECTOR_WIDTH },
			options.onChange,
		);
		// on <html>, not in the body: the engine watches the body for changes
		// to resize the canvas, and the docks are none of its business
		document.documentElement.appendChild(this.root);
	}

	/**
	 * Show the game between the docks, under the toolbar: when the
	 * inspector opens, and again when the window, the canvas or a dock
	 * changes size.
	 */
	show(): void {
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
	}

	/** hide everything, and put the canvas back where the page has it */
	hide(): void {
		this.root.hidden = true;
		this.fit.restore();
	}

	/** take everything off the page */
	destroy(): void {
		this.hide();
		this.root.remove();
	}
}
