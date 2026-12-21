import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

/**
 * @typedef {object} Declaration
 * @property {string} name - its name
 * @property {string} kind - class, function, const, type, interface, member...
 * @property {string | null} owner - its class or interface, for a member
 * @property {string} file - its declaration file, from the package's root
 * @property {string} signature - how it is declared
 * @property {string} doc - its documentation, as text
 * @property {string | null} deprecated - why and since when, null when it is not
 */

/**
 * @typedef {object} ApiIndex
 * @property {string} version - the melonJS version these are from
 * @property {Map<string, Declaration[]>} top - top-level declarations, by name
 * @property {Map<string, Declaration[]>} members - members, by `Owner.member`
 * @property {Map<string, string>} parents - each class's parent class
 * @property {Map<string, Set<string>>} namespaces - what each namespace (`loader`, `device`) holds
 * @property {Map<string, Set<string>>} namespaceFiles - the files each namespace gathers
 * @property {Map<string, string>} instances - exported instances (`pool`) and their class
 */

/**
 * The installed melonJS of a game: the folder holding it, from the game's
 * folder up.
 * @param {string} dir - the game's folder
 * @returns {{ root: string, version: string } | null}
 */
export function findMelon(dir) {
	for (let at = resolve(dir); ; at = dirname(at)) {
		const pkg = join(at, "node_modules", "melonjs", "package.json");
		if (existsSync(pkg)) {
			return {
				root: dirname(pkg),
				version: String(JSON.parse(readFileSync(pkg, "utf8")).version),
			};
		}
		if (dirname(at) === at) {
			return null;
		}
	}
}

/**
 * A JSDoc comment as text: no stars, links as their names, no HTML breaks.
 * @param {string} comment - the comment, with its delimiters
 * @returns {string}
 */
function docText(comment) {
	return comment
		.trim()
		.replace(/^\/\*\*|\*\/$/g, "")
		.split("\n")
		.map((line) => line.replace(/^\s*\* ?/, ""))
		.join("\n")
		.replace(
			/\{@link\s+([^}\s|]+)(?:\s*\|\s*([^}]+))?\}/g,
			(_, target, label) => label ?? target,
		)
		.replace(/<br\s*\/?>/g, "")
		.trim();
}

/**
 * The @deprecated note of a comment.
 * @param {string} doc - the comment, as text
 * @returns {string | null}
 */
function deprecationOf(doc) {
	const note = /@deprecated\b([\s\S]*?)(?=\n@\w|$)/.exec(doc);
	return note === null
		? null
		: note[1].replace(/\s+/g, " ").trim() || "deprecated";
}

/**
 * Every declaration file under a folder.
 * @param {string} dir - the folder
 * @returns {string[]}
 */
function declarationFiles(dir) {
	return readdirSync(dir).flatMap((name) => {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) {
			return declarationFiles(full);
		}
		return name.endsWith(".d.ts") ? [full] : [];
	});
}

/**
 * The declaration file a module path points at.
 * @param {string} from - the file importing it
 * @param {string} spec - the path, as written
 * @returns {string}
 */
function declarationOf(from, spec) {
	return resolve(dirname(from), spec.replace(/\.(ts|js)$/, "")) + ".d.ts";
}

const TOP =
	/^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(class|function|const|let|var|type|interface|namespace|enum)\s+([\w$]+)/;
