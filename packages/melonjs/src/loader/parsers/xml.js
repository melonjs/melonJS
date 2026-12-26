import { fetchData } from "../../utils/fetchdata.ts";
import { xmlList } from "../cache.js";

/**
 * Parse XML text.
 * @param {string} text - the text
 * @param {string} noParser - what to say where there is no `DOMParser` (a Web Worker, nx.js): what the file is, and what to use instead
 * @returns {Document} the document
 * @throws {Error} where there is no `DOMParser`
 * @ignore
 * @internal
 */
export function parseXML(text, noParser) {
	// checked BEFORE constructing one: `new DOMParser()` would be a bare
	// ReferenceError that says nothing about what to do instead
	if (
		typeof globalThis.DOMParser === "undefined" ||
		typeof globalThis.DOMParser.prototype.parseFromString !== "function"
	) {
		// logged as well as thrown: the loader reports a failed asset by name
		// only (this is the error's `cause`), and only a runtime with no DOM
		// ever gets here
		console.error(noParser);
		throw new Error(noParser);
	}
	return new DOMParser().parseFromString(text, "text/xml");
}

/**
 * parse/preload an XML file
 * @param {loader.Asset} data - asset data
 * @param {Function} [onload] - function to be called when the resource is loaded
 * @param {Function} [onerror] - function to be called in case of error
 * @param {Object} [settings] - Additional settings to be passed when loading the asset
 * @returns {number} the amount of corresponding resource parsed/preloaded
 * @ignore
 * @internal
 */
export function preloadXML(data, onload, onerror, settings) {
	if (typeof xmlList[data.name] !== "undefined") {
		// already loaded
		return 0;
	}

	fetchData(data.src, "text", settings)
		.then((text) => {
			const xml = parseXML(
				text,
				`${data.src}: loading XML needs DOMParser, which this runtime does not have. Use a JSON file instead.`,
			);
			// a file it cannot read gives a document that says why
			const error = xml.getElementsByTagName("parsererror")[0];
			if (error !== undefined) {
				throw new Error(`${data.src}: not valid XML (${error.textContent})`);
			}
			xmlList[data.name] = xml;
			onload?.();
		})
		.catch((error) => {
			onerror?.(error);
		});

	return 1;
}
