/**
 * What the inspector shows, read back from the page as a person reads it.
 */

import { page } from "vitest/browser";

/**
 * @param label - the label of a row of the Inspector dock
 * @returns the value shown beside it, or `undefined` when there is no such row
 */
export function shown(label: string): string | undefined {
	for (const row of document.querySelectorAll(".mji-prop")) {
		if (row.querySelector(".mji-prop-label")?.textContent === label) {
			return row.querySelector(".mji-prop-value")?.textContent ?? "";
		}
	}
	return undefined;
}

/**
 * @returns the titles of the sections the Inspector dock shows for the
 * selection: not the Watch panel over them
 */
export function sections(): string[] {
	return Array.from(
		document.querySelectorAll(".mji-inspector .mji-scroll .mji-group-title"),
	).map((node) => node.textContent.replace(/[▾▸]/, "").trim());
}

/** @returns the names of the rows the Scene dock shows */
export function sceneRows(): string[] {
	return Array.from(document.querySelectorAll(".mji-row .mji-name")).map(
		(node) => node.textContent,
	);
}

/**
 * @returns what the selected row of the Scene dock says its node has, in
 * the words of each mark
 */
export function selectedBadges(): string[] {
	return Array.from(
		document.querySelectorAll<HTMLElement>(
			".mji-scene .mji-row.mji-selected .mji-badge",
		),
	).map((node) => node.title);
}

/**
 * @param selector - where to look
 * @param text - what is written on the button
 * @returns the button, which is expected to be there
 */
export function buttonNamed(selector: string, text: string): HTMLButtonElement {
	const found = Array.from(
		document.querySelectorAll<HTMLButtonElement>(`${selector} button`),
	).find((button) => button.textContent.includes(text));
	if (found === undefined) {
		throw new Error(`no button "${text}" in ${selector}`);
	}
	return found;
}

/**
 * @param ms - how long to wait, in milliseconds
 * @returns a promise for when that time has gone by
 */
export function wait(ms: number): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(resolve, ms);
	});
}

/**
 * A picture of squares side by side, one of each color: a sprite sheet, a
 * tileset.
 * @param colors - the color of each square
 * @param size - the side of a square, in pixels
 * @returns the picture, as a data URL a loader takes
 */
export function colorStrip(colors: string[], size = 16): string {
	const canvas = document.createElement("canvas");
	canvas.width = size * colors.length;
	canvas.height = size;
	const context = canvas.getContext("2d") as CanvasRenderingContext2D;
	colors.forEach((color, i) => {
		context.fillStyle = color;
		context.fillRect(i * size, 0, size, size);
	});
	return canvas.toDataURL();
}

/**
 * Resizes the test page, and waits until what listens to it was told.
 *
 * The page has its new size at once, its `resize` event only comes with a
 * later frame: on a slow machine, much later.
 * @param width - the width to give the page, in CSS pixels
 * @param height - the height to give it
 */
export async function resizePage(width: number, height: number): Promise<void> {
	if (innerWidth === width && innerHeight === height) {
		return;
	}
	const told = new Promise((resolve) => {
		addEventListener("resize", resolve, { once: true });
	});
	await page.viewport(width, height);
	await told;
}
