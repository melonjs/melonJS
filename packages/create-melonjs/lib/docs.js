import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { findMelon } from "./api.js";
import { latestVersion } from "./tools.js";

/**
 * @typedef {object} Skill
 * @property {string} name - its name: `melonjs-audio`
 * @property {string} description - when to read it
 * @property {string} text - the guide, without its front matter
 */

/**
 * @typedef {object} Section
 * @property {string} skill - the skill it is in
 * @property {string} heading - its heading, `#` included
 * @property {string} text - its text, its heading included
 */

/** the skills read from the network, by version */
const fetched = new Map();

/**
 * A skill's file, read: its name and description from the front matter.
 * @param {string} file - the SKILL.md text
 * @returns {Skill}
 */
function parseSkill(file) {
	const front = /^---\n([\s\S]*?)\n---\n?/.exec(file);
	const field = (key) => {
		const m = new RegExp(`^${key}:\\s*"?(.*?)"?\\s*$`, "m").exec(
			front?.[1] ?? "",
		);
		return m?.[1] ?? "";
	};
	return {
		name: field("name"),
		description: field("description"),
		text: front === null ? file : file.slice(front[0].length),
	};
}

/**
 * The skills of a game's melonJS: those of the installed version, else those
 * of the latest version on npm, from the jsDelivr CDN.
 * @param {string} dir - the game's folder
 * @returns {Promise<{ skills: Skill[], version: string, from: string }>}
 */
export async function loadSkills(dir) {
	const melon = findMelon(dir);
	if (melon !== null && existsSync(join(melon.root, "skills"))) {
		const base = join(melon.root, "skills");
		const skills = readdirSync(base)
			.filter((name) => existsSync(join(base, name, "SKILL.md")))
			.map((name) =>
				parseSkill(readFileSync(join(base, name, "SKILL.md"), "utf8")),
			);
		return { skills, version: melon.version, from: "installed" };
	}
	const version = await latestVersion("melonjs");
	if (!fetched.has(version)) {
		const listing = await fetch(
			`https://data.jsdelivr.com/v1/packages/npm/melonjs@${version}?structure=flat`,
			{
				signal: AbortSignal.timeout(10000),
			},
		);
		if (!listing.ok) {
			throw new Error(
				`jsDelivr answered ${String(listing.status)} for the list of melonJS ${version}'s files`,
			);
		}
		const { files } = await listing.json();
		const paths = files
			.map((f) => f.name)
			.filter((name) => /^\/skills\/[^/]+\/SKILL\.md$/.test(name));
		const texts = await Promise.all(
			paths.map(async (path) => {
				const response = await fetch(
					`https://cdn.jsdelivr.net/npm/melonjs@${version}${path}`,
					{
						signal: AbortSignal.timeout(10000),
					},
				);
				return response.ok ? response.text() : "";
			}),
		);
		fetched.set(version, texts.filter(Boolean).map(parseSkill));
	}
	return { skills: fetched.get(version), version, from: "npm" };
}

/**
 * A skill's sections, each with its heading.
 * @param {Skill} skill - the skill
 * @returns {Section[]}
 */
export function sections(skill) {
	const out = [];
	let current = { skill: skill.name, heading: skill.name, text: "" };
	let fence = false;
	for (const line of skill.text.split("\n")) {
		if (line.startsWith("```")) {
			fence = !fence;
		}
		if (!fence && /^#{1,4}\s/.test(line)) {
			if (current.text.trim() !== "") {
				out.push(current);
			}
			current = { skill: skill.name, heading: line.trim(), text: "" };
		}
		current.text += `${line}\n`;
	}
	if (current.text.trim() !== "") {
		out.push(current);
	}
	return out;
}

/** words that say nothing of what is looked for */
const STOP = new Set(
	"a an the of to in on at for with and or is are be how do does i my me it its this that what when why can between two from by into use using not no".split(
		" ",
	),
);

/**
 * The words of a text, lower case, plurals made singular, common words left out.
 * @param {string} text - the text
 * @returns {string[]}
 */
export function words(text) {
	return (
		text
			.split(/[^A-Za-z0-9_$]+/)
			// `bindKey` is `bindkey`, and `bind` and `key` too
			.flatMap((word) => {
				const parts = word.split(/(?<=[a-z0-9])(?=[A-Z])/);
				return parts.length > 1 ? [word, ...parts] : [word];
			})
			.map((word) => word.toLowerCase())
			.filter((word) => word.length > 1 && !STOP.has(word))
			.map((word) => {
				if (word.length > 4 && word.endsWith("ies")) {
					return `${word.slice(0, -3)}y`;
				}
				if (word.length > 4 && /(ss|x|z|ch|sh)es$/.test(word)) {
					return word.slice(0, -2);
				}
				if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) {
					return word.slice(0, -1);
				}
				return word;
			})
	);
}

