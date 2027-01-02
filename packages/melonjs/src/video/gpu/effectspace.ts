import type Renderable from "../../renderable/renderable.js";
import { LOCAL_MODE } from "../effects/local_space.js";
import type GPURenderer from "./gpurenderer.ts";

/** the transform a renderable is drawn through, `[a, b, c, d, e, f]`; reused */
const drawnTransform = new Float64Array(6);

/** the scale of what is not drawn in pieces (see `Renderable#_pieceScale`) */
const UNSCALED = Object.freeze({ x: 1, y: 1 });

interface Point {
	x: number;
	y: number;
}

/** where a renderable is, as `ShaderEffect#_setLocalSpace` takes it */
interface Space {
	/** `LOCAL_MODE.sprite` or `LOCAL_MODE.chain` */
	mode: number;
	/** a target pixel to 0..1 across the renderable */
	localX: number[];
	/** a target pixel to 0..1 down the renderable */
	localY: number[];
	/** a move on the renderable to one in the texture the effect reads */
	toUV: number[];
	/** its frame in its own texture: origin, then size */
	art: number[];
}

/** what draws a frame of a texture, as a sprite does */
interface DrawnFrame {
	image: {
		width: number;
		height: number;
		videoWidth?: number;
		videoHeight?: number;
	};
	offset: Point;
	current: { offset: Point; trim?: Point | null; angle?: number };
}

const isDrawnFrame = (
	renderable: Renderable | (Renderable & DrawnFrame),
): renderable is Renderable & DrawnFrame => {
	const { image, offset, current } = renderable as Partial<DrawnFrame>;
	return (
		current?.offset !== undefined &&
		image !== undefined &&
		image !== null &&
		offset !== undefined
	);
};

/** what is worked out for a renderable, made once and written again */
interface Placement {
	space: Space;
	/** false when it could not be placed, or once its chain has begun */
	hasSpace: boolean;
	scale: number[];
	/** false when it could not be measured, or once its chain has begun */
	hasScale: boolean;
}

/** kept on the renderable: looked up for each one drawn, a map is slower */
interface Placed extends Renderable {
	_effectPlacement?: Placement;
}

/**
 * Tells effects where the renderable they are drawn on is, for the ones that
 * place a pattern on it, and how large its pixels are, for the ones that draw
 * around it (see effects/local_space.js), for both GPU renderers.
 * @ignore
 */
export default class EffectSpace {
	/**
	 * Where the renderable whose chain is drawn now is, for each pass to hand
	 * to its effect; `null` for a camera's, or outside a chain.
	 */
	space: Space | null = null;

	/**
	 * How many pixels of the target each of its own covers, across and down;
	 * for a camera each pixel of the screen; `null` when they are the same, or
	 * outside a chain.
	 */
	scale: number[] | null = null;

	#renderer: GPURenderer;

	/**
	 * @param renderer - the renderer this belongs to
	 */
	constructor(renderer: GPURenderer) {
		this.#renderer = renderer;
	}

	/**
	 * A renderable is about to be drawn, its own transform and anchor applied,
	 * so the transform maps its own rectangle (`pos`, `width`, `height`) onto
	 * the target.
	 *
	 * Drawn with its one effect, that effect is told now, for the draws that
	 * follow; with a chain, its passes are, as each one is drawn (see
	 * {@link EffectSpace#begin}). A renderable this cannot place (no finite
	 * size, a perspective view, a transform that is not 2D) leaves its effects
	 * in the space `uv` always was.
	 * @param renderable - the renderable
	 */
	place(renderable: Renderable) {
		const renderer = this.#renderer;
		const effects = renderer._effectChainFor(renderable);
		if (effects.length === 0) {
			return;
		}
		if (renderer._usesPostEffectFastPath(renderable, effects)) {
			const space = this.spaceOf(renderable, LOCAL_MODE.sprite);
			if (space !== null) {
				effects[0]._setLocalSpace?.(space);
			}
			return;
		}
		const placement = this.#placementOf(renderable);
		placement.hasSpace = this.spaceOf(renderable, LOCAL_MODE.chain) !== null;
		placement.hasScale = this.scaleOf(renderable) !== null;
	}

