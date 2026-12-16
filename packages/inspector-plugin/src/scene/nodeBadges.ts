import type { Renderable } from "melonjs";
import { placedBy } from "../levels/levelInfo.ts";
import { animationCount } from "../properties/animations.ts";
import { asObject, read } from "../util/read.ts";

/** what a node has that makes it worth opening: one mark of its row */
export interface NodeBadge {
	/** which mark it is */
	kind: "body" | "effects" | "animations" | "level";
	/** the sign shown on the row */
	mark: string;
	/** what it says, in words: the tooltip, and what is read aloud */
	title: string;
}

/** how long what was read of a node is believed, in milliseconds */
const FRESH_FOR = 1000;

const NONE: readonly NodeBadge[] = [];

// "1 shader effect", "3 animations"
function counted(count: number, what: string): string {
	return `${String(count)} ${what}${count === 1 ? "" : "s"}`;
}

function readBadges(target: Renderable): readonly NodeBadge[] {
	const badges: NodeBadge[] = [];
	if (asObject(read(target, "body")) !== undefined) {
		badges.push({ kind: "body", mark: "B", title: "Has a physics body" });
	}
	const effects = read(target, "postEffects");
	if (Array.isArray(effects) && effects.length > 0) {
		badges.push({
			kind: "effects",
			mark: "fx",
			title: `Has ${counted(effects.length, "shader effect")}`,
		});
	}
	const animations = animationCount(target);
	if (animations > 0) {
		badges.push({
			kind: "animations",
			mark: "A",
			title: `Has ${counted(animations, "animation")}`,
		});
	}
	let placed: string | undefined;
	try {
		placed = placedBy(target);
	} catch {
		// a level of a shape not known here says nothing
		placed = undefined;
	}
	if (placed !== undefined) {
		badges.push({
			kind: "level",
			mark: "L",
			title: `Placed by the level: ${placed}`,
		});
	}
	return badges.length === 0 ? NONE : badges;
}

/**
 * What each node of the tree has, as the marks its row shows: a physics
 * body, shader effects, animations, a place in the level's own file. They
 * tell which nodes are worth selecting without selecting each.
 *
 * A tree of hundreds of rows asks a few times a second, so what was read of
 * a node is kept for a moment rather than read again: a sprite's animations
 * and a level's objects are not looked through at every refresh. A node
 * that gains a body or an effect shows it within a second.
 */
export class NodeBadges {
	private known = new WeakMap<
		Renderable,
		{ at: number; badges: readonly NodeBadge[] }
	>();
	private readonly now: () => number;

	/** @param now - the time, in milliseconds: the page's clock unless given */
	constructor(now: () => number = () => performance.now()) {
		this.now = now;
	}

	/**
	 * The marks of a node.
	 * @param target - the node
	 * @returns its marks, in the order a row shows them; the same list for
	 * as long as it is believed
	 */
	of(target: Renderable): readonly NodeBadge[] {
		const now = this.now();
		const known = this.known.get(target);
		if (known !== undefined && now - known.at < FRESH_FOR) {
			return known.badges;
		}
		const badges = readBadges(target);
		this.known.set(target, { at: now, badges });
		return badges;
	}

	/** read every node again when next asked: another level was loaded */
	forget(): void {
		this.known = new WeakMap();
	}
}
