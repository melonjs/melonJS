import type { Container, Renderable } from "melonjs";
import type { Watch } from "../properties/watchList.ts";
import type { InspectorGroup, InspectorProperty } from "../types.ts";
import {
	follow,
	loadSession,
	type PathStep,
	pathTo,
	type SavedWatch,
	type SessionState,
	saveSession,
} from "./sessionState.ts";

/** how many times what was kept is looked for after a reload: 10 seconds */
const RESTORE_TRIES = 40;

/** what the inspector looks like, less what is found again in the tree */
export type SessionLook = Omit<SessionState, "selection" | "watches">;

/** what finding the selection and the watches of before again changes */
export interface SessionTarget {
	/** what is selected now, or `null` */
	selected: Renderable | null;
	/** the sections a watched property is looked for in */
	groups: readonly InspectorGroup[];
	/** select the renderable that was selected before */
	select: (target: Renderable) => void;
	/** watch again a property that was watched before */
	watch: (
		owner: Renderable,
		group: string,
		property: InspectorProperty,
	) => void;
}

/**
 * Keeps what the inspector looks like from one load of the page to the next
 * in the same tab, so that a reload on a changed file opens it where it was.
 *
 * What was selected and what was watched are kept as ways down the tree,
 * and looked for again once the world of the new load is built: a level
 * loads after the plugin is registered. It knows nothing of docks: it is
 * told what to keep, and tells what it found.
 */
export class SessionKeeper {
	/** what was kept by the load before this one, or `null` */
	readonly saved: SessionState | null;
	private readonly enabled: boolean;
	/** the selection of before the reload, until it is found */
	private pendingSelection: PathStep[] | null;
	/** the watches of before the reload, each until it is found */
	private pendingWatches: SavedWatch[];
	private tries = 0;
	private stopped = false;

	/** @param enabled - false to keep nothing, and find nothing kept */
	constructor(enabled: boolean) {
		this.enabled = enabled;
		this.saved = enabled ? loadSession() : null;
		// a selection is only looked for by an inspector that opens on it
		this.pendingSelection =
			this.saved?.open === true ? this.saved.selection : null;
		this.pendingWatches = this.saved?.watches ?? [];
	}

	/** whether something of before the reload is still looked for */
	get isRestoring(): boolean {
		return this.pendingSelection !== null || this.pendingWatches.length > 0;
	}

	/** keep nothing more: the inspector is going away */
	stop(): void {
		this.stopped = true;
	}

	/**
	 * Keep what the inspector looks like now.
	 * @param look - whether it is open, and what it shows
	 * @param world - the root container, the ways down the tree start from
	 * @param selected - what is selected, or `null`
	 * @param watches - what is watched
	 */
	save(
		look: SessionLook,
		world: Container,
		selected: Renderable | null,
		watches: readonly Watch[],
	): void {
		if (!this.enabled || this.stopped) {
			return;
		}
		saveSession({
			...look,
			// what is still looked for is kept for the load after this one
			selection:
				selected === null ? this.pendingSelection : pathTo(selected, world),
			watches: this.pendingWatches.concat(
				watches.flatMap((watch) => {
					const path = pathTo(watch.target, world);
					return path === null
						? []
						: [{ path, group: watch.group, label: watch.property.label }];
				}),
			),
		});
	}

	/**
	 * Look for what was selected and watched before the reload: called now
	 * and then, until each is found or was looked for long enough.
	 * @param world - the root container
	 * @param target - what is selected now, and how to select and watch
	 */
	restore(world: Container, target: SessionTarget): void {
		if (!this.isRestoring) {
			return;
		}
		const lastTry = ++this.tries > RESTORE_TRIES;
		if (target.selected !== null) {
			// something was selected since: that is the selection now
			this.pendingSelection = null;
		} else if (this.pendingSelection !== null) {
			const found = follow(this.pendingSelection, world);
			if (found !== null && found !== world) {
				this.pendingSelection = null;
				target.select(found);
			} else if (lastTry) {
				this.pendingSelection = null;
			}
		}
		// each watch, once its owner is there and has the property again
		const waiting = this.pendingWatches;
		this.pendingWatches = [];
		const still = waiting.filter((saved) => {
			const owner = follow(saved.path, world);
			if (owner === null) {
				return true;
			}
			let property: InspectorProperty | undefined;
			try {
				property = target.groups
					.find((group) => group.title === saved.group)
					?.properties(owner)
					.find((candidate) => candidate.label === saved.label);
			} catch {
				property = undefined;
			}
			if (property === undefined) {
				return true;
			}
			target.watch(owner, saved.group, property);
			return false;
		});
		this.pendingWatches = lastTry ? [] : still.concat(this.pendingWatches);
	}
}