const MEMBER =
	/^ {4}(?:(?:readonly|static|protected|public|abstract|declare|get|set|accessor)\s+)*([\w$]+)\??\s*[(:<]/;

/**
 * Index the declarations of an installed melonJS: what `lookup_api` reads,
 * and what `check_game` takes deprecated names from.
 * @param {{ root: string, version: string }} melon - the installed melonJS
 * @returns {ApiIndex}
 */
export function apiIndex(melon) {
	const build = join(melon.root, "build");
	/** @type {ApiIndex} */
	const index = {
		version: melon.version,
		top: new Map(),
		members: new Map(),
		parents: new Map(),
		namespaces: new Map(),
		namespaceFiles: new Map(),
		instances: new Map(),
	};
	const add = (map, key, decl) => {
		const list = map.get(key) ?? [];
		list.push(decl);
		map.set(key, list);
	};
	/** names each file declares or re-exports, for the namespaces */
	const exportsOf = new Map();
	/** the files each file re-exports whole (`export * from`) */
	const starsOf = new Map();

	for (const file of declarationFiles(build)) {
		const lines = readFileSync(file, "utf8").split("\n");
		const rel = relative(melon.root, file);
		const names = new Set();
		exportsOf.set(file, names);
		const stars = [];
		starsOf.set(file, stars);
		let doc = "";
		let inDoc = false;
		let owner = null;
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i];
			const trimmed = line.trim();
			if (trimmed.startsWith("/**")) {
				inDoc = true;
				doc = "";
			}
			if (inDoc) {
				doc += `${line}\n`;
				if (trimmed.endsWith("*/")) {
					inDoc = false;
				}
				continue;
			}
			// re-exports, for the namespaces that gather other files' functions
			const reexport = /^export\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/.exec(
				line,
			);
			const star = /^export\s*\*\s*from\s*["']([^"']+)["']/.exec(line);
			if (star !== null) {
				stars.push(declarationOf(file, star[1]));
			}
			if (reexport !== null) {
				for (const name of reexport[1].split(",")) {
					const [orig, alias] = name.trim().split(/\s+as\s+/);
					if (orig) {
						names.add(alias ?? orig);
					}
				}
			}
			if (line.startsWith("}")) {
				owner = null;
			}
			const top = TOP.exec(line);
			const member = owner === null ? null : MEMBER.exec(line);
			if (top !== null || member !== null) {
				const text = docText(doc);
				let signature = line.trim();
				for (
					let j = i + 1;
					j < lines.length && !/[;{]\s*$/.test(signature) && j < i + 10;
					j++
				) {
					signature += ` ${lines[j].trim()}`;
				}
				/** @type {Declaration} */
				const decl = {
					name: top?.[2] ?? member?.[1] ?? "",
					kind: top?.[1] ?? "member",
					owner: top === null ? owner : null,
					file: rel,
					signature: signature.replace(/\s*\{$/, "").replace(/\s+/g, " "),
					doc: text,
					deprecated: deprecationOf(text),
				};
				if (top !== null) {
					add(index.top, decl.name, decl);
					if (line.startsWith("export")) {
						names.add(decl.name);
					}
					if (decl.kind === "class" || decl.kind === "interface") {
						owner = decl.name;
						const parent = /\bextends\s+([\w$]+)/.exec(line);
						if (parent !== null && decl.kind === "class") {
							index.parents.set(decl.name, parent[1]);
						}
					}
					// a constant whose type is a class: an instance (`pool`)
					const instance =
						/^(?:export\s+)?declare\s+const\s+([\w$]+):\s*([A-Z][\w$]*);/.exec(
							line,
						);
					if (instance !== null) {
						index.instances.set(instance[1], instance[2]);
					}
				} else if (!line.includes("private ")) {
					add(index.members, `${owner}.${decl.name}`, decl);
				}
			}
			if (trimmed !== "") {
				doc = "";
			}
		}
	}

	// the namespaces of the package's entry (`export * as loader from ...`),
	// and the instances it exports under another name (`import pool from ...`)
	const entry = join(build, "index.d.ts");
	if (existsSync(entry)) {
		const text = readFileSync(entry, "utf8");
		for (const [, name, spec] of text.matchAll(
			/(?:export|import)\s+\*\s+as\s+([\w$]+)\s+from\s+["']([^"']+)["']/g,
		)) {
			// the file's names, and those of the files it re-exports whole
			const names = new Set();
			const files = new Set();
			const gather = (file) => {
				if (files.has(relative(melon.root, file))) {
					return;
				}
				files.add(relative(melon.root, file));
				for (const n of exportsOf.get(file) ?? []) {
					names.add(n);
				}
				for (const star of starsOf.get(file) ?? []) {
					gather(star);
				}
			};
			gather(declarationOf(entry, spec));
			index.namespaces.set(name, names);
			index.namespaceFiles.set(name, files);
		}
		for (const [, name, spec] of text.matchAll(
			/import\s+([\w$]+)\s+from\s+["']([^"']+)["']/g,
		)) {
			const file = declarationOf(entry, spec);
			const def = existsSync(file)
				? /export\s+default\s+([\w$]+);/.exec(readFileSync(file, "utf8"))
				: null;
			const type = def === null ? undefined : index.instances.get(def[1]);
			if (type !== undefined) {
				index.instances.set(name, type);
			}
		}
	}
	return index;
}

/**
 * Look a name up: `Application`, `Application.init` or `Application#init`
 * (found on a parent class too), `loader.preload` (a namespace's function),
 * `pool.register` (an exported instance's method).
 * @param {ApiIndex} index - the declarations
 * @param {string} query - the name
 * @returns {Declaration[]}
 */
export function lookup(index, query) {
	const [head, member] = query.trim().replace("#", ".").split(".", 2);
	if (member === undefined) {
		return index.top.get(head) ?? [];
	}
	if (index.namespaces.has(head)) {
		if (!index.namespaces.get(head)?.has(member)) {
			return [];
		}
		// its own declaration, rather than another of the same name
		const all = index.top.get(member) ?? [];
		const files = index.namespaceFiles.get(head) ?? new Set();
		const own = all.filter((decl) => files.has(decl.file));
		return own.length > 0 ? own : all;
	}
	for (
		let owner = index.instances.get(head) ?? head;
		owner !== undefined;
		owner = index.parents.get(owner)
	) {
		const found = index.members.get(`${owner}.${member}`);
		if (found !== undefined) {
			return found;
		}
	}
	return [];
}

/**
 * What a class has: its constructor, its own members, its parent.
 * @param {ApiIndex} index - the declarations
 * @param {string} name - the class
 * @returns {{ constructors: Declaration[], methods: string[], properties: string[], parent: string | null }}
 */
export function classMembers(index, name) {
	const constructors = index.members.get(`${name}.constructor`) ?? [];
	const methods = new Set();
	const properties = new Set();
	for (const [key, decls] of index.members) {
		const [owner, member] = key.split(".");
		if (owner !== name || member === "constructor") {
			continue;
		}
		const signature = decls[0].signature;
		const accessor = /^(?:\w+\s+)*(?:get|set)\s/.test(signature);
		if (
			!accessor &&
			new RegExp(`^(?:[\\w]+\\s+)*${member}\\??\\s*[(<]`).test(signature)
		) {
			methods.add(member);
		} else {
			properties.add(member);
		}
	}
	return {
		constructors,
		methods: [...methods],
		properties: [...properties],
		parent: index.parents.get(name) ?? null,
	};
}

/**
 * Names close to one that was not found, to suggest.
 * @param {ApiIndex} index - the declarations
 * @param {string} query - the name
 * @returns {string[]}
 */
export function suggest(index, query) {
	const word = query.toLowerCase().split(/[.#]/).at(-1) ?? "";
	const all = [
		...index.top.keys(),
		...index.members.keys(),
		...[...index.namespaces].flatMap(([ns, names]) =>
			[...names].map((n) => `${ns}.${n}`),
		),
	];
	const last = (name) => name.toLowerCase().split(".").at(-1) ?? "";
	let close = all.filter((name) => last(name).includes(word));
	// a misspelt name: the names that start as it does
	for (let size = word.length - 1; close.length === 0 && size >= 4; size--) {
		close = all.filter((name) => last(name).startsWith(word.slice(0, size)));
	}
	return [...new Set(close)].sort((a, b) => a.length - b.length).slice(0, 12);
}

/**
 * @typedef {object} DeprecatedUse
 * @property {string} name - how a game writes it: `pool.register`, `TMXTileMap`
 * @property {RegExp} pattern - what finds it in a line
 * @property {string} note - why and since when
 * @property {boolean} certain - false where only the member's name is known
 */

/** member names too common to be told apart from a game's own, without their owner */
const COMMON =
	/^(get|set|add|push|pull|remove|update|draw|init|reset|clear|destroy|create|load|name|type|data|value|depth|normal|width|height)$/;

/**
 * What a game writes when it uses something deprecated: names qualified by
 * their namespace (`device.onReady`) or instance (`pool.register`), imported
 * names, and members with a name of their own.
 * @param {ApiIndex} index - the declarations
 * @returns {DeprecatedUse[]}
 */
export function deprecatedUses(index) {
	/** @type {DeprecatedUse[]} */
	const uses = [];
	const seen = new Set();
	const push = (name, pattern, note, certain) => {
		if (!seen.has(name)) {
			seen.add(name);
			uses.push({ name, pattern, note, certain });
		}
	};
	const exported = new Set(
		[...index.namespaces.values()].flatMap((names) => [...names]),
	);
	for (const [name, decls] of index.top) {
		const decl = decls.find((d) => d.deprecated !== null);
		if (decl === undefined) {
			continue;
		}
		for (const [ns, names] of index.namespaces) {
			if (names.has(name)) {
				push(
					`${ns}.${name}`,
					new RegExp(`\\b${ns}\\.${name}\\b`),
					decl.deprecated ?? "",
					true,
				);
			}
		}
		if (!exported.has(name)) {
			// an import from "melonjs", or `me.Name`
			push(
				name,
				new RegExp(
					`(?:\\bimport\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*["']melonjs["']|\\bme\\.${name}\\b)`,
				),
				decl.deprecated ?? "",
				true,
			);
		}
	}
	for (const [key, decls] of index.members) {
		const decl = decls.find((d) => d.deprecated !== null);
		if (decl === undefined) {
			continue;
		}
		const [owner, member] = key.split(".");
		const instances = [...index.instances]
			.filter(([, type]) => type === owner)
			.map(([n]) => n);
		for (const instance of instances) {
			push(
				`${instance}.${member}`,
				new RegExp(`\\b${instance}\\.${member}\\b`),
				decl.deprecated ?? "",
				true,
			);
		}
		if (
			instances.length === 0 &&
			member.length >= 5 &&
			member !== "constructor" &&
			!COMMON.test(member)
		) {
			push(
				`${owner}#${member}`,
				new RegExp(`\\.${member}\\b(?!\\s*:)`),
				decl.deprecated ?? "",
				false,
			);
		}
	}
	return uses;
}
