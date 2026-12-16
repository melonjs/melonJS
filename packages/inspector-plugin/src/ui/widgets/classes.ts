/**
 * Join the classes of an element, leaving out those that do not apply.
 * @param names - each class, or what is not one: `false`, `undefined`, an
 * empty string
 * @returns what `className` takes
 */
export function classes(
	...names: (string | false | null | undefined)[]
): string {
	return names
		.filter((name) => name !== false && name !== null && name !== undefined)
		.filter((name) => name !== "")
		.join(" ");
}
