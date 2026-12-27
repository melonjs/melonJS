import { Shader } from "@esotericsoftware/spine-webgl";
import { WebGLBatcher } from "melonjs";
import { getManagedContext } from "./glContext.js";

/**
 * additional import for TypeScript
 * @import { WebGLRenderer } from "melonjs";
 */

/**
 * Spine blend mode enum to melonJS blend mode string mapping
 */
const SPINE_BLEND_MODES = ["normal", "additive", "multiply", "screen"];

/**
 * Vertex size in floats for two-color tinting, as the Spine runtime hands
 * them over: position(2) + lightColor(4) + uv(2) + darkColor(4) = 12
 */
const SPINE_VERTEX_SIZE = 12;

/**
 * Vertex size in floats as they are sent to the GPU: the same, with a
 * position of 3. A `Camera3d` projects in depth, and a vertex left at z = 0
 * is on the camera's own plane, where nothing is drawn.
 */
const VERTEX_SIZE = SPINE_VERTEX_SIZE + 1;

/**
 * A custom melonJS WebGL batcher for rendering Spine skeletons with two-color tinting.
 * Uses Spine's official two-color shader and the base WebGLBatcher's indexed drawing support.
 * @category Rendering
 */
export default class WebGLSpineBatcher extends WebGLBatcher {
	/**
	 * Initialize (or re-initialize) the batcher.
	 * Settings are built here rather than in the constructor so the
	 * renderer's context-restore recovery can re-create all GPU
	 * resources with a bare `batcher.init(renderer)` call, matching
	 * the engine's built-in batchers.
	 * @param {WebGLRenderer} renderer - the current WebGL renderer session
	 * @ignore
	 */
	init(renderer) {
		// create the official Spine two-color shader and extract its source
		const spineShader = Shader.newTwoColoredTextured(
			getManagedContext(renderer.getCanvas()),
		);
		const shaderSource = {
			vertex: spineShader.getVertexShaderSource(),
			fragment: spineShader.getFragmentSource(),
		};
		spineShader.dispose();

		// Vertex layout: a_position(3) + a_color(4) + a_texCoords(2) + a_color2(4)
		// (the shader's a_position is a vec4, so it takes a z as it is)
		super.init(renderer, {
			attributes: [
				{
					name: Shader.POSITION,
					size: 3,
					type: renderer.gl.FLOAT,
					normalized: false,
					offset: 0 * Float32Array.BYTES_PER_ELEMENT,
				},
				{
					name: Shader.COLOR,
					size: 4,
					type: renderer.gl.FLOAT,
					normalized: false,
					offset: 3 * Float32Array.BYTES_PER_ELEMENT,
				},
				{
					name: Shader.TEXCOORDS,
					size: 2,
					type: renderer.gl.FLOAT,
					normalized: false,
					offset: 7 * Float32Array.BYTES_PER_ELEMENT,
				},
				{
					name: Shader.COLOR2,
					size: 4,
					type: renderer.gl.FLOAT,
					normalized: false,
					offset: 9 * Float32Array.BYTES_PER_ELEMENT,
				},
			],
			shader: shaderSource,
			maxVertices: 10920,
			indexed: true,
			projectionUniform: Shader.MVP_MATRIX,
		});

		/**
		 * the current texture bound to the batcher
		 * @type {object|null}
		 * @ignore
		 */
		this.lastTexture = null;
	}

	/**
	 * Set the blend mode for subsequent draw calls.
	 * Maps Spine BlendMode enum to melonJS blend mode strings.
	 * @param {number} blendMode - Spine BlendMode enum value (0=Normal, 1=Additive, 2=Multiply, 3=Screen)
	 * @param {boolean} premultipliedAlpha - whether textures use premultiplied alpha
	 */
	setBlendMode(blendMode, premultipliedAlpha) {
		this.renderer.setBlendMode(
			SPINE_BLEND_MODES[blendMode],
			premultipliedAlpha,
		);
	}

	/**
	 * Draw Spine vertices with the given texture and triangle indices.
	 * This matches the Spine PolygonBatcher.draw() API.
	 * @param {object} texture - a Spine GLTexture object
	 * @param {ArrayLike<number>} vertices - interleaved vertex data
	 * @param {number[]} indices - triangle index array
	 */
	draw(texture, vertices, indices) {
		const vertexData = this.vertexData;
		const vertexCount = vertices.length / SPINE_VERTEX_SIZE;

		// flush if texture changes or buffers would overflow
		if (texture !== this.lastTexture) {
			this.flush();
			this.lastTexture = texture;
		} else if (
			vertexData.isFull(vertexCount) ||
			this.indexBuffer.length + indices.length > this.indexBuffer.data.length
		) {
			this.flush();
		}

		// add indices (rebased by current vertex count)
		this.addIndices(indices);

		// Copy the vertex data into the vertex buffer, through the renderer's
		// current transform. Spine's world vertices are in the Spine object's
		// own (parent) space, and the camera scroll and every ancestor's
		// transform live in `currentTransform`, which the engine's batchers
		// apply to each vertex here, on the CPU: the shader applies the
		// projection alone. Pushing them as they come drew a Spine object as
		// if the camera never moved and its container sat at the origin.
		// In 3D, as the engine's own quads: a vertex starts at the object's
		// depth, and the transform (the view of a `Camera3d`, the turn of a
		// billboard) gives it its z. Under a 2D camera that depth is 0, so x
		// and y come out as they always did.
		const a = this.renderer.currentTransform.val;
		const depth = this.renderer.currentDepth;
		const f32 = vertexData.bufferF32;
		for (let i = 0; i < vertices.length; i += SPINE_VERTEX_SIZE) {
			const offset = vertexData.vertexCount * VERTEX_SIZE;
			const x = vertices[i];
			const y = vertices[i + 1];
			f32[offset] = a[0] * x + a[4] * y + a[8] * depth + a[12];
			f32[offset + 1] = a[1] * x + a[5] * y + a[9] * depth + a[13];
			f32[offset + 2] = a[2] * x + a[6] * y + a[10] * depth + a[14];
			// the colors and the texture coordinates, one float further on
			for (let j = 2; j < SPINE_VERTEX_SIZE; j++) {
				f32[offset + j + 1] = vertices[i + j];
			}
			vertexData.vertexCount++;
		}
	}

	/**
	 * Flush batched vertex data to the GPU.
	 * Binds the spine texture before delegating to the base Batcher flush.
	 * @param {number} [mode] - the GL drawing mode
	 */
	flush(mode) {
		if (this.lastTexture && this.vertexData.vertexCount > 0) {
			this.lastTexture.bind();
		}
		super.flush(mode);
	}
}
