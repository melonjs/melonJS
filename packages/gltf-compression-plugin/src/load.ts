/**
 * The bytes of a base64 string: how the decoders' WebAssembly is embedded.
 * @param text - the base64 text
 * @returns the bytes
 */
export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
	const binary = atob(text);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

/**
 * A load shared by every caller: the first call starts it, the others get the
 * same promise, and a failed load lets the next call try again.
 * @param start - starts the load
 * @returns a function that returns the load's promise
 */
export function once<T>(start: () => Promise<T>): () => Promise<T> {
	let loading: Promise<T> | undefined;
	return () => {
		loading ??= start().catch((error: unknown) => {
			loading = undefined;
			throw error;
		});
		return loading;
	};
}

/**
 * A decoder that is loaded when a model first needs it, kept while it decodes,
 * and let go once it has had nothing to decode for `idle` milliseconds.
 *
 * Decoding happens while a game loads, and an Emscripten module keeps all its
 * memory until it is collected (Draco and Basis each start at 16 MB, and their
 * memory never shrinks): a game should not carry that through play. The chunk
 * stays downloaded, so a later load only compiles the module again.
 * @param start - loads and compiles the module
 * @param idle - how long, in milliseconds, after its last use the module is let go
 * @returns a function that runs a task with the module
 */
export function whileUsed<T>(start: () => Promise<T>, idle = 1000) {
	let current: (() => Promise<T>) | undefined;
	let users = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	return async <R>(task: (module: T) => R | Promise<R>): Promise<R> => {
		clearTimeout(timer);
		users++;
		try {
			current ??= once(start);
			return await task(await current());
		} finally {
			users--;
			if (users === 0) {
				timer = setTimeout(() => {
					current = undefined;
				}, idle);
			}
		}
	};
}
