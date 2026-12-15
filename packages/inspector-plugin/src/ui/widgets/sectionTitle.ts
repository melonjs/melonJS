import { el } from "./dom.ts";

/**
 * The mark before something that opens and closes.
 * @param open - whether it is open
 */
export function twisty(open: boolean): string {
	return open ? "▾" : "▸";
}

/**
 * The heading of a section that opens and closes: its mark, then its name.
 * Whoever lists the sections listens for the click, and finds which one by
 * `data-section`.
 * @param title - the section's name, as it is shown
 * @param collapsed - whether the section is closed
 * @param key - what `data-section` holds, when it is not the name
 * @returns the heading, to which more can be appended
 */
export function sectionTitle(
	title: string,
	collapsed: boolean,
	key = title,
): HTMLElement {
	const heading = el("div", "mji-group-title");
	heading.dataset.section = key;
	heading.setAttribute("aria-expanded", String(!collapsed));
	heading.append(
		el("span", "mji-twisty", twisty(!collapsed)),
		el("span", "", title),
	);
	return heading;
}

/**
 * The section whose heading a click landed in.
 * @param event - a click
 * @returns what its `data-section` holds, or `undefined` for a click elsewhere
 */
export function sectionOf(event: Event): string | undefined {
	return event.target instanceof Element
		? event.target.closest<HTMLElement>(".mji-group-title")?.dataset.section
		: undefined;
}
