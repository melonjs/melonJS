/**
 * The mark before something that opens and closes.
 * @param open - whether it is open
 */
export function twisty(open: boolean): string {
	return open ? "▾" : "▸";
}
