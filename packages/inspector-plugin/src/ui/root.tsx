import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { onSettle } from "../util/store.ts";

// Draw now what the stores changed. React draws a moment after a change by
// default; the inspector's calls are synchronous (`inspector.select(node)`,
// then the page is read), so each change to a store ends here.
function drawNow(): void {
	flushSync(() => {});
}

/** how many roots there are: one an inspector */
let roots = 0;
let stopSettling: (() => void) | null = null;

/**
 * The React tree of one inspector, in the element it is given. The one
 * place where React is started and stopped, and where a change to a store
 * is drawn at once.
 */
export class UiRoot {
	private readonly root: Root;
	private mounted = true;

	/**
	 * @param container - the element to draw in
	 * @param tree - what to draw
	 */
	constructor(container: HTMLElement, tree: ReactNode) {
		this.root = createRoot(container);
		if (roots++ === 0) {
			stopSettling = onSettle(drawNow);
		}
		flushSync(() => {
			this.root.render(tree);
		});
	}

	/** take the tree off the page, and stop drawing */
	destroy(): void {
		if (!this.mounted) {
			return;
		}
		this.mounted = false;
		flushSync(() => {
			this.root.unmount();
		});
		if (--roots === 0) {
			stopSettling?.();
			stopSettling = null;
		}
	}
}
