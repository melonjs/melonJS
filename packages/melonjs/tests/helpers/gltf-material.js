/** a 4 × 4 PNG of one colour, as bytes */
async function solidPNG(css) {
	const canvas = document.createElement("canvas");
	canvas.width = 4;
	canvas.height = 4;
	const c2d = canvas.getContext("2d");
	c2d.fillStyle = css;
	c2d.fillRect(0, 0, 4, 4);
	const blob = await new Promise((resolve) => {
		canvas.toBlob(resolve, "image/png");
	});
	return new Uint8Array(await blob.arrayBuffer());
}

/**
 * A one-quad GLB with two embedded images, a red base colour (image 0) and a
 * "tilted up" normal map (image 1), and the given material, on `copies`
 * primitives of the one mesh: for the glTF material specs.
 * @param {object} material - the glTF material
 * @param {number} [copies=1] - how many primitives of the mesh use it
 * @returns {Promise<ArrayBuffer>} the GLB
 */
export async function buildGLB(material, copies = 1) {
	const positions = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
	const uvs = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
	const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
	const base = await solidPNG("#ff0000");
	const normal = await solidPNG("rgb(128, 218, 218)");

	const pad = (n) => {
		return (4 - (n % 4)) % 4;
	};
	const parts = [positions, uvs, indices, base, normal];
	let offset = 0;
	const offsets = parts.map((p) => {
		const at = offset;
		offset += p.byteLength + pad(p.byteLength);
		return at;
	});
	const bin = new Uint8Array(offset);
	parts.forEach((p, i) => {
		bin.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), offsets[i]);
	});

	const json = {
		asset: { version: "2.0" },
		extensionsUsed: ["KHR_texture_transform"],
		scene: 0,
		scenes: [{ nodes: [0] }],
		nodes: [{ mesh: 0 }],
		meshes: [
			{
				primitives: Array.from({ length: copies }, () => {
					return {
						attributes: { POSITION: 0, TEXCOORD_0: 1 },
						indices: 2,
						material: 0,
					};
				}),
			},
		],
		materials: [material],
		textures: [{ source: 0 }, { source: 1 }],
		images: [
			{ bufferView: 3, mimeType: "image/png" },
			{ bufferView: 4, mimeType: "image/png" },
		],
		accessors: [
			{
				bufferView: 0,
				componentType: 5126,
				count: 4,
				type: "VEC3",
				min: [-1, -1, 0],
				max: [1, 1, 0],
			},
			{ bufferView: 1, componentType: 5126, count: 4, type: "VEC2" },
			{ bufferView: 2, componentType: 5123, count: 6, type: "SCALAR" },
		],
		bufferViews: parts.map((p, i) => {
			return { buffer: 0, byteOffset: offsets[i], byteLength: p.byteLength };
		}),
		buffers: [{ byteLength: bin.byteLength }],
	};

	const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
	const jsonPad = new Uint8Array(jsonBytes.length + pad(jsonBytes.length)).fill(
		0x20,
	);
	jsonPad.set(jsonBytes);
	const total = 12 + 8 + jsonPad.length + 8 + bin.length;
	const glb = new Uint8Array(total);
	const dv = new DataView(glb.buffer);
	dv.setUint32(0, 0x46546c67, true);
	dv.setUint32(4, 2, true);
	dv.setUint32(8, total, true);
	dv.setUint32(12, jsonPad.length, true);
	dv.setUint32(16, 0x4e4f534a, true);
	glb.set(jsonPad, 20);
	dv.setUint32(20 + jsonPad.length, bin.length, true);
	dv.setUint32(24 + jsonPad.length, 0x004e4942, true);
	glb.set(bin, 28 + jsonPad.length);
	return glb.buffer;
}
