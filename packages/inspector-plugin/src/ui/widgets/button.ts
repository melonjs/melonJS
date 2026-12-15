import { el } from "./dom.ts";

/** how a button is made */
export interface ButtonOptions {
	/** its classes, after `mji-button` */
	className?: string;
	/** what is written on it */
	text?: string;
	/** what it says when the pointer rests on it */
	title?: string;
	/**
	 * What it is called for someone who cannot see it: for a button of one
	 * sign (`✕`, `+`), whose text says nothing read aloud.
	 */
	label?: string;
	onClick: () => void;
}

/**
 * A button of the inspector. Once clicked it gives the keyboard back: the
 * keys that follow are the game's and the view's, not the button's.
 * @param options - what it shows and does
 * @returns the button
 */
export function button(options: ButtonOptions): HTMLButtonElement {
	const node = el(
		"button",
		options.className === undefined
			? "mji-button"
			: `mji-button ${options.className}`,
		options.text,
	);
	node.type = "button";
	if (options.title !== undefined) {
		node.title = options.title;
	}
	if (options.label !== undefined) {
		node.setAttribute("aria-label", options.label);
	}
	node.addEventListener("click", () => {
		options.onClick();
		node.blur();
	});
	return node;
}

/**
 * Show a button as held down, or not: one that turns something on and off.
 * @param node - the button
 * @param pressed - whether what it turns on is on
 */
export function setPressed(node: HTMLElement, pressed: boolean): void {
	node.setAttribute("aria-pressed", String(pressed));
}
