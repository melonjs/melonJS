import { formatValue, isColor } from "../../util/format.ts";
import { el } from "./dom.ts";

/**
 * Write a value into the cell that shows it, only if what it reads as has
 * changed: a number, a boolean in its color, a color with its swatch.
 * @param cell - the cell
 * @param value - the value to show
 */
export function renderValue(cell: HTMLElement, value: unknown): void {
	const text = formatValue(value);
	if (cell.dataset.text === text) {
		return;
	}
	cell.dataset.text = text;
	cell.title = text;
	const label = el("span", "mji-prop-text", text);
	if (typeof value === "boolean") {
		label.classList.add(value ? "mji-true" : "mji-false");
	}
	if (isColor(value)) {
		const swatch = el("span", "mji-swatch");
		swatch.style.background = value.toHex8();
		cell.replaceChildren(swatch, label);
	} else {
		cell.replaceChildren(label);
	}
}

/**
 * A row that names a value and shows it: the label, then the cell
 * {@link renderValue} writes into.
 * @param label - the name of the value, also said when the pointer rests on it
 * @param className - the row's classes, after `mji-prop`
 * @returns the row, with its label and its cell
 */
export function propertyRow(
	label: string,
	className = "",
): { row: HTMLElement; label: HTMLElement; cell: HTMLElement } {
	const row = el(
		"div",
		className === "" ? "mji-prop" : `mji-prop ${className}`,
	);
	const name = el("span", "mji-prop-label", label);
	name.title = label;
	const cell = el("span", "mji-prop-value");
	row.append(name, cell);
	return { row, label: name, cell };
}

/** the pin of a property row: drawn here, so nothing is downloaded */
export const PIN =
	'<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M10.2 1.6l4.2 4.2-1.3 1.3-.9-.3-2.6 2.6.3 2.6-1.4 1.4-2.7-2.7-3.6 3.6-.7-.7 3.6-3.6L2.4 7.3l1.4-1.4 2.6.3L9 3.6l-.3-.9z"/></svg>';
