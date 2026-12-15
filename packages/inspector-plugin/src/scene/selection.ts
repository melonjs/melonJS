import type { Renderable } from "melonjs";

/** told of the renderable now selected, or `null` for none */
export type SelectionListener = (target: Renderable | null) => void;

/**
 * The renderable the inspector is looking at. The one piece of state the
 * docks, the outline and the plugin share: each listens to it, and none
 * knows of the others.
 */
export class Selection {
	private current: Renderable | null = null;
	private readonly listeners = new Set<SelectionListener>();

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
		for (const listener of this.listeners) {
			listener(target);
		}
	}

	/**
	 * Listen to selection changes.
	 * @param listener - called with the new selection
	 * @returns a function that stops listening
	 */
	onChange(listener: SelectionListener): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	/** drop the selection and every listener */
	destroy(): void {
		this.current = null;
		this.listeners.clear();
	}
}
