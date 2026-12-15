import { formatValue, isColor } from "../format.ts";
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

/** the pin of a property row: drawn here, so nothing is downloaded */
export const PIN =
	'<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M10.2 1.6l4.2 4.2-1.3 1.3-.9-.3-2.6 2.6.3 2.6-1.4 1.4-2.7-2.7-3.6 3.6-.7-.7 3.6-3.6L2.4 7.3l1.4-1.4 2.6.3L9 3.6l-.3-.9z"/></svg>';
