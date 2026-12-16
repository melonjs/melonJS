import type { OverlayName } from "../geometry/sceneOverlays.ts";
import { Store } from "../util/store.ts";

/**
 * What is drawn over the game, and who the pointer on it belongs to: the
 * overlays over the whole scene, the outline of the selection, and whether
 * a click on the game selects. It keeps them and tells of a change; what
 * draws and what listens to the pointer follow.
 */
export class ViewSettings extends Store {
	private shownOverlays: Readonly<Record<OverlayName, boolean>>;
	private picks: boolean;
	private outlines: boolean;

	/**
	 * @param initial - what is on to begin with
	 * @param initial.overlays - which overlays are drawn
	 * @param initial.picking - whether a click on the game selects
	 * @param initial.outline - whether the selection is outlined
	 */
	constructor(initial: {
		overlays: Record<OverlayName, boolean>;
		picking: boolean;
		outline: boolean;
	}) {
		super();
		this.shownOverlays = { ...initial.overlays };
		this.picks = initial.picking;
		this.outlines = initial.outline;
	}

	/**
	 * Which overlays are drawn over the whole scene. Another object after
	 * each change: two readings that are the same object are the same.
	 */
	get overlays(): Readonly<Record<OverlayName, boolean>> {
		return this.shownOverlays;
	}

	/** whether a click on the game selects: off, the pointer is the game's */
	get picking(): boolean {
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
	 * @param picking - true for the inspector, false for the game
	 */
	setPicking(picking: boolean): void {
		this.picks = picking;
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
