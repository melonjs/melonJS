import { Camera2d, Camera3d, Container, Renderable } from "melonjs";
import { worldBoxOf } from "./bounds3d.ts";
import { className, formatNumber, isSimple } from "./format.ts";
import type { InspectorGroup, InspectorProperty } from "./types.ts";

// Read a field by name, from an object whose class may not declare it: a
// physics body differs with the adapter, a game's renderable has its own.
function read(target: object | null | undefined, key: string): unknown {
	return target === null || target === undefined
		? undefined
		: (target as Record<string, unknown>)[key];
}

function asObject(value: unknown): object | undefined {
	return typeof value === "object" && value !== null ? value : undefined;
}

// a property that reads one field of the renderable
function field(label: string, key: string): InspectorProperty {
	return {
		label,
		get: (target) => read(target, key),
	};
}

// a property that reads one field of the renderable's physics body
function bodyField(label: string, key: string): InspectorProperty {
	return {
		label,
		get: (target) => read(asObject(read(target, "body")), key),
	};
}

// a bit mask as it is written in code
function asMask(value: unknown): unknown {
	return typeof value === "number"
		? `0x${(value >>> 0).toString(16).toUpperCase()}`
		: value;
}

// whether a transform turns and scales in the screen plane only
function isFlat(m: ArrayLike<number>): boolean {
	const small = 1e-6;
	return (
		Math.abs(m[2]) < small &&
		Math.abs(m[6]) < small &&
		Math.abs(m[8]) < small &&
		Math.abs(m[9]) < small
	);
}

const NODE: InspectorProperty[] = [
	{ label: "Class", get: (target) => className(target) },
	field("Name", "name"),
	field("GUID", "GUID"),
	{
		label: "Parent",
		get: (target) => {
			const parent = asObject(read(target, "ancestor"));
			if (parent === undefined) {
				return undefined;
			}
			const name = read(parent, "name");
			return typeof name === "string" && name !== "" ? name : className(parent);
		},
	},
];

const TRANSFORM: InspectorProperty[] = [
	field("Position", "pos"),
	{
		label: "Size",
		get: (target) =>
			Number.isFinite(target.width) && Number.isFinite(target.height)
				? { x: target.width, y: target.height }
				: "unbounded",
	},
	field("Anchor", "anchorPoint"),
	{
		label: "Rotation",
		get: (target) => {
			// the 2D part of the matrix `rotate()` and `scale()` write to
			const m = target.currentTransform.val;
			if (!isFlat(m)) {
				return "in 3D";
			}
			return `${String(Math.round(((Math.atan2(m[1], m[0]) * 180) / Math.PI) * 100) / 100)}°`;
		},
	},
	{
		label: "Scale",
		get: (target) => {
			const m = target.currentTransform.val;
			if (!isFlat(m)) {
				return {
					x: Math.hypot(m[0], m[1], m[2]),
					y: Math.hypot(m[4], m[5], m[6]),
					z: Math.hypot(m[8], m[9], m[10]),
				};
			}
			return { x: Math.hypot(m[0], m[1]), y: Math.hypot(m[4], m[5]) };
		},
	},
	{
		label: "Bounds",
		get: (target) => {
			const bounds = target.getBounds();
			return bounds.isFinite() ? bounds : "unbounded";
		},
	},
	{
		label: "3D box",
		// what a mesh takes in the world, from one corner to the other
		get: (target) => {
			if (typeof read(target, "getBounds3d") !== "function") {
				return undefined;
			}
			const box = worldBoxOf(target);
			return box === null
				? undefined
				: `${[box.minX, box.minY, box.minZ].map(formatNumber).join(", ")}  →  ${[box.maxX, box.maxY, box.maxZ].map(formatNumber).join(", ")}`;
		},
	},
];

const DISPLAY: InspectorProperty[] = [
	field("Opacity", "alpha"),
	field("Tint", "tint"),
	field("Blend mode", "blendMode"),
	field("Visibility layer", "visibilityLayer"),
	field("Floating", "floating"),
	field("In viewport", "inViewport"),
	field("Always update", "alwaysUpdate"),
	field("Update when paused", "updateWhenPaused"),
	// false is what opts a renderable in to collisions and pointer events
	field("Kinematic", "isKinematic"),
];

