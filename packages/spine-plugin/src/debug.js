import {
	ClippingAttachment,
	MeshAttachment,
	PathAttachment,
	RegionAttachment,
	SkeletonBounds,
} from "@esotericsoftware/spine-core";
import { Color } from "melonjs";

/**
 * additional import for TypeScript
 * @import { Skeleton, Slot, VertexAttachment } from "@esotericsoftware/spine-core";
 * @import { Renderer } from "melonjs";
 */

// What is drawn, in what order and in which colors, is what the debug
// renderer of the Spine runtime draws (spine-webgl's SkeletonDebugRenderer,
// which WebGL uses as it is): see its `draw()`.
const BONE_LINE_COLOR = "#FF0000";
const BONE_ORIGIN_COLOR = "#00FF00";
const ATTACHMENT_LINE_COLOR = "#0000FF";
const TRIANGLE_LINE_COLOR = "#FFA300";
const PATH_COLOR = "#FF7F00";
const PATH_HANDLE_COLOR = "#C0C0C0";
const CLIP_COLOR = "#CC0000";
const AABB_COLOR = "#00FF00";

// the strength Spine gives the attachment lines, the triangle lines and the
// box around the bounding boxes, see blendedIn()
const HALF = 0.5;

// the width of a bone's line, the radius of the dot at its origin, and how
// many lines a curve of a path is drawn with
const BONE_WIDTH = 2;
const BONE_ORIGIN_RADIUS = 3;
const CURVE_SEGMENTS = 32;

// shared vertex buffer (positions only, stride 2), grown as needed
let vertices = new Float32Array(2 * 1024);

const bounds = new SkeletonBounds();
const boxColor = new Color();
const dimColor = new Color();

/**
 * Stroke some lines in a color at a given strength, as Spine's debug
 * renderer blends its own: what is under them is dimmed by that much, and
 * the color is added to it in full. Over black that is the color itself;
 * over white, at half strength, a light tint of it.
 * @param {Renderer} renderer
 * @param {string|Color} color
 * @param {number} strength - from 0 to 1
 * @param {Function} strokes - strokes the lines
 * @ignore
 */
function blendedIn(renderer, color, strength, strokes) {
	if (strength < 1) {
		renderer.setColor(dimColor.setFloat(0, 0, 0, strength));
		strokes();
		renderer.setBlendMode("additive");
	}
	renderer.setColor(color);
	strokes();
	renderer.setBlendMode("normal");
}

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
 * Stroke a line through the first `length` values of some vertices.
 * @param {Renderer} renderer
 * @param {ArrayLike<number>} points - x, y pairs
 * @param {number} length - how many values to go through
 * @param {boolean} closed - whether to come back to the first
 * @ignore
 */
function strokeThrough(renderer, points, length, closed) {
	for (let v = 2; v < length; v += 2) {
		renderer.strokeLine(points[v - 2], points[v - 1], points[v], points[v + 1]);
	}
	if (closed && length >= 4) {
		renderer.strokeLine(
			points[length - 2],
			points[length - 1],
			points[0],
			points[1],
		);
	}
}

/**
 * Stroke a cubic curve, as so many lines, and the line from each of its
 * ends to its handle.
 * @param {Renderer} renderer
 * @param {number} x1 - where it starts
 * @param {number} y1
 * @param {number} cx1 - the handle of its start
 * @param {number} cy1
 * @param {number} cx2 - the handle of its end
 * @param {number} cy2
 * @param {number} x2 - where it ends
 * @param {number} y2
 * @ignore
 */
function strokeCurve(renderer, x1, y1, cx1, cy1, cx2, cy2, x2, y2) {
	renderer.setColor(PATH_COLOR);
	let fromX = x1;
	let fromY = y1;
	for (let i = 1; i <= CURVE_SEGMENTS; i++) {
		const t = i / CURVE_SEGMENTS;
		const u = 1 - t;
		const a = u * u * u;
		const b = 3 * u * u * t;
		const c = 3 * u * t * t;
		const d = t * t * t;
		const toX = a * x1 + b * cx1 + c * cx2 + d * x2;
		const toY = a * y1 + b * cy1 + c * cy2 + d * y2;
		renderer.strokeLine(fromX, fromY, toX, toY);
		fromX = toX;
		fromY = toY;
	}
	renderer.setColor(PATH_HANDLE_COLOR);
	renderer.strokeLine(x1, y1, cx1, cy1);
	renderer.strokeLine(x2, y2, cx2, cy2);
}

