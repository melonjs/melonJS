import { appleVendor } from "../system/platform.ts";
import { version } from "../version.ts";

/**
 * The melonJS logo, at the start of the console header: the mark (the green
 * ring and the red m) and the wordmark, in pixels, as `npm create melonjs`
 * draws it in a terminal.
 */

type RGB = readonly [number, number, number];
type Pixels = (RGB | null)[][];

const GREEN: RGB = [107, 168, 49];
const RED: RGB = [209, 101, 91];
const WHITE: RGB = [240, 240, 240];

/**
 * the tile the logo is drawn on, the brand's dark: the white wordmark shows
 * on a light console too, whatever theme the console and the page each have
 */
const TILE = "#202020";

/** the tile's margin around the logo, in pixels of the logo */
const MARGIN = 2;

/** the mark is this many pixels square */
const SIZE = 24;

/**
 * how large a pixel of the logo is drawn, in CSS pixels: wider than tall,
 * as the half-block characters of a terminal draw it
 */
const PIXEL_WIDTH = 7;
const PIXEL_HEIGHT = 6;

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
 * A colour, as SVG and CSS take it.
 * @param rgb - the colour
 * @returns it
 */
function css(rgb: RGB): string {
	return `rgb(${rgb.join(",")})`;
}

/**
 * The logo as a console message: the pixels drawn as an SVG image, the
 * background of a box the size of it, and the version and the address under
 * it, as text. An image, rather than block characters: those are drawn by
 * the console's font, and most fonts leave a seam between two lines, or draw
 * them wider than the other characters.
 * @returns what to pass to `console.log`: the format, then the styles
 * @ignore
 * @internal
 */
export function logoMessage(): string[] {
	const mark = drawMark();
	const word = drawWord(WHITE);
	// the wordmark three columns right of the mark, from its ninth row
	const pixels: Pixels = mark.map((row, y) => {
		return [
			...row,
			...Array<null>(WORD_AT - SIZE).fill(null),
			...(word[y - 8] ?? []),
		];
	});
	const width = Math.max(...pixels.map((row) => row.length)) + 2 * MARGIN;
	const height = pixels.length + 2 * MARGIN;

	// the tile, then one rectangle for each run of a colour along a row
	let rects = `<rect width="${width}" height="${height}" rx="1" fill="${TILE}"/>`;
	pixels.forEach((row, y) => {
		for (let x = 0; x < row.length; ) {
			const color = row[x];
			let run = 1;
			while (x + run < row.length && row[x + run] === color) {
				run++;
			}
			if (color !== null) {
				rects += `<rect x="${x + MARGIN}" y="${y + MARGIN}" width="${run}" height="1" fill="${css(color)}"/>`;
			}
			x += run;
		}
	});
	const w = width * PIXEL_WIDTH;
	const h = height * PIXEL_HEIGHT;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${w}" height="${h}" preserveAspectRatio="none" shape-rendering="crispEdges">${rects}</svg>`;
	// a box the size of the image, from the padding around a space too
	// small to see (a console style takes no width, height or display)
	const image = [
		"font-size:1px",
		`padding:${h / 2}px ${w / 2}px`,
		`background:url("data:image/svg+xml,${encodeURIComponent(svg)}") no-repeat left top / ${w}px ${h}px`,
		"color:transparent",
	].join(";");
	// the version under the wordmark, where it starts
	const caption = `color:#929292;padding-left:${(MARGIN + WORD_AT) * PIXEL_WIDTH}px`;
	return [`%c %c\nv${version} | ${SITE}`, image, caption];
}

/**
 * What the console header starts with: the logo, or the version and the
 * address on one line.
 * @param styled - whether the console draws the logo: false where it takes no
 * styles (Node.js, nx.js, a worker), where it takes no image in a line
 * (Safari), and where a script drives the browser (Playwright, Puppeteer,
 * `navigator.webdriver`) and reads the console as text
 * @returns what to pass to `console.log`
 * @ignore
 * @internal
 */
export function bannerArgs(styled: boolean): string[] {
	return styled ? logoMessage() : [`melonJS 2 (v${version}) | ${SITE}`];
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
	const styled =
		typeof globalThis.document !== "undefined" &&
		!globalThis.navigator.webdriver &&
		!appleVendor;
	console.log(...bannerArgs(styled));
}
