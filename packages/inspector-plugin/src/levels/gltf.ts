import {
	GLTFModel,
	InstancedMesh,
	Light3d,
	Mesh,
	type Renderable,
} from "melonjs";
import { formatNumber } from "../format.ts";
import { asNumber, asObject, asText, field, fixed, read } from "../reading.ts";
import type { InspectorGroup, InspectorProperty } from "../types.ts";

/**
 * 3D content: a mesh, a model loaded from a glTF or GLB file with its
 * animations, a light. What a developer asks of one: how heavy it is, what
 * it is drawn with, what it is playing.
 */

// how many triangles a mesh is drawn with
function trianglesOf(mesh: Renderable): number {
	const indices = read(mesh, "indices");
	return ArrayBuffer.isView(indices)
		? Math.floor((indices as unknown as ArrayLike<number>).length / 3)
		: 0;
}

function verticesOf(mesh: Renderable): number {
	return asNumber(read(mesh, "vertexCount")) ?? 0;
}

// the picture a mesh is drawn with, when it has one of its own
function textureOf(mesh: Renderable): string {
	if (read(mesh, "_samplesTexture") === false) {
		return "none";
	}
	const atlas = asObject(read(mesh, "texture"));
	const getTexture = read(atlas, "getTexture");
	let image: object | undefined;
	try {
		image =
			typeof getTexture === "function"
				? asObject((getTexture as () => unknown).call(atlas))
				: undefined;
	} catch {
		image = undefined;
	}
	const width = asNumber(read(image, "width"));
	const height = asNumber(read(image, "height"));
	if (width === undefined || height === undefined) {
		return "yes";
	}
	// a single white pixel stands for "no texture"
	return width <= 1 && height <= 1
		? "none"
		: `${String(width)} × ${String(height)}`;
}

// a color kept as three numbers from 0 to 1, when it is not black
function lightOf(value: unknown): string | undefined {
	if (!ArrayBuffer.isView(value) && !Array.isArray(value)) {
		return undefined;
	}
	const channels = Array.from(value as ArrayLike<number>).slice(0, 3);
	return channels.every((channel) => channel === 0)
		? undefined
		: channels.map(formatNumber).join(", ");
}

// the joints of the skeleton that bends a part of a model
function jointsOf(mesh: Renderable): number | undefined {
	const skinned = read(asObject(mesh.ancestor), "_skinned");
	if (!Array.isArray(skinned)) {
		return undefined;
	}
	for (const entry of skinned) {
		if (read(asObject(entry), "mesh") === mesh) {
			const joints = read(asObject(read(asObject(entry), "skin")), "joints");
			return Array.isArray(joints) ? joints.length : undefined;
		}
	}
	return undefined;
}

// a setting only when it was given: zero and false are what a mesh starts with
function set(value: unknown): unknown {
	return value === 0 || value === false ? undefined : value;
}

const MESH: InspectorProperty[] = [
	{ label: "Vertices", get: verticesOf },
	{ label: "Triangles", get: trianglesOf },
	{
		label: "Instances",
		get: (target) =>
			target instanceof InstancedMesh
				? `${String(target.visibleInstanceCount)} drawn of ${String(target.instanceCount)}`
				: undefined,
	},
	{
		label: "Part of",
		get: (target) =>
			target.ancestor instanceof GLTFModel
				? (asText(target.ancestor.name) ?? "a model")
				: undefined,
	},
	{
		label: "Skinned by",
		get: (target) => {
			const joints = jointsOf(target);
			return joints === undefined ? undefined : `${String(joints)} joints`;
		},
	},
	{ label: "Texture", get: textureOf },
	field("Texture repeat", "textureRepeat"),
	{
		label: "Vertex colors",
		get: (target) =>
			read(target, "vertexColors") === undefined ? undefined : true,
	},
	field("Lit", "lit"),
	{
		label: "Double sided",
		get: (target) => {
			const cull = read(target, "cullBackFaces");
			return typeof cull === "boolean" ? !cull : undefined;
		},
	},
	field("Transparent", "transparent"),
	{ label: "Alpha cutoff", get: (target) => set(read(target, "alphaCutoff")) },
	{ label: "Emissive", get: (target) => lightOf(read(target, "emissive")) },
	{ label: "Specular", get: (target) => lightOf(read(target, "specular")) },
	{ label: "Shininess", get: (target) => set(read(target, "shininess")) },
	field("Fog", "fog"),
	field("Depth test", "depthTest"),
	{ label: "Overlay", get: (target) => set(read(target, "overlay")) },
	field("Ground shadow", "castGroundShadow"),
	field("Pickable", "pickable"),
];

const seconds = (value: number): string =>
	`${formatNumber(Math.round(value * 100) / 100)} s`;

// the meshes a model is made of
function partsOf(model: GLTFModel): Renderable[] {
	return model
		.getChildren()
		.filter((child): child is Renderable => child instanceof Mesh);
}

// "Walk (1.2 s), Idle (3 s)"
function clipsOf(model: GLTFModel): string | undefined {
	const clips = asObject(read(model, "anim"));
	const names = model.getAnimationNames();
	if (names.length === 0) {
		return undefined;
	}
	return names
		.map((name) => {
			const duration = asNumber(read(asObject(read(clips, name)), "duration"));
			return duration === undefined ? name : `${name} (${seconds(duration)})`;
		})
		.join(", ");
}

// a row of a model: the section is only shown for one
function modelField(
	label: string,
	get: (model: GLTFModel) => unknown,
): InspectorProperty {
	return {
		label,
		get: (target) => (target instanceof GLTFModel ? get(target) : undefined),
	};
}

