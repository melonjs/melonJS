import { appleVendor } from "../system/platform.ts";
import { version } from "../version.ts";

/**
 * The melonJS logo, at the start of the console header: the mark (the green
 * ring and the red m) and the wordmark, in pixels, as `npm create melonjs`
 * draws it in a terminal. A character shows two pixels, one above the other,
 * with the half-block characters, and each run of one colour is styled with
 * `%c`.
 */

type RGB = readonly [number, number, number];
type Pixels = (RGB | null)[][];

const GREEN: RGB = [107, 168, 49];
const RED: RGB = [209, 101, 91];
/** the wordmark: light on a dark console, dark on a light one */
const LIGHT: RGB = [240, 240, 240];
const DARK: RGB = [32, 32, 32];

/** the mark is this many pixels square */
const SIZE = 24;

/**
 * every part of the message: lines a character high, with no gap between
 * them. Menlo first: its block characters fill the line, where the default
 * fixed-width font of a browser often leaves a seam between two lines.
 */
const BASE =
	"font-family:Menlo,Consolas,'DejaVu Sans Mono',monospace;font-size:12px;line-height:1";

/** the address, after the version */
const SITE = "https://melonjs.org";

/** the column the wordmark starts at: three past the mark */
const WORD_AT = SIZE + 3;

/**
 * The mark, from the logo's geometry: the ring with its gap at the top right,
 * the dot in the gap, the m in the middle.
 * @returns its pixels
 */
function drawMark(): Pixels {
	const c = (SIZE - 1) / 2;
	const radius = SIZE / 2 - 1.15;
	const stroke = 1.9;
	const pixels: Pixels = [];
	for (let y = 0; y < SIZE; y++) {
		const row: (RGB | null)[] = [];
		for (let x = 0; x < SIZE; x++) {
			// the angle from 12 o'clock, clockwise
			const angle = ((Math.atan2(x - c, c - y) * 180) / Math.PI + 360) % 360;
			const onRing = Math.abs(Math.hypot(x - c, y - c) - radius) <= stroke / 2;
			row.push(onRing && !(angle > 17 && angle < 54) ? GREEN : null);
		}
		pixels.push(row);
	}
	const dot = (37 * Math.PI) / 180;
	pixels[Math.round(c - radius * Math.cos(dot))][
		Math.round(c + radius * Math.sin(dot))
	] = RED;
	const m = [
		".rrrr..rrrr.",
		"rrrrrrrrrrrr",
		"rr...rr...rr",
		"rr...rr...rr",
		"rr...rr...rr",
		"rr...rr...rr",
	];
	const top = Math.round(c - 2.5);
	m.forEach((line, j) => {
		for (let i = 0; i < line.length; i++) {
			if (line[i] === "r") {
				pixels[top + j][(SIZE - 12) / 2 + i] = RED;
			}
		}
	});
	return pixels;
}

/** the wordmark's letters, rounded as the logo's typeface, eight pixels high */
const GLYPHS: Record<string, string[]> = {
	m: ["", "", ".ww.ww.", "w..w..w", "w..w..w", "w..w..w", "w..w..w"],
	e: ["", "", ".www.", "w...w", "wwwww", "w....", ".www."],
	l: ["w.", "w.", "w.", "w.", "w.", "w.", ".w"],
	o: ["", "", ".www.", "w...w", "w...w", "w...w", ".www."],
	n: ["", "", ".www.", "w...w", "w...w", "w...w", "w...w"],
	J: ["...w", "...w", "...w", "...w", "...w", "w..w", ".ww."],
	S: [".www.", "w...w", "w....", ".www.", "....w", "w...w", ".www."],
};
const WIDTHS: Record<string, number> = {
	m: 7,
	e: 5,
	l: 2,
	o: 5,
	n: 5,
	J: 4,
	S: 5,
};

/**
 * The wordmark, a column apart between letters.
 * @param ink - its colour
 * @returns its pixels
 */
function drawWord(ink: RGB): Pixels {
	const pixels: Pixels = Array.from({ length: 8 }, () => []);
	for (const letter of "melonJS") {
		const glyph = GLYPHS[letter];
		for (let y = 0; y < 8; y++) {
			for (let x = 0; x <= WIDTHS[letter]; x++) {
				pixels[y].push(glyph[y]?.[x] === "w" ? ink : null);
			}
		}
	}
	return pixels;
}

