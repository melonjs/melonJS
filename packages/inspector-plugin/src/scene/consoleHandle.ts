import type { Renderable } from "melonjs";

/**
 * The selection, within reach of the browser's console: a canvas gives it
 * no handle on what is drawn, so the selected renderable is kept in a
 * global, as devtools keep the selected element in `$0`.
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
	 * Keep a renderable in the global.
	 * @param target - the selection, or `null` for none
	 */
	set(target: Renderable | null): void {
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
