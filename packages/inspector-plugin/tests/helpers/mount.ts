import type { ReactNode } from "react";
import { UiRoot } from "../../src/ui/root.tsx";

/** a part of the inspector drawn on its own, in the page */
export interface Mounted {
	/** the element it is drawn in */
	element: HTMLElement;
	/** take it off the page */
	unmount: () => void;
}

/**
 * Draw a component on its own, as the plugin draws the whole inspector:
 * what a store changes is on the page when the change returns.
 * @param tree - what to draw
 * @param className - the class of the element it is drawn in: the dock it
 * would be in
 * @returns the element, and how to take it away
 */
export function mount(tree: ReactNode, className = ""): Mounted {
	const element = document.createElement("div");
	element.className = className;
	document.body.append(element);
	const root = new UiRoot(element, tree);
	return {
		element,
		unmount: () => {
			root.destroy();
			element.remove();
		},
	};
}
