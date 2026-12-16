import type { Renderable } from "melonjs";
import type { InspectorProperty } from "../types.ts";
import { asObject, read } from "../util/read.ts";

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
/** how deep a record in a record is written out: past it, only that it is one */
const MAX_DEPTH = 4;

// a value an author typed in an editor, on one line
function authoredText(value: unknown, describe?: Describe, depth = 0): string {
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
		if (depth >= MAX_DEPTH) {
			return `${String(value.length)} in all`;
		}
		const all = value
			.map((item) => authoredText(item, describe, depth + 1))
			.join(", ");
		return all.length <= LIST_LENGTH
			? all
			: `${all.slice(0, LIST_LENGTH)}… (${String(value.length)} in all)`;
	}
	const described = describe?.(value);
	if (described !== undefined) {
		return described;
	}
	if (depth >= MAX_DEPTH) {
		return "{…}";
	}
	const text = Object.keys(value)
		.map(
			(key) => `${key}: ${authoredText(read(value, key), describe, depth + 1)}`,
		)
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

/** shown in place of a value whose getter threw */
export const FAILED = "(could not be read)";

/**
 * Read a property of a renderable, whatever its getter does: a game's own
 * may throw on an object it was not written for.
 * @param property - the property
 * @param target - the renderable
 * @returns its value, or {@link FAILED} when it could not be read
 */
export function readValue(
	property: InspectorProperty,
	target: Renderable,
): unknown {
	try {
		return property.get(target);
	} catch {
		return FAILED;
	}
}
