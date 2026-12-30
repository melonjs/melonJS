import type { Box3d } from "../../geometries/box3d.ts";
import type { Ellipse } from "../../geometries/ellipse.ts";
import type { Line } from "../../geometries/line.ts";
import type { Polygon } from "../../geometries/polygon.ts";
import type { Rect } from "../../geometries/rectangle.ts";
import type { RoundRect } from "../../geometries/roundrect.ts";
import type { Sphere } from "../../geometries/sphere.ts";
import type { Matrix3d } from "../../math/matrix3d.ts";
import type { Bounds } from "../../physics/bounds.ts";
import type Renderable from "../../renderable/renderable.js";
import type ShaderEffect from "../effects/shadereffect.js";
import GradientBakes from "../gradientbakes.ts";
import Renderer from "../renderer.js";
import RenderTargetPool from "../rendertarget/render_target_pool.js";
import type RenderTarget from "../rendertarget/rendertarget.ts";
import type GLShader from "../webgl/glshader.js";
import type AdvancedBlend from "./advancedblend.js";
import type { Batcher } from "./batcher.js";
import EffectSpace from "./effectspace.ts";
import PostEffects from "./posteffects.ts";
import Shapes from "./shapes.ts";

type Shape =
	Rect | RoundRect | Polygon | Line | Ellipse | Bounds | Box3d | Sphere;

/** how many gradients that do not change are kept, 256 by 256 pixels each */
const MAX_GRADIENTS = 64;

/**
 * What the WebGL and WebGPU renderers have in common: they draw by handing
 * triangles and lines to batchers, where the Canvas renderer leaves the shapes
 * to the browser. What they draw follows the HTML standard for a 2D context.
 *
 * Not created directly: see {@link WebGLRenderer} and {@link WebGPURenderer}.
 * @category Rendering
 */
// It stays thin: the public methods and the state they share. The work is left to
// a part of its own, such as Shapes.
export default abstract class GPURenderer extends Renderer {
	/**
	 * The number of the current frame, one more each time it is cleared
	 * @ignore
	 * @internal
	 */
	frameId = 0;

	/**
	 * The canvases gradients are painted on, to be drawn as images
	 * @ignore
	 * @internal
	 */
	override _gradientBakes: GradientBakes = new GradientBakes(
		this,
		MAX_GRADIENTS,
		() => {
			return this.frameId;
		},
	);

	/**
	 * Draws the shapes and the current path
	 * @ignore
	 * @internal
	 */
	_shapes: Shapes = new Shapes(this);

	/**
	 * The transform draws go through
	 * @ignore
	 * @internal
	 */
	declare currentTransform: Matrix3d;

	/**
	 * What draws now, none before the first draw
	 * @ignore
	 * @internal
	 */
	declare currentBatcher: Batcher | undefined;

	/**
	 * Draws what has post effects
	 * @ignore
	 * @internal
	 */
	_postEffects: PostEffects = new PostEffects(this);

	/**
	 * Tells effects where what they are drawn on is
	 * @ignore
	 * @internal
	 */
	_effectSpace: EffectSpace = new EffectSpace(this);

	/**
	 * The `customShader` that shapes were last drawn under, none of which read
	 * it (see `PostEffects#end`)
	 * @ignore
	 * @internal
	 */
	_effectMissed: ShaderEffect | GLShader | undefined = undefined;

	/**
	 * The targets post effects are drawn through, kept from one frame to the
	 * next: the first pair is for cameras, the only ones in HDR. In a target
	 * of that kind, what is blended onto a renderable's chain would come out
	 * black over additive content.
	 * @ignore
	 * @internal
	 */
	override _renderTargetPool: RenderTargetPool = new RenderTargetPool(
		(width: number, height: number, isCapture: boolean, index: number) => {
			return this.createRenderTarget(width, height, {
				antiAlias: isCapture,
				hdr: index < 2,
			});
		},
	);

	/**
	 * The part of the target a camera draws on, `null` for the whole of it.
	 * How it is written is up to the renderer.
	 * @ignore
	 * @internal
	 */
	viewportRect: object | null = null;

