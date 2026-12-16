/** a number for each object that was asked for one */
const known = new WeakMap<object, number>();
let last = 0;

/**
 * A number that tells an object from every other, for as long as it lives:
 * the key of what is drawn for it in a list. (A renderable's own `GUID` is
 * only set once it is in a container.)
 * @param object - any object
 * @returns its number, the same each time
 */
export function idOf(object: object): number {
	let id = known.get(object);
	if (id === undefined) {
		id = ++last;
		known.set(object, id);
	}
	return id;
}
