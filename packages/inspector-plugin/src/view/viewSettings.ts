import type { OverlayName } from "../geometry/sceneOverlays.ts";
import { Store } from "../util/store.ts";

/** whether a click on the game selects */
export interface PickSettings {
	/** while the game is paused */
	paused: boolean;
	/** while the game runs */
	running: boolean;
}

/**
 * What is drawn over the game, and who the pointer on it belongs to: the
 * overlays over the whole scene, the outline of the selection, and whether
 * a click on the game selects, while it is paused and while it runs. It keeps
 * them and tells of a change; what draws and what listens to the pointer
 * follow.
 */
export class ViewSettings extends Store {
	private shownOverlays: Readonly<Record<OverlayName, boolean>>;
	private picks: Readonly<PickSettings>;
	private outlines: boolean;

	/**
	 * @param initial - what is on to begin with
	 * @param initial.overlays - which overlays are drawn
	 * @param initial.picking - when a click on the game selects
	 * @param initial.outline - whether the selection is outlined
	 */
	constructor(initial: {
		overlays: Record<OverlayName, boolean>;
		picking: PickSettings;
		outline: boolean;
	}) {
		super();
		this.shownOverlays = { ...initial.overlays };
		this.picks = { ...initial.picking };
		this.outlines = initial.outline;
	}

	/**
	 * Which overlays are drawn over the whole scene. Another object after
	 * each change: two readings that are the same object are the same.
	 */
	get overlays(): Readonly<Record<OverlayName, boolean>> {
		return this.shownOverlays;
	}

	/** when a click on the game selects: otherwise, the pointer is the game's */
	get picking(): Readonly<PickSettings> {
		return this.picks;
	}

	/** whether the selection is outlined over the game */
	get outline(): boolean {
		return this.outlines;
	}

	/**
	 * Draw an overlay over the scene, or stop.
	 * @param name - the overlay
	 * @param show - true to draw it
	 */
	setOverlay(name: OverlayName, show: boolean): void {
		this.shownOverlays = { ...this.shownOverlays, [name]: show };
		this.changed();
	}

	/**
	 * Say who the pointer on the game belongs to.
	 * @param picking - true for the inspector, false for the game: while it
	 * is paused, while it runs, or both; the one left out stays as it is
	 */
	setPicking(picking: Partial<PickSettings>): void {
		this.picks = { ...this.picks, ...picking };
		this.changed();
	}

	/**
	 * Outline the selection over the game, or stop.
	 * @param outline - true to outline it
	 */
	setOutline(outline: boolean): void {
		this.outlines = outline;
		this.changed();
	}
}
