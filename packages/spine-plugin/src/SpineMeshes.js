import { SkeletonRendererCore } from "@esotericsoftware/spine-core";
import { Mesh } from "melonjs";
import { getDarkTint } from "./darkTint.js";
import { pageTexture } from "./pageTexture.js";

/**
 * additional import for TypeScript
 * @import { Skeleton } from "@esotericsoftware/spine-core";
 * @import { Camera3d, TextureAtlas, WebGLRenderer, WebGPURenderer } from "melonjs";
 * @import Spine from "./Spine.js";
 */

/**
 * Spine blend mode enum to melonJS blend mode string mapping
 */
const SPINE_BLEND_MODES = ["normal", "additive", "multiply", "screen"];

// what 16-bit indices can reach
const MAX_VERTICES = 0xffff;

// the rgb of a packed color
const RGB = 0xffffff;

// Spine's own pass over a skeleton: posed and clipped, as triangles
const geometry = new SkeletonRendererCore();

/**
 * Part of a skeleton: consecutive slots with the same page, blend mode and
 * dark color. Its arrays have room to spare, and are written again at each
 * draw.
 * @ignore
 */
class SkeletonMesh extends Mesh {
	/**
	 * @param {TextureAtlas} texture - the page
	 * @param {number} vertices - how many vertices to make room for
	 * @param {number} indices - how many indices
	 */
	constructor(texture, vertices, indices) {
		super(0, 0, {
			texture,
			vertices: new Float32Array(vertices * 3),
			uvs: new Float32Array(vertices * 2),
			vertexColors: new Uint32Array(vertices),
			indices: new Uint16Array(indices),
			// as large as its vertices say, and not mirrored in depth
			width: 1,
			height: 1,
			normalize: false,
			rightHanded: true,
			// a flipped skeleton, or part of one, shows its back
			cullBackFaces: false,
			// blended, after the opaque meshes, from the farthest
			transparent: true,
			// the application's default is for a mesh of its own
			castGroundShadow: false,
		});
		/** the vertices and the indices there is room for */
		this.capacity = { vertices, indices };
		this.indexCount = 0;
		this.used = 0;
		/** the middle of the skeleton, from its position */
		this.middle = { x: 0, y: 0 };
	}

	/**
	 * What the see-through objects are sorted by: the middle of the skeleton,
	 * and not of this part of it, or its parts would be drawn in another
	 * order than its slots.
	 * @ignore
	 */
	_updateLocalCenter() {
		this._lcx = this.middle.x;
		this._lcy = -this.middle.y;
		this._lcz = 0;
	}

	/** Start again with nothing in it. */
	clear() {
		this.vertexCount = 0;
		this.used = this.indexCount;
		this.indexCount = 0;
	}

	/**
	 * Add a render command of the Spine runtime.
	 * @param {object} command - the command
	 * @param {number} x - where the skeleton is, which vertices are relative to
	 * @param {number} y - where the skeleton is
	 */
	add(command, x, y) {
		const { numVertices, numIndices, positions, indices } = command;
		const first = this.vertexCount;
		const vertices = this.originalVertices;
		for (let i = 0, v = first * 3; i < numVertices; i++, v += 3) {
			// a mesh's up is +y, a skeleton's, here, -y
			vertices[v] = positions[i * 2] - x;
			vertices[v + 1] = y - positions[i * 2 + 1];
		}
		this.uvs.set(command.uvs, first * 2);
		this.vertexColors.set(command.colors, first);
		for (let i = 0; i < numIndices; i++) {
			this.indices[this.indexCount + i] = first + indices[i];
		}
		this.vertexCount += numVertices;
		this.indexCount += numIndices;
	}

	/** Have it uploaded, without the triangles it no longer has. */
	close() {
		if (this.used > this.indexCount) {
			this.indices.fill(0, this.indexCount, this.used);
		}
		this.needsUpdate = true;
	}
}

/**
 * What casts the ground shadow of a skeleton: the engine's, of a mesh as large
 * as the skeleton, which has nothing to draw of its own.
 * @ignore
 */
class ShadowCaster extends Mesh {
	constructor() {
		super(0, 0, {
			vertices: new Float32Array(6),
			uvs: new Float32Array(4),
			indices: new Uint16Array(3),
			width: 1,
			height: 1,
			normalize: false,
			rightHanded: true,
		});
	}

	/**
	 * Be as large as a skeleton.
	 * @param {object} box - its box, from its position
	 */
	fit({ left, top, right, bottom }) {
		// two of its corners, which no triangle joins
		this.originalVertices.set([left, -top, 0, right, -bottom, 0]);
		this.needsUpdate = true;
	}
}

/**
 * The meshes a Spine object is drawn with under a `Camera3d`: in depth, among
 * the other see-through objects of the scene, and in its fog.
 * @ignore
 */
export default class SpineMeshes {
	/** @type {SkeletonMesh[]} */
	meshes = [];

	/** @type {ShadowCaster|undefined} */
	caster;