/** the sections of each set of skills, indexed once */
const searchIndexes = new WeakMap();

/**
 * The sections of the skills, with their words counted, to search them.
 * @param {Skill[]} skills - the skills
 */
function searchIndex(skills) {
	let index = searchIndexes.get(skills);
	if (index === undefined) {
		const docs = skills.flatMap((skill) =>
			sections(skill).map((section) => {
				// the heading counts three times, the guide's name once
				const tokens = [
					...words(section.heading),
					...words(section.heading),
					...words(section.heading),
					...words(skill.name.replace("melonjs-", "")),
					...words(section.text),
				];
				const tf = new Map();
				for (const token of tokens) {
					tf.set(token, (tf.get(token) ?? 0) + 1);
				}
				return { section, tf, length: tokens.length };
			}),
		);
		const df = new Map();
		for (const doc of docs) {
			for (const token of doc.tf.keys()) {
				df.set(token, (df.get(token) ?? 0) + 1);
			}
		}
		const average =
			docs.reduce((sum, doc) => sum + doc.length, 0) / Math.max(docs.length, 1);
		// each guide's description, which lists what it is for
		const about = new Map(
			skills.map((skill) => [skill.name, new Set(words(skill.description))]),
		);
		index = { docs, df, average, about };
		searchIndexes.set(skills, index);
	}
	return index;
}

/**
 * The sections that answer a question best, ranked by BM25: a word that
 * few sections have counts for more, a long section does not win by its
 * length, and a section with all the words beats one with some.
 * @param {Skill[]} skills - the skills
 * @param {string} query - the question, in words
 * @param {number} limit - how many sections
 * @returns {{ section: Section, score: number, excerpt: string }[]}
 */
export function search(skills, query, limit) {
	const terms = [...new Set(words(query))];
	if (terms.length === 0) {
		return [];
	}
	const { docs, df, average, about } = searchIndex(skills);
	const k1 = 1.2;
	const b = 0.75;
	const found = [];
	for (const doc of docs) {
		let score = 0;
		let matched = 0;
		for (const term of terms) {
			const tf = doc.tf.get(term) ?? 0;
			if (tf === 0) {
				continue;
			}
			matched++;
			const n = df.get(term) ?? 0;
			const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
			score +=
				(idf * tf * (k1 + 1)) /
				(tf + k1 * (1 - b + (b * doc.length) / average));
		}
		if (score > 0) {
			// all the words beat some; the guide made for them beats another
			const described = about.get(doc.section.skill) ?? new Set();
			const forIt = terms.filter((term) => described.has(term)).length;
			score *=
				(0.5 + (0.5 * matched) / terms.length) * (1 + forIt / terms.length);
			found.push({ doc, score });
		}
	}
	return found
		.sort((x, y) => y.score - x.score)
		.slice(0, limit)
		.map(({ doc, score }) => {
			const text = doc.section.text;
			const lower = text.toLowerCase();
			const at = Math.max(
				0,
				Math.min(
					...terms.map((term) => lower.indexOf(term)).filter((i) => i >= 0),
				),
			);
			const excerpt = text
				.slice(Math.max(0, at - 120), at + 280)
				.replace(/\s+/g, " ")
				.trim();
			return { section: doc.section, score, excerpt };
		});
}

/**
 * A section of a skill, found by its heading.
 * @param {Skill} skill - the skill
 * @param {string} heading - words of its heading
 * @returns {string | null} the section and those under it, null when none matches
 */
export function readSection(skill, heading) {
	const wanted = heading.toLowerCase().replace(/^#+\s*/, "");
	const all = sections(skill);
	const title = (s) => s.heading.toLowerCase().replace(/^#+\s*/, "");
	// the heading itself, else one that holds those words
	let at = all.findIndex((s) => title(s) === wanted);
	if (at < 0) {
		at = all.findIndex((s) => title(s).includes(wanted));
	}
	if (at < 0) {
		return null;
	}
	const level = /^#+/.exec(all[at].heading)?.[0].length ?? 1;
	let text = all[at].text;
	for (let i = at + 1; i < all.length; i++) {
		if ((/^#+/.exec(all[i].heading)?.[0].length ?? 1) <= level) {
			break;
		}
		text += all[i].text;
	}
	return text;
}
