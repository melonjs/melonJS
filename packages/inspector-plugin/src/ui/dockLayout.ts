import { el } from "./dom.ts";

/** a dock, by the side of the window it is on */
export type DockSide = "scene" | "inspector";

/** the narrowest and the widest a dock goes, in CSS pixels */
const MIN_WIDTH = 180;
const MAX_WIDTH = 640;
/** the height of the row of tabs over the sheet of a narrow screen */
export const SHEET_TABS_HEIGHT = 36;
/** how much of a narrow screen's height the sheet takes */
const SHEET_SHARE = 0.42;
/** where the layout is kept from one visit to the next */
const STORAGE_KEY = "melonjs-inspector-layout";

interface DockState {
	width: number;
	collapsed: boolean;
}

type Layout = Record<DockSide, DockState>;

/**
 * Where the two docks are, and how much room they take.
 *
 * On a wide screen, one on each side of the game: dragged from the edge
 * between a dock and the game, hidden and shown from the toolbar, and
 * remembered. On a narrow one (a phone), where two docks would cover the
 * game, they share a sheet under it, one at a time behind a row of tabs,
 * as mobile editors lay theirs.
 *
 * It sets the sizes the style sheet reads, and tells its owner when the
 * room left for the game has changed.
 */
export class DockLayout {
	private readonly root: HTMLElement;
	private readonly docks: Record<DockSide, HTMLElement>;
	private readonly handles: Record<DockSide, HTMLElement>;
	private readonly onChange: () => void;
	private readonly layout: Layout;
	private dragging: { side: DockSide; pointerId: number } | null = null;
	/** whether the screen is too narrow for a dock on each side */
	private compact = false;
	/** on a narrow screen: the dock the sheet shows, and whether it is up */
	private sheetTab: DockSide = "scene";
	private sheetUp = true;
	private readonly tabs: HTMLElement;
	private readonly tabButtons: Record<DockSide, HTMLButtonElement>;
	private readonly sheetToggle: HTMLButtonElement;

	/**
	 * @param root - the inspector's root element, which carries the widths
	 * @param docks - the two docks
	 * @param defaults - their widths when nothing was remembered
	 * @param onChange - called when a dock was resized, hidden or shown
	 */
	constructor(
		root: HTMLElement,
		docks: Record<DockSide, HTMLElement>,
		defaults: Record<DockSide, number>,
		onChange: () => void,
	) {
		this.root = root;
		this.docks = docks;
		this.onChange = onChange;
		this.layout = {
			scene: { width: defaults.scene, collapsed: false },
			inspector: { width: defaults.inspector, collapsed: false },
		};
		this.restore();
		this.handles = {
			scene: this.handle("scene"),
			inspector: this.handle("inspector"),
		};
		this.tabs = el("div", "mji-sheet-tabs");
		this.tabButtons = {
			scene: this.tab("scene", "Scene"),
			inspector: this.tab("inspector", "Inspector"),
		};
		this.sheetToggle = el("button", "mji-button mji-sheet-toggle");
		this.sheetToggle.type = "button";
		this.sheetToggle.title = "Lower or raise the panel";
		this.sheetToggle.addEventListener("click", () => {
			this.sheetUp = !this.sheetUp;
			this.changed();
		});
		this.tabs.append(
			this.tabButtons.scene,
			this.tabButtons.inspector,
			el("span", "mji-spacer"),
			this.sheetToggle,
		);
		root.append(this.handles.scene, this.handles.inspector, this.tabs);
		this.apply();
	}

	/** whether the docks share a sheet under the game: a narrow screen */
	get isCompact(): boolean {
		return this.compact;
	}

	/**
	 * Lay the docks out for a narrow screen, or for a wide one.
	 * @param compact - true for the sheet under the game
	 */
	setCompact(compact: boolean): void {
		if (compact !== this.compact) {
			this.compact = compact;
			this.root.classList.toggle("mji-compact", compact);
			this.apply();
			this.onChange();
		}
	}

	/**
	 * On a narrow screen, bring a dock to the front of the sheet, and raise
	 * the sheet. Does nothing on a wide one, where both docks show.
	 * @param side - the dock
	 */
	showTab(side: DockSide): void {
		if (this.compact && (this.sheetTab !== side || !this.sheetUp)) {
			this.sheetTab = side;
			this.sheetUp = true;
			this.changed();
		}
	}

	/** the room taken under the game, in CSS pixels: the sheet and its tabs */
	bottom(): number {
		if (!this.compact) {
			return 0;
		}
		return SHEET_TABS_HEIGHT + (this.sheetUp ? this.sheetHeight() : 0);
	}

