import { el } from "./dom.ts";

/**
 * A box to type a filter in. What is typed there stays there: a key pressed
 * in it is not a key of the game, nor one of the inspector's own. Enter and
 * Escape give the keyboard back.
 * @param placeholder - what it says while empty, and what it is called
 * @param onInput - called when what is typed changes
 * @param className - its classes, after `mji-filter`
 * @returns the box
 */
export function filterInput(
	placeholder: string,
	onInput: () => void,
	className = "",
): HTMLInputElement {
	const input = el(
		"input",
		className === "" ? "mji-filter" : `mji-filter ${className}`,
	);
	input.type = "search";
	input.placeholder = placeholder;
	input.setAttribute("aria-label", placeholder);
	input.addEventListener("input", onInput);
	// the engine listens for keys on the window
	input.addEventListener("keydown", (event) => {
		event.stopPropagation();
		// done typing: the keys that follow are the game's and the view's
		if (event.key === "Enter" || event.key === "Escape") {
			input.blur();
		}
	});
	input.addEventListener("keyup", (event) => {
		event.stopPropagation();
	});
	return input;
}
