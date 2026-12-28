/**
 * a collection of file utility functions
 */

// regexp to deal with file name & path
const PATH = /^.*(\\|\/|:)/;
const EXT = /\.[^.]*$/;
// a path up to the last extension that ends it, or that comes before a query
// string or a fragment
const NAMED = /^(.*\.[a-z]\w*)(?:[?#]|$)/i;

/**
 * the path without the query string or the fragment that follows its extension
 * @ignore
 */
function trimQuery(path: string) {
	return NAMED.exec(path)?.[1] ?? path;
}

/**
 * return the base name of the file without path info
 * @param path -  path containing the basename to extract
 * @returns the base name without path information.
 */
export function getBasename(path: string) {
	return trimQuery(path).replace(PATH, "").replace(EXT, "");
}

/**
 * return the extension of the file in the given path
 * @param path - path containing the filename and extension to extract
 * @returns filename extension.
 */
export function getExtension(path: string) {
	const file = trimQuery(path);
	return file.substring(file.lastIndexOf(".") + 1);
}