	/**
	 * Draw the ground shadow of a skeleton, if it has one.
	 * @param {WebGLRenderer|WebGPURenderer} renderer - the renderer, with the
	 * transform of what the Spine object is in
	 * @param {Camera3d} camera - the camera drawing it
	 * @param {Spine} spine - the Spine object, which has the settings of a mesh
	 * @param {object} box - the box of its skeleton, from its position
	 */
	drawShadow(renderer, camera, spine, box) {
		if (spine.castGroundShadow === false) {
			return;
		}
		this.caster ??= new ShadowCaster();
		const { caster } = this;
		caster.castGroundShadow = spine.castGroundShadow;
		caster.shadowGroundY = spine.shadowGroundY;
		caster.shadowOpacity = spine.shadowOpacity;
		caster.shadowScale = spine.shadowScale;
		caster.pos.set(spine.pos.x, spine.pos.y, renderer.currentDepth);
		caster.currentTransform.copy(spine.currentTransform);
		caster.fit(box);
		caster.draw(renderer, camera);
	}

	/**
	 * Draw a skeleton through the renderer's current transform, tint and
	 * opacity.
	 * @param {WebGLRenderer|WebGPURenderer} renderer - the renderer
	 * @param {Camera3d} camera - the camera drawing it
	 * @param {Skeleton} skeleton - the skeleton, posed
	 * @param {number} depth - its depth, in the world
	 * @param {object} box - its box, from its position
	 * @param {boolean} premultipliedAlpha - whether its pages are premultiplied
	 */
	draw(renderer, camera, skeleton, depth, box, premultipliedAlpha) {
		// colors not premultiplied: a mesh does it
		let command = geometry.render(skeleton, false);
		let count = 0;
		while (command) {
			// the commands one mesh can hold: the runtime also starts another
			// at each change of the first color, which its vertices have
			const start = command;
			const dark = start.darkColors[0] & RGB;
			let vertices = 0;
			let indices = 0;
			do {
				vertices += command.numVertices;
				indices += command.numIndices;
				command = command.next;
			} while (
				command &&
				command.texture === start.texture &&
				command.blendMode === start.blendMode &&
				(command.darkColors[0] & RGB) === dark &&
				vertices + command.numVertices <= MAX_VERTICES
			);
			if (vertices === 0 || indices === 0) {
				continue;
			}

			const mesh = this.meshFor(
				count++,
				pageTexture(start.texture, premultipliedAlpha),
				vertices,
				indices,
			);
			mesh.clear();
			for (let part = start; part !== command; part = part.next) {
				mesh.add(part, skeleton.x, skeleton.y);
			}
			mesh.close();
			mesh.blendMode = SPINE_BLEND_MODES[start.blendMode];
			mesh.pos.set(skeleton.x, skeleton.y, depth);
			mesh.middle.x = (box.left + box.right) / 2;
			mesh.middle.y = (box.top + box.bottom) / 2;
			this.drawMesh(renderer, camera, mesh, dark);
		}
	}

	/**
	 * The mesh of the given rank, with room for what it will hold.
	 * @param {number} rank - its rank in the skeleton
	 * @param {TextureAtlas} texture - its page
	 * @param {number} vertices - how many vertices it needs
	 * @param {number} indices - how many indices
	 * @returns {SkeletonMesh} the mesh
	 * @ignore
	 */
	meshFor(rank, texture, vertices, indices) {
		let mesh = this.meshes[rank];
		if (
			typeof mesh === "undefined" ||
			mesh.capacity.vertices < vertices ||
			mesh.capacity.indices < indices
		) {
			// half as much again: clipping adds some, and an animation shows
			// more at one time than at another
			mesh?.destroy();
			mesh = new SkeletonMesh(
				texture,
				Math.min(Math.ceil(vertices * 1.5), MAX_VERTICES),
				Math.ceil(indices * 1.5),
			);
			this.meshes[rank] = mesh;
		}
		mesh.texture = texture;
		return mesh;
	}

	/**
	 * Draw one of the meshes, with its dark color if it has one.
	 * @param {WebGLRenderer|WebGPURenderer} renderer - the renderer
	 * @param {Camera3d} camera - the camera
	 * @param {SkeletonMesh} mesh - the mesh
	 * @param {number} dark - its dark color, packed
	 * @ignore
	 */
	drawMesh(renderer, camera, mesh, dark) {
		// an effect of the game's own, on the Spine object, comes first
		const shader = renderer.customShader;
		if (dark !== 0 && (shader === undefined || shader === null)) {
			const effect = getDarkTint(renderer);
			effect.setUniform("uDark", [
				((dark >> 16) & 0xff) / 255,
				((dark >> 8) & 0xff) / 255,
				(dark & 0xff) / 255,
			]);
			renderer.customShader = effect;
		}
		mesh.draw(renderer, camera);
		renderer.customShader = shader;
	}

	/** Free what they hold on the GPU. */
	destroy() {
		for (const mesh of this.meshes) {
			mesh.destroy();
		}
		this.meshes.length = 0;
		this.caster?.destroy();
		this.caster = undefined;
	}
}
