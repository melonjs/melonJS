import {
	ClippingAttachment,
	MeshAttachment,
	RegionAttachment,
} from "@esotericsoftware/spine-core";
import { Color as MColor, Math as MMath } from "melonjs";

// World vertices are stored positions-only (stride 2). UVs come straight
// from the spine sequence (`sequence.getUVs(index)`), passed to drawMesh
// alongside the position buffer — no interleave step, no copy.
// Per-vertex color isn't needed either: canvas tinting is applied per slot
// through renderer.setTint() / setGlobalAlpha() before the mesh is drawn.

/**
 * Spine blend mode enum to melonJS blend mode string mapping
 */
const BLEND_MODES = ["normal", "additive", "multiply", "screen"];

// debug rendering colors
const DEBUG_REGION_COLOR = "green";
const DEBUG_MESH_COLOR = "yellow";
const DEBUG_CLIP_COLOR = "blue";

// shared vertex buffer (positions only, stride 2), grown as needed
let worldVertices = new Float32Array(2 * 1024);

// the polygon of the clipping attachment being applied, grown as needed
let clipVertices = new Float32Array(2 * 16);

// its convex hull, and the order its vertices are visited in to build it
let hullVertices = new Float32Array(4 * 16);
const hullOrder = [];

/**
 * The convex hull of a polygon (Andrew's monotone chain), written to
 * `hullVertices`.
 * @param {Float32Array} vertices - x, y pairs
 * @param {number} length - how many values of `vertices` to read
 * @returns {number} how many values of `hullVertices` the hull takes
 * @ignore
 */
function convexHull(vertices, length) {
	const count = length >> 1;
	hullOrder.length = count;
	for (let i = 0; i < count; i++) {
		hullOrder[i] = i * 2;
	}
	// left to right, then bottom to top
	hullOrder.sort((a, b) => {
		return vertices[a] - vertices[b] || vertices[a + 1] - vertices[b + 1];
	});
	// each chain holds every vertex at most
	if (hullVertices.length < length * 2) {
		hullVertices = new Float32Array(length * 2);
	}
	const hull = hullVertices;
	let size = 0;
	// one chain along the vertices in order, the other on the way back
	for (let pass = 0; pass < 2; pass++) {
		const start = size;
		for (let k = 0; k < count; k++) {
			const p = hullOrder[pass === 0 ? k : count - 1 - k];
			const x = vertices[p];
			const y = vertices[p + 1];
			// drop the last vertex while it does not turn the chain outwards
			while (
				size - start >= 4 &&
				(hull[size - 2] - hull[size - 4]) * (y - hull[size - 3]) -
					(hull[size - 1] - hull[size - 3]) * (x - hull[size - 4]) <=
					0
			) {
				size -= 2;
			}
			hull[size++] = x;
			hull[size++] = y;
		}
		// the last vertex of a chain is the first of the other
		size -= 2;
	}
	return size;
}

/**
 * @classdesc
 * A Canvas-based Spine skeleton renderer that draws through melonJS's
 * canvas renderer API (drawImage, transform, setTint, setBlendMode, etc.).
 * This provides proper integration with melonJS's canvas rendering pipeline
 * including tinting and blend modes. A clipping attachment is a clip path on
 * the 2D context, held from its slot to its end slot.
 */
export default class SkeletonRenderer {
	/**
	 * Whether to enable triangle rendering for mesh attachments.
	 * When false, only region (image) attachments are rendered using the
	 * fast bone-transform path. Automatically enabled by Spine when the
	 * skeleton contains mesh attachments.
	 * @type {boolean}
	 * @default false
	 */
	triangleRendering = false;

	/**
	 * Whether to render debug outlines for regions, meshes, and clips
	 * @type {boolean}
	 * @default false
	 */
	debugRendering = false;

	/**
	 * Whether textures use premultiplied alpha
	 * @type {boolean}
	 * @default false
	 */
	premultipliedAlpha = false;