	/**
	 * The chain of a renderable is about to be drawn: `space` and `scale` are
	 * its own until {@link EffectSpace#end}. A camera is never placed: its effects
	 * measure in the screen's pixels, whatever the size of what it is drawn into.
	 * @param renderable - the renderable whose chain it is
	 */
	begin(renderable: Renderable) {
		this.end();
		const placement = this.#placementOf(renderable);
		if (placement.hasSpace) {
			this.space = placement.space;
		}
		if (placement.hasScale) {
			this.scale = placement.scale;
		}
		if (renderable._postEffectManaged) {
			const surface = this.#renderer._surface;
			const screen = this.#renderer.getCanvas();
			const across = surface.width / screen.width;
			const down = surface.height / screen.height;
			if (across !== 1 || down !== 1) {
				placement.scale[0] = across;
				placement.scale[1] = down;
				this.scale = placement.scale;
			}
		}
		// used once: its next chain is placed anew
		placement.hasSpace = false;
		placement.hasScale = false;
	}

	/** done with a chain: back to the space `uv` always was */
	end() {
		this.space = null;
		this.scale = null;
	}

	/**
	 * How many of the target's pixels each pixel of the renderable about to
	 * draw covers, across and down the target: what a pass of its chain
	 * measures an effect's width, offset or size in (see
	 * `ShaderEffect#_clearFrameRect`), so they come out in its own pixels
	 * (a sprite's texels) as they do with one effect, at any scale or zoom.
	 * @param renderable - the renderable
	 * @returns `[across, down]`, reused per renderable, `null` when it cannot be measured
	 */
	scaleOf(renderable: Renderable): number[] | null {
		const m = this.#drawnTransform(true);
		if (m === null) {
			return null;
		}
		const { scale } = this.#placementOf(renderable);
		// the length of a pixel of its own, along each axis of the target
		const { x, y } = renderable._pieceScale ?? UNSCALED;
		scale[0] = Math.hypot(m[0] * x, m[2] * y);
		scale[1] = Math.hypot(m[1] * x, m[3] * y);
		return scale;
	}

	/**
	 * Where a renderable is, as the effects that place a pattern on it read
	 * it (see effects/local_space.js): rows taking a target pixel to 0..1
	 * across its rectangle, following its art; how a displacement there
	 * moves the coordinate the effect samples at; and, for a chain, its
	 * frame in its texture.
	 * @param renderable - the renderable
	 * @param mode - `LOCAL_MODE.sprite` or `LOCAL_MODE.chain`
	 * @returns the space, reused per renderable, `null` when it cannot be placed
	 */
	spaceOf(renderable: Renderable, mode: number): Space | null {
		const w = renderable.width;
		const h = renderable.height;
		if (!Number.isFinite(w) || !Number.isFinite(h) || w === 0 || h === 0) {
			return null;
		}
		// with its one effect, it is placed by the vertices it draws, which
		// the projection has not touched yet; a pass runs over the target
		const m = this.#drawnTransform(mode === LOCAL_MODE.chain);
		if (m === null) {
			return null;
		}
		const a = m[0];
		const b = m[1];
		const c = m[2];
		const d = m[3];
		const e = m[4];
		const f = m[5];
		const det = a * d - b * c;
		// the frame drawn, for a sprite: its texture, and where in it
		const sprite = isDrawnFrame(renderable) ? renderable : null;
		if (mode === LOCAL_MODE.sprite && sprite === null) {
			// drawn with its one effect, a renderable that is not a sprite
			// samples what it draws in no way this can describe
			return null;
		}

		const { space } = this.#placementOf(renderable);
		space.mode = mode;

		// the inverse of the transform, then across the rectangle at `pos`
		const iw = 1 / (det * w);
		const ih = 1 / (det * h);
		space.localX[0] = d * iw;
		space.localX[1] = -c * iw;
		space.localX[2] = (c * f - d * e) * iw - renderable.pos.x / w;
		space.localY[0] = -b * ih;
		space.localY[1] = a * ih;
		space.localY[2] = (b * e - a * f) * ih - renderable.pos.y / h;

		let texW = 1;
		let texH = 1;
		if (sprite !== null) {
			const image = sprite.image;
			texW = image.width || image.videoWidth || 1;
			texH = image.height || image.videoHeight || 1;
		}
		const toUV = space.toUV;
		if (mode === LOCAL_MODE.sprite && sprite !== null) {
			// across the sprite, in its texture: its frame's size, turned
			// by the frame's own rotation in an atlas (see Sprite#draw)
			const angle = sprite.current.angle ?? 0;
			const cos = Math.cos(-angle);
			const sin = Math.sin(-angle);
			toUV[0] = (w * cos) / texW;
			toUV[1] = (w * sin) / texH;
			toUV[2] = (-h * sin) / texW;
			toUV[3] = (h * cos) / texH;
		} else {
			// across the renderable, in the capture: its transform onto the
			// target, scaled to the capture (which may run bottom-up)
			const surface = this.#renderer._surface;
			const W = surface.width || 1;
			const H = surface.height || 1;
			const yDir = this.#renderer._captureFlipsY ? -1 : 1;
			toUV[0] = (a * w) / W;
			toUV[1] = (yDir * b * w) / H;
			toUV[2] = (c * h) / W;
			toUV[3] = (yDir * d * h) / H;
		}

		const art = space.art;
		if (sprite !== null) {
			const { current: frame, offset } = sprite;
			// the frame's whole rectangle (before any trim) in its texture
			const trim = frame.trim;
			art[0] = (offset.x + frame.offset.x - (trim?.x ?? 0)) / texW;
			art[1] = (offset.y + frame.offset.y - (trim?.y ?? 0)) / texH;
			art[2] = w / texW;
			art[3] = h / texH;
		} else {
			art[0] = 0;
			art[1] = 0;
			art[2] = 1;
			art[3] = 1;
		}
		return space;
	}

