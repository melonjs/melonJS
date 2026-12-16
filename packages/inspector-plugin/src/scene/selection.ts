import type { Renderable } from "melonjs";
import { Store } from "../util/store.ts";

/** told of the renderable now selected, or `null` for none */
export type SelectionListener = (target: Renderable | null) => void;

/**
 * The renderable the inspector is looking at. The one piece of state the
 * docks, the outline and the plugin share: each listens to it, and none
 * knows of the others.
 */
export class Selection extends Store {
	private current: Renderable | null = null;

	/** the selected renderable, or `null` */
	get target(): Renderable | null {
		return this.current;
	}

	/**
	 * Select a renderable, or `null` for none. Listeners are told only when
	 * it changes.
	 * @param target - the renderable to select
	 */
	set(target: Renderable | null): void {
		if (target === this.current) {
			return;
		}
		this.current = target;
		this.changed();
	}

	/**
	 * Listen to selection changes.
	 * @param listener - called with the new selection
	 * @returns a function that stops listening
	 */
	onChange(listener: SelectionListener): () => void {
		return this.subscribe(() => {
			listener(this.current);
		});
	}

	/** drop the selection and every listener */
	destroy(): void {
		this.current = null;
		this.forgetListeners();
	}
}