	// reusable color instance to avoid allocations
	tintColor = new MColor();

	// whether a clipping attachment is being applied, and the slot it ends
	// at (null: at the end of the draw order)
	clipping = false;
	clipEndSlot = null;

	/**
	 * Draw the given skeleton using the melonJS canvas renderer.
	 * @param {CanvasRenderer} renderer - the melonJS canvas renderer
	 * @param {Skeleton} skeleton - the Spine skeleton to draw
	 */
	draw(renderer, skeleton) {
		const drawOrder = skeleton.drawOrder.appliedPose;
		const skeletonColor = skeleton.color;
		const color = this.tintColor;

		for (let i = 0, n = drawOrder.length; i < n; i++) {
			const slot = drawOrder[i];
			const bone = slot.bone;

			if (!bone.active) {
				this.clipEnd(renderer, slot);
				continue;
			}

			const slotPose = slot.appliedPose;
			const attachment = slotPose.attachment;
			const isRegion = attachment instanceof RegionAttachment;

			if (attachment instanceof ClippingAttachment) {
				// the slot of a clip may be where the previous one ends
				this.clipEnd(renderer, slot);
				this.clipStart(renderer, skeleton, slot, attachment);
				continue;
			}

			if (
				isRegion ||
				(this.triangleRendering && attachment instanceof MeshAttachment)
			) {
				const sequence = attachment.sequence;
				const sequenceIndex = sequence.resolveIndex(slotPose);
				// undefined for a sequence frame the atlas does not hold
				const region = sequence.regions[sequenceIndex];
				const slotColor = slotPose.color;
				const attachmentColor = attachment.color;

				color.setFloat(
					skeletonColor.r * slotColor.r * attachmentColor.r,
					skeletonColor.g * slotColor.g * attachmentColor.g,
					skeletonColor.b * slotColor.b * attachmentColor.b,
					skeletonColor.a * slotColor.a * attachmentColor.a,
				);

				// melonJS Color exposes alpha as `.alpha`, NOT `.a` — reading
				// `color.a` is undefined and the canvas spec silently ignores
				// an undefined globalAlpha assignment, so slot-alpha animation
				// would never fade attachments under Canvas
				if (region && color.alpha > 0) {
					const image = region.texture.getImage();

					renderer.save();
					renderer.setGlobalAlpha(color.alpha);
					renderer.setTint(color);
					renderer.setBlendMode(
						BLEND_MODES[slot.data.blendMode],
						this.premultipliedAlpha,
					);

					if (isRegion) {
						this.drawRegion(
							renderer,
							image,
							bone,
							attachment,
							slotPose,
							region,
							this.debugRendering,
						);
					} else {
						if (worldVertices.length < attachment.worldVerticesLength) {
							worldVertices = new Float32Array(attachment.worldVerticesLength);
						}
						// stride 2 — positions only; UVs come from sequence.getUVs()
						attachment.computeWorldVertices(
							skeleton,
							slot,
							0,
							attachment.worldVerticesLength,
							worldVertices,
							0,
							2,
						);
						this.drawMesh(
							renderer,
							image,
							worldVertices,
							sequence.getUVs(sequenceIndex),
							attachment.triangles,
						);
					}

					renderer.restore();
				}
			}

			this.clipEnd(renderer, slot);
		}

		// a clip with no end slot runs to the end of the draw order
		this.clipEnd(renderer);
	}

