import { state } from "melonjs";
import type { InspectorPlugin } from "../../src/index.ts";
import { bookmarksKey } from "../../src/reload/bookmarkStore.ts";
import { popoutsKey } from "../../src/reload/popoutStore.ts";
import { sessionKey } from "../../src/reload/sessionState.ts";
import { userActionsKey } from "../../src/reload/userActionStore.ts";

/** where the docks' layout is kept from one visit to the next */
const LAYOUT_KEY = "melonjs-inspector-layout";

/** @returns what the inspector kept for the next load of the page, as stored */
export function savedSession(): string | null {
	return sessionStorage.getItem(sessionKey());
}

/**
 * Put back what a page had kept when it went away.
 * @param saved - what {@link savedSession} returned
 */
export function restoreSession(saved: string): void {
	sessionStorage.setItem(sessionKey(), saved);
}

/** forget what an inspector kept: the next one starts as its options say */
export function forgetInspector(): void {
	localStorage.removeItem(LAYOUT_KEY);
	localStorage.removeItem(bookmarksKey());
	localStorage.removeItem(userActionsKey());
	localStorage.removeItem(popoutsKey());
	sessionStorage.removeItem(sessionKey());
}

/**
 * Take an inspector away after a test, with what it kept, and leave the game
 * running.
 * @param inspector - the inspector
 */
export function cleanUp(inspector: InspectorPlugin): void {
	inspector.destroy();
	forgetInspector();
	if (state.isPaused()) {
		state.resume();
	}
}
