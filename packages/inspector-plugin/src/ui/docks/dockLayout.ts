import { Store } from "../../util/store.ts";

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
 * It keeps the sizes and tells whoever listens when the room left for the
 * game has changed; the workspace gives them to the style sheet, and
 * components draw the handles and the tabs.
 */
export class DockLayout extends Store {
	private readonly layout: Layout;
	/** whether the screen is too narrow for a dock on each side */
	private compact = false;
	/** on a narrow screen: the dock the sheet shows, and whether it is up */
	private sheetTab: DockSide = "scene";
	private sheetUp = true;
	/** the docks that hold nothing: every panel of theirs is in a window of its own */
	private readonly vacant = new Set<DockSide>();

	/** @param defaults - the docks' widths when nothing was remembered */
	constructor(defaults: Record<DockSide, number>) {
		super();
		this.layout = {
			scene: { width: defaults.scene, collapsed: false },
			inspector: { width: defaults.inspector, collapsed: false },
		};
		this.restore();
	}

	/** whether the docks share a sheet under the game: a narrow screen */
	get isCompact(): boolean {
		return this.compact;
	}

	/** on a narrow screen, whether the sheet is up */
	get isSheetUp(): boolean {
		return this.sheetUp;
	}

	/**
	 * Lay the docks out for a narrow screen, or for a wide one.
	 * @param compact - true for the sheet under the game
	 */
	setCompact(compact: boolean): void {
		if (compact !== this.compact) {
			this.compact = compact;
			this.changed();
		}
	}

	/**
	 * Say that a dock holds nothing, or something again: with every panel
	 * of its own moved to a window, it takes no room beside the game.
	 * @param side - the dock
	 * @param vacant - true when nothing is left in it
	 */
	setVacant(side: DockSide, vacant: boolean): void {
		if (vacant !== this.vacant.has(side)) {
			if (vacant) {
				this.vacant.add(side);
			} else {
				this.vacant.delete(side);
			}
			this.changed();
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
			this.settled();
		}
	}

	/**
	 * A tab of the sheet was tapped: the one in front lowers the sheet, as
	 * tapping it again raises it; another comes to the front.
	 * @param side - the dock of the tab
	 */
	tapTab(side: DockSide): void {
		if (this.sheetTab === side && this.sheetUp) {
			this.sheetUp = false;
		} else {
			this.sheetTab = side;
			this.sheetUp = true;
		}
		this.settled();
	}

	/** lower the sheet of a narrow screen, or raise it */
	toggleSheet(): void {
		this.sheetUp = !this.sheetUp;
		this.settled();
	}

	/** lower the sheet of a narrow screen: a panel takes its room */
	lowerSheet(): void {
		if (this.sheetUp) {
			this.sheetUp = false;
			this.changed();
		}
	}

	/**
	 * On a narrow screen, whether a dock is the one in front of a sheet
	 * that is up.
	 * @param side - the dock
	 */
	isFront(side: DockSide): boolean {
		return this.sheetTab === side && this.sheetUp;
	}

	/**
	 * Whether a dock is out of sight: put away from the toolbar, or behind
	 * the other on a narrow screen.
	 * @param side - the dock
	 */
	isHidden(side: DockSide): boolean {
		if (this.compact) {
			return !this.isFront(side);
		}
		return this.layout[side].collapsed || this.vacant.has(side);
	}

	/** the room taken under the game, in CSS pixels: the sheet and its tabs */
	bottom(): number {
		if (!this.compact) {
			return 0;
		}
		return SHEET_TABS_HEIGHT + (this.sheetUp ? this.sheetHeight() : 0);
	}

	/** the height of the sheet of a narrow screen, in CSS pixels */
	sheetHeight(): number {
		return Math.round(Math.max(globalThis.innerHeight * SHEET_SHARE, 160));
	}

	/** the room each dock takes beside the game, in CSS pixels */
	widths(): Record<DockSide, number> {
		if (this.compact) {
			return { scene: 0, inspector: 0 };
		}
		return {
			scene: this.isHidden("scene") ? 0 : this.layout.scene.width,
			inspector: this.isHidden("inspector") ? 0 : this.layout.inspector.width,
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
		this.settled();
	}

	/**
	 * Give a dock the width its edge was dragged to.
	 * @param side - the dock
	 * @param clientX - where the pointer is, across the window
	 */
	resize(side: DockSide, clientX: number): void {
		// the scene dock is measured from the left, the other from the right
		const width = side === "scene" ? clientX : globalThis.innerWidth - clientX;
		this.layout[side].width = Math.min(
			Math.max(width, MIN_WIDTH),
			Math.min(MAX_WIDTH, globalThis.innerWidth * 0.45),
		);
		this.settled();
	}

	// the layout is another: keep it for the next visit, and tell of it
	private settled(): void {
		this.save();
		this.changed();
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
