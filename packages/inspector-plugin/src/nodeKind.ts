import {
	BitmapText,
	ColorLayer,
	Container,
	ImageLayer,
	Light2d,
	Light3d,
	Mesh,
	ParticleEmitter,
	type Renderable,
	Sprite,
	Text,
	TileLayer,
	UIBaseElement,
} from "melonjs";
import { className } from "./format.ts";

/** the family a renderable belongs to, which colors its icon */
export type NodeTone = "node" | "2d" | "3d" | "ui" | "light";

/** how a renderable is pictured in the Scene dock */
export interface NodeKind {
	/** the character standing for it */
	glyph: string;
	tone: NodeTone;
}

type Rule = [new (...args: never[]) => object, NodeKind];

// the first that matches wins: a class before the one it extends
const RULES: Rule[] = [
	[UIBaseElement, { glyph: "▭", tone: "ui" }],
	[Light3d, { glyph: "✦", tone: "light" }],
	[Light2d, { glyph: "✦", tone: "light" }],
	[Mesh, { glyph: "◆", tone: "3d" }],
	[ParticleEmitter, { glyph: "⁘", tone: "2d" }],
	[TileLayer, { glyph: "▦", tone: "2d" }],
	[ImageLayer, { glyph: "▤", tone: "2d" }],
	[ColorLayer, { glyph: "■", tone: "2d" }],
	[BitmapText, { glyph: "T", tone: "ui" }],
	[Text, { glyph: "T", tone: "ui" }],
	[Sprite, { glyph: "▣", tone: "2d" }],
	[Container, { glyph: "○", tone: "node" }],
];

const OTHER: NodeKind = { glyph: "●", tone: "2d" };

/**
 * The icon for a renderable.
 * @param target - the renderable
 */
export function kindOf(target: Renderable): NodeKind {
	for (const [type, kind] of RULES) {
		if (target instanceof type) {
			return kind;
		}
	}
	return OTHER;
}

/**
 * What a renderable is called in the docks: its name, or its class.
 * @param target - the renderable
 */
export function labelOf(target: Renderable): string {
	const name = nameOf(target);
	return name !== "" ? name : classOf(target);
}

/**
 * A renderable's name, or an empty string when it has none: a name is not
 * always a string (a Tiled object without one leaves it undefined).
 * @param target - the renderable
 */
export function nameOf(target: Renderable): string {
	const name: unknown = target.name;
	return typeof name === "string" ? name : "";
}

/**
 * The class a renderable was made from.
 * @param target - the renderable
 */
export function classOf(target: Renderable): string {
	return className(target);
}

/**
 * The container a renderable is in, or `undefined` for one that is in none:
 * the root, or a renderable taken out of the world.
 * @param target - the renderable
 */
export function parentOf(target: Renderable): Renderable | undefined {
	const parent: Renderable | undefined = target.ancestor;
	return parent;
}
