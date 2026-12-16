/**
 * Read a field by name, from an object whose class may not declare it: a
 * physics body differs with the adapter, a game's renderable has its own, a
 * level's data is the editor's.
 * @param target - the object to read
 * @param key - the field's name
 * @returns its value, or `undefined` when there is no such object or field
 */
export function read(target: object | null | undefined, key: string): unknown {
	return target === null || target === undefined
		? undefined
		: (target as Record<string, unknown>)[key];
}

/**
 * @param value - anything
 * @returns it when it is an object, `undefined` otherwise
 */
export function asObject(value: unknown): object | undefined {
	return typeof value === "object" && value !== null ? value : undefined;
}

/**
 * @param value - anything
 * @returns it when it is a number that can be shown, `undefined` otherwise
 */
export function asNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value)
		? value
		: undefined;
}

/**
 * @param value - anything
 * @returns it when it is a string with something in it, `undefined` otherwise
 */
export function asText(value: unknown): string | undefined {
	return typeof value === "string" && value !== "" ? value : undefined;
}

type Method = (...args: unknown[]) => unknown;

/**
 * Call a method an object may not have: a level's classes differ with the
 * editor, an engine's with its version. One that throws is one that says
 * nothing.
 * @param target - the object
 * @param name - the method's name
 * @param args - what to call it with
 * @returns what it returned, or `undefined` when there is no such method or
 * it threw
 */
export function call(
	target: object | null | undefined,
	name: string,
	...args: unknown[]
): unknown {
	const method = read(target, name);
	if (typeof method !== "function") {
		return undefined;
	}
	try {
		return (method as Method).apply(target, args);
	} catch {
		return undefined;
	}
}

/**
 * The names of the things in a list, on one line.
 * @param list - a list of objects, or anything else
 * @param key - the field that names each
 * @returns the names that are text, joined, or `undefined` when there is none
 */
export function namesOf(list: unknown, key = "name"): string | undefined {
	if (!Array.isArray(list)) {
		return undefined;
	}
	const names = list
		.map((item) => asText(read(asObject(item), key)))
		.filter((name) => name !== undefined);
	return names.length === 0 ? undefined : names.join(", ");
}
