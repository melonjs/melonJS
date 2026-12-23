import {
	BitmapText,
	Camera2d,
	ColorLayer,
	Container,
	collision,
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
import { classInMap } from "../levels/tiled.ts";
import { className } from "../util/format.ts";
import { read } from "../util/read.ts";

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
	[Camera2d, { glyph: "◉", tone: "node" }],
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

let collisionNames: Map<number, string> | undefined;

// the name of a collision type, as `collision.types` spells it
function collisionName(type: number): string | undefined {
	if (collisionNames === undefined) {
		collisionNames = new Map();
		for (const [name, value] of Object.entries(collision.types)) {
			if (typeof value === "number") {
				collisionNames.set(value, name);
			}
		}
	}
	return collisionNames.get(type);
}

/**
 * The collision types a bit mask holds, by their names in
 * `collision.types`: one name for a mask of every type or of none, the
 * name of each type in it otherwise.
 * @param bits - a body's `collisionType` or `collisionMask`
 * @returns the names
 */
export function collisionTypeNames(bits: number): string[] {
	const whole = collisionName(bits);
	if (whole !== undefined) {
		return [whole];
	}
	const names: string[] = [];
	for (let bit = 1; bit !== 0 && bit <= bits >>> 0; bit = (bit << 1) >>> 0) {
		if ((bits & bit) !== 0) {
			names.push(collisionName(bit) ?? `0x${bit.toString(16).toUpperCase()}`);
		}
	}
	return names;
}

/** how much of a text its detail gives */
const TEXT_DETAIL = 24;

// The words a text shows, quoted, and cut short: its lines, which the
// engine keeps for itself, joined.
function wordsOf(target: Renderable): string {
	const lines: unknown = read(target, "_text");
	if (!Array.isArray(lines)) {
		return "";
	}
	const words = lines
		.filter((line): line is string => typeof line === "string")
		.join(" ")
		.trim();
	if (words === "") {
		return "";
	}
	return words.length > TEXT_DETAIL
		? `"${words.slice(0, TEXT_DETAIL - 1)}…"`
		: `"${words}"`;
}

/**
 * What tells a renderable from others of its class, when its name does not:
 * the words a text shows, the type of a 3D light, the class (its own or its
 * tile's) and the id a Tiled object was given, and what its body collides as. A level's
 * collision shapes are twenty `Renderable`s without it, its lights a dozen
 * `Light3d`s, and a HUD's labels as many `Text`s.
 * @param target - the renderable
 * @returns the details in a few words, or an empty string
 */
export function detailOf(target: Renderable): string {
	const fields = target as unknown as Record<string, unknown>;
	const parts: string[] = [];
	if (target instanceof Text || target instanceof BitmapText) {
		const words = wordsOf(target);
		if (words !== "") {
			parts.push(words);
		}
	}
	if (target instanceof Light3d) {
		parts.push(target.type);
	}
	// the renderable's own, or else what the map says
	const given = fields.class;
	const tiledClass =
		typeof given === "string" && given !== "" ? given : classInMap(target);
	if (tiledClass !== undefined) {
		parts.push(tiledClass);
	}
	const body = fields.body as { collisionType?: unknown } | undefined;
	if (typeof body?.collisionType === "number") {
		const name = collisionName(body.collisionType);
		if (name !== undefined) {
			parts.push(name);
		}
	}
	if (typeof fields.id === "number") {
		parts.push(`#${String(fields.id)}`);
	}
	return parts.join(" ");
}
