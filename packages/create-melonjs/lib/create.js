import {
	cpSync,
	existsSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { canAsk, choose, confirm, text } from "./prompt.js";
import {
	bold,
	cyan,
	dim,
	mark,
	spinner,
	write,
	writeError,
	yellow,
} from "./term.js";
import {
	createCommand,
	latestVersion,
	packageManager,
	readJson,
	run,
	runCommand,
	tail,
} from "./tools.js";

const HERE = dirname(fileURLToPath(import.meta.url));

/** the template: a 2D game */
const TEMPLATE = join(HERE, "..", "template");

/**
 * What a 3D game has in place of the template's files: laid over them, all
 * but its tsconfig.json, which only checks them in this package
 */
const TEMPLATE_3D = join(HERE, "..", "template-3d");

/** the kinds of game the template makes */
export const DIMENSIONS = ["2d", "3d"];

/** the melonJS packages of the template, written at their latest version */
const MELON_PACKAGES = ["melonjs", "@melonjs/inspector-plugin"];

/**
 * A project's package name, from its folder's: lower case, dashes for spaces.
 * @param {string} folder - the folder's name
 * @returns {string} the name, empty when nothing is left of it
 */
export function packageName(folder) {
	return folder
		.trim()
		.toLowerCase()
		.replace(/[\s_]+/g, "-")
		.replace(/[^a-z0-9.-]/g, "")
		.replace(/^[.-]+/, "");
}

/**
 * The game's title, from its package name: `my-cool-game` is "My Cool Game".
 * @param {string} name - the package name
 * @returns {string}
 */
export function titleOf(name) {
	return name
		.split(/[-.]+/)
		.filter(Boolean)
		.map((word) => word[0].toUpperCase() + word.slice(1))
		.join(" ");
}

/**
 * Why a folder cannot take a new project, null when it can: it does not
 * exist yet, or is empty.
 * @param {string} dir - the folder
 * @returns {string | null}
 */
function refusal(dir) {
	if (packageName(basename(dir)) === "") {
		return "That name has no letters or digits to name the game with.";
	}
	if (existsSync(dir) && readdirSync(dir).length > 0) {
		return `${relative(process.cwd(), dir) || "."} already exists and is not empty.`;
	}
	return null;
}

/**
 * Whether a folder is inside a git repository already.
 * @param {string} dir - the folder
 * @returns {boolean}
 */
function inGitRepository(dir) {
	for (let at = resolve(dir); ; at = dirname(at)) {
		if (existsSync(join(at, ".git"))) {
			return true;
		}
		if (dirname(at) === at) {
			return false;
		}
	}
}

/**
 * Remove the `.placeholder` of each folder that has a file of its own: it
 * only keeps an empty folder in the package and in git.
 * @param {string} dir - the folder, and those in it
 */
function dropPlaceholders(dir) {
	const entries = readdirSync(dir, { withFileTypes: true });
	for (const entry of entries) {
		if (entry.isDirectory()) {
			dropPlaceholders(join(dir, entry.name));
		}
	}
	if (
		entries.length > 1 &&
		entries.some((entry) => entry.name === ".placeholder")
	) {
		rmSync(join(dir, ".placeholder"));
	}
}

/**
 * Copy the template, and make it this game's: 2D or 3D, its name and title,
 * its melonJS packages at the versions given.
 * @param {string} dir - the new project's folder
 * @param {string} name - its package name
 * @param {Map<string, string>} versions - the melonJS packages' versions found
 * @param {string} [dimension] - `"2d"` (the default) or `"3d"`
 */
export function scaffold(dir, name, versions, dimension = "2d") {
	cpSync(TEMPLATE, dir, { recursive: true });
	if (dimension === "3d") {
		cpSync(TEMPLATE_3D, dir, {
			recursive: true,
			filter: (source) => source !== join(TEMPLATE_3D, "tsconfig.json"),
		});
	}
	dropPlaceholders(dir);
	// npm leaves a .gitignore out of a published package: it ships as _gitignore
	renameSync(join(dir, "_gitignore"), join(dir, ".gitignore"));

	const title = titleOf(name);
	const pkgFile = join(dir, "package.json");
	const pkg = readJson(pkgFile);
	pkg.name = name;
	pkg.build.appId = `com.example.${name.replace(/[^a-z0-9]/g, "")}`;
	pkg.build.productName = title;
	for (const deps of [pkg.dependencies, pkg.devDependencies]) {
		for (const [dep, version] of versions) {
			if (dep in deps) {
				deps[dep] = `^${version}`;
			}
		}
	}
	writeFileSync(pkgFile, `${JSON.stringify(pkg, null, "\t")}\n`);

	for (const [file, from, to] of [
		["index.html", "<title>melonJS Game</title>", `<title>${title}</title>`],
		["README.md", "# melonJS Game", `# ${title}`],
	]) {
		const path = join(dir, file);
		writeFileSync(path, readFileSync(path, "utf8").replace(from, to));
	}
}

/**
 * The latest version of each melonJS package of the template.
 * @returns {Promise<Map<string, string>>} those found
 */
async function latestVersions() {
	const found = await Promise.allSettled(
		MELON_PACKAGES.map((name) => latestVersion(name)),
	);
	const versions = new Map();
	found.forEach((result, i) => {
		if (result.status === "fulfilled") {
			versions.set(MELON_PACKAGES[i], result.value);
		}
	});
	return versions;
}

/**
 * `create-melonjs [folder]`: a new game, from the template.
 * @param {object} options - the command line
 * @param {string | undefined} options.folder - where, as typed
 * @param {boolean} options.yes - take every default answer without asking
 * @param {string | undefined} options.dimension - `"2d"` or `"3d"`, asked when not given
 * @param {boolean | undefined} options.install - install the dependencies
 * @param {boolean | undefined} options.git - create a git repository
 * @returns {Promise<number>} the exit code
 */
export async function create(options) {
	const interactive = canAsk() && !options.yes;

	// where
	let folder = options.folder;
	if (folder === undefined) {
		if (!interactive) {
			writeError(
				`  ${mark.fail()} The game's folder is missing: create-melonjs <folder>\n`,
			);
			return 1;
		}
		folder = await text("Project name:", {
			initial: "my-game",
			validate: (answer) => refusal(resolve(answer)),
		});
	}
	const dir = resolve(folder);
	const refused = refusal(dir);
	if (refused !== null) {
		writeError(`  ${mark.fail()} ${refused}\n`);
		return 1;
	}
	const name = packageName(basename(dir));
	const pm = packageManager();

	// what kind
	const dimension =
		options.dimension ??
		(interactive
			? await choose("2D or 3D?", { choices: DIMENSIONS, initial: "2d" })
			: "2d");

	// what else
	const install =
		options.install ??
		(interactive
			? await confirm(`Install the dependencies with ${pm}?`, true)
			: true);
	const nested = inGitRepository(dirname(dir));
	const git =
		options.git ??
		(interactive
			? await confirm("Create a git repository?", !nested)
			: !nested);
	write("\n");

	// the files
	const lookup = spinner("Looking up the latest melonJS");
	const versions = await latestVersions();
	if (versions.has("melonjs")) {
		lookup.succeed(`melonJS ${String(versions.get("melonjs"))}`);
	} else {
		lookup.skip(
			`The npm registry did not answer: the template's versions are kept`,
		);
	}
	scaffold(dir, name, versions, dimension);
	write(
		`  ${mark.ok()} Created ${bold(relative(process.cwd(), dir) || ".")}, a ${dimension.toUpperCase()} game\n`,
	);

	// the dependencies
	let installed = false;
	if (install) {
		const step = spinner(`Installing the dependencies with ${pm}`);
		const { code, output } = await run(
			pm,
			pm === "yarn" ? [] : ["install"],
			dir,
		);
		installed = code === 0;
		if (installed) {
			step.succeed("Dependencies installed");
		} else {
			step.fail(`${pm} install failed: run it again in the game's folder`);
			write(`${dim(tail(output))}\n`);
		}
	}

	// the repository
	if (git) {
		const { code } = await run("git", ["init", "--quiet"], dir);
		if (code === 0) {
			write(`  ${mark.ok()} Git repository created\n`);
		} else {
			write(
				`  ${mark.skip()} ${yellow("No git repository: git did not run")}\n`,
			);
		}
	}

	// what next
	const cd = relative(process.cwd(), dir);
	const steps = [
		...(cd === "" ? [] : [`cd ${cd.includes(" ") ? `"${cd}"` : cd}`]),
		...(installed ? [] : [`${pm} install`]),
		runCommand(pm, "dev"),
	];
	write(`
  ${bold("Next:")}

${steps.map((step) => `    ${cyan(step)}`).join("\n")}

  In the game, press ${bold("I")} to open the inspector.
  To add a plugin (physics, Spine, touch controls...): ${cyan(createCommand(pm, "add"))}

  Happy game making!

`);
	return 0;
}
