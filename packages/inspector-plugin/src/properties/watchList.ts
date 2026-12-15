import type { Renderable } from "melonjs";
import type { InspectorProperty } from "../types.ts";

/** one value kept in view: a property of one renderable */
export interface Watch {
	target: Renderable;
	/** the section of the Inspector dock the property is from */
	group: string;
	property: InspectorProperty;
}

/**
 * The values kept in view whatever is selected: a few properties of a few
 * renderables, to read together while the game runs. It holds what is
 * watched and tells whoever listens when that changes; it draws nothing.
 */
export class WatchList {
	private readonly watches: Watch[] = [];
	private readonly listeners = new Set<() => void>();

	/** what is watched, in the order it was added */
	get entries(): readonly Watch[] {
		return this.watches;
	}

	/**
	 * Whether a property of a renderable is watched.
	 * @param target - the renderable
	 * @param group - the section the property is from
	 * @param label - the property's label
	 */
	has(target: Renderable, group: string, label: string): boolean {
		return this.indexOf(target, group, label) !== -1;
	}

	/**
	 * Watch a property of a renderable. Does nothing if it already is.
	 * @param target - the renderable
	 * @param group - the section the property is from
	 * @param property - the property
	 */
	add(target: Renderable, group: string, property: InspectorProperty): void {
		if (!this.has(target, group, property.label)) {
			this.watches.push({ target, group, property });
			this.changed();
		}
	}

	/**
	 * Stop watching a property of a renderable.
	 * @param target - the renderable
	 * @param group - the section the property is from
	 * @param label - the property's label
	 */
	remove(target: Renderable, group: string, label: string): void {
		const index = this.indexOf(target, group, label);
		if (index !== -1) {
			this.watches.splice(index, 1);
			this.changed();
		}
	}

	/**
	 * Watch a property that is not watched, stop watching one that is.
	 * @param target - the renderable
	 * @param group - the section the property is from
	 * @param property - the property
	 */
	toggle(target: Renderable, group: string, property: InspectorProperty): void {
		if (this.has(target, group, property.label)) {
			this.remove(target, group, property.label);
		} else {
			this.add(target, group, property);
		}
	}

	/** stop watching everything */
	clear(): void {
		if (this.watches.length > 0) {
			this.watches.length = 0;
			this.changed();
		}
	}

	/**
	 * Listen to what is watched changing.
	 * @param listener - called after a watch is added or removed
	 * @returns a function that stops listening
	 */
	onChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	private indexOf(target: Renderable, group: string, label: string): number {
		return this.watches.findIndex(
			(watch) =>
				watch.target === target &&
				watch.group === group &&
				watch.property.label === label,
		);
	}

	private changed(): void {
		for (const listener of this.listeners) {
			listener();
		}
	}
}
