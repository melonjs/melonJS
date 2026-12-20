import { formatValue } from "../util/format.ts";
import { read } from "../util/read.ts";

/**
 * A value as a query sends it: a number, a string or a boolean as it is,
 * anything else written as the Inspector dock writes it, and `null` for
 * nothing there.
 * @category Inspector
 */
export type QueryValue = number | string | boolean | null;

/**
 * What became of a value a query was asked to change:
 * {@link InspectorQuery.set}.
 * @category Inspector
 */
export interface QuerySetOutcome {
	/** whether the value was changed */
	set: boolean;
	/** the value before, `null` when it was not read */
	before: QueryValue;
	/** the value after, read again: the same as `before` when not changed */
	after: QueryValue;
	/** why it was not changed; `null` when it was */
	error: string | null;
}

// the object a dotted path leads to, one key at a time: `undefined` past
// anything that holds no keys
function follow(target: unknown, keys: string[]): unknown {
	let value = target;
	for (const key of keys) {
		if (
			value === null ||
			(typeof value !== "object" && typeof value !== "function")
		) {
			return undefined;
		}
		value = read(value, key);
	}
	return value;
}

// a value as a query sends it
function plain(value: unknown): QueryValue {
	if (value === null || value === undefined || typeof value === "function") {
		return null;
	}
	if (
		typeof value === "number" ||
		typeof value === "string" ||
		typeof value === "boolean"
	) {
		return value;
	}
	return formatValue(value);
}

/**
 * The value at a dotted path of an object: `"pos.y"`, `"body.vel.x"`,
 * `"alpha"`.
 * @param target - the object
 * @param path - the keys, joined by dots
 * @returns the value as a query sends it, or `null` when there is none
 */
export function readPath(target: object, path: string): QueryValue {
	return plain(follow(target, path.split(".")));
}

/**
 * Change the value at a dotted path of an object, as an assignment in the
 * game's code does: only a property that is there already, and only to a
 * value of the kind it holds, a number, a string or a boolean.
 * @param target - the object
 * @param path - the keys, joined by dots
 * @param value - the new value
 * @returns what became of it
 */
export function writePath(
	target: object,
	path: string,
	value: unknown,
): QuerySetOutcome {
	const refuse = (before: QueryValue, error: string): QuerySetOutcome => ({
		set: false,
		before,
		after: before,
		error,
	});
	const keys = path.split(".");
	const key = keys.pop() ?? "";
	const owner = follow(target, keys);
	if (
		key === "" ||
		owner === null ||
		(typeof owner !== "object" && typeof owner !== "function")
	) {
		return refuse(null, `There is no ${path} on it.`);
	}
	if (!(key in owner)) {
		return refuse(
			null,
			`There is no ${path} on it: only a value it has can be changed.`,
		);
	}
	const current: unknown = read(owner, key);
	const before = plain(current);
	const kind = typeof current;
	if (kind !== "number" && kind !== "string" && kind !== "boolean") {
		return refuse(
			before,
			`${path} holds ${current === null ? "null" : `a ${kind}`}: only a number, a string or a boolean can be changed.`,
		);
	}
	if (typeof value !== kind) {
		return refuse(before, `${path} is a ${kind}: give a ${kind}.`);
	}
	if (kind === "number" && !Number.isFinite(value)) {
		return refuse(before, `${path} takes a finite number.`);
	}
	try {
		Reflect.set(owner, key, value);
	} catch (error) {
		return refuse(
			before,
			error instanceof Error ? error.message : String(error),
		);
	}
	return { set: true, before, after: readPath(target, path), error: null };
}
