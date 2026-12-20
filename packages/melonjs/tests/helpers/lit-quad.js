/**
 * What the normal-map direction and the sky specs draw, and how they read it
 * back: a lit quad facing a `Camera3d` at the origin, drawn through that
 * camera, the frame read at a pixel, on either GPU backend.
 *
 * Shared by `mesh-normal-map-direction.spec.js` and `camera3d-sky.spec.js`.
 */
import { Container, Mesh, state, TextureAtlas } from "../../src/index.js";
import { grabFrame, solidCanvas } from "./pixels.js";

/**
 * A 4 × 4 texture of one colour, as an atlas.
 * @param {string} css - the colour, any CSS colour
 * @returns {TextureAtlas} the texture
 */
export const solidAtlas = (css) => {
	const canvas = solidCanvas(css);
	return new TextureAtlas(
		{ framewidth: 4, frameheight: 4, image: canvas },
		canvas,
	);
};

/**
 * A lit 200 × 200 white quad facing the camera. Mesh data is Y-up (the
 * engine turns it into its Y-down world), so the corners are given top-left,
 * top-right, bottom-right, bottom-left AS SEEN, with y = +100 at the top.
 * @param {object} [settings] - more Mesh settings, or ones to replace
 * @returns {Mesh} the quad
 */
export const litQuad = (settings = {}) => {
	return new Mesh(0, 0, {
		vertices: new Float32Array([
			-100, 100, 0, 100, 100, 0, 100, -100, 0, -100, -100, 0,
		]),
		uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
		indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
		normals: new Float32Array([0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1]),
		texture: solidAtlas("#ffffff"),
		width: 200,
		height: 200,
		scale: 1,
		normalize: false,
		cullBackFaces: false,
		castGroundShadow: false,
		lit: true,
		...settings,
	});
};

/**
 * Draw `meshes` through `camera`, over black, lit by `lights` alone, and read
 * the frame back. The meshes are drawn in the order given.
 *
 * On WebGPU the frame is drawn twice: the first draw with a pipeline not yet
 * built can be held back while it compiles.
 * @param {object} renderer - a WebGL or WebGPU renderer
 * @param {object} camera - the camera to draw through (a `Camera3d`, or a
 * `Camera2d`)
 * @param {Mesh[]} meshes - what to draw
 * @param {object[]} [lights] - the `Light3d`s that light them
 * @returns {Promise<ImageData>} the frame, rows top-down
 */
export const drawFrame = async (renderer, camera, meshes, lights = []) => {
	const root = new Container(0, 0, Infinity, Infinity);
	root.autoDepth = false;
	root.root = true;
	meshes.forEach((mesh, i) => {
		root.addChild(mesh, 300 + i);
		mesh.inViewport = true;
		// what `Mesh#onActivateEvent` sets when a mesh joins a world whose
		// camera is a Camera3d
		mesh._useWorldSpace = true;
	});
	const stage = state.current();
	const saved = stage._activeLights3d;
	stage._activeLights3d = new Set(lights);
	try {
		const passes = renderer.type === "WebGPU" ? 2 : 1;
		for (let i = 0; i < passes; i++) {
			renderer.backgroundColor.setColor(0, 0, 0, 255);
			renderer.clear();
			camera.draw(renderer, root);
			renderer.flush();
		}
		return await grabFrame(renderer);
	} finally {
		stage._activeLights3d = saved;
	}
};

/**
 * The colour of one pixel of a frame.
 * @param {ImageData} frame - from {@link drawFrame}
 * @param {number} x - canvas x
 * @param {number} y - canvas y, from the top
 * @returns {number[]} `[r, g, b]`, each 0-255
 */
export const rgbAt = (frame, x, y) => {
	const o = (Math.round(y) * frame.width + Math.round(x)) * 4;
	return Array.from(frame.data.subarray(o, o + 3));
};
