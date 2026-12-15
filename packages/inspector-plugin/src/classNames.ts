import * as engine from "melonjs";

/** a class, however it is constructed */
type AnyClass = abstract new (...args: never[]) => object;

const names = new WeakMap<object, string>();
let engineRead = false;

// The engine's own classes, under the names it exports them by: a minified
// build renames `Renderable` to `e`, and its export is still `Renderable`.
function readEngine(): void {
	engineRead = true;
	for (const [name, value] of Object.entries(engine)) {
		if (
			typeof value === "function" &&
			/^[A-Z]/.test(name) &&
			!names.has(value)
		) {
			names.set(value, name);
		}
	}
}

/**
 * Give classes the names the inspector shows them by. A minified build
 * shortens every class name; the engine's own are recovered from what it
 * exports, and a game's are whatever it registers here.
 * @param classes - the classes, keyed by name: `{ Player, Enemy }`
 * @example
 * registerClassNames({ PlayerEntity, CoinEntity, SlimeEnemyEntity });
 */
export function registerClassNames(classes: Record<string, AnyClass>): void {
	for (const [name, value] of Object.entries(classes)) {
		names.set(value, name);
	}
}

/**
 * The name a class was registered under, or the engine exports it by.
 * @param constructor - the class
 * @returns its name, or `undefined` when it was not registered
 */
export function registeredName(constructor: object): string | undefined {
	if (!engineRead) {
		readEngine();
	}
	return names.get(constructor);
}
