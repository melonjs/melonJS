import { Renderable } from "melonjs";
import { formatValue, isBox, isSimple } from "../util/format.ts";
import { read } from "../util/read.ts";

/**
 * What a value that is another object leads to: a renderable to go to, or a
 * few values of its own to read in place. A row would otherwise print its
 * class and stop there.
 */

/** how many values of an object or a list are written out */
export const MOST_ENTRIES = 24;

/** one value inside an object or a list: what it is called, and how it reads */
export type InnerValue = [name: string, value: string];

// an object made with `{}` or a list, not an instance of a class: a class
// has getters, and a graph of others behind it
function isPlain(value: object): boolean {
	if (Array.isArray(value)) {
		return true;
	}
	const prototype: unknown = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

/**
 * Whether a value is an object or a list whose own values can be read in
 * place: a plain one (`{ hp: 3 }`, `[1, 2]`), with something in it. An
 * instance of a class is not: it is shown by its class. Nor is what a row
 * already writes out whole: a point, a box.
 * @param value - any value
 */
export function isExpandable(value: unknown): value is object {
	if (
		typeof value !== "object" ||
		value === null ||
		!isPlain(value) ||
		isSimple(value) ||
		isBox(value)
	) {
		return false;
	}
	return Array.isArray(value) ? value.length > 0 : hasKey(value);
}

// whether an object has a key of its own, without listing them all
function hasKey(value: object): boolean {
	for (const key in value) {
		if (Object.hasOwn(value, key)) {
			return true;
		}
	}
	return false;
}

/**
 * Whether a field of a game's renderable is worth a row though its value
 * does not read on one line: another renderable, to go to, or a plain
 * object or list of simple values, to open.
 * @param value - the field's value
 */
export function isReference(value: unknown): boolean {
	if (value instanceof Renderable) {
		return true;
	}
	if (!isExpandable(value)) {
		return false;
	}
	// only the first few are looked at: a long list is not read through
	// each time the dock refreshes
	let seen = 0;
	for (const key in value) {
		if (!Object.hasOwn(value, key)) {
			continue;
		}
		const inner = read(value, key);
		if (inner !== null && inner !== undefined && !isSimple(inner)) {
			return false;
		}
		if (++seen >= MOST_ENTRIES) {
			break;
		}
	}
	return true;
}

/**
 * The values inside a plain object or a list, one level down and no
 * further: each as a row writes it, so an object in it is named by its class
 * and not walked. A long one is cut, and says how many it left out.
 * @param value - the object or the list
 * @returns its values, the first {@link MOST_ENTRIES} at most
 */
export function innerValues(value: object): InnerValue[] {
	const rows: InnerValue[] = [];
	const add = (name: string, inner: unknown): void => {
		let text: string;
		try {
			text = formatValue(inner);
		} catch {
			text = "?";
		}
		rows.push([name, text]);
	};
	if (Array.isArray(value)) {
		const shown = Math.min(value.length, MOST_ENTRIES);
		for (let index = 0; index < shown; index++) {
			add(String(index), value[index]);
		}
		if (shown < value.length) {
			rows.push(["…", `and ${String(value.length - shown)} more`]);
		}
		return rows;
	}
	for (const key in value) {
		if (!Object.hasOwn(value, key)) {
			continue;
		}
		if (rows.length >= MOST_ENTRIES) {
			// not counted: an object of thousands costs what the first few do
			rows.push(["…", "and more"]);
			break;
		}
		add(key, read(value, key));
	}
	return rows;
}