	#placementOf(renderable: Placed): Placement {
		let placement = renderable._effectPlacement;
		if (placement === undefined) {
			placement = {
				space: {
					mode: LOCAL_MODE.uv,
					localX: [0, 0, 0],
					localY: [0, 0, 0],
					toUV: [0, 0, 0, 0],
					art: [0, 0, 1, 1],
				},
				hasSpace: false,
				scale: [1, 1],
				hasScale: false,
			};
			renderable._effectPlacement = placement;
		}
		return placement;
	}

	/**
	 * The transform the renderable about to draw is drawn through, as
	 * `[a, b, c, d, e, f]` (x' = a x + c y + e, y' = b x + d y + f): its
	 * transform, to the vertices it draws, or with `toTarget`, on to the
	 * target's pixels (from its top-left corner) through the projection as
	 * well: a camera's zoom, and where the camera sits on the screen.
	 * `null` when it is not drawn onto a pixel grid (a perspective view, a
	 * 3D transform) or is squashed to no area at all. The array is reused.
	 * @param toTarget - on to the target's pixels
	 * @returns the transform
	 */
	#drawnTransform(toTarget: boolean): Float64Array | null {
		const renderer = this.#renderer;
		// a perspective view (Camera3d) has no pixel grid to be placed on
		const p = renderer.projectionMatrix.val;
		// (nor has a Camera2d that leans)
		if (p[11] !== 0 || p[7] !== 0) {
			return null;
		}
		// target x and y must come from the 2D part alone: a 3D view
		// matrix mixes the depth in
		const v = renderer.currentTransform.val;
		if (v[8] !== 0 || v[9] !== 0) {
			return null;
		}
		let a = v[0];
		let b = v[1];
		let c = v[4];
		let d = v[5];
		let e = v[12];
		let f = v[13];
		if (toTarget) {
			// clip space to the target's pixels, y down
			const surface = renderer._surface;
			const hw = (surface.width || 1) / 2;
			const hh = (surface.height || 1) / 2;
			const pa = hw * p[0];
			const pc = hw * p[4];
			const pb = -hh * p[1];
			const pd = -hh * p[5];
			const pe = hw * (p[12] + 1);
			const pf = hh * (1 - p[13]);
			const ta = pa * a + pc * b;
			const tb = pb * a + pd * b;
			const tc = pa * c + pc * d;
			const td = pb * c + pd * d;
			const te = pa * e + pc * f + pe;
			f = pb * e + pd * f + pf;
			a = ta;
			b = tb;
			c = tc;
			d = td;
			e = te;
		}
		if (Math.abs(a * d - b * c) < 1e-12) {
			return null;
		}
		const out = drawnTransform;
		out[0] = a;
		out[1] = b;
		out[2] = c;
		out[3] = d;
		out[4] = e;
		out[5] = f;
		return out;
	}
}
