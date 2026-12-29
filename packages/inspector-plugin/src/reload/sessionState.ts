import { Container, type Renderable } from "melonjs";
import type { OverlayName } from "../geometry/sceneOverlays.ts";
import { nameOf } from "../scene/nodeKind.ts";
import type { InspectorPane } from "../types.ts";
import { PANES } from "../ui/popout/panes.ts";
import { className } from "../util/format.ts";

/** where the state is kept, before the address of the page */
const STORAGE_PREFIX = "melonjs-inspector-session";

/**
 * Where the state is kept: for this tab, across its reloads, and for this
 * page of it. Another game served from the same place is another scene, in
 * which the selection of this one would be looked for in vain.
 * @returns the name it is stored under
 */
export function sessionKey(): string {
	return `${STORAGE_PREFIX}:${globalThis.location.pathname}`;
}

/** one step down the tree to a renderable: enough to find it again */
export interface PathStep {
	name: string;
	class: string;
	index: number;
}

/** what the inspector looked like, to look the same after a reload */
export interface SessionState {
	open: boolean;
	paused: boolean;
	profiler: boolean;
	events: boolean;
	overlays: Record<OverlayName, boolean>;
	/**
	 * whether a click on the game selects, rather than going to the game,
	 * while it is paused, and while it runs
	 */
	pick: boolean;
	pickRunning: boolean;
	/** whether the selection is outlined over the game */
	outline: boolean;
	/** the panes that were in a window of their own */
	popouts: InspectorPane[];
	/** the way to the selection from the world, or `null` for none */
	selection: PathStep[] | null;
	/** what was watched: the way to each renderable, and which property */
	watches: SavedWatch[];
}

/** a watched value, as it is kept: where its owner is, and what to read */
export interface SavedWatch {
	path: PathStep[];
	group: string;
	label: string;
}

/**
 * The way down the tree to a renderable, from a root: at each level, the
 * child's name, class and place.
 * @param target - the renderable
 * @param root - the container to start from, usually `app.world`
 * @returns the steps, or `null` when the renderable is not under the root
 */
export function pathTo(target: Renderable, root: Container): PathStep[] | null {
	const steps: PathStep[] = [];
	let node: Renderable = target;
	while (node !== root) {
		const parent = node.ancestor as Container | undefined;
		if (parent === undefined) {
			return null;
		}
		steps.unshift({
			name: nameOf(node),
			class: className(node),
			index: parent.getChildren().indexOf(node),
		});
		node = parent;
	}
	return steps;
}

/**
 * Follow a way down the tree, in a world that was built again since: at
 * each level the child at the same place if it is still of that name and
 * class, else the first that is.
 * @param steps - the way, as {@link pathTo} gave it
 * @param root - the container to start from
 * @returns the renderable, or `null` when the way leads nowhere now
 */
export function follow(steps: PathStep[], root: Container): Renderable | null {
	let node: Renderable = root;
	for (const step of steps) {
		if (!(node instanceof Container)) {
			return null;
		}
		const children = node.getChildren();
		const matches = (child: Renderable | undefined): child is Renderable =>
			child !== undefined &&
			nameOf(child) === step.name &&
			className(child) === step.class;
		const same = children.at(step.index);
		const next = matches(same)
			? same
			: children.find((child) => matches(child));
		if (next === undefined) {
			return null;
		}
		node = next;
	}
	return node;
}

/**
 * Whether a value read back from storage is a way down the tree: what was
 * kept is only text by now, which anything may have written.
 * @param value - what was read
 */
export function isPath(value: unknown): value is PathStep[] {
	return (
		Array.isArray(value) &&
		value.every((step: unknown) => {
			const fields = step as Partial<PathStep> | null;
			return (
				typeof fields === "object" &&
				fields !== null &&
				typeof fields.name === "string" &&
				typeof fields.class === "string" &&
				typeof fields.index === "number"
			);
		})
	);
}

function isSavedWatch(value: unknown): value is SavedWatch {
	const fields = value as Partial<SavedWatch> | null;
	return (
		typeof fields === "object" &&
		fields !== null &&
		isPath(fields.path) &&
		typeof fields.group === "string" &&
		typeof fields.label === "string"
	);
}

/**
 * Keep what the inspector looks like, for this tab.
 * @param state - what to keep
 */
export function saveSession(state: SessionState): void {
	try {
		globalThis.sessionStorage.setItem(sessionKey(), JSON.stringify(state));
	} catch {
		// no storage here: the next load starts closed
	}
}

/**
 * What the inspector looked like before the page was loaded again.
 * @returns the state, or `null` when there is none to read
 */
export function loadSession(): SessionState | null {
	try {
		const saved: unknown = JSON.parse(
			globalThis.sessionStorage.getItem(sessionKey()) ?? "null",
		);
		if (typeof saved !== "object" || saved === null) {
			return null;
		}
		const state = saved as Partial<SessionState>;
		return {
			open: state.open === true,
			paused: state.paused !== false,
			profiler: state.profiler === true,
			events: state.events === true,
			overlays: {
				bounds: state.overlays?.bounds === true,
				shapes: state.overlays?.shapes === true,
				velocity: state.overlays?.velocity === true,
				// on unless turned off: what a session of before it had
				lights: state.overlays?.lights !== false,
			},
			// on unless turned off: what a session of before them had
			pick: state.pick !== false,
			pickRunning: state.pickRunning === true,
			outline: state.outline !== false,
			popouts: Array.isArray(state.popouts)
				? PANES.filter((pane) => (state.popouts as unknown[]).includes(pane))
				: [],
			selection: isPath(state.selection) ? state.selection : null,
			watches: Array.isArray(state.watches)
				? state.watches.filter(isSavedWatch)
				: [],
		};
	} catch {
		return null;
	}
}

/** forget it: the next load starts as the options say */
export function clearSession(): void {
	try {
		globalThis.sessionStorage.removeItem(sessionKey());
	} catch {
		// nothing to forget
	}
}
