import { Vector3d } from "../math/vector3d.ts";
import Mesh from "./mesh.js";

// the camera's basis, written once per frame by `cover`
const _right = new Vector3d();
const _up = new Vector3d();
const _forward = new Vector3d();

// how far out the quad sits, as a share of the far clip plane: inside it,
// so it is drawn, and behind anything the camera can show
const DEPTH = 0.9;
// how much wider than the view the quad is, so no edge shows at any roll
const MARGIN = 1.1;
// the quad's corners, counter-clockwise from the bottom left, as x, y pairs
const CORNERS = [-1, -1, 1, -1, 1, 1, -1, 1];

/**
 * The quad a {@link Camera3d} draws its sky on (see {@link Camera3d#setSky}):
 * laid across the camera's view each frame, far out. Its fragments do not
 * read the quad's own texture coordinates: the lit shader recognises it and
 * reads the panorama along the direction from the eye through each one, so
 * the sky stays fixed as the camera turns, and never shows the quad.
 *
 * Its vertices are written in world coordinates, so the standard mesh
 * placement (a scale, the Y-up to Y-down bridge, the renderable's transform)
 * is replaced by the identity, as for a `Trail3d`.
 * @ignore
 */
class SkyBackdrop extends Mesh {
	/**
	 * @param {import("../camera/sky.ts").SkyOptions["panorama"]} panorama - the
	 * sky, as given to `Camera3d#setSky`
	 */
	constructor(panorama) {
		super(0, 0, {
			vertices: new Float32Array(12),
			uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
			indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
			// any normal: the sky never reaches the shading
			normals: new Float32Array([0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1]),
			texture: panorama,
			// linear, so the reflections' blur has a mip chain to read
			textureFilter: "linear",
			width: 1,
			height: 1,
			scale: 1,
			normalize: false,
			rightHanded: true,
			cullBackFaces: false,
			// the shader that knows the sky is the lit one
			lit: true,
			fog: false,
			castGroundShadow: false,
			autoInstancing: false,
		});
		/**
		 * read by the batchers: draw the sky, not a surface
		 * @type {boolean}
		 */
		this._skyBackdrop = true;
		// drawn by the camera rather than a world, so never activated: it is a
		// world-space mesh all the same
		this._useWorldSpace = true;
	}

	/**
	 * Lay the quad across the camera's view, far out along its line of sight.
	 * @param {Camera3d} camera - the camera about to draw
	 */
	cover(camera) {
		camera.getBasis(_right, _up, _forward);
		const distance = camera.far * DEPTH;
		let halfHeight;
		let halfWidth;
		if (camera.projection === "orthographic") {
			halfHeight = camera.orthoHeight * 0.5;
			halfWidth = camera.orthoWidth * 0.5;
		} else {
			halfHeight = Math.tan(camera.fov * 0.5) * distance;
			halfWidth = halfHeight * camera.aspect;
		}
		halfHeight *= MARGIN;
		halfWidth *= MARGIN;
		// the eye as the view places it, shake included
		const cx = camera.pos.x + camera.offset.x + _forward.x * distance;
		const cy = camera.pos.y + camera.offset.y + _forward.y * distance;
		const cz = camera.depth + _forward.z * distance;
		const verts = this.originalVertices;
		for (let i = 0; i < 4; i++) {
			const sx = CORNERS[i * 2] * halfWidth;
			const sy = CORNERS[i * 2 + 1] * halfHeight;
			verts[i * 3] = cx + _right.x * sx + _up.x * sy;
			verts[i * 3 + 1] = cy + _right.y * sx + _up.y * sy;
			verts[i * 3 + 2] = cz + _right.z * sx + _up.z * sy;
		}
		// what tells the retained path its geometry has moved on
		this.needsUpdate = true;
	}

	/**
	 * The vertices are world coordinates already: copied as they are.
	 * @ignore
	 * @internal
	 */
	_projectVerticesWorld() {
		this.vertices.set(this.originalVertices);
	}

	/**
	 * The matrix form of {@link SkyBackdrop#_projectVerticesWorld}: the
	 * identity.
	 * @returns {object} the model matrix (reused instance)
	 * @ignore
	 * @internal
	 */
	_composeModelMatrix() {
		return super._composeModelMatrix().identity();
	}
}

export default SkyBackdrop;
