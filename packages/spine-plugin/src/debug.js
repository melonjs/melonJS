import {
	ClippingAttachment,
	MeshAttachment,
	RegionAttachment,
} from "@esotericsoftware/spine-core";

// debug rendering colors
const BONE_COLOR = "red";
const REGION_COLOR = "green";
const MESH_COLOR = "yellow";
const CLIP_COLOR = "blue";

// shared vertex buffer (positions only, stride 2), grown as needed
let vertices = new Float32Array(2 * 1024);

/**
 * The world vertices of an attachment that has vertices of its own.
 * @param {Skeleton} skeleton
 * @param {Slot} slot
 * @param {VertexAttachment} attachment
 * @returns {number} how many values of `vertices` they take
 * @ignore
 */
function worldVerticesOf(skeleton, slot, attachment) {
	const length = attachment.worldVerticesLength;
	if (vertices.length < length) {
		vertices = new Float32Array(length);
	}
	attachment.computeWorldVertices(skeleton, slot, 0, length, vertices, 0, 2);
	return length;
}

/**
 * Stroke the outline through the first `length` values of `vertices`.
 * @param {Renderer} renderer
 * @param {number} length
 * @ignore
 */
function strokeOutline(renderer, length) {
	for (let v = 0, w = length - 2; v < length; w = v, v += 2) {
		renderer.strokeLine(
			vertices[w],
			vertices[w + 1],
			vertices[v],
			vertices[v + 1],
		);
	}
}

/**
 * Draw the debug outlines of a skeleton over it: its bones, and the outline
 * of each region, the triangles of each mesh and the polygon of each
 * clipping attachment, in the draw order. Drawn with the renderer's own
 * lines, so on any renderer; it is what the WebGPU renderer shows for
 * `debugRendering`, where WebGL uses Spine's debug renderer and Canvas
 * strokes the outlines as it draws.
 * @param {Renderer} renderer - a melonJS renderer
 * @param {Skeleton} skeleton - the Spine skeleton, posed for this frame
 * @ignore
 */
export function drawDebug(renderer, skeleton) {
	// Whatever the object's opacity and its last slot's blend mode: on
	// WebGPU both are still on the renderer, and the lines came out faded
	// and additive. Neither is put back, nor the color: this is the last
	// thing a Spine object draws, and the renderer's state is restored
	// after it.
	renderer.setGlobalAlpha(1);
	renderer.setBlendMode("normal");

	// a bone, from its origin along its length (the root has none to show)
	renderer.setColor(BONE_COLOR);
	const bones = skeleton.bones;
	for (let i = 0, n = bones.length; i < n; i++) {
		const bone = bones[i];
		if (bone.parent && bone.active) {
			const pose = bone.appliedPose;
			const length = bone.data.length;
			renderer.strokeLine(
				pose.worldX,
				pose.worldY,
				pose.worldX + length * pose.a,
				pose.worldY + length * pose.c,
			);
		}
	}

	const drawOrder = skeleton.drawOrder.appliedPose;
	for (let i = 0, n = drawOrder.length; i < n; i++) {
		const slot = drawOrder[i];
		if (!slot.bone.active) {
			continue;
		}
		const slotPose = slot.appliedPose;
		const attachment = slotPose.attachment;

		if (attachment instanceof RegionAttachment) {
			attachment.computeWorldVertices(
				slot,
				attachment.getOffsets(slotPose),
				vertices,
				0,
				2,
			);
			renderer.setColor(REGION_COLOR);
			strokeOutline(renderer, 8);
		} else if (attachment instanceof MeshAttachment) {
			worldVerticesOf(skeleton, slot, attachment);
			renderer.setColor(MESH_COLOR);
			const triangles = attachment.triangles;
			for (let t = 0; t < triangles.length; t += 3) {
				const a = triangles[t] * 2;
				const b = triangles[t + 1] * 2;
				const c = triangles[t + 2] * 2;
				renderer.strokeLine(
					vertices[a],
					vertices[a + 1],
					vertices[b],
					vertices[b + 1],
				);
				renderer.strokeLine(
					vertices[b],
					vertices[b + 1],
					vertices[c],
					vertices[c + 1],
				);
				renderer.strokeLine(
					vertices[c],
					vertices[c + 1],
					vertices[a],
					vertices[a + 1],
				);
			}
		} else if (attachment instanceof ClippingAttachment) {
			const length = worldVerticesOf(skeleton, slot, attachment);
			renderer.setColor(CLIP_COLOR);
			strokeOutline(renderer, length);
		}
	}
}
