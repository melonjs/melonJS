import { PROFILER_HEIGHT } from "../theme.ts";

/** a panel that takes the strip under the viewport */
export interface BottomPanel {
	/** whether it is showing */
	readonly showing: boolean;
	/** show it, or hide it */
	setShowing: (show: boolean) => void;
	/** draw it again: after it is shown, or resized */
	render: () => void;
}

/**
 * The strip under the viewport, which one panel takes at a time: showing
 * one puts the other away. It knows nothing of what a panel holds.
 */
export class BottomPanels<Name extends string> {
	private readonly panels: Record<Name, BottomPanel>;
	private readonly onChange: () => void;

	/**
	 * @param panels - the panels, by name
	 * @param onChange - called when another panel, or none, takes the strip
	 */
	constructor(panels: Record<Name, BottomPanel>, onChange: () => void) {
		this.panels = panels;
		this.onChange = onChange;
	}

	/** the panel that shows, or `null` when the strip is closed */
	get current(): Name | null {
		for (const name of Object.keys(this.panels) as Name[]) {
			if (this.panels[name].showing) {
				return name;
			}
		}
		return null;
	}

	/**
	 * Whether a panel is the one showing.
	 * @param name - the panel
	 */
	isShowing(name: Name): boolean {
		return this.panels[name].showing;
	}

	/**
	 * Show a panel in the strip, or close the strip.
	 * @param wanted - the panel to show, or `null` for none
	 * @param quiet - true not to tell of it: while everything is still
	 * being put together
	 */
	show(wanted: Name | null, quiet = false): void {
		for (const name of Object.keys(this.panels) as Name[]) {
			this.panels[name].setShowing(name === wanted);
		}
		if (!quiet) {
			this.onChange();
		}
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

	/** draw the panel that shows again */
	render(): void {
		for (const name of Object.keys(this.panels) as Name[]) {
			this.panels[name].render();
		}
	}

	/**
	 * The room the strip takes under the viewport, in CSS pixels.
	 * @param compact - on a narrow screen, where a panel is taller: what it
	 * lays side by side is stacked
	 */
	height(compact: boolean): number {
		if (this.current === null) {
			return 0;
		}
		return compact ? PROFILER_HEIGHT * 2 - 40 : PROFILER_HEIGHT;
	}
}
