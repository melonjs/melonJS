import type { Renderable } from "melonjs";

/**
 * What the inspector has hidden, and what each was before: the one way it
 * changes the game rather than reading it, and only for as long as it is
 * open.
 *
 * A renderable is hidden the engine's own way: put on no visibility layer
 * (`visibilityLayer` 0), which no camera draws, with everything in it. Its
 * opacity is not touched, it is not drawn at all rather than drawn
 * transparent, and it still updates, collides and receives pointer events.
 * It gets its own layers back when shown.
 */
export class Visibility {
	/** the visibility layers each hidden renderable was on */
	private readonly hidden = new Map<Renderable, number>();
	private readonly onChange: () => void;

	/** @param onChange - called when something was hidden or shown */
	constructor(onChange: () => void) {
		this.onChange = onChange;
	}

	/**
	 * Whether the inspector hid a renderable. One the game itself keeps
	 * off every camera is not hidden in this sense, and is not the
	 * inspector's to show.
	 * @param target - the renderable
	 */
	isHidden(target: Renderable): boolean {
		return this.hidden.has(target);
	}

	/**
	 * Hide a renderable, and everything in it.
	 * @param target - the renderable
	 */
	hide(target: Renderable): void {
		if (this.hidden.has(target)) {
			return;
		}
		this.hidden.set(target, target.visibilityLayer);
		target.visibilityLayer = 0;
		this.onChange();
	}

	/**
	 * Show a renderable the inspector hid, as it was.
	 * @param target - the renderable
	 */
	show(target: Renderable): void {
		const layers = this.hidden.get(target);
		if (layers === undefined) {
			return;
		}
		this.hidden.delete(target);
		target.visibilityLayer = layers;
		this.onChange();
	}

	/**
	 * Hide a renderable that shows, show one that is hidden.
	 * @param target - the renderable
	 */
	toggle(target: Renderable): void {
		if (this.hidden.has(target)) {
			this.show(target);
		} else {
			this.hide(target);
		}
	}

	/** show everything the inspector hid: when it closes, or on request */
	showAll(): void {
		if (this.hidden.size === 0) {
			return;
		}
		for (const [target, layers] of this.hidden) {
			target.visibilityLayer = layers;
		}
		this.hidden.clear();
		this.onChange();
	}

	/** how many renderables are hidden */
	get count(): number {
		return this.hidden.size;
	}
}