	/**
	 * What draws the blend modes that need a shader
	 * @ignore
	 * @internal
	 */
	declare _advancedBlend: AdvancedBlend;

	/**
	 * Make a target to draw into
	 * @param width - its width in pixels
	 * @param height - its height in pixels
	 * @param options - what it is for
	 * @param options.antiAlias - whether shapes and meshes are drawn into it, smooth when the canvas is
	 * @param options.hdr - whether it keeps colors brighter than white, when the renderer does
	 * @ignore
	 * @internal
	 */
	abstract createRenderTarget(
		width: number,
		height: number,
		options?: { antiAlias?: boolean; hdr?: boolean },
	): RenderTarget;

	/**
	 * Draw into a target from now on. What is waiting is drawn first, where it
	 * was headed.
	 * @param target - the target, or `null` for the screen
	 * @ignore
	 * @internal
	 */
	abstract setRenderTarget(target: RenderTarget | null): void;

	/**
	 * Have the current target hold everything drawn into it, before it is read.
	 * Followed by {@link GPURenderer#setRenderTarget}.
	 * @ignore
	 * @internal
	 */
	abstract settleRenderTarget(): void;

	/**
	 * Clear the current target to the background color, as a frame starts
	 * @ignore
	 * @internal
	 */
	abstract clearToBackground(): void;

	/**
	 * Clip to what was clipped at the last `save()`
	 * @ignore
	 * @internal
	 */
	abstract _resumeSavedClip(): void;

	/**
	 * Draw a target through an effect, over the current one: on the whole of
	 * it, whatever part a camera draws on.
	 * @param source - the target to draw
	 * @param x - where to draw it, in pixels
	 * @param y - where to draw it, in pixels
	 * @param width - its width, in pixels
	 * @param height - its height, in pixels
	 * @param effect - the effect
	 * @param [keepBlend] - whether it is blended over what is there, or replaces it
	 * @param [alpha] - the opacity it is drawn at
	 */
	abstract override blitEffect(
		source: RenderTarget | WebGLTexture,
		x: number,
		y: number,
		width: number,
		height: number,
		effect: ShaderEffect,
		keepBlend?: boolean,
		alpha?: number,
	): void;

	/**
	 * Draw what is waiting in a batch, or to be blended, where it is headed
	 * @ignore
	 * @internal
	 */
	drawPending() {
		if (!this._advancedBlend.drain()) {
			this.currentBatcher?.flush();
		}
	}

	/**
	 * A renderable with effects is about to be drawn, its own transform applied
	 * @param renderable - the renderable
	 * @ignore
	 * @internal
	 */
	_setEffectSpace(renderable: Renderable) {
		this._effectSpace.place(renderable);
	}

	override beginPostEffect(renderable: Renderable): boolean {
		return this._postEffects.begin(renderable);
	}

	override endPostEffect(renderable: Renderable) {
		this._postEffects.end(renderable);
	}

	/**
	 * Set the active batcher for this renderer
	 * @param name - a batcher name
	 * @returns the batcher, now the active one
	 */
	abstract setBatcher(name?: string): Batcher;

	/**
	 * Draw something where a shape is, and nowhere else: mark the pixels of the
	 * shape, then draw over them. How to mark them is up to the graphics API.
	 * @param drawShape - draws the shape, in any color, called once or twice
	 * @param drawInside - draws what shows through it
	 * @ignore
	 * @internal
	 */
	abstract gradientMask(drawShape: () => void, drawInside: () => void): void;

	/**
	 * Draw a shape that only marks pixels, for a mask: it is not seen, so the
	 * effect of the renderable being drawn has nothing to do with it.
	 * @param drawShape - draws the shape
	 * @ignore
	 * @internal
	 */
	drawMaskShape(drawShape: () => void) {
		const effect = this.customShader;
		this.customShader = undefined;
		drawShape();
		this.customShader = effect;
	}

	override stroke(shape?: Shape, fill?: boolean) {
		if (shape !== undefined) {
			// calls the method of that shape, `strokeRect`, `fillPolygon`…
			super.stroke(shape, fill);
		} else if (fill === true) {
			this._shapes.fillPath();
		} else {
			this._shapes.strokePath();
		}
	}

