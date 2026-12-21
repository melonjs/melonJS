import process from "node:process";

/**
 * Where the output goes while it is collected (an MCP tool call, whose
 * stdout is the protocol), null when it goes to the terminal.
 * @type {string[] | null}
 */
let collected = null;

/**
 * Whether the output is a terminal: not collected, and stdout a TTY.
 * @returns {boolean}
 */
export function isTerminal() {
	return collected === null && process.stdout.isTTY === true;
}

/**
 * Print, on stdout or into what is collected.
 * @param {string} text - what
 */
export function write(text) {
	if (collected === null) {
		process.stdout.write(text);
	} else {
		collected.push(text);
	}
}

/**
 * Print an error, on stderr or into what is collected.
 * @param {string} text - what
 */
export function writeError(text) {
	if (collected === null) {
		process.stderr.write(text);
	} else {
		collected.push(text);
	}
}

/**
 * Run a command with its output collected rather than printed, without
 * colours or spinners.
 * @param {() => Promise<number>} command - the command
 * @returns {Promise<{ code: number, text: string }>} its exit code and output
 */
export async function collect(command) {
	const before = collected;
	collected = [];
	try {
		const code = await command();
		return { code, text: collected.join("") };
	} finally {
		collected = before;
	}
}

/**
 * Whether the output takes colours: a terminal, without NO_COLOR.
 * @returns {boolean}
 */
export function hasColor() {
	return (
		isTerminal() && !("NO_COLOR" in process.env) && process.env.TERM !== "dumb"
	);
}

/**
 * How many colours the terminal shows: 1 (none), 4 (16), 8 (256) or 24 (all).
 * @returns {number}
 */
export function colorDepth() {
	if (!hasColor()) {
		return 1;
	}
	return process.stdout.getColorDepth();
}

/**
 * @param {string} code - an SGR code
 * @returns {(text: string | number) => string}
 */
const sgr = (code) => (text) =>
	hasColor() ? `\x1b[${code}m${String(text)}\x1b[0m` : String(text);

export const bold = sgr("1");
export const dim = sgr("2");
export const red = sgr("31");
export const green = sgr("32");
export const yellow = sgr("33");
export const cyan = sgr("36");

/** what a step that worked, failed or was left out starts with */
export const mark = {
	ok: () => green("✔"),
	fail: () => red("✖"),
	skip: () => dim("–"),
};

/**
 * A line that turns while something runs, then says how it ended. Outside a
 * terminal only the end is printed.
 * @param {string} text - what runs
 * @returns {{ succeed: (text?: string) => void, fail: (text?: string) => void, skip: (text?: string) => void }}
 */
export function spinner(text) {
	const live = isTerminal();
	let timer;
	const end = (sign) => (final) => {
		clearInterval(timer);
		if (live) {
			write("\r\x1b[2K");
		}
		write(`  ${sign} ${final ?? text}\n`);
	};
	if (live) {
		const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
		let i = 0;
		const draw = () => {
			write(`\r  ${cyan(frames[i++ % frames.length])} ${text}`);
		};
		draw();
		timer = setInterval(draw, 80);
	}
	return {
		succeed: end(mark.ok()),
		fail: end(mark.fail()),
		skip: end(mark.skip()),
	};
}
