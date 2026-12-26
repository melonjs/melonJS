/**
 * Type-check the PUBLISHED declarations, and guard them against internal leaks.
 *
 * `pnpm lint` and `tsc -p tsconfig.json` both check the SOURCE, where
 * `@internal`, `@ignore` and `@import` carry no meaning at all. Everything
 * those tags control happens in the emitted `.d.ts`, which until now nothing
 * compiled against, so a whole class of defect was invisible:
 *
 * - a public member reaching TypeScript as `any`, because the declaration
 *   named a type it never imported;
 * - a member stripped from the published types while the interface it
 *   implements still requires it;
 * - an `@internal` function becoming public, because an unrelated edit
 *   orphaned the JSDoc block carrying the tag;
 * - a type a public function returns that a consumer cannot name, because the
 *   module defining it is not part of the entry point;
 * - a type taken from a library that installing melonJS does not install.
 *
 * Every one of those shipped at least once. This compiles a fixture against
 * `build/index.d.ts` and fails the build on any of them.
 */
import { execFileSync } from "node:child_process";
import {
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
/**
 * The compiler's own CLI entry point, run through `node` rather than `npx`.
 *
 * `execFileSync` deliberately does NOT use a shell, and on Windows `npx` is
 * `npx.cmd`, a batch file Node refuses to execute directly. So the spawn
 * failed with ENOENT before the compiler ever started, and a failed spawn
 * carries no `stdout`: the report at the bottom of this file printed its
 * heading with an empty list underneath, which reads exactly like a type
 * error with no diagnostics. That is what kept master's `windows` job red
 * from 2026-10-09, where it is also the only job that runs this on Windows.
 *
 * Resolving the entry point is both portable and cheaper, since it skips the
 * package resolution `npx` redoes on every invocation.
 */
const tscEntry = createRequire(import.meta.url).resolve(
	"typescript/lib/tsc.js",
);
const pkgRoot = resolve(here, "..");
const buildDir = resolve(pkgRoot, "build");
const checkDir = resolve(buildDir, ".declcheck");

const problems: string[] = [];

/**
 * A consumer's file. Each statement stands for a defect that shipped, so a
 * failure here names the thing that regressed rather than a line number.
 */
const fixture = `
import {
	BitmapText,
	Body,
	type Camera3d,
	CanvasRenderTarget,
	createPool,
	getPool,
	loader,
	type ObservableVector2d,
	type PhysicsBody,
	Rect,
	Renderable,
	type Renderer,
	type RenderTarget,
	save,
	Texture2d,
	type Vector2d,
	Vector3d,
} from "../index.js";

// \`createPool\` is public, and a game needs it to move off the legacy pool
const bulletPool = createPool((x: number, y: number) => {
	const instance = new Renderable(x, y, 4, 4);
	return { instance, reset: (x: number, y: number) => instance.pos.set(x, y) };
});
export const bullet: Renderable = bulletPool.get(1, 2);
bulletPool.release(bullet);

// a renderable's position is the 3D vector it holds, and still a shape's
bullet.pos.set(1, 2, 3);
export const depth: number = bullet.pos.z;
export const flat: ObservableVector2d = bullet.pos;
export const plain: Vector2d = new Vector3d(1, 2, 3);
export const box: Rect = bullet;
export function aim(camera: Camera3d): number {
	return camera.pos.set(1, 2, 3).z;
}

// the typed pools the engine ships, through the public key
export const label = getPool("text").get(0, 0, { font: "Arial", size: 12, text: "hi" });

// a texture of unknown kind can be asked whether it has named regions
export function regionAware(texture: Texture2d): boolean {
	return texture.isAtlas;
}

// the portable readback is a promise on the BASE class, so backend-agnostic
// code can call it without naming a backend
export async function grab(target: RenderTarget): Promise<ImageData> {
	return target.toImageData();
}

// and the canvas target still answers synchronously
export function grabSync(target: CanvasRenderTarget): ImageData {
	return target.getImageData(0, 0, 1, 1);
}

// \`Body\` has to satisfy the interface it implements: \`collisionMask\` was
// stripped from the published types while \`PhysicsBody\` required it
export function asPhysicsBody(r: Renderable): PhysicsBody {
	const body: PhysicsBody = new Body(r, new Rect(0, 0, 8, 8));
	return body;
}

// a public function's return type must be nameable by a consumer
export function nodeCount(name: string): number {
	const data: loader.GLTFData | null = loader.getGLTF(name);
	return data === null ? 0 : data.nodes.length;
}

// chaining returns the subclass, not the base
export function chained(t: BitmapText): BitmapText {
	return t.resize(2).resize(3);
}

// what a key can hold is checked, and read back with its own type
interface Best {
	name: string;
	at?: Date;
}
const best: Best = { name: "ada" };
const store = save.add({ lives: 3, best, levels: [1, 2], music: true });
export const lives: number = store.lives;
store.music = false;
// @ts-expect-error a function cannot be saved
save.add({ onWin: () => 1 });

// a type the declaration does not import turns the parameter into \`any\`
export function draw(renderer: Renderer): void {
	// @ts-expect-error not a matrix
	renderer.transform("matrix");
}
`;

// inside `build/` so the fixture resolves `../index.js` the way a consumer
// resolves the package, and removed again before anything publishes: `build`
// is in package.json's `files`
mkdirSync(checkDir, { recursive: true });
writeFileSync(join(checkDir, "fixture.ts"), fixture);

try {
	execFileSync(
		process.execPath,
		[
			tscEntry,
			"--noEmit",
			"--strict",
			"--target",
			"es2022",
			"--module",
			"esnext",
			"--moduleResolution",
			"bundler",
			"--lib",
			"es2022,dom",
			// no `--skipLibCheck`: it hides the errors INSIDE the declarations,
			// and a name one of them cannot resolve is then `any` for a game
			"--ignoreConfig",
			join(checkDir, "fixture.ts"),
		],
		{ cwd: pkgRoot, stdio: "pipe", encoding: "utf8" },
	);
} catch (error) {
	const failure = error as {
		stdout?: string;
		stderr?: string;
		message?: string;
	};
	const output = (failure.stdout ?? "").trim();
	// Tell a compiler that REPORTED something apart from one that never ran.
	// Reporting the first case only is what made the Windows breakage above
	// unreadable: a heading, a blank line, and nothing to act on.
	problems.push(
		output.length > 0
			? `the published declarations do not type-check against a consumer:\n${output}`
			: "the type-check could not be run at all, so the published " +
					`declarations are unverified:\n${(failure.stderr ?? "").trim() || failure.message}`,
	);
}

rmSync(checkDir, { recursive: true, force: true });

/**
 * Names that must never reach a `.d.ts`.
 *
 * `strip-internal.ts` reads `@internal` off the JSDoc block ATTACHED to a
 * declaration, so inserting anything between the block and the declaration
 * silently un-tags it. These are the engine internals most likely to leak
 * that way: a parser entry point, the pool registry's innards, the cache
 * helpers and the recycle hooks.
 */
const mustNotLeak = [
	"preloadGLTF",
	"getRegisteredPools",
	"registerBuiltinTiledClass",
	"releaseToOwningPool",
	"resetRenderableState",
	"CACHED_TYPES",
	"deleteAsset",
	"hasAsset",
	"assetNames",
];

/** every emitted declaration file */
const declarations: string[] = [];
const walk = (dir: string) => {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name !== ".declcheck") {
				walk(full);
			}
		} else if (entry.name.endsWith(".d.ts")) {
			declarations.push(full);
		}
	}
};
walk(buildDir);

