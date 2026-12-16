/**
 * State kept outside of what draws it: a store holds something, and tells
 * whoever listens when it changes. Nothing here knows of the page, so what
 * is kept this way is read and changed the same from the docks, from the
 * query API and from a test.
 *
 * What draws listens with `subscribe` and reads with `getSnapshot`, the two
 * functions React's `useSyncExternalStore` asks for.
 */

type Listener = () => void;

/** what is called once the stores have told everyone of a change */
const settlers = new Set<Listener>();
/** how many changes are being told of, one inside the other */
let depth = 0;
/** whether a change was told of since the last time the page was brought up to date */
let unsettled = false;
let settling = false;

// Bring whatever draws the stores up to date, now. A change made while it
// does (an effect that writes to a store) is drawn in the same go.
function settle(): void {
	if (depth > 0 || settling) {
		return;
	}
	settling = true;
	try {
		// more than once only if drawing changed a store again
		for (let pass = 0; unsettled && pass < 8; pass++) {
			unsettled = false;
			for (const settler of settlers) {
				settler();
			}
		}
	} finally {
		settling = false;
	}
}

/**
 * Be called each time the stores have changed and everyone was told: where
 * what draws them brings the page up to date before the change returns to
 * whoever made it, so that `inspector.select(node)` is on the page by the
 * next line.
 * @param settler - called after a change, once for however many stores it touched
 * @returns a function that stops the calls
 */
export function onSettle(settler: Listener): () => void {
	settlers.add(settler);
	return () => {
		settlers.delete(settler);
	};
}

/**
 * Change several stores and have the page brought up to date once, at the
 * end, rather than after each.
 * @param change - what changes them
 * @returns what `change` returned
 */
export function batch<T>(change: () => T): T {
	depth++;
	try {
		return change();
	} finally {
		depth--;
		settle();
	}
}

/**
 * Something that changes, and tells of it. The base of what the inspector
 * keeps: the selection, the watches, the bookmarks, where the docks are.
 */
export class Store {
	private readonly listeners = new Set<Listener>();
	private changes = 0;

	/**
	 * Listen to it changing.
	 * @param listener - called after each change
	 * @returns a function that stops listening
	 */
	readonly subscribe = (listener: Listener): (() => void) => {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	};

	/**
	 * How many times it changed: a value that is another one after every
	 * change, for whoever compares two readings.
	 */
	readonly getSnapshot = (): number => this.changes;

	/** tell everyone it changed */
	protected changed(): void {
		this.changes++;
		if (this.listeners.size === 0) {
			return;
		}
		unsettled = true;
		// what a listener changes in turn is drawn with this change
		batch(() => {
			// a listener may stop listening, or bring another, while told
			for (const listener of Array.from(this.listeners)) {
				if (this.listeners.has(listener)) {
					listener();
				}
			}
		});
	}

	/** let go of everyone listening */
	protected forgetListeners(): void {
		this.listeners.clear();
	}
}

/** A moment that comes again and again: nothing is kept but that it came. */
export class Signal extends Store {
	/** tell everyone it came */
	emit(): void {
		this.changed();
	}
}

/** One value, and whoever wants to know when it is another. */
export class Cell<T> extends Store {
	private current: T;

	/** @param value - what it holds to begin with */
	constructor(value: T) {
		super();
		this.current = value;
	}

	/** what it holds */
	get value(): T {
		return this.current;
	}

	/**
	 * Hold another value. Nobody is told when it is the same one.
	 * @param value - the value
	 */
	set(value: T): void {
		if (!Object.is(value, this.current)) {
			this.current = value;
			this.changed();
		}
	}
}
