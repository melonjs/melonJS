import type { InspectorPane } from "../types.ts";
import { PANES } from "../ui/popout/panes.ts";
import type { PopoutPlace, PopoutStorage } from "../ui/popout/popouts.ts";

/** where the windows' places are kept, before the address of the page */
const STORAGE_PREFIX = "melonjs-inspector-popouts";

/**
 * Where the places of this page's windows are kept: for good, as the
 * docks' widths are, and for this page alone.
 * @returns the name they are stored under
 */
export function popoutsKey(): string {
	return `${STORAGE_PREFIX}:${globalThis.location.pathname}`;
}

// what was kept is only text by now, which anything may have written
function isPlace(value: unknown): value is PopoutPlace {
	if (typeof value !== "object" || value === null) {
		return false;
	}
	const place = value as Record<string, unknown>;
	return ["x", "y", "width", "height"].every((key) =>
		Number.isFinite(place[key]),
	);
}

/**
 * Where the window of each pane of this page was, and its size, kept in
 * the browser's local storage.
 * @returns what reads and writes them; a browser without storage keeps none
 */
export function popoutStorage(): PopoutStorage {
	return {
		load: () => {
			const places: Partial<Record<InspectorPane, PopoutPlace>> = {};
			try {
				const saved: unknown = JSON.parse(
					globalThis.localStorage.getItem(popoutsKey()) ?? "null",
				);
				if (typeof saved === "object" && saved !== null) {
					for (const pane of PANES) {
						const place = (saved as Record<string, unknown>)[pane];
						if (isPlace(place) && place.width > 0 && place.height > 0) {
							places[pane] = {
								x: place.x,
								y: place.y,
								width: place.width,
								height: place.height,
							};
						}
					}
				}
			} catch {
				// nothing kept, or nothing readable: the windows open where
				// the browser puts them
			}
			return places;
		},
		save: (places) => {
			try {
				globalThis.localStorage.setItem(popoutsKey(), JSON.stringify(places));
			} catch {
				// no storage here: a window opens where the browser puts it
			}
		},
	};
}
