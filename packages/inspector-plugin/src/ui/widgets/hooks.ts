import { useRef, useSyncExternalStore } from "react";
import { Cell, type Store } from "../../util/store.ts";

/**
 * Draw again each time a store changes.
 * @param store - the store
 * @returns the store, to read while drawing
 */
export function useStore<S extends Store>(store: S): S {
	useSyncExternalStore(store.subscribe, store.getSnapshot);
	return store;
}

/**
 * Read one thing out of a store, and draw again only when that thing is
 * another: what keeps a row cheap while the scene is read again a few times
 * a second. A hundred rows listen, each is asked what it shows, and only
 * those whose answer changed are drawn.
 * @param store - the store
 * @param read - what to read; it is compared with `Object.is`, so a
 * string, a number, a boolean, or an object the store keeps as it is
 * @returns what was read
 */
export function useRead<T>(store: Store, read: () => T): T {
	return useSyncExternalStore(store.subscribe, read);
}

/**
 * Read a cell, and draw again when it holds another value.
 * @param cell - the cell
 * @returns what it holds
 */
export function useCell<T>(cell: Cell<T>): T {
	return useSyncExternalStore(cell.subscribe, () => cell.value);
}

/**
 * A value of the component's own, kept in a cell rather than in React's
 * state: a change is on the page when the call that made it returns, as
 * every change to a store is, where React's own state would be drawn a
 * moment later.
 * @param initial - what it holds to begin with
 * @returns the value, and what changes it
 */
export function useLocal<T>(initial: T): [T, (value: T) => void] {
	const ref = useRef<Cell<T> | null>(null);
	ref.current ??= new Cell(initial);
	const cell = ref.current;
	return [
		useCell(cell),
		(value) => {
			cell.set(value);
		},
	];
}
