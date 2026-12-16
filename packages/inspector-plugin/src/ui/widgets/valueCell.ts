import { Renderable } from "melonjs";
import { type InnerValue, isExpandable } from "../../properties/references.ts";
import { formatValue, isColor } from "../../util/format.ts";
import { NodePath } from "../../util/nodePath.ts";
import { el } from "./dom.ts";
import { twisty } from "./sectionTitle.ts";

/** what a cell may offer beyond the value's text */
export interface ValueOptions {
	/**
	 * Whether a renderable can be gone to: one that is in the scene. A value
	 * that is one then has a button to select it.
	 */
	canJump?: (target: Renderable) => boolean;
	/**
	 * Whether the values inside a plain object or a list are showing under
	 * the row; left out for a cell that does not open (a watch).
	 */
	expanded?: boolean;
}

// the parts of a path, each but the last something to click
function crumbs(path: NodePath): HTMLElement {
	const line = el("span", "mji-prop-text mji-crumbs");
	path.nodes.forEach((_node, index) => {
		const last = index === path.nodes.length - 1;
		const crumb = el("span", last ? "mji-crumb-here" : "mji-crumb");
		crumb.textContent = path.labels[index] ?? "";
		if (!last) {
			crumb.dataset.crumb = String(index);
			crumb.setAttribute("role", "link");
			crumb.title = `Select ${crumb.textContent}`;
			line.append(crumb, el("span", "mji-crumb-sep", "/"));
		} else {
			line.append(crumb);
		}
	});
	return line;
}

/**
 * Write a value into the cell that shows it, only if what it reads as has
 * changed: a number, a boolean in its color, a color with its swatch, a
 * path with each part to click, a renderable with a button to go to it, a
 * plain object or a list with a mark to open it.
 * @param cell - the cell
 * @param value - the value to show
 * @param options - what the cell offers beyond the text
 * @returns the value as the cell writes it
 */
export function renderValue(
	cell: HTMLElement,
	value: unknown,
	options: ValueOptions = {},
): string {
	const text = formatValue(value);
	const jump = value instanceof Renderable && options.canJump?.(value) === true;
	const opens = options.expanded !== undefined && isExpandable(value);
	// what the cell holds, beyond its text: laid out again when that changes
	const state = `${text}\n${jump ? "j" : ""}${opens ? `o${String(options.expanded)}` : ""}`;
	if (cell.dataset.text === state) {
		return text;
	}
	cell.dataset.text = state;
	cell.title = text;
	if (value instanceof NodePath) {
		cell.replaceChildren(crumbs(value));
		return text;
	}
	const label = el("span", "mji-prop-text", text);
	if (typeof value === "boolean") {
		label.classList.add(value ? "mji-true" : "mji-false");
	}
	const parts: HTMLElement[] = [label];
	if (isColor(value)) {
		const swatch = el("span", "mji-swatch");
		swatch.style.background = value.toHex8();
		parts.unshift(swatch);
	}
	if (opens) {
		const mark = el("span", "mji-expand", twisty(options.expanded === true));
		mark.setAttribute("role", "button");
		mark.setAttribute("aria-expanded", String(options.expanded === true));
		mark.setAttribute("aria-label", "Show what is in it");
		mark.title = "Show what is in it";
		parts.unshift(mark);
	}
	if (jump) {
		const go = el("span", "mji-jump", "→");
		go.setAttribute("role", "button");
		go.setAttribute("aria-label", `Select ${text}`);
		go.title = `Select ${text}`;
		parts.push(go);
	}
	cell.replaceChildren(...parts);
	return text;
}

/**
 * Write the values inside an object under the row that names it, only if
 * they changed: one line each, a name and a value.
 * @param container - what holds the lines
 * @param values - the values, as `innerValues` gives them
 */
export function renderInner(
	container: HTMLElement,
	values: InnerValue[],
): void {
	const state = values.map((value) => value.join("\t")).join("\n");
	if (container.dataset.text === state) {
		return;
	}
	container.dataset.text = state;
	container.replaceChildren(
		...values.map(([name, text]) => {
			const { row, cell } = propertyRow(name, "mji-inner-row");
			cell.title = text;
			cell.append(el("span", "mji-prop-text", text));
			return row;
		}),
	);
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
