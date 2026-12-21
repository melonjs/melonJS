import process from "node:process";
import { createInterface } from "node:readline/promises";
import { bold, cyan, dim, isTerminal, red, write } from "./term.js";

/**
 * Whether questions can be asked: a terminal on both ends.
 * @returns {boolean}
 */
export function canAsk() {
	return process.stdin.isTTY === true && isTerminal();
}

/**
 * Ask one question, and read the answer.
 * @param {string} label - the question
 * @param {string} hint - shown after it, dim
 * @returns {Promise<string>} the answer, trimmed
 */
async function question(label, hint) {
	const rl = createInterface({ input: process.stdin, output: process.stdout });
	// Ctrl-C leaves, saying so, rather than leaving a half-made project
	rl.on("SIGINT", () => {
		rl.close();
		write(`\n  ${dim("Cancelled.")}\n\n`);
		process.exit(130);
	});
	try {
		return (
			await rl.question(`${cyan("?")} ${bold(label)} ${dim(hint)} `)
		).trim();
	} finally {
		rl.close();
	}
}

/**
 * A text answer.
 * @param {string} label - the question
 * @param {object} options - the default answer, and what makes one wrong
 * @param {string} options.initial - the answer to an empty line
 * @param {(answer: string) => string | null} [options.validate] - why an answer is refused, null when it is not
 * @returns {Promise<string>}
 */
export async function text(label, { initial, validate }) {
	for (;;) {
		const answer = (await question(label, `(${initial})`)) || initial;
		const error = validate?.(answer) ?? null;
		if (error === null) {
			return answer;
		}
		write(`  ${red(error)}\n`);
	}
}

/**
 * A yes or no answer.
 * @param {string} label - the question
 * @param {boolean} initial - the answer to an empty line
 * @returns {Promise<boolean>}
 */
export async function confirm(label, initial) {
	for (;;) {
		const answer = (
			await question(label, initial ? "(Y/n)" : "(y/N)")
		).toLowerCase();
		if (answer === "") {
			return initial;
		}
		if (["y", "yes"].includes(answer)) {
			return true;
		}
		if (["n", "no"].includes(answer)) {
			return false;
		}
	}
}

/**
 * One answer among a few, typed: `3d`, `3D` or `3` for "3d".
 * @param {string} label - the question
 * @param {object} options - the answers, and the one an empty line gives
 * @param {string[]} options.choices - the answers, lower case
 * @param {string} options.initial - the answer to an empty line
 * @returns {Promise<string>} one of the choices
 */
export async function choose(label, { choices, initial }) {
	for (;;) {
		const answer = (await question(label, `(${initial})`)).toLowerCase();
		if (answer === "") {
			return initial;
		}
		const found = choices.filter((choice) => choice.startsWith(answer));
		if (found.length === 1) {
			return found[0];
		}
		write(`  ${red(`One of ${choices.join(", ")}`)}\n`);
	}
}
