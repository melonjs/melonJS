/**
 * Something of the inspector's within reach of the browser's console, kept
 * in a global: the selection, as devtools keep the selected element in `$0`
 * (a canvas gives no handle on what is drawn), or the query.
 */
export class ConsoleHandle {
	/** the global's name, or `null` when there is none */
	readonly name: string | null;

	/**
	 * @param name - the name of the global, `false` for none. A name the
	 * page uses already is left alone, and there is no global then.
	 */
	constructor(name: string | false) {
		this.name = name === false || name in globalThis ? null : name;
		this.set(null);
	}

	/**
	 * Keep something in the global.
	 * @param target - the selection, or `null` for none
	 */
	set(target: object | null): void {
		if (this.name !== null) {
			Reflect.set(globalThis, this.name, target);
		}
	}

	/** remove the global */
	release(): void {
		if (this.name !== null) {
			Reflect.deleteProperty(globalThis, this.name);
		}
	}
}
