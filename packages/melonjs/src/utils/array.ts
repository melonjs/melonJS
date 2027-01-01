import {
	random as mathRandom,
	weightedRandom as mathWeightedRandom,
} from "../math/math.js";

/**
 * a collection of array utility functions
 */

/**
 * Remove the specified object from the given Array
 * @param arr - array from which to remove an object
 * @param obj - to be removed
 * @returns the modified Array
 * let arr = [ "foo", "bar", "baz" ];
 * // remove "foo" from the array
 * me.utils.array.remove(arr, "foo");
 */
export function remove<T>(arr: T[], obj: T): T[] {
	const i = Array.prototype.indexOf.call(arr, obj);
	if (i !== -1) {
		Array.prototype.splice.call(arr, i, 1);
	}
	return arr;
}

/**
 * return a random array element
 * @param arr - array to pick an element
 * @returns random member of array
 * @example
 * // Select a random array element
 * let arr = [ "foo", "bar", "baz" ];
 * console.log(me.utils.array.random(arr));
 */
export function random<T>(arr: T[]) {
	return arr[mathRandom(0, arr.length)];
}

/**
 * return a weighted random array element, favoring the earlier entries
 * @param arr - array to pick an element
 * @returns random member of array
 */
export function weightedRandom<T>(arr: T[]) {
	return arr[mathWeightedRandom(0, arr.length)];
}

/**
 * Put the elements of an array in a random order, each order as likely as any
 * other. The array itself is changed: pass a copy to keep the original.
 * @param arr - array to shuffle
 * @returns the same array
 * @example
 * // a deck of cards, numbered from 0 to 51
 * const deck = me.utils.array.shuffle(Array.from({ length: 52 }, (_, i) => i));
 */
export function shuffle<T>(arr: T[]): T[] {
	// each place, from the last one, takes one of those not placed yet
	for (let last = arr.length - 1; last > 0; last--) {
		const picked = mathRandom(0, last + 1);
		[arr[last], arr[picked]] = [arr[picked], arr[last]];
	}
	return arr;
}
