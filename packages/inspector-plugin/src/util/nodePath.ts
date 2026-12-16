import type { Renderable } from "melonjs";

/**
 * The way to a renderable from the root of the scene, as a value a row
 * shows: `rootContainer / HUD / score`. It reads as that line of text
 * wherever a value is only written, and the Inspector dock makes each part
 * something to click.
 */
export class NodePath {
	/** the renderables on the way, the root first and the renderable last */
	readonly nodes: readonly Renderable[];
	/** what each is called, in the same order */
	readonly labels: readonly string[];
	/** the way, on one line */
	readonly text: string;

	/**
	 * @param nodes - the renderables on the way, the root first
	 * @param labels - what each is called, in the same order
	 */
	constructor(nodes: readonly Renderable[], labels: readonly string[]) {
		this.nodes = nodes;
		this.labels = labels;
		this.text = labels.join(" / ");
	}
}
