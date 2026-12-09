/**
 * The source files the "Show Code" panel lists for an example: its folder's
 * code, without assets and without `meta.ts`. Read at build time only.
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

export const sourceFiles = (folder: string): SourceFile[] => {
	const prefix = `../examples/${folder}/`;
	return Object.entries(raw)
		.filter(([path]) => path.startsWith(prefix) && path !== `${prefix}meta.ts`)
		.map(([path, code]) => {
			const name = path.slice(prefix.length);
			const ext = name.split(".").pop();
			return {
				name,
				code,
				lang: ext === "tsx" ? "tsx" : ext === "js" ? "js" : "ts",
			} satisfies SourceFile;
		})
		.sort((a, b) => a.name.localeCompare(b.name));
};