// what is installed with the package, and so can be imported by its types
const manifest = JSON.parse(
	readFileSync(join(pkgRoot, "package.json"), "utf8"),
) as Partial<
	Record<"dependencies" | "peerDependencies", Record<string, string>>
>;
const installed = Object.keys({
	...manifest.dependencies,
	...manifest.peerDependencies,
});

for (const file of declarations) {
	// comments are prose: `@internal` is often MENTIONED in a doc block that
	// documents something else, so only code lines count
	const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
	// a library that is only a devDependency resolves here, and not in a game
	for (const [, name] of code.matchAll(
		/(?:from|import|import\()\s*["']([^."'][^"']*)["']/g,
	)) {
		if (
			!installed.some((dependency) => {
				return name === dependency || name.startsWith(`${dependency}/`);
			})
		) {
			problems.push(
				`${file.slice(pkgRoot.length + 1)} takes a type from "${name}", ` +
					"which installing the package does not install.",
			);
		}
	}
	for (const name of mustNotLeak) {
		if (new RegExp(`\\b${name}\\b`).test(code)) {
			problems.push(
				`${file.slice(pkgRoot.length + 1)} declares the internal \`${name}\`. ` +
					"Its `@internal` tag is most likely orphaned: check that nothing " +
					"was inserted between the JSDoc block and the declaration.",
			);
		}
	}
}

if (problems.length > 0) {
	console.error("\ncheck-declarations failed:\n");
	for (const problem of problems) {
		console.error(`  - ${problem}\n`);
	}
	process.exit(1);
}

console.log(
	`check-declarations: ${declarations.length} declaration file(s) checked, consumer fixture compiles`,
);
