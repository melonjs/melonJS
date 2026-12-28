export interface Pool<T extends object, A extends unknown[]> {
	get(...args: A): T;
	release(object: T): void;
	purge(): void;
	size(): number;
	used(): number;
}

export interface CreatePoolOptions<T extends object, A extends unknown[]> {
	instance: T;
	// spelled out rather than naming the two aliases above: those are
	// internal, and a public interface must not reference a type a consumer
	// cannot see
	reset?: ((...args: A) => void) | undefined;
	release?: (() => void) | undefined;
}

// Pool registry for centralized access via getPool/getTotalPoolSize
const pools: Record<string, Pool<any, any[]>> = {};

/**
 * Register a pool instance to the pool registry.
 *
 * Public because `pool.js` re-exports it. Marked internal it was stripped
 * from the declarations while that re-export kept naming it, which left the
 * public `pool` module exporting something no longer declared.
 * @param key - the name this pool is reachable by
 * @param pool - the pool instance to register under it
 */
export const registerPool = (key: string, pool: Pool<any, any[]>) => {
	pools[key] = pool;
};

/**
 * @ignore
 * @internal
 */
export const getRegisteredPools = () => pools;

/** lent out, or never given back */
const OUT = 0;
/** waiting in its pool */
const IDLE = 1;
/** dropped by its pool: see `purge` */
const PURGED = 2;

/**
 * What a pool knows of an object it built, kept on the object itself.
 *
 * On the object, so that an object lent out and dropped is collected with it:
 * a pool that listed what it lent kept all of it for the life of the page.
 * And read as a property, about ten times faster than from a `WeakMap`.
 */
interface PoolRecord {
	/** the object, which tells it from one that merely inherits this record */
	readonly instance: object;
	readonly pool: Pool<any, any[]>;
	readonly reset: ((...args: any[]) => void) | undefined;
	readonly release: (() => void) | undefined;
	state: typeof OUT | typeof IDLE | typeof PURGED;
}

/**
 * The record `createPool` leaves on everything it builds.
 *
 * It answers "which pool owns this object", which is the question a GENERIC
 * caller has to ask: `Container#removeChildNow` holds a child and has no idea
 * what it is. A per-class check cannot answer it, because two pools can exist
 * for one class and releasing to the wrong one silently corrupts both.
 * @internal
 * @ignore
 */
export interface Poolable {
	/**
	 * the record of the pool that created this object, if any
	 * @internal
	 * @ignore
	 */
	poolable?: PoolRecord;
}

/**
 * The record of an object, or `undefined` for one no pool built.
 * @param instance - the object
 * @returns its record
 */
const recordOf = (instance: object): PoolRecord | undefined => {
	const record = (instance as Poolable).poolable;
	return record?.instance === instance ? record : undefined;
};

/**
 * How many times each object has been handed back to its pool by
 * {@link releaseToOwningPool}, i.e. by leaving the world.
 *
 * A pooled renderable is never destroyed: leaving the world sends it back to
 * its pool, and the next `get` lends the same object out as something new.
 * So a holder of a reference cannot tell "still the object I was given" from
 * "recycled since" by looking at it, and asking whether it is parked is not
 * enough either: a bullet pool lends the object out again within the frame.
 * The count only grows, so a holder notes it once and compares.
 *
 * Counted here rather than in `Pool#release`, which the math and particle
 * pools call at a far higher rate for objects no one holds this way.
 */
const recycled = new WeakMap<object, number>();

/**
 * How many times a container has handed an object back to the pool that
 * built it, by removing it from the world without `keepalive`.
 *
 * `0` for an object no pool built or never removed. Compare a value noted
 * earlier with the current one to tell whether it was recycled in between.
 * @param instance - the object to ask about
 * @returns the number of times it was recycled
 * @internal
 * @ignore
 */
export const timesRecycled = (instance: object): number => {
	return recycled.get(instance) ?? 0;
};

/**
 * Hand an object back to whichever pool created it.
 *
 * Returns false for anything a pool did not build, which is the signal a
 * caller needs to fall back to destroying it instead.
 * @param instance - the object to release
 * @returns true if a pool took it back
 * @internal
 * @ignore
 */
