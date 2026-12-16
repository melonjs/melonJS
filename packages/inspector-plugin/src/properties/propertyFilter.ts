/** says whether a row is kept: by its label, and by its value as it is written */
export type PropertyMatch = (label: string, value: string) => boolean;

/**
 * What a filter typed over the Inspector dock keeps: the rows whose label or
 * value holds the text, in any case. `a|b` keeps the rows that hold either,
 * so that a few values of different sections are read together
 * (`pos|vel|health`).
 * @param text - what was typed
 * @returns the test of a row, or `null` for a filter that keeps everything:
 * nothing typed, or only bars and spaces
 */
export function propertyFilter(text: string): PropertyMatch | null {
	const wanted = text
		.toLowerCase()
		.split("|")
		.map((part) => part.trim())
		.filter((part) => part !== "");
	if (wanted.length === 0) {
		return null;
	}
	return (label, value) => {
		const held = `${label}\n${value}`.toLowerCase();
		return wanted.some((part) => held.includes(part));
	};
}
