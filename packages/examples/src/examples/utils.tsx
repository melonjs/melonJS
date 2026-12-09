/**
 * melonJS — examples shared utilities.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { game } from "melonjs";
import { useEffect } from "react";

// An example's bootstrap: async since the constructor/`init()` split
// (`await app.init()`), optionally resolving to a teardown callback.
type CreateGameFn = () => void | (() => void) | Promise<void | (() => void)>;

// The example this page has started. Each example has its own page, so
// a second mount of the same component (an example re-rendering the host
// of its game) only needs the canvas re-parented, not a second engine.
let currentInitFn: CreateGameFn | null = null;
// Cleanup callback returned by the current init, if any. Run on
// unmount so per-example DOM additions / event listeners get torn down
// even when the engine itself outlives the React component.
let currentTeardown: (() => void) | null = null;

/**
 * Build a React component that initialises a melonJS example on mount
 * and tears it down on unmount.
 *
 * `createGameFn` may optionally return a teardown callback — anything
 * the example added outside the engine (extra DOM elements appended to
 * the canvas parent, manually-registered DOM event listeners, etc.)
 * should be undone there. The engine canvas itself is detached
 * automatically; teardown is for example-owned side-effects only.
 */
export const createExampleComponent = (createGameFn: CreateGameFn) => {
	return () => {
		useEffect(() => {
			if (currentInitFn === createGameFn) {
				// Same example remounting — engine still alive from the
				// first mount; the cleanup below detached the canvas, so
				// re-parent it back into `#screen`.
				const canvas = game?.renderer?.getCanvas();
				const screen = document.getElementById("screen");
				if (canvas && screen && !screen.contains(canvas)) {
					screen.appendChild(canvas);
				}
			} else {
				// First mount on this page. Async bootstraps resolve to
				// their (optional) teardown callback.
				currentInitFn = createGameFn;
				const result = createGameFn();
				if (result instanceof Promise) {
					void result.then((teardown) => {
						currentTeardown = typeof teardown === "function" ? teardown : null;
					});
				} else {
					currentTeardown = typeof result === "function" ? result : null;
				}
			}
			// Detach the canvas on unmount (a later mount re-parents it,
			// above), and run the per-example teardown for any DOM /
			// listener state the example added outside the engine.
			return () => {
				const canvas = game?.renderer?.getCanvas();
				if (canvas?.parentElement) {
					canvas.parentElement.removeChild(canvas);
				}
				if (currentTeardown) {
					currentTeardown();
					currentTeardown = null;
				}
			};
		}, []);
		return null;
	};
};