	/**
	 * Start clipping to the polygon of the given clipping attachment: every
	 * slot drawn from here to the attachment's end slot is cut to it. Does
	 * nothing while another clip is being applied, as in the Spine runtimes.
	 * @param {CanvasRenderer} renderer
	 * @param {Skeleton} skeleton
	 * @param {Slot} slot - the slot holding the clipping attachment
	 * @param {ClippingAttachment} attachment
	 * @ignore
	 */
	clipStart(renderer, skeleton, slot, attachment) {
		if (this.clipping) {
			return;
		}
		let length = attachment.worldVerticesLength;
		if (clipVertices.length < length) {
			clipVertices = new Float32Array(length);
		}
		attachment.computeWorldVertices(
			skeleton,
			slot,
			0,
			length,
			clipVertices,
			0,
			2,
		);
		// As the Spine runtimes clip: a polygon marked convex, and any
		// inverse one, is its convex hull, whatever it has deformed to.
		let vertices = clipVertices;
		if (attachment.inverse || attachment.convex) {
			length = convexHull(clipVertices, length);
			vertices = hullVertices;
		}

		// The polygon is in the skeleton's space, which is the renderer's
		// transform here, before any bone's. A clip path of its own on the
		// context, inside a save/restore pair: the renderer's setMask() /
		// clearMask() pair is not nestable, and clearing it would also clear
		// the mask of the Spine object itself (`renderable.mask`).
		const context = renderer.getContext();
		renderer.save();
		context.beginPath();
		context.moveTo(vertices[0], vertices[1]);
		for (let v = 2; v < length; v += 2) {
			context.lineTo(vertices[v], vertices[v + 1]);
		}
		context.closePath();
		if (this.debugRendering) {
			renderer.setColor(DEBUG_CLIP_COLOR);
			context.stroke();
		}
		if (attachment.inverse) {
			// what is outside the polygon is kept: the polygon is a hole in
			// the whole canvas, given in canvas pixels whatever the transform
			const canvas = context.canvas;
			const transform = context.getTransform();
			context.setTransform(1, 0, 0, 1, 0, 0);
			context.rect(0, 0, canvas.width, canvas.height);
			context.setTransform(transform);
			context.clip("evenodd");
		} else {
			context.clip();
		}

		this.clipping = true;
		this.clipEndSlot = attachment.endSlot;
	}

	/**
	 * Stop clipping, if the given slot is where the current clip ends.
	 * @param {CanvasRenderer} renderer
	 * @param {Slot} [slot] - the slot just drawn; omit to stop whatever the slot
	 * @ignore
	 */
	clipEnd(renderer, slot) {
		if (
			this.clipping &&
			(typeof slot === "undefined" || this.clipEndSlot === slot.data)
		) {
			renderer.restore();
			this.clipping = false;
			this.clipEndSlot = null;
		}
	}

	/**
	 * Draw a region attachment (single quad image).
	 * @param {CanvasRenderer} renderer
	 * @param {HTMLImageElement} image
	 * @param {Bone} bone
	 * @param {RegionAttachment} attachment
	 * @param {SlotPose} slotPose - the slot's applied pose (resolves sequence offsets)
	 * @param {TextureRegion} region
	 * @param {boolean} debug - whether to draw debug outline
	 * @ignore
	 */
	drawRegion(renderer, image, bone, attachment, slotPose, region, debug) {
		const atlasScale = attachment.width / region.originalWidth;
		const bonePose = bone.appliedPose;
		const offsets = attachment.getOffsets(slotPose);
		let w = region.width;
		let h = region.height;

		renderer.transform(
			bonePose.a,
			bonePose.c,
			bonePose.b,
			bonePose.d,
			bonePose.worldX,
			bonePose.worldY,
		);
		renderer.translate(offsets[0], offsets[1]);
		renderer.rotate(MMath.degToRad(attachment.rotation));
		renderer.scale(
			atlasScale * attachment.scaleX,
			atlasScale * attachment.scaleY,
		);
		// Translate to the CENTER of the texture region (pre-rotation
		// dimensions — for a 90°-rotated atlas region, the texels in the
		// atlas are stored rotated, so the center is still at the
		// pre-rotation midpoint here).
		renderer.translate(w / 2, h / 2);
		if (region.degrees === 90) {
			// the atlas region is stored 90° rotated — un-rotate, and
			// from now on `w`/`h` reflect the upright dest-quad dimensions
			const t = w;
			w = h;
			h = t;
			renderer.rotate(-MMath.ETA);
		}
		// Y-flip to undo Spine's Y-up source orientation, then translate
		// to the TOP-LEFT of the upright dst quad — note `w`/`h` here are
		// post-swap, so for 90°-rotated atlas regions this correctly
		// uses the upright dest dimensions instead of the (incorrect)
		// pre-rotation halves. Matches the official spine-canvas
		// SkeletonRenderer.drawImages path.
		renderer.scale(1, -1);
		renderer.translate(-w / 2, -h / 2);

		renderer.drawImage(
			image,
			image.width * region.u,
			image.height * region.v,
			w,
			h,
			0,
			0,
			w,
			h,
		);

		if (debug) {
			renderer.setColor(DEBUG_REGION_COLOR);
			renderer.strokeRect(0, 0, w, h);
		}
	}