	/** the room each dock takes beside the game, in CSS pixels */
	widths(): Record<DockSide, number> {
		if (this.compact) {
			return { scene: 0, inspector: 0 };
		}
		return {
			scene: this.layout.scene.collapsed ? 0 : this.layout.scene.width,
			inspector: this.layout.inspector.collapsed
				? 0
				: this.layout.inspector.width,
		};
	}

	/**
	 * Whether a dock is showing.
	 * @param side - the dock
	 */
	isShowing(side: DockSide): boolean {
		return !this.layout[side].collapsed;
	}

	/**
	 * Hide a dock that is showing, show one that is hidden.
	 * @param side - the dock
	 */
	toggle(side: DockSide): void {
		this.layout[side].collapsed = !this.layout[side].collapsed;
		this.changed();
	}

	private sheetHeight(): number {
		return Math.round(Math.max(globalThis.innerHeight * SHEET_SHARE, 160));
	}

	private tab(side: DockSide, label: string): HTMLButtonElement {
		const button = el("button", "mji-button mji-sheet-tab", label);
		button.type = "button";
		button.addEventListener("click", () => {
			// the tab in front lowers the sheet, as tapping it again does
			if (this.sheetTab === side && this.sheetUp) {
				this.sheetUp = false;
			} else {
				this.sheetTab = side;
				this.sheetUp = true;
			}
			this.changed();
		});
		return button;
	}

	private handle(side: DockSide): HTMLElement {
		const handle = el("div", `mji-resize mji-resize-${side}`);
		handle.title = "Drag to resize";
		handle.addEventListener("pointerdown", (event) => {
			this.dragging = { side, pointerId: event.pointerId };
			try {
				handle.setPointerCapture(event.pointerId);
			} catch {
				// not a pointer the browser can capture
			}
			event.preventDefault();
		});
		handle.addEventListener("pointermove", (event) => {
			if (this.dragging?.pointerId !== event.pointerId) {
				return;
			}
			// the scene dock is measured from the left, the other from the right
			const width =
				side === "scene"
					? event.clientX
					: globalThis.innerWidth - event.clientX;
			this.layout[side].width = Math.min(
				Math.max(width, MIN_WIDTH),
				Math.min(MAX_WIDTH, globalThis.innerWidth * 0.45),
			);
			this.changed();
		});
		const release = (event: PointerEvent): void => {
			if (this.dragging?.pointerId === event.pointerId) {
				this.dragging = null;
			}
		};
		handle.addEventListener("pointerup", release);
		handle.addEventListener("pointercancel", release);
		return handle;
	}

	private changed(): void {
		this.apply();
		this.save();
		this.onChange();
	}

	// the widths the style sheet lays the docks, the bars and the gizmo out by
	private apply(): void {
		const widths = this.widths();
		this.root.style.setProperty(
			"--mji-scene-width",
			`${String(widths.scene)}px`,
		);
		this.root.style.setProperty(
			"--mji-inspector-width",
			`${String(widths.inspector)}px`,
		);
		const style = this.root.style;
		style.setProperty("--mji-bottom", `${String(this.bottom())}px`);
		style.setProperty("--mji-sheet-height", `${String(this.sheetHeight())}px`);
		// where the row of tabs sits: on the sheet, or at the foot of the
		// screen once the sheet is lowered
		style.setProperty(
			"--mji-tabs-bottom",
			`${String(this.sheetUp ? this.sheetHeight() : 0)}px`,
		);
		this.tabs.hidden = !this.compact;
		for (const side of ["scene", "inspector"] as const) {
			const front = this.sheetTab === side && this.sheetUp;
			const collapsed = this.compact ? !front : this.layout[side].collapsed;
			this.docks[side].hidden = collapsed;
			this.handles[side].hidden = collapsed || this.compact;
			this.tabButtons[side].setAttribute("aria-pressed", String(front));
		}
		this.sheetToggle.textContent = this.sheetUp ? "▾" : "▴";
	}

	private save(): void {
		try {
			globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.layout));
		} catch {
			// no storage here: the layout lasts as long as the page
		}
	}

	private restore(): void {
		try {
			const saved: unknown = JSON.parse(
				globalThis.localStorage.getItem(STORAGE_KEY) ?? "null",
			);
			if (typeof saved !== "object" || saved === null) {
				return;
			}
			for (const side of ["scene", "inspector"] as const) {
				const state = (saved as Partial<Record<DockSide, Partial<DockState>>>)[
					side
				];
				if (typeof state?.width === "number") {
					this.layout[side].width = Math.min(
						Math.max(state.width, MIN_WIDTH),
						MAX_WIDTH,
					);
				}
				if (typeof state?.collapsed === "boolean") {
					this.layout[side].collapsed = state.collapsed;
				}
			}
		} catch {
			// nothing remembered, or nothing readable: the defaults stand
		}
	}
}