export const releaseToOwningPool = (instance: object): boolean => {
	const record = recordOf(instance);
	if (record === undefined) {
		return false;
	}
	// leaving the world for its pool: whoever still holds it is done with it
	recycled.set(instance, timesRecycled(instance) + 1);
	// already back in its pool, when a game released it itself before its
	// container dropped it: not to be released twice, nor destroyed
	if (record.state === OUT) {
		record.pool.release(instance);
	}
	return true;
};

export const createPool = <T extends object, A extends unknown[]>(
	options: (...args: A) => CreatePoolOptions<T, A>,
): Pool<T, A> => {
	// the idle objects, a queue: the one idle the longest is lent first, at
	// `head`, so that whoever wrongly kept an object it gave back has it change
	// under them as late as possible
	let idle: (T | undefined)[] = [];
	let head = 0;
	let inUse = 0;

	const takeIdle = (): T => {
		if (head === idle.length - 1) {
			// the last one. Popped, so the array keeps its room: `length = 0`
			// gives it up, and a pool that lends one object over and over
			// would allocate it again each time
			const last = idle.pop() as T;
			if (head > 0) {
				idle = [];
				head = 0;
			}
			return last;
		}
		const first = idle[head] as T;
		idle[head++] = undefined;
		if (head >= 1024 && head * 2 >= idle.length) {
			// the half in front is empty: close up, now and then
			idle = idle.slice(head);
			head = 0;
		}
		return first;
	};

	const pool: Pool<T, A> = {
		/**
		 * get an instance from the pool
		 * @param args The arguments for creating the instance.
		 */
		get: (...args) => {
			if (head < idle.length) {
				const instance = takeIdle();
				const record = (instance as Poolable).poolable as PoolRecord;
				record.state = OUT;
				record.reset?.(...args);
				inUse++;
				return instance;
			}
			const { instance, reset, release } = options(...args);
			const record: PoolRecord = {
				instance,
				pool,
				reset: reset as PoolRecord["reset"],
				release,
				state: OUT,
			};
			// NON-ENUMERABLE, which is not a detail: as a plain property it
			// joins `Object.keys`, `JSON.stringify`, console output and every
			// deep-equality comparison
			Object.defineProperty(instance, "poolable", {
				value: record,
				enumerable: false,
				writable: true,
				configurable: true,
			});
			inUse++;
			return instance;
		},
		/**
		 * release an object back to the pool
		 * @param instance The object to release.
		 */
		release: (instance: T) => {
			const record = recordOf(instance);
			// Only an instance this pool CREATED can be recycled: a foreign one
			// has no `reset`, and came back out carrying its previous owner's
			// geometry. `Body#destroy` releases the shapes its body was built
			// from, and those are often hand-constructed (`new Body(r, new
			// Rect(...))`), so this is reached by ordinary game code. Dropping
			// the instance loses nothing: the garbage collector takes it.
			if (record?.pool !== pool || record.state === PURGED) {
				return;
			}
			if (record.state === IDLE) {
				throw new Error("Instance is already in pool.");
			}
			record.release?.();
			record.state = IDLE;
			idle.push(instance);
			inUse--;
		},
		/**
		 * purge the pool: drop every idle instance, so the garbage collector
		 * can take them. Instances still in use are not the pool's to drop:
		 * they stay counted by `used()` and can still be released.
		 */
		purge: () => {
			for (let i = head; i < idle.length; i++) {
				// no longer this pool's: releasing it again is ignored, as for
				// any foreign object
				((idle[i] as Poolable).poolable as PoolRecord).state = PURGED;
			}
			idle = [];
			head = 0;
			// `inUse` is NOT reset: zeroing it here forgot the instances
			// still out, and releasing them afterwards drove `used()` negative
		},
		/**
		 * get the current size of the pool (how many objects are available)
		 */
		size: () => {
			return idle.length - head;
		},
		/**
		 * get the number of objects currently in use
		 */
		used: () => {
			return inUse;
		},
	};

	return pool;
};
