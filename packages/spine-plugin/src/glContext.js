import {
	GLTexture,
	ManagedWebGLRenderingContext,
} from "@esotericsoftware/spine-webgl";

/**
 * additional import for TypeScript
 * @import { WebGLRenderer } from "melonjs";
 */

const contexts = new WeakMap();

/**
 * Return the shared spine ManagedWebGLRenderingContext for the given canvas,
 * creating it on first use.
 *
 * One shared instance per canvas matters for WebGL context-loss recovery:
 * Spine's GLTexture/Shader/Mesh register themselves as restorables on their
 * managed context, but a managed context only listens for
 * `webglcontextrestored` when constructed from a canvas (a raw
 * WebGLRenderingContext gives it no element to listen on). Funneling every
 * spine GL resource through this single canvas-backed instance guarantees
 * they are all restored after a context loss.
 * @param {HTMLCanvasElement} canvas - the canvas the melonJS WebGL renderer draws to
 * @returns {ManagedWebGLRenderingContext} the shared managed context
 * @ignore
 */
export function getManagedContext(canvas) {
	let context = contexts.get(canvas);
	if (typeof context === "undefined") {
		context = new ManagedWebGLRenderingContext(canvas);
		contexts.set(canvas, context);
	}
	return context;
}

/**
 * Draw with a WebGL pipeline that is not the engine's, and leave the
 * engine's as it was.
 *
 * Spine's shape renderer binds a program of its own, points the vertex
 * attributes at its own buffer and disables them again, and turns blending
 * off when it is done. The engine's batchers keep their attributes in a
 * vertex array each and take the program and the blend function for what
 * they last set: after Spine's debug renderer had drawn one frame on the
 * Spine batcher's vertex array, nothing drew through it again.
 *
 * The vertex array and the blending are what the tests can show broken. The
 * program, the array buffer and the blend function are put back with them:
 * the engine sets each again before it next draws, on the paths the tests
 * take, and is not known to on every other.
 * @param {WebGL2RenderingContext} gl - the engine's WebGL context
 * @param {Function} draw - what to draw with the other pipeline
 * @ignore
 */
export function drawOutsideTheEngine(gl, draw) {
	const vertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
	const arrayBuffer = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
	const program = gl.getParameter(gl.CURRENT_PROGRAM);
	const blend = gl.isEnabled(gl.BLEND);
	const srcRGB = gl.getParameter(gl.BLEND_SRC_RGB);
	const dstRGB = gl.getParameter(gl.BLEND_DST_RGB);
	const srcAlpha = gl.getParameter(gl.BLEND_SRC_ALPHA);
	const dstAlpha = gl.getParameter(gl.BLEND_DST_ALPHA);

	// on the default vertex array, not on a batcher's
	gl.bindVertexArray(null);
	try {
		draw();
	} finally {
		gl.bindVertexArray(vertexArray);
		gl.bindBuffer(gl.ARRAY_BUFFER, arrayBuffer);
		gl.useProgram(program);
		if (blend) {
			gl.enable(gl.BLEND);
		} else {
			gl.disable(gl.BLEND);
		}
		gl.blendFuncSeparate(srcRGB, dstRGB, srcAlpha, dstAlpha);
	}
}

/**
 * Create the texture of an atlas page, which tells the engine of each texture
 * unit it takes.
 *
 * Spine binds its textures itself, to draw and also to upload or to set a
 * filter. The engine keeps a sampler object on each unit, which overrides what
 * a texture asks for: one that reads mipmaps, left by a mesh, made a page that
 * has none read as black. And it skips a texture it believes is on its unit
 * already: what it drew next came out with Spine's page.
 * @param {WebGLRenderer} renderer - the engine's renderer
 * @param {HTMLImageElement|ImageBitmap} image - the page's image
 * @param {boolean} [pma=false] - whether its colors are premultiplied
 * @returns {GLTexture} the texture
 * @ignore
 */
export function createPageTexture(renderer, image, pma = false) {
	const takeUnit = (unit) => {
		renderer.samplerCache.bind(unit, null);
		renderer.batchers.forEach((batcher) => {
			batcher.invalidateUnit?.(unit);
		});
		// the unit left active is not the one the engine made so
		renderer._activeTextureUnit = -1;
	};
	const texture = new GLTexture(
		getManagedContext(renderer.getCanvas()),
		image,
		pma,
	);
	// uploaded as it is made
	takeUnit(0);
	const bind = texture.bind;
	texture.bind = function (unit = 0) {
		bind.call(this, unit);
		takeUnit(unit);
	};
	return texture;
}
