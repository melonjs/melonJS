/**
 * What the UV transform and texture projection specs draw, and how they read
 * it back: a two-colour texture on quads in world space, and the colour of
 * each pixel as a letter, so a row of the frame reads as a string such as
 * "BBBBBBBBRRRRRRRR".
 *
 * Shared by the WebGL checks of `mesh_uv_transform.spec.js` and the
 * two-backend ones of `mesh_uv_transform_backends.spec.js`.
 */
import { Mesh } from "../../src/index.js";

/**
 * A 4×4 texture: its left half red and its right half blue, or with
 * `vertical`, its top half red and its bottom half blue.
 * @param {boolean} [vertical=false] - split top and bottom
 * @returns {HTMLCanvasElement}
 */
export const splitTexture = (vertical = false) => {
	const c = document.createElement("canvas");
	c.width = 4;
	c.height = 4;
	const g = c.getContext("2d");
	g.fillStyle = "#ff0000";
	g.fillRect(0, 0, vertical ? 4 : 2, vertical ? 2 : 4);
	g.fillStyle = "#0000ff";
	g.fillRect(
		vertical ? 0 : 2,
		vertical ? 2 : 0,
		vertical ? 4 : 2,
		vertical ? 2 : 4,
	);
	return c;
};

/**
 * The normals of a quad facing the camera: render space looks along +z, so
 * its normal is -z (the mesh's bridge negates y only, so the source normal is
 * -z too).
 */
export const TOWARD = [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1];

/**
 * Place a mesh at (x, y) in world space, both faces drawn.
 * @param {Mesh} mesh - the mesh
 * @param {number} x - its centre on the frame
 * @param {number} y - its centre on the frame
 * @returns {Mesh} the mesh
 */
const place = (mesh, x, y) => {
	mesh.pos.set(x, y, 0);
	mesh._useWorldSpace = true;
	mesh.cullBackFaces = false;
	return mesh;
};

/**
 * A flat quad `half * 2` across, centred on (x, y), facing the camera and
 * showing `splitTexture()`.
 * @param {number} half - half its width
 * @param {number} x - its centre on the frame
 * @param {number} y - its centre on the frame
 * @param {object} [extra] - more Mesh settings
 * @param {typeof Mesh} [Kind=Mesh] - the class to make (an InstancedMesh)
 * @returns {Mesh}
 */
export const uvQuad = (half, x, y, extra = {}, Kind = Mesh) => {
	return place(
		new Kind(0, 0, {
			vertices: [
				-half,
				-half,
				0,
				half,
				-half,
				0,
				half,
				half,
				0,
				-half,
				half,
				0,
			],
			uvs: [0, 0, 1, 0, 1, 1, 0, 1],
			indices: [0, 1, 2, 0, 2, 3],
			normals: TOWARD,
			texture: splitTexture(),
			width: half * 2,
			height: half * 2,
			...extra,
		}),
		x,
		y,
	);
};

/**
 * A quad tilted so an orthographic view still shows it whole: its depth
 * follows the frame's y (`"floor"`) or its x (`"side"`). A projection reads
 * the normal it is given rather than the geometry's: (0, 1, 0) makes a floor
 * of the first, (-1, 0, 0) a wall seen from its left of the second.
 * @param {number} half - half its width
 * @param {number} x - its centre on the frame
 * @param {number} y - its centre on the frame
 * @param {string} tilt - `"floor"` or `"side"`
 * @param {number[]} normal - its normal, in the source's Y-up axes
 * @param {object} [extra] - more Mesh settings
 * @returns {Mesh}
 */
export const tiltedQuad = (half, x, y, tilt, normal, extra = {}) => {
	const h = half;
	return place(
		new Mesh(0, 0, {
			vertices:
				tilt === "floor"
					? [-h, -h, -h, h, -h, -h, h, h, h, -h, h, h]
					: [-h, -h, -h, h, -h, h, h, h, h, -h, h, -h],
			uvs: [0, 0, 1, 0, 1, 1, 0, 1],
			indices: [0, 1, 2, 0, 2, 3],
			normals: [...normal, ...normal, ...normal, ...normal],
			texture: splitTexture(),
			width: half * 2,
			height: half * 2,
			...extra,
		}),
		x,
		y,
	);
};

/**
 * Name the colour of each pixel of a frame: "R" red, "B" blue, "." black
 * (nothing drawn there), "?" anything else.
 * @param {ImageData} image - the frame, rows top-down (`grabFrame`,
 * `copyFrame`)
 * @returns {{at: function, row: function, column: function}} `at(x, y)`,
 * `row(y, x0, x1)` and `column(x, y0, y1)`, the last two as strings from the
 * first pixel to the one before the last
 */
export const colours = (image) => {
	const at = (x, y) => {
		const p = image.data;
		const o = (y * image.width + x) * 4;
		return p[o] > 200 && p[o + 2] < 60
			? "R"
			: p[o + 2] > 200 && p[o] < 60
				? "B"
				: p[o] + p[o + 1] + p[o + 2] < 60
					? "."
					: "?";
	};
	return {
		at,
		row(y, x0, x1) {
			let out = "";
			for (let x = x0; x < x1; x++) {
				out += at(x, y);
			}
			return out;
		},
		column(x, y0, y1) {
			let out = "";
			for (let y = y0; y < y1; y++) {
				out += at(x, y);
			}
			return out;
		},
	};
};
