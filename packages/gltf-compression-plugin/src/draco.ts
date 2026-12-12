import type { GLTFUtils } from "melonjs";
import { whileUsed } from "./load.ts";

/** a Draco object living in the decoder's memory */
interface DracoObject {
	ptr: number;
}

/** what a Draco decode reports */
interface DracoStatus {
	ok(): boolean;
	error_msg(): string;
}

/** a decoded mesh */
interface DracoMesh extends DracoObject {
	num_points(): number;
	num_faces(): number;
}

/** an attribute of a decoded mesh */
interface DracoAttribute extends DracoObject {
	num_components(): number;
}

/** the decoder */
interface DracoDecoder extends DracoObject {
	DecodeArrayToMesh(
		data: Uint8Array,
		length: number,
		mesh: DracoMesh,
	): DracoStatus;
	GetAttributeByUniqueId(mesh: DracoMesh, id: number): DracoAttribute;
	GetAttributeDataArrayForAllPoints(
		mesh: DracoMesh,
		attribute: DracoAttribute,
		dataType: number,
		byteLength: number,
		ptr: number,
	): boolean;
	GetTrianglesUInt32Array(
		mesh: DracoMesh,
		byteLength: number,
		ptr: number,
	): boolean;
}

/**
 * The parts of the Draco module the decoder uses.
 * @ignore
 */
export interface DracoModule {
	Decoder: new () => DracoDecoder;
	Mesh: new () => DracoMesh;
	destroy(object: DracoObject): void;
	_malloc(byteLength: number): number;
	_free(ptr: number): void;
	HEAPF32: Float32Array<ArrayBuffer>;
	DT_INT8: number;
	DT_UINT8: number;
	DT_INT16: number;
	DT_UINT16: number;
	DT_UINT32: number;
	DT_FLOAT32: number;
}

/** Draco's names for the component types */
type DracoDataType =
	| "DT_INT8"
	| "DT_UINT8"
	| "DT_INT16"
	| "DT_UINT16"
	| "DT_UINT32"
	| "DT_FLOAT32";

type TypedArrayConstructor =
	| Int8ArrayConstructor
	| Uint8ArrayConstructor
	| Int16ArrayConstructor
	| Uint16ArrayConstructor
	| Uint32ArrayConstructor
	| Float32ArrayConstructor;

/** each glTF component type: its typed array, and Draco's name for it */
const COMPONENT: Record<
	number,
	{ array: TypedArrayConstructor; dataType: DracoDataType } | undefined
> = {
	5120: { array: Int8Array, dataType: "DT_INT8" },
	5121: { array: Uint8Array, dataType: "DT_UINT8" },
	5122: { array: Int16Array, dataType: "DT_INT16" },
	5123: { array: Uint16Array, dataType: "DT_UINT16" },
	5125: { array: Uint32Array, dataType: "DT_UINT32" },
	5126: { array: Float32Array, dataType: "DT_FLOAT32" },
};

/**
 * the component type's typed array and Draco data type
 * @param componentType - a glTF component type
 * @returns them, or throws for a type glTF has no accessor of
 */
function component(componentType: number) {
	const entry = COMPONENT[componentType];
	if (entry === undefined) {
		throw new Error(`Draco: no accessor has component type ${componentType}`);
	}
	return entry;
}

/**
 * Have Draco write values into its memory, and copy them out: the next call
 * reuses that memory.
 * @param draco - the Draco module
 * @param array - the typed array the values are read as
 * @param count - how many values
 * @param fill - writes them at `ptr`, and says whether it could
 * @param what - what they are, for the message
 * @returns a copy of the values
 */
function readFromHeap(
	draco: DracoModule,
	array: TypedArrayConstructor,
	count: number,
	fill: (ptr: number, byteLength: number) => boolean,
	what: string,
) {
	const byteLength = count * array.BYTES_PER_ELEMENT;
	const ptr = draco._malloc(byteLength);
	try {
		// when it cannot, Draco writes nothing: the memory holds what it held
		if (!fill(ptr, byteLength)) {
			throw new Error(`Draco: cannot read ${what} as ${array.name}`);
		}
		return new array(draco.HEAPF32.buffer, ptr, count).slice();
	} finally {
		draco._free(ptr);
	}
}

/**
 * Google's Draco decoder, imported and compiled when a model first needs it,
 * so bundlers put it in a chunk of its own, and let go when idle.
 */
const withDraco = whileUsed(async () => {
	const { createDraco } = await import("./draco_module.ts");
	return createDraco();
});

/**
 * Decodes the primitives of `KHR_draco_mesh_compression`.
 * @ignore
 */
export const dracoDecoder: GLTFUtils.GLTFPrimitiveDecoder = {
	decodePrimitive(primitive) {
		return withDraco((draco) => {
			return decode(draco, primitive);
		});
	},
};

/**
 * Decode one primitive.
 * @param draco - the Draco module
 * @param primitive - the compressed primitive
 * @returns its attributes and indices
 */
function decode(
	draco: DracoModule,
	primitive: GLTFUtils.GLTFCompressedPrimitive,
): GLTFUtils.GLTFDecodedPrimitive {
	const decoder = new draco.Decoder();
	const mesh = new draco.Mesh();
	try {
		const status = decoder.DecodeArrayToMesh(
			primitive.source,
			primitive.source.byteLength,
			mesh,
		);
		if (!status.ok() || mesh.ptr === 0) {
			throw new Error(
				`Draco: the primitive does not decode (${status.error_msg()})`,
			);
		}
		const points = mesh.num_points();
		const attributes: Record<string, ArrayBufferView> = {};
		for (const [name, spec] of Object.entries(primitive.attributes)) {
			const attribute = decoder.GetAttributeByUniqueId(mesh, spec.id);
			if (attribute.ptr === 0) {
				throw new Error(
					`Draco: the primitive has no attribute ${spec.id} (${name})`,
				);
			}
			if (attribute.num_components() !== spec.itemSize) {
				throw new Error(
					`Draco: ${name} has ${attribute.num_components()} values a vertex, its accessor ${spec.itemSize}`,
				);
			}
			const { array, dataType } = component(spec.componentType);
			attributes[name] = readFromHeap(
				draco,
				array,
				points * spec.itemSize,
				(ptr, byteLength) => {
					return decoder.GetAttributeDataArrayForAllPoints(
						mesh,
						attribute,
						draco[dataType],
						byteLength,
						ptr,
					);
				},
				name,
			);
		}
		let indices: ArrayBufferView | undefined;
		if (primitive.indices !== undefined) {
			const triangles = readFromHeap(
				draco,
				Uint32Array,
				mesh.num_faces() * 3,
				(ptr, byteLength) => {
					return decoder.GetTrianglesUInt32Array(mesh, byteLength, ptr);
				},
				"the indices",
			);
			indices = component(primitive.indices.componentType).array.from(
				triangles,
			);
		}
		return indices !== undefined ? { attributes, indices } : { attributes };
	} finally {
		draco.destroy(mesh);
		draco.destroy(decoder);
	}
}
