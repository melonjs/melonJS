import type { UserAction, UserActionStorage } from "../actions/userActions.ts";

/** where the actions written in the tab are kept, before the address of the page */
const STORAGE_PREFIX = "melonjs-inspector-actions";

/**
 * Where the actions written in the Actions tab of this page are kept: for
 * good, as the bookmarks are, and for this page alone, as a snippet written
 * for one game means nothing in another served from the same place.
 * @returns the name they are stored under
 */
export function userActionsKey(): string {
	return `${STORAGE_PREFIX}:${globalThis.location.pathname}`;
}

// what was kept is only text by now, which anything may have written
function isUserAction(value: unknown): value is UserAction {
	if (typeof value !== "object" || value === null) {
		return false;
	}
	const action = value as Record<string, unknown>;
	return (
		typeof action.label === "string" &&
		typeof action.group === "string" &&
		typeof action.code === "string"
	);
}

/**
 * The actions written in the Actions tab of this page, kept in the
 * browser's local storage.
 * @returns what reads and writes them; a browser without storage keeps none
 */
export function userActionStorage(): UserActionStorage {
	return {
		load: () => {
			try {
				const saved: unknown = JSON.parse(
					globalThis.localStorage.getItem(userActionsKey()) ?? "null",
				);
				return Array.isArray(saved)
					? saved.filter(isUserAction).map(({ label, group, code }) => ({
							label,
							group,
							code,
						}))
					: [];
			} catch {
				return [];
			}
		},
		save: (actions) => {
			try {
				if (actions.length === 0) {
					globalThis.localStorage.removeItem(userActionsKey());
				} else {
					globalThis.localStorage.setItem(
						userActionsKey(),
						JSON.stringify(actions),
					);
				}
			} catch {
				// no storage here: they last as long as the page
			}
		},
	};
}
