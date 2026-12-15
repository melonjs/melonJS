import type { Renderable } from "melonjs";

/**
 * A section of the Inspector dock that is more than rows of values: a
 * preview, a source. The dock gives it a title to open and close it by, and
 * asks it at each refresh whether the selection has anything for it.
 */
export interface DockWidget {
	/** the section's title */
	readonly title: string;
	/** the section it comes after, by title; the first ones when not shown */
	readonly after: string;
	readonly element: HTMLElement;
	/**
	 * Take the selection.
	 * @returns whether it has something to show for it
	 */
	show: (target: Renderable | null) => boolean;
	/** draw what it shows again */
	refresh: () => void;
	/** let go of what it holds */
	destroy: () => void;
}
