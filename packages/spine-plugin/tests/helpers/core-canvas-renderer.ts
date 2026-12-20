/**
 * A reference canvas skeleton renderer for the tests: it draws what the Spine
 * runtime's own `SkeletonRendererCore` returns, triangle by triangle, so what
 * a clipping attachment cuts is what the runtime's `SkeletonClipping` cut.
 * It stands in for a Spine object's `skeletonRenderer`.
 *
 * Not how the plugin draws on Canvas: an image drawn as two triangles shows
 * the seam between them, which is why the tests compare areas with it and
 * not single pixels.
 */

import {
	type Skeleton,
	SkeletonRendererCore,
} from "@esotericsoftware/spine-core";
import type { CanvasRenderer } from "melonjs";

export default class CoreCanvasRenderer {
	triangleRendering = false;
	debugRendering = false;
	premultipliedAlpha = false;
	core = new SkeletonRendererCore();

	draw(renderer: CanvasRenderer, skeleton: Skeleton): void {
		const context = renderer.getContext() as CanvasRenderingContext2D;
		// positions only, as the plugin's renderer asks for them
		for (
			let command = this.core.render(skeleton, false, undefined, 2);
			command;
			command = command.next
		) {
			const image = command.texture.getImage() as HTMLImageElement;
			const w = image.width - 1;
			const h = image.height - 1;
			const { positions, uvs, indices } = command;
			context.save();
			context.globalAlpha = (command.colors[0] >>> 24) / 255;
			for (let i = 0; i < command.numIndices; i += 3) {
				const a = indices[i] * 2;
				const b = indices[i + 1] * 2;
				const c = indices[i + 2] * 2;
				const x0 = positions[a];
				const y0 = positions[a + 1];
				const u0 = uvs[a] * w;
				const v0 = uvs[a + 1] * h;
				const dx1 = positions[b] - x0;
				const dy1 = positions[b + 1] - y0;
				const dx2 = positions[c] - x0;
				const dy2 = positions[c + 1] - y0;
				const du1 = uvs[b] * w - u0;
				const dv1 = uvs[b + 1] * h - v0;
				const du2 = uvs[c] * w - u0;
				const dv2 = uvs[c + 1] * h - v0;
				const det = du1 * dv2 - du2 * dv1;
				if (det === 0) {
					continue;
				}
				const m11 = (dv2 * dx1 - dv1 * dx2) / det;
				const m12 = (dv2 * dy1 - dv1 * dy2) / det;
				const m21 = (du1 * dx2 - du2 * dx1) / det;
				const m22 = (du1 * dy2 - du2 * dy1) / det;
				context.save();
				context.beginPath();
				context.moveTo(x0, y0);
				context.lineTo(positions[b], positions[b + 1]);
				context.lineTo(positions[c], positions[c + 1]);
				context.closePath();
				context.clip();
				context.transform(
					m11,
					m12,
					m21,
					m22,
					x0 - m11 * u0 - m21 * v0,
					y0 - m12 * u0 - m22 * v0,
				);
				context.drawImage(image, 0, 0);
				context.restore();
			}
			context.restore();
		}
	}
}