	/**
	 * Draw a mesh attachment as a series of textured triangles.
	 * @param {CanvasRenderer} renderer
	 * @param {HTMLImageElement} image
	 * @param {Float32Array} vertices - world positions, stride 2 (x, y per vertex)
	 * @param {NumberArrayLike} uvs - atlas UVs from `sequence.getUVs(index)`, stride 2
	 * @param {number[]} triangles - triangle indices
	 * @ignore
	 */
	drawMesh(renderer, image, vertices, uvs, triangles) {
		// subtract 1 pixel to avoid edge bleeding (matches official spine-canvas)
		const imgW = image.width - 1;
		const imgH = image.height - 1;

		for (let j = 0; j < triangles.length; j += 3) {
			const t1 = triangles[j] * 2;
			const t2 = triangles[j + 1] * 2;
			const t3 = triangles[j + 2] * 2;

			this.drawTriangle(
				renderer,
				image,
				vertices[t1],
				vertices[t1 + 1],
				uvs[t1] * imgW,
				uvs[t1 + 1] * imgH,
				vertices[t2],
				vertices[t2 + 1],
				uvs[t2] * imgW,
				uvs[t2 + 1] * imgH,
				vertices[t3],
				vertices[t3 + 1],
				uvs[t3] * imgW,
				uvs[t3 + 1] * imgH,
			);
		}
	}

	/**
	 * Draw a single textured triangle using affine transform.
	 * @ignore
	 */
	drawTriangle(renderer, img, x0, y0, u0, v0, x1, y1, u1, v1, x2, y2, u2, v2) {
		// compute affine transform from UV to screen space
		const dx1 = x1 - x0;
		const dy1 = y1 - y0;
		const dx2 = x2 - x0;
		const dy2 = y2 - y0;
		const du1 = u1 - u0;
		const dv1 = v1 - v0;
		const du2 = u2 - u0;
		const dv2 = v2 - v0;

		const rawDet = du1 * dv2 - du2 * dv1;
		if (rawDet === 0) {
			// degenerate triangle — skip
			return;
		}
		const det = 1 / rawDet;
		const a = (dv2 * dx1 - dv1 * dx2) * det;
		const b = (dv2 * dy1 - dv1 * dy2) * det;
		const c = (du1 * dx2 - du2 * dx1) * det;
		const d = (du1 * dy2 - du2 * dy1) * det;
		const e = x0 - a * u0 - c * v0;
		const f = y0 - b * u0 - d * v0;

		// The triangle is a clip path on the context, which a clipping
		// attachment's own path (see clipStart) then cuts further. Saved and
		// restored on the context alone: only the clip and the transform
		// change, and the tint and blend mode of the slot stay as they are.
		const context = renderer.getContext();
		context.save();
		context.beginPath();
		context.moveTo(x0, y0);
		context.lineTo(x1, y1);
		context.lineTo(x2, y2);
		context.closePath();
		context.clip();
		context.transform(a, b, c, d, e, f);
		renderer.drawImage(img, 0, 0);
		context.restore();

		if (this.debugRendering) {
			// the path is kept by restore(), in the coordinates it was made in
			renderer.setColor(DEBUG_MESH_COLOR);
			context.stroke();
		}
	}
}
