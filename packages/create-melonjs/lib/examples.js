/**
 * melonJS's examples, read from its repository on GitHub at the release the
 * game has installed: they are not in the npm package.
 */

const REPOSITORY = "melonjs/melonJS";
/** where the examples are, in the repository */
export const EXAMPLES = "packages/examples/src/examples/";
/** where most of their assets are, in the repository */
export const ASSETS = "packages/examples/public/assets/";
/** the examples site, where each one plays */
const SITE = "https://melonjs.github.io/melonJS/examples/";
/** how much code one answer shows before listing the rest */
const BUDGET = 40000;
/** the files that read as text */
const TEXT =
	/\.(ts|tsx|js|mjs|json|tmx|tsj|tmj|tx|fnt|atlas|txt|xml|glsl|frag|vert|wgsl|md|csv|svg|ldtk|gltf|html|css)$/i;
/** the files that are code */
const CODE = /\.(ts|tsx|js|mjs)$/;

/**
 * @typedef {object} Source
 * @property {(ref: string) => Promise<{ path: string, size: number }[] | null>} tree
 *   the files of the repository at a tag or branch, null when it has none of that name
 * @property {(ref: string, path: string) => Promise<string>} text - a file's text
 * @property {(ref: string, path: string) => string} url - where a file can be downloaded
 */

/**
 * @typedef {object} Example
 * @property {string} folder - its folder in `src/examples/`
 * @property {string} slug - its address on the examples site
 * @property {string} title - its name
 * @property {string} description - what it shows
 * @property {string[]} tags - its type (Game, Demo, Tool), then what it uses
 * @property {string} module - the file that starts it
 */

/**
 * The examples as GitHub serves them: the list of files from its API (one
 * call for each release: it allows 60 an hour without a token), the files
 * themselves from raw.githubusercontent.com.
 * @returns {Source}
 */
export function githubSource() {
	const trees = new Map();
	const texts = new Map();
	const url = (ref, path) =>
		`https://raw.githubusercontent.com/${REPOSITORY}/${encodeURIComponent(ref)}/${path.split("/").map(encodeURIComponent).join("/")}`;
	return {
		url,
		async tree(ref) {
			if (!trees.has(ref)) {
				const response = await fetch(
					`https://api.github.com/repos/${REPOSITORY}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
					{
						headers: {
							accept: "application/vnd.github+json",
							"user-agent": "create-melonjs",
						},
						signal: AbortSignal.timeout(15000),
					},
				);
				if (response.status === 404 || response.status === 422) {
					return null;
				}
				if (!response.ok) {
					const reset = Number(response.headers.get("x-ratelimit-reset"));
					if (
						response.headers.get("x-ratelimit-remaining") === "0" &&
						reset > 0
					) {
						const minutes = Math.max(
							1,
							Math.ceil((reset * 1000 - Date.now()) / 60000),
						);
						throw new Error(
							`GitHub's API allows 60 calls an hour without a token, and they are spent: try again in ${String(minutes)} minutes, or read the examples at https://github.com/${REPOSITORY}/tree/master/${EXAMPLES}`,
						);
					}
					throw new Error(
						`GitHub answered ${String(response.status)} for the list of melonJS's files at ${ref}`,
					);
				}
				const { tree } = await response.json();
				trees.set(
					ref,
					tree
						.filter((entry) => entry.type === "blob")
						.map((entry) => ({ path: entry.path, size: entry.size ?? 0 })),
				);
			}
			return trees.get(ref);
		},
		async text(ref, path) {
			const key = `${ref}:${path}`;
			if (!texts.has(key)) {
				const response = await fetch(url(ref, path), {
					signal: AbortSignal.timeout(15000),
				});
				if (!response.ok) {
					throw new Error(
						`GitHub answered ${String(response.status)} for ${path} at ${ref}`,
					);
				}
				texts.set(key, await response.text());
			}
			return texts.get(key);
		},
	};
}

/**
 * The release of the examples: the tag of the game's melonJS, else master.
 * @param {Source} source - where the files are
 * @param {string} version - the game's melonJS version
 * @returns {Promise<{ ref: string, files: { path: string, size: number }[] }>}
 */
export async function release(source, version) {
	if (/^\d+\.\d+\.\d+$/.test(version)) {
		const files = await source.tree(version);
		if (files !== null) {
			return { ref: version, files };
		}
	}
	const files = await source.tree("master");
	if (files === null) {
		throw new Error("GitHub has no master branch of melonJS");
	}
	return { ref: "master", files };
}

/**
 * The examples one `meta.ts` describes: one, or a list of them.
 * @param {string} text - the file
 * @param {string} folder - its folder
 * @returns {Example[]}
 */
