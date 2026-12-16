import type { BookmarkStorage } from "../scene/bookmarks.ts";
import { isPath } from "./sessionState.ts";

/** where the bookmarks are kept, before the address of the page */
const STORAGE_PREFIX = "melonjs-inspector-bookmarks";

/**
 * Where the bookmarks of this page are kept: for good, unlike the session,
 * so that favourites are still there the next day; and for this page alone,
 * as another game served from the same place is another scene.
 * @returns the name they are stored under
 */
export function bookmarksKey(): string {
	return `${STORAGE_PREFIX}:${globalThis.location.pathname}`;
}

/**
 * The bookmarks of this page, kept in the browser's local storage.
 * @returns what reads and writes them; a browser without storage keeps none
 */
export function bookmarkStorage(): BookmarkStorage {
	return {
		load: () => {
			try {
				const saved: unknown = JSON.parse(
					globalThis.localStorage.getItem(bookmarksKey()) ?? "null",
				);
				// what was kept is only text by now, which anything may have written
				return Array.isArray(saved) ? saved.filter(isPath) : [];
			} catch {
				return [];
			}
		},
		save: (paths) => {
			try {
				if (paths.length === 0) {
					globalThis.localStorage.removeItem(bookmarksKey());
				} else {
					globalThis.localStorage.setItem(
						bookmarksKey(),
						JSON.stringify(paths),
					);
				}
			} catch {
				// no storage here: the bookmarks last as long as the page
			}
		},
	};
}
