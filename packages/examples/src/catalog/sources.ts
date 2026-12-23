/**
 * The source files the "Show Code" panel lists for an example: its folder's
 * code and the code it shares with another example, without assets and without
 * `meta.ts`. Read at build time only.
 */
const raw = import.meta.glob<string>(
	["../examples/**/*.{ts,tsx,js}", "!../examples/**/assets/**"],
	{ eager: true, query: "?raw", import: "default" },
);

export interface SourceFile {
	/** the path inside the example's folder, e.g. "entities/hero/Hero.ts" */
	name: string;
	code: string;
	lang: "ts" | "tsx" | "js";
}

export const sourceFiles = (
	folder: string,
	shared: string[] = [],
): SourceFile[] => {
	const own = `../examples/${folder}/`;
	const others = shared.map((name) => `../examples/${name}/`);
	return Object.entries(raw)
		.filter(
			([path]) =>
				[own, ...others].some((prefix) => path.startsWith(prefix)) &&
				!path.endsWith("/meta.ts"),
		)
		.map(([path, code]) => {
			// a shared file is told apart by its folder: "racing/hud.ts"
			const name = path.startsWith(own)
				? path.slice(own.length)
				: path.slice("../examples/".length);
			const ext = name.split(".").pop();
			return {
				name,
				code,
				lang: ext === "tsx" ? "tsx" : ext === "js" ? "js" : "ts",
			} satisfies SourceFile;
		})
		.sort((a, b) => a.name.localeCompare(b.name));
};
