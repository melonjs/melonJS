import { Container, type Renderable } from "melonjs";
import { className } from "../format.ts";
import type { OverlayName } from "../sceneOverlays.ts";

/** where the state is kept: for this tab, across its reloads */
const STORAGE_KEY = "melonjs-inspector-session";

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

function nameOf(target: Renderable): string {
	const name: unknown = target.name;
	return typeof name === "string" ? name : "";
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
 * Keep what the inspector looks like, for this tab.
 * @param state - what to keep
 */
export function saveSession(state: SessionState): void {
	try {
		globalThis.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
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
			globalThis.sessionStorage.getItem(STORAGE_KEY) ?? "null",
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
			},
			selection: Array.isArray(state.selection) ? state.selection : null,
			watches: Array.isArray(state.watches) ? state.watches : [],
		};
	} catch {
		return null;
	}
}

/** forget it: the next load starts as the options say */
export function clearSession(): void {
	try {
		globalThis.sessionStorage.removeItem(STORAGE_KEY);
	} catch {
		// nothing to forget
	}
}
