import type { InspectorProperty } from "./types.ts";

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

/**
 * A property that reads one field of the renderable.
 * @param label - how the row is named
 * @param key - the field's name
 * @returns the property
 */
export function field(label: string, key: string): InspectorProperty {
	return {
		label,
		get: (target) => read(target, key),
	};
}

/**
 * A property with a value worked out once, when the section is built.
 * @param label - how the row is named
 * @param value - what it shows
 * @returns the property
 */
export function fixed(label: string, value: unknown): InspectorProperty {
	return { label, get: () => value };
}

/** a way to say what one kind of value is, or `undefined` to leave it */
export type Describe = (value: object) => string | undefined;

/** how long a list is written out before it is cut */
const LIST_LENGTH = 120;

// a value an author typed in an editor, on one line
function authoredText(value: unknown, describe?: Describe): string {
	if (value === null || value === undefined) {
		return "none";
	}
	if (
		typeof value === "string" ||
		typeof value === "number" ||
		typeof value === "boolean"
	) {
		return String(value);
	}
	if (typeof value !== "object") {
		return typeof value;
	}
	if (Array.isArray(value)) {
		if (value.length === 0) {
			return "none";
		}
		const all = value.map((item) => authoredText(item, describe)).join(", ");
		return all.length <= LIST_LENGTH
			? all
			: `${all.slice(0, LIST_LENGTH)}… (${String(value.length)} in all)`;
	}
	const described = describe?.(value);
	if (described !== undefined) {
		return described;
	}
	const text = Object.keys(value)
		.map((key) => `${key}: ${authoredText(read(value, key), describe)}`)
		.join(", ");
	return `{ ${text} }`;
}

/**
 * A value an author gave in an editor, as a row shows it: a list written
 * out, a record with its keys, where the inspector would otherwise only
 * count them.
 * @param value - the value, as the level's file has it
 * @param describe - says what a record is, for those an editor has a name for
 * @returns the value itself when a row shows it well, a line of text otherwise
 */
export function authored(value: unknown, describe?: Describe): unknown {
	return typeof value === "object" && value !== null
		? authoredText(value, describe)
		: value;
}

/**
 * The values an editor's author gave something, one row each, under the name
 * they were given.
 * @param values - the values by name, or nothing
 * @param describe - says what a record is, for those an editor has a name for
 * @returns the rows, in the order they were given
 */
export function customRows(
	values: unknown,
	describe?: Describe,
): InspectorProperty[] {
	const given = asObject(values);
	if (given === undefined) {
		return [];
	}
	return Object.keys(given).map((key) =>
		fixed(key, authored(read(given, key), describe)),
	);
}