export function parseMeta(text, folder) {
	const string = (block, key) => {
		const m = new RegExp(
			`\\b${key}:\\s*(["'\`])((?:\\\\.|(?!\\1)[^\\\\])*)\\1`,
		).exec(block);
		return m === null ? undefined : m[2].replace(/\\(.)/g, "$1");
	};
	// each example's object, from its title to the next one's
	const starts = [...text.matchAll(/\btitle:/g)].map((m) => m.index);
	return starts.map((at, i) => {
		const block = text.slice(at, starts[i + 1] ?? text.length);
		const tags = /\btags:\s*\[([^\]]*)\]/.exec(block);
		return {
			folder,
			title: string(block, "title") ?? folder,
			slug: string(block, "slug") ?? folder,
			description: string(block, "description") ?? "",
			tags:
				tags === null
					? []
					: [...tags[1].matchAll(/["']([^"']+)["']/g)].map((t) => t[1]),
			module: string(block, "module") ?? "",
		};
	});
}

/**
 * The examples at a release, from their `meta.ts`. A folder without one is
 * code that examples share, unless none has one (a release older than 20.20):
 * they are listed by their names then.
 * @param {Source} source - where the files are
 * @param {string} ref - the release
 * @param {{ path: string }[]} files - its files
 * @returns {Promise<Example[]>}
 */
export async function catalog(source, ref, files) {
	const folders = [
		...new Set(
			files
				.filter((f) => f.path.startsWith(EXAMPLES))
				.map((f) => f.path.slice(EXAMPLES.length).split("/"))
				.filter((parts) => parts.length > 1)
				.map((parts) => parts[0]),
		),
	].sort();
	const has = new Set(files.map((f) => f.path));
	const described = folders.some((f) => has.has(`${EXAMPLES}${f}/meta.ts`));
	const lists = await mapLimit(folders, 12, async (folder) => {
		const meta = `${EXAMPLES}${folder}/meta.ts`;
		if (!has.has(meta)) {
			if (described) {
				return [];
			}
			return [
				{
					folder,
					title: folder,
					slug: folder,
					description: "",
					tags: [],
					module: "",
				},
			];
		}
		const entries = parseMeta(await source.text(ref, meta), folder);
		return entries.length > 0 ? entries : [];
	});
	return lists.flat();
}

/**
 * The example a request names: its folder, its address or its title, else
 * the ones that have all its words. A word that is a tag (`2d`, `3d`,
 * `game`, `demo`, `physics`, `tiled`...) has to be one of the example's
 * tags: `2d` is not found in "Box2D", nor `3d` in "Camera3d".
 * @param {Example[]} examples - the examples
 * @param {string} wanted - the request
 * @returns {Example[]} one when it is found, several when the words fit more than one
 */
export function findExample(examples, wanted) {
	const query = wanted.trim().toLowerCase();
	const exact = examples.filter(
		(e) =>
			e.slug.toLowerCase() === query ||
			e.title.toLowerCase() === query ||
			e.folder.toLowerCase() === query,
	);
	if (exact.length > 0) {
		// a folder with several examples is named by the first one's address
		return [exact.find((e) => e.slug.toLowerCase() === query) ?? exact[0]];
	}
	const tagWords = new Set(
		examples.flatMap((e) => e.tags.map((t) => t.toLowerCase())),
	);
	// `games`, `demos`, `platformers` are their tag
	const terms = query
		.split(/[^a-z0-9]+/)
		.filter(Boolean)
		.map((term) =>
			!tagWords.has(term) &&
			term.endsWith("s") &&
			tagWords.has(term.slice(0, -1))
				? term.slice(0, -1)
				: term,
		);
	return examples.filter((e) => {
		const tags = new Set(e.tags.map((t) => t.toLowerCase()));
		const about =
			`${e.folder} ${e.slug} ${e.title} ${e.tags.join(" ")} ${e.description}`.toLowerCase();
		return terms.every((term) =>
			tagWords.has(term) ? tags.has(term) : about.includes(term),
		);
	});
}

/** the groups of the list, in order: what an example is, then in what dimension */
const KINDS = ["Game", "Demo", "Tool"];
const DIMENSIONS = ["2D", "3D"];

/**
 * The list of the examples, under a heading for each kind and dimension:
 * the 2D games, the 3D games, the 2D demos...
 * @param {Example[]} examples - the examples
 * @returns {string[]} lines
 */
