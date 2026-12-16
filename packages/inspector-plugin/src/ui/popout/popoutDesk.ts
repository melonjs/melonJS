import type { InspectorPane } from "../../types.ts";
import type { DockLayout } from "../docks/dockLayout.ts";
import type { DockTabs } from "../docks/dockTabs.ts";
import type { BottomPanels } from "../panels/bottomPanels.ts";
import type { Popouts } from "./popouts.ts";

/** what a pane moving out or coming back changes */
export interface PopoutDeskOptions {
	popouts: Popouts;
	layout: DockLayout;
	leftTabs: DockTabs<"Scene" | "Assets">;
	rightTabs: DockTabs<"Inspector" | "Actions">;
	panels: BottomPanels<"profiler" | "events">;
}

/**
 * What a pane moving to a window of its own, or coming back, changes in
 * the rest of the inspector: a dock with nothing left in it gives its room
 * to the game, a panel that left the strip under the viewport closes the
 * strip, and a pane that comes back is brought in front. On a narrow
 * screen, where the docks share a sheet, every pane comes back.
 */
export class PopoutDesk {
	private readonly options: PopoutDeskOptions;
	private readonly stops: (() => void)[];
	/** the panes that were out when last looked at */
	private before: readonly InspectorPane[] = [];

	/** @param options - the windows, and what they change */
	constructor(options: PopoutDeskOptions) {
		this.options = options;
		this.stops = [
			options.popouts.subscribe(() => {
				this.settle();
			}),
			options.layout.subscribe(() => {
				// no room for windows beside a sheet of tabs
				if (options.layout.isCompact && options.popouts.wanted.length > 0) {
					options.popouts.dockAll();
				}
			}),
		];
		this.settle();
	}

	/**
	 * Show a panel under the viewport, or hide it. One that is in a window
	 * of its own is shown there: asking for it brings its window forward,
	 * and hiding it closes its window.
	 * @param name - the panel
	 * @param [show] - true to show it, false to hide it; the other way round
	 * when left out
	 */
	togglePanel(name: "profiler" | "events", show?: boolean): void {
		const { popouts, panels } = this.options;
		const view = popouts.windowOf(name);
		if (view === null) {
			panels.toggle(name, show);
		} else if (show === false) {
			popouts.dock(name);
			panels.toggle(name, false);
		} else {
			view.focus();
		}
	}

	/** stop following the windows */
	destroy(): void {
		for (const stop of this.stops) {
			stop();
		}
	}

	// the panes that are out are others: what is around them follows
	private settle(): void {
		const { popouts, layout, leftTabs, rightTabs, panels } = this.options;
		const out = popouts.out;
		const left = out.filter((pane) => !this.before.includes(pane));
		const back = this.before.filter((pane) => !out.includes(pane));
		this.before = out;
		for (const pane of left) {
			// the strip does not keep the room of a panel that left it
			if (
				(pane === "profiler" || pane === "events") &&
				panels.isShowing(pane)
			) {
				panels.show(null);
			}
		}
		// a pane put back by hand is the one looked at; not those the
		// inspector took back on closing, which go out again with it
		for (const pane of back) {
			if (popouts.wanted.includes(pane)) {
				continue;
			}
			if (pane === "scene") {
				leftTabs.show("Scene");
			} else if (pane === "assets") {
				leftTabs.show("Assets");
			} else if (pane === "inspector") {
				rightTabs.show("Inspector");
			} else if (pane === "actions") {
				rightTabs.show("Actions");
			} else {
				panels.show(pane);
			}
		}
		layout.setVacant(
			"scene",
			popouts.isOut("scene") && popouts.isOut("assets"),
		);
		layout.setVacant(
			"inspector",
			popouts.isOut("inspector") && popouts.isOut("actions"),
		);
	}
}
