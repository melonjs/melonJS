import process from "node:process";
import { colorDepth, dim } from "./term.js";

// The melonJS logo in terminal pixels: a character cell shows two pixels, one
// above the other, with the half-block characters. The mark is drawn from the
// logo's geometry, as measured on its SVG: the green ring with its gap at the
// top right, the red dot in the gap, the red m at the centre.

const GREEN = [107, 168, 49];
const RED = [209, 101, 91];
const WHITE = [240, 240, 240];

/** the mark, N x N pixels */
const N = 24;

function drawMark() {
	const c = (N - 1) / 2;
	const radius = N / 2 - 1.15;
	const stroke = 1.9;
	const pixels = [];
	for (let y = 0; y < N; y++) {
		const row = [];
		for (let x = 0; x < N; x++) {
			// the angle from 12 o'clock, clockwise
			const angle = ((Math.atan2(x - c, c - y) * 180) / Math.PI + 360) % 360;
			const onRing = Math.abs(Math.hypot(x - c, y - c) - radius) <= stroke / 2;
			row.push(onRing && !(angle > 17 && angle < 54) ? GREEN : null);
		}
		pixels.push(row);
	}
	// the dot, on the ring, in the gap
	const dot = (37 * Math.PI) / 180;
	pixels[Math.round(c - radius * Math.cos(dot))][
		Math.round(c + radius * Math.sin(dot))
	] = RED;
	// the m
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
		[...line].forEach((p, i) => {
			if (p === "r") {
				pixels[top + j][(N - 12) / 2 + i] = RED;
			}
		});
	});
	return pixels;
}

// the wordmark, rounded as the logo's typeface
const GLYPHS = {
	m: ["", "", ".ww.ww.", "w..w..w", "w..w..w", "w..w..w", "w..w..w"],
	e: ["", "", ".www.", "w...w", "wwwww", "w....", ".www."],
	l: ["w.", "w.", "w.", "w.", "w.", "w.", ".w"],
	o: ["", "", ".www.", "w...w", "w...w", "w...w", ".www."],
	n: ["", "", ".www.", "w...w", "w...w", "w...w", "w...w"],
	J: ["...w", "...w", "...w", "...w", "...w", "w..w", ".ww."],
	S: [".www.", "w...w", "w....", ".www.", "....w", "w...w", ".www."],
};
const WIDTHS = { m: 7, e: 5, l: 2, o: 5, n: 5, J: 4, S: 5 };

function drawWord() {
	const pixels = Array.from({ length: 8 }, () => []);
	for (const letter of "melonJS") {
		const glyph = GLYPHS[letter];
		for (let y = 0; y < 8; y++) {
			for (let x = 0; x <= WIDTHS[letter]; x++) {
				pixels[y].push(glyph[y]?.[x] === "w" ? WHITE : null);
			}
		}
	}
	return pixels;
}

/**
 * A colour as the terminal can show it.
 * @param {number[]} rgb - the colour
 * @param {boolean} back - as the background, else as the text
 * @param {number} depth - the terminal's colour depth
 * @returns {string} the escape sequence, empty without colours
 */
function color([r, g, b], back, depth) {
	if (depth >= 24) {
		return `\x1b[${back ? 48 : 38};2;${r};${g};${b}m`;
	}
	if (depth >= 8) {
		const level = (v) => Math.round((v / 255) * 5);
		const index = 16 + 36 * level(r) + 6 * level(g) + level(b);
		return `\x1b[${back ? 48 : 38};5;${index}m`;
	}
	if (depth >= 4) {
		const base = r > 200 && g > 200 ? 7 : g > r ? 2 : 1;
		return `\x1b[${(back ? 40 : 30) + base}m`;
	}
	return "";
}

/**
 * Pixels as lines of text, two rows of pixels to a line.
 * @param {(number[] | null)[][]} pixels - the pixels, null where empty
 * @param {number} depth - the terminal's colour depth
 * @returns {string[]}
 */
function toLines(pixels, depth) {
	const reset = depth > 1 ? "\x1b[0m" : "";
	const lines = [];
	for (let y = 0; y < pixels.length; y += 2) {
		let line = "";
		for (let x = 0; x < pixels[y].length; x++) {
			const up = pixels[y][x];
			const down = pixels[y + 1]?.[x] ?? null;
			if (up === null && down === null) {
				line += " ";
			} else if (up === down) {
				line += `${color(up, false, depth)}█${reset}`;
			} else if (up !== null && down !== null) {
				line += `${color(up, false, depth)}${color(down, true, depth)}▀${reset}`;
			} else {
				line += `${color(up ?? down, false, depth)}${up ? "▀" : "▄"}${reset}`;
			}
		}
		lines.push(line);
	}
	return lines;
}

/**
 * The logo, the wordmark beside the mark, and a line under the wordmark.
 * @param {string} caption - the line under the wordmark
 * @returns {string} the logo, or the wordmark alone on a narrow terminal
 */
export function logo(caption) {
	const depth = colorDepth();
	const word = toLines(drawWord(), depth);
	if ((process.stdout.columns || 80) < 72) {
		return ["", ...word.map((l) => `  ${l}`), `  ${dim(caption)}`, ""].join(
			"\n",
		);
	}
	const right = new Map([
		[4, word[0]],
		[5, word[1]],
		[6, word[2]],
		[7, word[3]],
		[9, dim(caption)],
	]);
	const lines = toLines(drawMark(), depth).map((line, i) =>
		`  ${line}   ${right.get(i) ?? ""}`.trimEnd(),
	);
	return ["", ...lines, ""].join("\n");
}
