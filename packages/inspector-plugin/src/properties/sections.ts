import {
	Camera2d,
	Camera3d,
	Container,
	GLTFModel,
	Light3d,
	Renderable,
} from "melonjs";
import { gltfGroups } from "../levels/gltf.ts";
import { ldtkGroups } from "../levels/ldtk.ts";
import { levelGroup } from "../levels/levelInfo.ts";
import { tiledObjectGroup } from "../levels/tiled.ts";
import {
	isLevelLayer,
	layerGroups,
	type PickContext,
} from "../levels/tileLayers.ts";
import { labelOf, parentOf } from "../scene/nodeKind.ts";
import type { InspectorGroup, InspectorProperty } from "../types.ts";
import { className, formatDegrees, isSimple } from "../util/format.ts";
import { NodePath } from "../util/nodePath.ts";
import { asObject, read } from "../util/read.ts";
import { isReference } from "./references.ts";
import { field } from "./rows.ts";
import { effectsOf } from "./shaders.ts";
import { TRANSFORM } from "./transform.ts";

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

/** how deep a tree is followed up to its root: past it, something holds itself */
const DEEPEST = 64;

// The way down to a renderable from the root of the scene; left out for the
// root itself and for a camera, which nothing holds.
function pathOf(target: Renderable): NodePath | undefined {
	const nodes: Renderable[] = [target];
	let node = parentOf(target);
	while (node !== undefined && nodes.length < DEEPEST) {
		nodes.unshift(node);
		node = parentOf(node);
	}
	return nodes.length < 2
		? undefined
		: new NodePath(
				nodes,
				nodes.map((step) => labelOf(step)),
			);
}

const NODE: InspectorProperty[] = [
	{ label: "Class", get: (target) => className(target) },
	field("Name", "name"),
	field("GUID", "GUID"),
	{ label: "Path", get: pathOf },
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
	camera3dField("Field of view", (camera) => formatDegrees(camera.fov)),
	camera3dField("Near", (camera) => camera.frustum.near),
	camera3dField("Far", (camera) => camera.frustum.far),
	camera3dField("Yaw", (camera) => formatDegrees(camera.yaw)),
	camera3dField("Pitch", (camera) => formatDegrees(camera.pitch)),
	camera3dField("Roll", (camera) => formatDegrees(camera.roll)),
	camera3dField("Fog", (camera) => camera.fog !== null),
	cameraField(
		"Note",
		() =>
			"while the inspector is open, the position, angles and zoom are its own view",
	),
];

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
	// a camera's
	"AXIS",
	"edges",
	"indices",
	"points",
	// a mesh's, a model's and a light's, which their sections show
	"vertexCount",
	"lit",
	"cullBackFaces",
	"transparent",
	"alphaCutoff",
	"shininess",
	"fog",
	"depthTest",
	"overlay",
	"castGroundShadow",
	"textureRepeat",
	"instanceLayout",
	"crossfade",
	// an LDtk wall's and entity's
	"intGridValue",
	"intGridName",
	"iid",
	// a sprite's
	"atlasIndices",
	"offset",
	"isVideo",
	"animationspeed",
	"animationpause",
]);

// a 3D light's values, which its Light section shows: a 2D light's, or a
// game's own `intensity` or `range`, are listed as fields
const LIGHT3D_FIELDS = new Set([
	"direction",
	"position",
	"color",
	"intensity",
	"range",
	"innerConeAngle",
	"outerConeAngle",
]);

/** the title of the section listing a renderable's own fields */
export const OWN_FIELDS = "Own fields";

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

// A renderable's own fields: mostly what the game itself put on it. Those
// with a value that reads on one line (`health`, `speed`, `state`), another
// renderable it points at (`target`), and a plain object or list of simple
// values (`stats`, `inventory`), which the dock opens in place.
function ownFields(target: Renderable): InspectorProperty[] {
	// a level's layer has its own sections, and no field a game put on it
	if (isLevelLayer(target)) {
		return [];
	}
	const properties: InspectorProperty[] = [];
	const engine = engineFields();
	const light = target instanceof Light3d;
	for (const key of Object.keys(target)) {
		if (
			key.startsWith("_") ||
			HIDDEN_FIELDS.has(key) ||
			engine.has(key) ||
			(light && LIGHT3D_FIELDS.has(key))
		) {
			continue;
		}
		const value = read(target, key);
		if (isSimple(value) || isReference(value)) {
			properties.push(field(key, key));
		}
	}
	return properties;
}

// The shader effects on the selection, in the order they are applied: each
// with whether it is on, then the values and the pictures it was given.
function effectRows(target: Renderable): InspectorProperty[] {
	const effects = effectsOf(target);
	const rows: InspectorProperty[] = [];
	const several = effects.length > 1;
	effects.forEach((effect, index) => {
		const mark = several ? `${String(index + 1)} ` : "";
		rows.push({
			label: `${mark}${effect.name}`,
			get: (current) => effectsOf(current)[index]?.status,
		});
		for (const [name] of effect.uniforms) {
			rows.push({
				label: `↳ ${mark}${name}`,
				// read again each time: a game animates its uniforms
				get: (current) =>
					effectsOf(current)[index]?.uniforms.find(
						(uniform) => uniform[0] === name,
					)?.[1],
			});
		}
		for (const [name, description] of effect.textures) {
			rows.push({ label: `↳ ${mark}${name}`, get: () => description });
		}
	});
	return rows;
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
		// the game's own values first: what its developer came to read
		{ title: OWN_FIELDS, properties: ownFields },
		// a 3D light has no size, no transform and nothing drawn: its Light
		// section says where it is and how it shines
		{
			title: "Transform",
			properties: (target) => (target instanceof Light3d ? [] : TRANSFORM),
		},
		{
			title: "Display",
			properties: (target) => (target instanceof Light3d ? [] : DISPLAY),
		},
		{ title: "Effects", properties: effectRows },
		{
			title: "Camera",
			properties: (target) => (target instanceof Camera2d ? CAMERA : []),
		},
		levelGroup(),
		...layerGroups(context),
		tiledObjectGroup(),
		...ldtkGroups(),
		...gltfGroups(),
		{
			title: "Container",
			properties: (target) => (target instanceof Container ? CONTAINER : []),
		},
		{
			title: "Sprite",
			properties: (target) =>
				// a model has its own section, with its own animations
				!(target instanceof GLTFModel) &&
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
	];
}