	override beginPath() {
		this.path2D.beginPath();
	}

	override moveTo(x: number, y: number) {
		this.path2D.moveTo(x, y);
	}

	override lineTo(x: number, y: number) {
		this.path2D.lineTo(x, y);
	}

	override quadraticCurveTo(cpx: number, cpy: number, x: number, y: number) {
		this.path2D.quadraticCurveTo(cpx, cpy, x, y);
	}

	override bezierCurveTo(
		cp1x: number,
		cp1y: number,
		cp2x: number,
		cp2y: number,
		x: number,
		y: number,
	) {
		this.path2D.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y);
	}

	override arcTo(
		x1: number,
		y1: number,
		x2: number,
		y2: number,
		radius: number,
	) {
		this.path2D.arcTo(x1, y1, x2, y2, radius);
	}

	override arc(
		x: number,
		y: number,
		radius: number,
		start: number,
		end: number,
		antiClockwise = false,
	) {
		this.path2D.arc(x, y, radius, start, end, antiClockwise);
	}

	override ellipse(
		x: number,
		y: number,
		w: number,
		h: number,
		rotation: number,
		start: number,
		end: number,
		antiClockwise = false,
	) {
		this.path2D.ellipse(x, y, w, h, rotation, start, end, antiClockwise);
	}

	override rect(x: number, y: number, width: number, height: number) {
		this.path2D.rect(x, y, width, height);
	}

	override roundRect(
		x: number,
		y: number,
		width: number,
		height: number,
		radii: number,
	) {
		this.path2D.roundRect(x, y, width, height, radii);
	}

	override closePath() {
		this.path2D.closePath();
	}

	override strokeLine(
		startX: number,
		startY: number,
		endX: number,
		endY: number,
	) {
		this._shapes.strokeLine(startX, startY, endX, endY);
	}

	override strokeRect(
		x: number,
		y: number,
		width: number,
		height: number,
		fill = false,
	) {
		if (fill) {
			this.fillRect(x, y, width, height);
		} else {
			this._shapes.strokeRect(x, y, width, height);
		}
	}

	override fillRect(x: number, y: number, width: number, height: number) {
		this._shapes.fillRect(x, y, width, height);
	}

	override strokeRoundRect(
		x: number,
		y: number,
		width: number,
		height: number,
		radius: number,
		fill = false,
	) {
		if (fill) {
			this.fillRoundRect(x, y, width, height, radius);
		} else {
			this._shapes.strokeRoundRect(x, y, width, height, radius);
		}
	}

	override fillRoundRect(
		x: number,
		y: number,
		width: number,
		height: number,
		radius: number,
	) {
		this._shapes.fillRoundRect(x, y, width, height, radius);
	}

	override strokeArc(
		x: number,
		y: number,
		radius: number,
		start: number,
		end: number,
		antiClockwise = false,
		fill = false,
	) {
		if (fill) {
			this.fillArc(x, y, radius, start, end, antiClockwise);
		} else {
			this._shapes.strokeArc(x, y, radius, start, end, antiClockwise);
		}
	}

	override fillArc(
		x: number,
		y: number,
		radius: number,
		start: number,
		end: number,
		antiClockwise = false,
	) {
		this._shapes.fillArc(x, y, radius, start, end, antiClockwise);
	}

	override strokeEllipse(
		x: number,
		y: number,
		w: number,
		h: number,
		fill = false,
	) {
		if (fill) {
			this.fillEllipse(x, y, w, h);
		} else {
			this._shapes.strokeEllipse(x, y, w, h);
		}
	}

	override fillEllipse(x: number, y: number, w: number, h: number) {
		this._shapes.fillEllipse(x, y, w, h);
	}

	override strokePolygon(poly: Polygon, fill = false) {
		if (fill) {
			this.fillPolygon(poly);
		} else {
			this._shapes.strokePolygon(poly);
		}
	}

	override fillPolygon(poly: Polygon) {
		this._shapes.fillPolygon(poly);
	}
}