const MODEL: InspectorProperty[] = [
	modelField("Parts", (model) => `${String(partsOf(model).length)} meshes`),
	modelField("Vertices in all", (model) =>
		partsOf(model).reduce((sum, part) => sum + verticesOf(part), 0),
	),
	modelField("Triangles in all", (model) =>
		partsOf(model).reduce((sum, part) => sum + trianglesOf(part), 0),
	),
	modelField("Nodes", (model) => model.getNodeNames().length),
	{
		label: "Skinned parts",
		get: (target) => {
			const skinned = read(target, "_skinned");
			return Array.isArray(skinned) && skinned.length > 0
				? skinned.length
				: undefined;
		},
	},
	modelField("Animations", clipsOf),
	modelField(
		"Playing",
		(model) =>
			asText(read(asObject(read(model, "current")), "name")) ??
			(model.getAnimationNames().length === 0 ? undefined : "nothing"),
	),
	{
		label: "At",
		get: (target) => {
			const current = asObject(read(target, "current"));
			const time = asNumber(read(current, "time"));
			const length = asNumber(read(current, "length"));
			return asText(read(current, "name")) === undefined ||
				time === undefined ||
				length === undefined
				? undefined
				: `${seconds(time)} of ${seconds(length)}`;
		},
	},
	field("Speed", "animationspeed"),
	field("Paused", "animationpause"),
	{
		label: "Crossfade",
		get: (target) => {
			const fade = asNumber(read(target, "crossfade"));
			return fade === undefined || fade === 0
				? undefined
				: `${formatNumber(fade)} ms`;
		},
	},
];

const degrees = (radians: number): string =>
	`${formatNumber(Math.round(((radians * 180) / Math.PI) * 100) / 100)}°`;

// a row of a light that only some types of light have
function lightField(
	label: string,
	types: string[],
	get: (light: Light3d) => unknown,
): InspectorProperty {
	return {
		label,
		get: (target) =>
			target instanceof Light3d && types.includes(target.type)
				? get(target)
				: undefined,
	};
}

const LIGHT: InspectorProperty[] = [
	field("Type", "type"),
	field("Color", "color"),
	field("Intensity", "intensity"),
	lightField("Direction", ["directional", "spot"], (light) => light.direction),
	lightField("Placed at", ["point", "spot"], (light) => light.position),
	lightField("Range", ["point", "spot"], (light) => light.range),
	lightField(
		"Cone",
		["spot"],
		(light) =>
			`${degrees(light.innerConeAngle)} to ${degrees(light.outerConeAngle)}`,
	),
];

/**
 * The sections for 3D content.
 * @returns the sections, in the order they are shown
 */
export function gltfGroups(): InspectorGroup[] {
	return [
		{
			title: "Model",
			properties: (target) => (target instanceof GLTFModel ? MODEL : []),
		},
		{
			title: "Mesh",
			properties: (target) => (target instanceof Mesh ? MESH : []),
		},
		{
			title: "Light",
			properties: (target) => (target instanceof Light3d ? LIGHT : []),
		},
	];
}

/** the scene file's own figures, counted once a scene */
const figures = new WeakMap<object, InspectorProperty[]>();

/**
 * What the loaded glTF scene is: how much it holds.
 * @param scene - the scene, as the level director keeps it
 * @returns the rows of the Level section
 */
export function gltfLevelRows(scene: object): InspectorProperty[] {
	const known = figures.get(scene);
	if (known !== undefined) {
		return known;
	}
	const data = asObject(read(scene, "data"));
	const parts = read(data, "nodes");
	const list: unknown[] = Array.isArray(parts) ? parts : [];
	let vertices = 0;
	let triangles = 0;
	const images = new Set<unknown>();
	for (const entry of list) {
		const part = asObject(entry);
		vertices += asNumber(read(part, "vertexCount")) ?? 0;
		const indices = read(part, "indices");
		triangles += ArrayBuffer.isView(indices)
			? Math.floor((indices as unknown as ArrayLike<number>).length / 3)
			: 0;
		const image = read(part, "image");
		if (image !== undefined && image !== null) {
			images.add(image);
		}
	}
	const count = (key: string): number | undefined => {
		const value = read(data, key);
		return Array.isArray(value) && value.length > 0 ? value.length : undefined;
	};
	const graph = asObject(read(asObject(read(data, "graph")), "nodes"));
	const animations = read(data, "animations");
	const bounds = asObject(read(data, "bounds"));
	const corner = (value: unknown): string =>
		Array.from((value ?? []) as ArrayLike<number>)
			.map(formatNumber)
			.join(", ");
	const rows = [
		fixed("Scene", read(scene, "name")),
		fixed("Made with", "glTF"),
		fixed("Nodes", graph === undefined ? undefined : Object.keys(graph).length),
		fixed("Meshes", list.length),
		fixed("Vertices in all", vertices),
		fixed("Triangles in all", triangles),
		fixed("Textures", images.size),
		fixed(
			"Animations",
			Array.isArray(animations) && animations.length > 0
				? animations
						.map((clip) => String(read(asObject(clip), "name")))
						.join(", ")
				: undefined,
		),
		fixed("Skins", count("skins")),
		fixed("Lights", count("lights")),
		fixed("Cameras", count("cameras")),
		fixed(
			"Bounds",
			bounds === undefined
				? undefined
				: `${corner(read(bounds, "min"))}  →  ${corner(read(bounds, "max"))}`,
		),
	];
	figures.set(scene, rows);
	return rows;
}