const CONTAINER: InspectorProperty[] = [
	{
		label: "Children",
		get: (target) => (target as Container).getChildren().length,
	},
	field("Sort on", "sortOn"),
	field("Auto sort", "autoSort"),
	field("Auto depth", "autoDepth"),
	field("Clipping", "clipping"),
];

const SPRITE: InspectorProperty[] = [
	{
		label: "Frame",
		get: (target) => {
			const frame = asObject(read(target, "current"));
			const name = read(frame, "name");
			return name === undefined ? read(frame, "idx") : name;
		},
	},
	field("Animation paused", "animationpause"),
	field("Animation speed", "animationspeed"),
];

const BODY: InspectorProperty[] = [
	{
		label: "Type",
		get: (target) => {
			const body = asObject(read(target, "body"));
			const isStatic = read(body, "isStatic");
			if (typeof isStatic !== "boolean") {
				return undefined;
			}
			return isStatic ? "static" : "dynamic";
		},
	},
	bodyField("Sensor", "isSensor"),
	bodyField("Velocity", "vel"),
	bodyField("Max velocity", "maxVel"),
	bodyField("Friction", "friction"),
	bodyField("Mass", "mass"),
	bodyField("Bounce", "bounce"),
	bodyField("Gravity scale", "gravityScale"),
	{
		label: "Collision type",
		get: (target) =>
			asMask(read(asObject(read(target, "body")), "collisionType")),
	},
	{
		label: "Collision mask",
		get: (target) =>
			asMask(read(asObject(read(target, "body")), "collisionMask")),
	},
	{
		label: "Shapes",
		get: (target) => {
			const shapes = read(asObject(read(target, "body")), "shapes");
			return Array.isArray(shapes) ? shapes.length : undefined;
		},
	},
	bodyField("Falling", "falling"),
	bodyField("Jumping", "jumping"),
];

const degrees = (radians: number): string =>
	`${formatNumber(Math.round(((radians * 180) / Math.PI) * 100) / 100)}°`;

// a property that reads one value of a camera
function cameraField(
	label: string,
	get: (camera: Camera2d) => unknown,
): InspectorProperty {
	return {
		label,
		get: (target) => (target instanceof Camera2d ? get(target) : undefined),
	};
}

// the same, of a 3D camera: left out for a 2D one
function camera3dField(
	label: string,
	get: (camera: Camera3d) => unknown,
): InspectorProperty {
	return {
		label,
		get: (target) => (target instanceof Camera3d ? get(target) : undefined),
	};
}

const CAMERA: InspectorProperty[] = [
	cameraField("Zoom", (camera) => camera.zoom),
	cameraField("Following", (camera) => camera.target !== null),
	cameraField("Bounds", (camera) =>
		camera.bounds.isFinite() ? camera.bounds : "unbounded",
	),
	cameraField("Sees", (camera) =>
		camera instanceof Camera3d ? undefined : camera.worldView,
	),
	cameraField("On screen at", (camera) => ({
		x: camera.screenX,
		y: camera.screenY,
	})),
	camera3dField("Projection", (camera) => camera.projection),
	camera3dField("Field of view", (camera) => degrees(camera.fov)),
	camera3dField("Near", (camera) => camera.frustum.near),
	camera3dField("Far", (camera) => camera.frustum.far),
	camera3dField("Yaw", (camera) => degrees(camera.yaw)),
	camera3dField("Pitch", (camera) => degrees(camera.pitch)),
	camera3dField("Roll", (camera) => degrees(camera.roll)),
	camera3dField("Fog", (camera) => camera.fog !== null),
	cameraField(
		"Note",
		() =>
			"while the inspector is open, the position, angles and zoom are its own view",
	),
];

/** a tile layer, as far as the Tile section reads it */
interface TileSource {
	getTile: (x: number, y: number) => unknown;
}

/**
 * Where on the game the last click landed, and what it selected: what the
 * Tile section needs to name the tile under the pointer.
 */
export interface PickContext {
	/** the click that made the selection, or `null` when it came otherwise */
	pick: { target: Renderable; x: number; y: number } | null;
}