/**
 * Draw the debug outlines of a skeleton over it, with the renderer's own
 * lines: what `debugRendering` shows on Canvas and on WebGPU. The bones, the
 * outline of each region, the triangles and the hull of each mesh, the
 * bounding boxes, the paths and the clipping polygons.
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

	const bones = skeleton.bones;
	const slots = skeleton.slots;

	// a bone, from its origin along its length (the root has none to show)
	renderer.setColor(BONE_LINE_COLOR);
	renderer.lineWidth = BONE_WIDTH;
	for (let i = 0, n = bones.length; i < n; i++) {
		const bone = bones[i];
		const length = bone.data.length;
		if (bone.parent && length !== 0) {
			const pose = bone.appliedPose;
			renderer.strokeLine(
				pose.worldX,
				pose.worldY,
				pose.worldX + length * pose.a,
				pose.worldY + length * pose.c,
			);
		}
	}
	renderer.lineWidth = 1;

	// the outline of each region
	for (let i = 0, n = slots.length; i < n; i++) {
		const slot = slots[i];
		const attachment = slot.appliedPose.attachment;
		if (slot.bone.active && attachment instanceof RegionAttachment) {
			attachment.computeWorldVertices(
				slot,
				attachment.getOffsets(slot.appliedPose),
				vertices,
				0,
				2,
			);
			blendedIn(renderer, ATTACHMENT_LINE_COLOR, HALF, () => {
				strokeThrough(renderer, vertices, 8, true);
			});
		}
	}

	// the triangles of each mesh, then its hull
	for (let i = 0, n = slots.length; i < n; i++) {
		const slot = slots[i];
		const attachment = slot.appliedPose.attachment;
		if (slot.bone.active && attachment instanceof MeshAttachment) {
			worldVerticesOf(skeleton, slot, attachment);
			const triangles = attachment.triangles;
			blendedIn(renderer, TRIANGLE_LINE_COLOR, HALF, () => {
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
			});
			const hullLength = (attachment.hullLength >> 1) * 2;
			blendedIn(renderer, ATTACHMENT_LINE_COLOR, HALF, () => {
				strokeThrough(renderer, vertices, hullLength, true);
			});
		}
	}

	// the bounding boxes, each in its own color, and the box around them
	bounds.update(skeleton, true);
	const polygons = bounds.polygons;
	if (polygons.length > 0) {
		blendedIn(renderer, AABB_COLOR, HALF, () => {
			renderer.strokeRect(
				bounds.minX,
				bounds.minY,
				bounds.getWidth(),
				bounds.getHeight(),
			);
		});
		for (let i = 0, n = polygons.length; i < n; i++) {
			const polygon = polygons[i];
			const color = bounds.boundingBoxes[i].color;
			boxColor.setFloat(color.r, color.g, color.b, 1);
			blendedIn(renderer, boxColor, color.a, () => {
				// from its first vertex to its last, and not back: as Spine's
				strokeThrough(renderer, polygon, polygon.length, false);
			});
		}
	}

	// the paths: each curve, and the lines to its handles
	for (let i = 0, n = slots.length; i < n; i++) {
		const slot = slots[i];
		const attachment = slot.appliedPose.attachment;
		if (slot.bone.active && attachment instanceof PathAttachment) {
			let length = worldVerticesOf(skeleton, slot, attachment);
			let x1 = vertices[2];
			let y1 = vertices[3];
			if (attachment.closed) {
				strokeCurve(
					renderer,
					x1,
					y1,
					vertices[0],
					vertices[1],
					vertices[length - 2],
					vertices[length - 1],
					vertices[length - 4],
					vertices[length - 3],
				);
			}
			length -= 4;
			for (let v = 4; v < length; v += 6) {
				const x2 = vertices[v + 4];
				const y2 = vertices[v + 5];
				strokeCurve(
					renderer,
					x1,
					y1,
					vertices[v],
					vertices[v + 1],
					vertices[v + 2],
					vertices[v + 3],
					x2,
					y2,
				);
				x1 = x2;
				y1 = y2;
			}
		}
	}

	// a dot at the origin of each bone
	renderer.setColor(BONE_ORIGIN_COLOR);
	for (let i = 0, n = bones.length; i < n; i++) {
		const pose = bones[i].appliedPose;
		renderer.fillEllipse(
			pose.worldX,
			pose.worldY,
			BONE_ORIGIN_RADIUS,
			BONE_ORIGIN_RADIUS,
		);
	}

	// the polygon of each clipping attachment (in full: Spine gives its
	// color twice the full strength, which over black is the color itself)
	renderer.setColor(CLIP_COLOR);
	for (let i = 0, n = slots.length; i < n; i++) {
		const slot = slots[i];
		const attachment = slot.appliedPose.attachment;
		if (slot.bone.active && attachment instanceof ClippingAttachment) {
			const length = worldVerticesOf(skeleton, slot, attachment);
			strokeThrough(renderer, vertices, length, true);
		}
	}
}