export function listing(examples) {
	const groups = new Map();
	for (const kind of KINDS) {
		for (const dimension of DIMENSIONS) {
			groups.set(`${dimension} ${kind.toLowerCase()}s`, []);
		}
	}
	groups.set("Others", []);
	for (const e of examples) {
		const kind = KINDS.find((k) => e.tags.includes(k));
		const dimension = DIMENSIONS.find((d) => e.tags.includes(d));
		const name =
			kind === undefined || dimension === undefined
				? "Others"
				: `${dimension} ${kind.toLowerCase()}s`;
		groups.get(name).push(e);
	}
	const lines = [];
	for (const [name, list] of groups) {
		if (list.length === 0) {
			continue;
		}
		lines.push(`## ${name} (${String(list.length)})`);
		for (const e of list.sort((a, b) => a.title.localeCompare(b.title))) {
			// the heading says its kind and dimension
			const rest = e.tags.filter(
				(t) =>
					name === "Others" || !(KINDS.includes(t) || DIMENSIONS.includes(t)),
			);
			const tags = rest.length > 0 ? ` [${rest.join(", ")}]` : "";
			const about = e.description === "" ? "" : `: ${e.description}`;
			lines.push(`- ${e.slug}: ${e.title}${about}${tags}`);
		}
		lines.push("");
	}
	return lines.slice(0, -1);
}

