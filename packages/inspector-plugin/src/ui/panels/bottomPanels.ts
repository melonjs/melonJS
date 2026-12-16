import { Store } from "../../util/store.ts";
import { PROFILER_HEIGHT } from "../theme.ts";

/**
 * The strip under the viewport, which one panel takes at a time: showing
 * one puts the other away. It keeps which; it knows nothing of what a
 * panel holds.
 */
export class BottomPanels<Name extends string> extends Store {
	private shown: Name | null = null;

	/** the panel that shows, or `null` when the strip is closed */
	get current(): Name | null {
		return this.shown;
	}

	/**
	 * Whether a panel is the one showing.
	 * @param name - the panel
	 */
	isShowing(name: Name): boolean {
		return this.shown === name;
	}

	/**
	 * Show a panel in the strip, or close the strip. Whoever listens is
	 * told each time, also when the panel was already showing: asking for
	 * it again draws it again.
	 * @param wanted - the panel to show, or `null` for none
	 */
	show(wanted: Name | null): void {
		this.shown = wanted;
		this.changed();
	}

	/**
	 * Show a panel, or hide it if it is the one showing.
	 * @param name - the panel
	 * @param show - true to show it, false to hide it; the other way round
	 * when left out
	 */
	toggle(name: Name, show = !this.isShowing(name)): void {
		if (show) {
			this.show(name);
		} else if (this.isShowing(name)) {
			this.show(null);
		}
	}

	/**
	 * The room the strip takes under the viewport, in CSS pixels.
	 * @param compact - on a narrow screen, where a panel is taller: what it
	 * lays side by side is stacked
	 */
	height(compact: boolean): number {
		if (this.shown === null) {
			return 0;
		}
		return compact ? PROFILER_HEIGHT * 2 - 40 : PROFILER_HEIGHT;
	}
}
