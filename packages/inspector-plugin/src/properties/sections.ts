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
import {
	className,
	formatDegrees,
	formatValue,
	isSimple,
} from "../util/format.ts";
import { NodePath } from "../util/nodePath.ts";
import { asObject, call, read } from "../util/read.ts";
import { isReference } from "./references.ts";
import { field } from "./rows.ts";
import { effectsOf } from "./shaders.ts";
import { isTrail, TRAIL } from "./trail.ts";
import { TRANSFORM } from "./transform.ts";

// a property that reads one field of the renderable's physics body
function bodyField(label: string, key: string): InspectorProperty {
	return {
		label,
		get: (target) => read(asObject(read(target, "body")), key),
	};
}

// the physics adapter of the world a renderable is in
function adapterOf(target: Renderable): object | undefined {
	const world = asObject(read(asObject(read(target, "parentApp")), "world"));
	return asObject(read(world, "adapter"));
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

// the height of a sprite that stands up (melonJS 20.24)
function extrusionOf(target: Renderable): object | undefined {
	return asObject(read(target, "extrusion"));
}

const EXTRUSION: InspectorProperty[] = [
	["Height", "height"],
	["Elevation", "elevation"],
	["Taper", "taper"],
	["Shade", "shade"],
	["Shadow opacity", "shadowOpacity"],
	["Shadow offset", "shadowOffset"],
	["Layers", "layers"],
].map(([label, key]) => ({
	label,
	get: (target) => read(extrusionOf(target), key),
}));

// The first of these a body has. The built-in body has fields; an adapter's is
// the physics engine's own, which has methods, named its own way.
function bodyRow(label: string, ...keys: string[]): InspectorProperty {
	return {
		label,
		get: (target) => {
			const body = asObject(read(target, "body"));
			for (const key of keys) {
				const value = read(body, key);
				const given = typeof value === "function" ? call(body, key) : value;
				if (given !== undefined) {
					return given;
				}
			}
			return undefined;
		},
	};
}

const isStatic = bodyRow("Static", "isStatic", "isFixed");
const isKinematic = bodyRow("Kinematic", "isKinematic");

const BODY: InspectorProperty[] = [
	{
		label: "Type",
		get: (target) => {
			const fixed = isStatic.get(target);
			if (typeof fixed !== "boolean") {
				return undefined;
			}
			if (fixed) {
				return "static";
			}
			return isKinematic.get(target) === true ? "kinematic" : "dynamic";
		},
	},
	bodyField("Sensor", "isSensor"),
	{
		label: "Velocity",
		get: (target) => {
			const adapter = adapterOf(target);
			return (
				read(asObject(read(target, "body")), "vel") ??
				call(adapter, "getVelocity3d", target) ??
				call(adapter, "getVelocity", target)
			);
		},
	},
	bodyField("Max velocity", "maxVel"),
	bodyField("Friction", "friction"),
	bodyRow("Mass", "mass", "getMass"),
	bodyField("Bounce", "bounce"),
	bodyRow("Gravity scale", "gravityScale", "getGravityScale"),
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
			const shapes =
				read(asObject(read(target, "body")), "shapes") ??
				call(adapterOf(target), "getBodyShapes", target);
			return Array.isArray(shapes) ? shapes.length : undefined;
		},
	},
	bodyField("Falling", "falling"),
	bodyField("Jumping", "jumping"),
];

// the vehicle a body carries, on a physics adapter that has them: read by
// name, as the inspector needs no adapter
function vehicleOf(target: Renderable): object | undefined {
	if (asObject(read(target, "body")) === undefined) {
		return undefined;
	}
	return asObject(call(adapterOf(target), "getVehicle", target));
}

// its wheels, as the adapter gives them
function wheelsOf(target: Renderable): object[] {
	const wheels = read(vehicleOf(target), "wheels");
	return Array.isArray(wheels)
		? wheels.filter((wheel) => asObject(wheel) !== undefined)
		: [];
}

const vehicleField = (label: string, key: string): InspectorProperty => ({
	label,
	get: (target) => read(vehicleOf(target), key),
});

const VEHICLE: InspectorProperty[] = [
	vehicleField("Speed", "speed"),
	vehicleField("Engine force", "engineForce"),
	vehicleField("Brake", "brake"),
	{
		label: "Steering",
		get: (target) => {
			const angle = read(vehicleOf(target), "steering");
			return typeof angle === "number" ? formatDegrees(angle) : undefined;
		},
	},
	{
		label: "Wheels on the ground",
		get: (target) => {
			const wheels = wheelsOf(target);
			const down = wheels.filter((wheel) => read(wheel, "isInContact"));
			return `${String(down.length)} of ${String(wheels.length)}`;
		},
	},
	{
		label: "Side friction",
		get: (target) => eachWheel(target, "sideFriction"),
	},
	{
		label: "Friction slip",
		get: (target) => eachWheel(target, "frictionSlip"),
	},
];

// one value for all the wheels when they share it, or each one's
function eachWheel(target: Renderable, key: string): string | undefined {
	const values = wheelsOf(target).map((wheel) => read(wheel, key));
	const texts = [...new Set(values.map(formatValue))];
	return texts.length === 1 ? texts[0] : values.map(formatValue).join(", ");
}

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

// an angle in degrees, or nothing for a camera without it
function angle(radians: unknown): string | undefined {
	return typeof radians === "number" ? formatDegrees(radians) : undefined;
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
	// a 2D camera has these two since melonJS 20.24
	cameraField("Pitch", (camera) => angle(read(camera, "pitch"))),
	cameraField("Roll", (camera) => angle(read(camera, "roll"))),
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
			title: "Extrusion",
			properties: (target) =>
				extrusionOf(target) === undefined ? [] : EXTRUSION,
		},
		{
			title: "Trail",
			properties: (target) => (isTrail(target) ? TRAIL : []),
		},
		{
			title: "Physics body",
			properties: (target) =>
				asObject(read(target, "body")) === undefined ? [] : BODY,
		},
		{
			title: "Vehicle",
			properties: (target) => (vehicleOf(target) === undefined ? [] : VEHICLE),
		},
	];
}