// the folders beside an example's own that its code imports from, and those
// they import from in turn: what several examples share
async function sharedFolders(source, ref, files, folder) {
	const has = new Set(files.map((f) => f.path));
	const found = [folder];
	for (const from of found) {
		const code = files.filter(
			(f) => f.path.startsWith(`${EXAMPLES}${from}/`) && CODE.test(f.path),
		);
		const texts = await mapLimit(code, 8, (f) => source.text(ref, f.path));
		for (const [, name] of texts
			.join("\n")
			.matchAll(/["'](?:\.\.\/)+([\w-]+)\//g)) {
			const path = `${EXAMPLES}${name}/`;
			if (
				!found.includes(name) &&
				!has.has(`${path}meta.ts`) &&
				files.some((f) => f.path.startsWith(path))
			) {
				found.push(name);
			}
		}
	}
	return found.slice(1);
}

/**
 * An example: what it is, its code (all of it when it fits, else its entry
 * file and what else fits, the rest to read one by one), and its assets.
 * @param {Source} source - where the files are
 * @param {string} ref - the release
 * @param {{ path: string, size: number }[]} files - its files
 * @param {Example} example - the example
 * @returns {Promise<string>}
 */
export async function readExample(source, ref, files, example) {
	const base = `${EXAMPLES}${example.folder}/`;
	const shared = await sharedFolders(source, ref, files, example.folder);
	const own = [
		...files
			.filter((f) => f.path.startsWith(base))
			.map((f) => ({ ...f, name: f.path.slice(base.length) }))
			.filter((f) => f.name !== "meta.ts"),
		...files
			.filter((f) =>
				shared.some((name) => f.path.startsWith(`${EXAMPLES}${name}/`)),
			)
			.map((f) => ({ ...f, name: `../${f.path.slice(EXAMPLES.length)}` })),
	];
	// code, and in an `assets/` folder a `.tsx` is a Tiled tileset
	const code = own
		.filter((f) =>
			f.name.startsWith("assets/") || f.name.includes("/assets/")
				? /\.(ts|js|mjs)$/.test(f.name)
				: CODE.test(f.name),
		)
		.sort(
			(a, b) =>
				Number(b.name === example.module) - Number(a.name === example.module) ||
				a.name.split("/").length - b.name.split("/").length ||
				a.name.localeCompare(b.name),
		);
	const texts = await mapLimit(code, 8, (f) => source.text(ref, f.path));
	// the folders of public/assets/ its code loads from
	const used = new Set(
		texts.flatMap((text) =>
			[...text.matchAll(/\bassets\/([\w.-]+)\//g)].map((m) => m[1]),
		),
	);
	const all = texts.join("\n");
	const assets = [
		// its own files that its code imports (`./assets/x.png?url`)
		...own.filter((f) => !code.includes(f) && all.includes(f.name)),
		...files
			.filter((f) => {
				const name = f.path.slice(ASSETS.length).split("/")[0];
				return f.path.startsWith(ASSETS) && used.has(name);
			})
			.map((f) => ({ ...f, name: f.path.slice("packages/examples/".length) })),
	];
	const size = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;
	const total = code.reduce((sum, f) => sum + f.size, 0);
	const lines = [
		`# ${example.title} (${example.slug}), melonJS ${ref === "master" ? "master" : ref}`,
		...(example.description === "" ? [] : [example.description]),
		...(example.tags.length > 0 ? [`Tags: ${example.tags.join(", ")}`] : []),
		`Source: https://github.com/${REPOSITORY}/tree/${ref}/${base}`,
		`It plays at ${SITE}${example.slug}/`,
		"",
		"It runs in the examples site, so two things differ from a game made by create_game:",
		"- the function given to `createExampleComponent` (from `../utils`) is the game, and the file around it mounts it in the site's React page: in a game, that function's body goes in src/index.ts",
		"- its assets come from the site: from `${import.meta.env.BASE_URL}assets/<name>/` (the repository's packages/examples/public/assets/<name>/), or imported with `?url`: in a game they go in src/data/ and are loaded as `data/...`",
		"Its third-party assets are credited, with their licenses, in packages/examples/LICENSE.md.",
		"",
		`Code: ${String(code.length)} files, ${size(total)}`,
	];
	let shown = 0;
	const later = [];
	const bodies = [];
	code.forEach((f, i) => {
		const text = texts[i];
		if (i === 0 || shown + text.length <= BUDGET) {
			shown += text.length;
			const lang = f.name.endsWith("x")
				? "tsx"
				: f.name.endsWith(".js")
					? "js"
					: "ts";
			bodies.push(`## ${f.name}`, `\`\`\`${lang}`, text.trimEnd(), "```", "");
		} else {
			later.push(f);
		}
	});
	for (const f of code) {
		const marks = [
			...(f.name === example.module ? ["starts it"] : []),
			...(later.includes(f) ? ["read it with `file`"] : []),
		];
		lines.push(
			`- ${f.name} (${size(f.size)}${marks.length > 0 ? `, ${marks.join(", ")}` : ""})`,
		);
	}
	if (assets.length > 0) {
		const texty = assets.filter((f) => TEXT.test(f.name));
		const folders = new Map();
		for (const f of assets.filter((a) => !TEXT.test(a.name))) {
			const folder = f.name.slice(0, f.name.lastIndexOf("/") + 1);
			const kinds = folders.get(folder) ?? [];
			kinds.push(f.name.slice(f.name.lastIndexOf(".") + 1).toLowerCase());
			folders.set(folder, kinds);
		}
		lines.push(
			"",
			`Assets: ${String(assets.length)} files, ${size(assets.reduce((sum, f) => sum + f.size, 0))}; each downloads from ${source.url(ref, "packages/examples/")}<path>, or ${source.url(ref, `${base}`)}<path> for one in the example's folder`,
		);
		if (texty.length > 0) {
			lines.push(
				"Text, which `file` reads (maps, atlases, a font's description):",
				...texty.slice(0, 40).map((f) => `- ${f.name} (${size(f.size)})`),
				...(texty.length > 40
					? [`- and ${String(texty.length - 40)} more`]
					: []),
			);
		}
		if (folders.size > 0) {
			lines.push(
				"The others, by folder:",
				...[...folders].map(
					([folder, kinds]) =>
						`- ${folder === "" ? "./" : folder}: ${String(kinds.length)} (${[...new Set(kinds)].join(", ")})`,
				),
			);
		}
	}
	lines.push("", ...bodies);
	return lines.join("\n").trimEnd();
}

/**
 * One file of an example: its code, an asset of it that is text, or where
 * to download one that is not.
 * @param {Source} source - where the files are
 * @param {string} ref - the release
 * @param {{ path: string, size: number }[]} files - its files
 * @param {Example} example - the example
 * @param {string} name - the file, as read_example lists it
 * @returns {Promise<string>}
 */
export async function readExampleFile(source, ref, files, example, name) {
	const wanted = name.replace(/^\.?\//, "");
	const candidates = [
		`${EXAMPLES}${example.folder}/${wanted}`,
		...(wanted.startsWith("public/assets/")
			? [`packages/examples/${wanted}`]
			: []),
		// what it shares with other examples
		...(wanted.startsWith("../") ? [`${EXAMPLES}${wanted.slice(3)}`] : []),
	];
	const file = files.find((f) => candidates.includes(f.path));
	if (file === undefined) {
		throw new Error(
			`${example.slug} has no file ${name}: read_example({ example: "${example.slug}" }) lists them`,
		);
	}
	if (!TEXT.test(file.path)) {
		return `${wanted} is not text (${(file.size / 1024).toFixed(1)} KB): it downloads from ${source.url(ref, file.path)}`;
	}
	const text = await source.text(ref, file.path);
	const lang = /\.(tsx?|js|mjs|json)$/.exec(file.path)?.[1] ?? "";
	return [
		`## ${example.slug}/${wanted}, melonJS ${ref}`,
		`\`\`\`${lang}`,
		text.trimEnd(),
		"```",
	].join("\n");
}

/**
 * `fn` on each item, `limit` at a time, the results in order.
 * @template T, R
 * @param {T[]} items - the items
 * @param {number} limit - how many at once
 * @param {(item: T) => Promise<R>} fn - what to do with each
 * @returns {Promise<R[]>}
 */
async function mapLimit(items, limit, fn) {
	const results = new Array(items.length);
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const at = next++;
			results[at] = await fn(items[at]);
		}
	};
	await Promise.all(
		Array.from({ length: Math.min(limit, items.length) }, worker),
	);
	return results;
}
