import { Store } from "../../util/store.ts";

/**
 * Which panel of a dock is in front: a dock holds several behind tabs, one
 * showing at a time, as editors stack theirs (a scene tree and a file
 * browser on one side). It keeps the name; a component draws the tabs.
 */
export class DockTabs<Label extends string = string> extends Store {
	/** the names of the panels, as their tabs say them */
	readonly labels: readonly Label[];
	private current = 0;

	/** @param labels - the panels, the first showing */
	constructor(labels: readonly Label[]) {
		super();
		this.labels = labels;
	}

	/** the name of the panel that shows */
	get active(): Label {
		return this.labels[this.current];
	}

	/**
	 * Bring a panel forward.
	 * @param tab - its place among the tabs, or its name
	 */
	show(tab: number | Label): void {
		const index = typeof tab === "number" ? tab : this.labels.indexOf(tab);
		if (index < 0 || index >= this.labels.length || index === this.current) {
			return;
		}
		this.current = index;
		this.changed();
	}
}
