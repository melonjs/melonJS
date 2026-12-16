import type { Renderable } from "melonjs";
import type { ComponentType } from "react";

/**
 * A section of the Inspector dock that is more than rows of values: a
 * preview, a source. The dock gives it a title to open and close it by,
 * asks it at each refresh whether the selection has anything for it, and
 * draws its `Body` when it has.
 */
export interface DockSection {
	/** the section's title */
	readonly title: string;
	/** the section it comes after, by title; the first ones when not shown */
	readonly after: string;
	/**
	 * What draws it, under its title, while it is open. `hidden` is true
	 * while the dock's filter leaves the section out.
	 */
	readonly Body: ComponentType<{ hidden: boolean }>;
	/**
	 * Take the selection.
	 * @returns whether it has something to show for it
	 */
	show: (target: Renderable | null) => boolean;
	/** read what it shows again */
	refresh: () => void;
	/** let go of what it holds */
	destroy: () => void;
}
