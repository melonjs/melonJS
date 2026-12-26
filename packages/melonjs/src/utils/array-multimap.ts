/**
 * A simple multimap that stores multiple values per key using arrays.
 * @ignore
 * @internal
 */
class ArrayMultimap<K = any, V = any> {
	/**
	 * @ignore
	 * @internal
	 */
	_map: Map<K, V[]>;

	constructor() {
		this._map = new Map();
	}
	put(key: K, value: V) {
		const arr = this._map.get(key);
		if (arr) {
			arr.push(value);
		} else {
			this._map.set(key, [value]);
		}
	}
	get(key: K): V[] {
		return this._map.get(key) || [];
	}
	has(key: K) {
		return this._map.has(key);
	}
	delete(key: K) {
		this._map.delete(key);
	}
	forEach(callback: (value: V, key: K) => void) {
		this._map.forEach((values, key) => {
			for (const value of values) {
				callback(value, key);
			}
		});
	}
	clear() {
		this._map.clear();
	}
}

export { ArrayMultimap };