/**
 * A colour, as CSS takes it.
 * @param rgb - the colour
 * @returns it
 */
function css(rgb: RGB): string {
	return `rgb(${rgb.join(",")})`;
}

/**
 * The logo as a console message: the format, with a `%c` before each run of
 * one style, and the styles. The wordmark sits beside the mark, and the
 * version and the address under the wordmark.
 * @param dark - whether the console is dark, which the wordmark is drawn light on
 * @returns what to pass to `console.log`: the format, then the styles
 * @ignore
 * @internal
 */
export function logoMessage(dark: boolean): string[] {
	const mark = drawMark();
	const word = drawWord(dark ? LIGHT : DARK);
	// the wordmark three columns right of the mark, from its ninth row
	const pixels: Pixels = mark.map((row, y) => {
		return [
			...row,
			...Array<null>(WORD_AT - SIZE).fill(null),
			...(word[y - 8] ?? []),
		];
	});
	// the line of characters the version is on
	const caption = 9;

	let format = "";
	const styles: string[] = [];
	let last = "";
	const add = (style: string, text: string) => {
		if (style !== last) {
			format += "%c";
			styles.push(style);
			last = style;
		}
		format += text;
	};
	for (let y = 0; y < pixels.length; y += 2) {
		const top = pixels[y];
		const bottom = pixels[y + 1];
		// up to the last pixel of the line: no trailing spaces
		let end = top.length;
		while (end > 0 && top[end - 1] === null && bottom[end - 1] === null) {
			end--;
		}
		for (let x = 0; x < end; x++) {
			const up = top[x];
			const down = bottom[x];
			if (up === null && down === null) {
				add(BASE, " ");
			} else if (up !== null && up === down) {
				add(`${BASE};color:${css(up)}`, "█");
			} else if (up !== null) {
				add(
					`${BASE};color:${css(up)}${down === null ? "" : `;background:${css(down)}`}`,
					"▀",
				);
			} else if (down !== null) {
				add(`${BASE};color:${css(down)}`, "▄");
			}
		}
		if (y / 2 === caption) {
			// under the wordmark, where it starts
			add(BASE, " ".repeat(WORD_AT - end));
			add(`${BASE};color:#929292`, `v${version} | ${SITE}`);
		}
		if (y + 2 < pixels.length) {
			add(BASE, "\n");
		}
	}
	return [format, ...styles];
}

/**
 * What the console header starts with: the logo, or the version and the
 * address on one line.
 * @param styled - whether the console draws the logo (see {@link drawsLogo})
 * @param [dark] - whether the console is dark, which the wordmark is drawn light on
 * @returns what to pass to `console.log`
 * @ignore
 * @internal
 */
export function bannerArgs(styled: boolean, dark = true): string[] {
	return styled ? logoMessage(dark) : [`melonJS 2 (v${version}) | ${SITE}`];
}

/**
 * Whether the console draws the logo. It does not where it takes no styles
 * (Node.js, nx.js, a worker), and a script that drives the browser
 * (Playwright, Puppeteer) reads the console as text. Safari keeps the text of
 * a message logged before its console is opened, but not the styles: it shows
 * every `%c`, in a font whose characters are not all as wide, which leaves
 * nothing of the logo in line.
 * @param page - whether there is a page
 * @param scripted - whether a script drives the browser
 * @param safari - whether the browser is Safari
 * @returns true where it does
 * @ignore
 * @internal
 */
export function drawsLogo(
	page: boolean,
	scripted: boolean,
	safari: boolean,
): boolean {
	return page && !scripted && !safari;
}

/** whether the banner has been shown on this page */
let shown = false;

/**
 * Show the logo in the console, once a page, or the version and the address
 * where the console would not draw it (see {@link bannerArgs}).
 * @ignore
 * @internal
 */
export function consoleLogo(): void {
	if (shown) {
		return;
	}
	shown = true;
	const styled = drawsLogo(
		typeof globalThis.document !== "undefined",
		globalThis.navigator?.webdriver ?? false,
		appleVendor,
	);
	console.log(
		...bannerArgs(
			styled,
			styled && globalThis.matchMedia("(prefers-color-scheme: dark)").matches,
		),
	);
}
