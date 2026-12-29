import { afterAll, inject } from "vitest";

/**
 * In watch mode, collects garbage once at the end of every spec file.
 *
 * Chromium keeps a 2 MiB shared-memory buffer and a file handle for every
 * module a spec file asked the server for again, until its garbage collector
 * next runs, and nothing makes it run: see `collectGarbageInWatchMode` in
 * `vitest.config.ts`. With a collection per file, a page holds one spec file's
 * buffers at most.
 *
 * `gc` exists because the config starts the browser with `--expose-gc`.
 */
if (inject("collectGarbage") === true) {
	afterAll(() => {
		globalThis.gc?.();
	});
}