// the tile the click that selected this layer landed on
function pickedTile(
	target: Renderable,
	context: PickContext,
): object | undefined {
	const pick = context.pick;
	const source = target as unknown as Partial<TileSource>;
	if (pick?.target !== target || typeof source.getTile !== "function") {
		return undefined;
	}
	return asObject(source.getTile(pick.x, pick.y));
}

function tileGroup(context: PickContext): InspectorGroup {
	const tileField = (label: string, key: string): InspectorProperty => ({
		label,
		get: (target) => read(pickedTile(target, context), key),
	});
	const properties: InspectorProperty[] = [
		{
			label: "Cell",
			get: (target) => {
				const tile = pickedTile(target, context);
				return tile === undefined
					? undefined
					: { x: read(tile, "col"), y: read(tile, "row") };
			},
		},
		tileField("Tile id", "tileId"),
		{
			label: "Tileset",
			get: (target) =>
				read(asObject(read(pickedTile(target, context), "tileset")), "name"),
		},
		tileField("Flipped X", "flippedX"),
		tileField("Flipped Y", "flippedY"),
		tileField("Flipped diagonally", "flippedAD"),
	];
	return {
		title: "Tile under the click",
		properties: (target) =>
			pickedTile(target, context) === undefined ? [] : properties,
	};
}

/** fields the sections above already show, or that say nothing to a reader */
const HIDDEN_FIELDS = new Set([
	"name",
	"GUID",
	"alpha",
	"blendMode",
	"floating",
	"alwaysUpdate",
	"updateWhenPaused",
	"isKinematic",
	"autoSort",
	"autoDepth",
	"clipping",
	"pos",
	"anchorPoint",
	"isDirty",
	"isPersistent",
	"autoTransform",
	"isRenderable",
	"visibleInAllCameras",
	"onVisibilityChange",
	"shapeType",
	"type",
	"root",
	"enableChildBoundsUpdate",
	"drawCount",
	"edges",
	"indices",
	"points",
	// a sprite's
	"offset",
	"isVideo",
	"animationspeed",
	"animationpause",
]);

let engineFieldNames: Set<string> | undefined;

// The fields every renderable and every container has: the engine's, not the
// game's. Read once from a plain one of each, so the list follows the engine.
function engineFields(): Set<string> {
	engineFieldNames ??= new Set([
		...Object.keys(new Renderable(0, 0, 1, 1)),
		...Object.keys(new Container(0, 0, 1, 1)),
	]);
	return engineFieldNames;
}

// A renderable's own fields with a value that reads on one line: mostly what
// the game itself put on it (`health`, `speed`, `state`).
function ownFields(target: Renderable): InspectorProperty[] {
	const properties: InspectorProperty[] = [];
	const engine = engineFields();
	for (const key of Object.keys(target)) {
		if (key.startsWith("_") || HIDDEN_FIELDS.has(key) || engine.has(key)) {
			continue;
		}
		if (isSimple(read(target, key))) {
			properties.push(field(key, key));
		}
	}
	return properties;
}

/**
 * The sections the Inspector dock shows, in order. A copy is made for each
 * plugin, so a game adding its own does not change another's.
 * @param context - where the last click landed, for the Tile section
 * @returns the built-in groups
 */
export function defaultGroups(context: PickContext): InspectorGroup[] {
	return [
		{ title: "Node", properties: () => NODE },
		{ title: "Transform", properties: () => TRANSFORM },
		{ title: "Display", properties: () => DISPLAY },
		{
			title: "Camera",
			properties: (target) => (target instanceof Camera2d ? CAMERA : []),
		},
		tileGroup(context),
		{
			title: "Container",
			properties: (target) => (target instanceof Container ? CONTAINER : []),
		},
		{
			title: "Sprite",
			properties: (target) =>
				asObject(read(target, "current")) !== undefined &&
				read(target, "animationspeed") !== undefined
					? SPRITE
					: [],
		},
		{
			title: "Physics body",
			properties: (target) =>
				asObject(read(target, "body")) === undefined ? [] : BODY,
		},
		{ title: "Fields", properties: ownFields },
	];
}
