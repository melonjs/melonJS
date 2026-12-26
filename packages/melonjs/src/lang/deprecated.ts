import { game } from "../application/application.ts";
import Body from "../physics/builtin/body.js";
import { collision } from "../physics/collision.ts";
import { hasFullscreenSupport, isFullscreen } from "../system/fullscreen.ts";
import CanvasRenderer from "../video/canvas/canvas_renderer.js";
import CanvasRenderTarget from "../video/rendertarget/canvasrendertarget.js";
import type Batcher from "../video/webgl/batchers/batcher.js";
import { WebGLBatcher } from "../video/webgl/batchers/batcher.js";
import PrimitiveBatcher from "../video/webgl/batchers/primitive_batcher.js";
import QuadBatcher from "../video/webgl/batchers/quad_batcher.js";
import type GLShader from "../video/webgl/glshader.js";
import WebGLRenderer from "../video/webgl/webgl_renderer.js";
import { warning } from "./console.ts";

/*
 * placeholder for all deprecated classes and corresponding alias for backward compatibility
 */

/**
 * @deprecated since 17.1.0
 * @see CanvasRenderTarget
 */
export class CanvasTexture extends CanvasRenderTarget {
	/**
	 * @param width - the desired width of the canvas
	 * @param height - the desired height of the canvas
	 * @param attributes - The attributes to create both the canvas and context
	 * @param [attributes.context="2d"] - the context type to be created ("2d", "webgl" — creates a WebGL 2 context, or "webgpu")
	 * @param [attributes.transparent=false] - whether to enable transparency on the canvas
	 * @param [attributes.offscreenCanvas=false] - will create an offscreenCanvas if true instead of a standard canvas
	 * @param [attributes.willReadFrequently=false] - Indicates whether or not a lot of read-back operations are planned
	 * @param [attributes.antiAlias=false] - Whether to enable anti-aliasing, use false (default) for a pixelated effect.
	 */
	constructor(
		width: number,
		height: number,
		attributes: {
			context?: string;
			transparent?: boolean;
			offscreenCanvas?: boolean;
			willReadFrequently?: boolean;
			antiAlias?: boolean;
		},
	) {
		warning("CanvasTexture", "CanvasRenderTarget", "17.1.0");
		super(width, height, attributes);
	}
}

/**
 * set the line width used when stroking shapes
 * @param width - the line width in pixels
 * @deprecated since 17.3.0
 * @see lineWidth
 */
(CanvasRenderer.prototype as any).setLineWidth = function (width: number) {
	warning("setLineWidth", "lineWidth", "17.3.0");
	this.lineWidth = width;
};

/**
 * set the line width used when stroking shapes
 * @param width - the line width in pixels
 * @deprecated since 17.3.0
 * @see lineWidth
 */
(WebGLRenderer.prototype as any).setLineWidth = function (width: number) {
	warning("setLineWidth", "lineWidth", "17.3.0");
	this.lineWidth = width;
};

/**
 * @deprecated since 18.1.0
 * @see WebGLBatcher
 */
export class Compositor extends WebGLBatcher {
	/** @param args - what the batcher takes */
	constructor(...args: any[]) {
		warning("Compositor", "WebGLBatcher", "18.1.0");
		super(...(args as ConstructorParameters<typeof WebGLBatcher>));
	}
}

/**
 * @deprecated since 18.1.0
 * @see PrimitiveBatcher
 */
export class PrimitiveCompositor extends PrimitiveBatcher {
	/** @param args - what the batcher takes */
	constructor(...args: any[]) {
		warning("PrimitiveCompositor", "PrimitiveBatcher", "18.1.0");
		super(...(args as ConstructorParameters<typeof PrimitiveBatcher>));
	}
}

/**
 * @deprecated since 18.1.0
 * @see QuadBatcher
 */
export class QuadCompositor extends QuadBatcher {
	/** @param args - what the batcher takes */
	constructor(...args: any[]) {
		warning("QuadCompositor", "QuadBatcher", "18.1.0");
		super(...(args as ConstructorParameters<typeof QuadBatcher>));
	}
}

/**
 * @deprecated since 18.1.0 — use currentBatcher instead
 */
Object.defineProperty(WebGLRenderer.prototype, "currentCompositor", {
	get() {
		warning("currentCompositor", "currentBatcher", "18.1.0");
		return this.currentBatcher;
	},
	set(value) {
		warning("currentCompositor", "currentBatcher", "18.1.0");
		this.currentBatcher = value;
	},
});

/**
 * @deprecated since 18.1.0 — use batchers instead
 */
Object.defineProperty(WebGLRenderer.prototype, "compositors", {
	get() {
		warning("compositors", "batchers", "18.1.0");
		return this.batchers;
	},
	set(value) {
		warning("compositors", "batchers", "18.1.0");
		this.batchers = value;
	},
});

/**
 * @param compositor - the batcher to add
 * @param name - its name
 * @param activate - make it the current one
 * @deprecated since 18.1.0 — use addBatcher instead
 */
(WebGLRenderer.prototype as any).addCompositor = function (
	compositor: Batcher,
	name = "default",
	activate = false,
) {
	warning("addCompositor", "addBatcher", "18.1.0");
	return this.addBatcher(compositor, name, activate);
};

/**
 * @param name - the batcher's name
 * @param shader - the shader to draw with
 * @deprecated since 18.1.0 — use setBatcher instead
 */
(WebGLRenderer.prototype as any).setCompositor = function (
	name = "default",
	shader?: GLShader,
) {
	warning("setCompositor", "setBatcher", "18.1.0");
	return this.setBatcher(name, shader);
};

/**
 * @deprecated since 18.0.0
 * Use lowercase `math` export instead.
 */
export * as Math from "./../math/math.ts";

// the names browsers gave these before they were standard
type PrefixedElement = Element & {
	webkitRequestFullscreen?: Element["requestFullscreen"];
	mozRequestFullScreen?: Element["requestFullscreen"];
	msRequestFullscreen?: Element["requestFullscreen"];
};
type PrefixedDocument = Document & {
	webkitExitFullscreen?: Document["exitFullscreen"];
	mozCancelFullScreen?: Document["exitFullscreen"];
	msExitFullscreen?: Document["exitFullscreen"];
};

/**
 * Triggers a fullscreen request. Requires fullscreen support from the browser/device.
 *
 * Re-exported under `me.device.*` for backwards compatibility; the canonical
 * post-19.7 entry point is `Application#requestFullscreen`, which uses the
 * Application's own `parentElement` instead of the deprecated global-game canvas lookup.
 * @param [element] - the element to be set in full-screen mode
 * @deprecated since 19.7.0 — use {@link Application#requestFullscreen} instead.
 */
export function requestFullscreen(element?: Element) {
	warning(
		"device.requestFullscreen",
		"Application#requestFullscreen",
		"19.7.0",
	);
	if (!hasFullscreenSupport || isFullscreen()) {
		return;
	}
	const target: PrefixedElement = element ?? game.getParentElement();
	/* eslint-disable @typescript-eslint/unbound-method -- called on its element below */
	const request =
		target.requestFullscreen ||
		target.webkitRequestFullscreen ||
		target.mozRequestFullScreen ||
		target.msRequestFullscreen;
	/* eslint-enable @typescript-eslint/unbound-method */
	const result = request?.call(target);
	if (result instanceof Promise) {
		result.catch(console.error);
	}
}

/**
 * Exit fullscreen mode. Requires fullscreen support from the browser/device.
 *
 * Re-exported under `me.device.*` for backwards compatibility; the canonical
 * post-19.7 entry point is `Application#exitFullscreen`.
 * @deprecated since 19.7.0 — use {@link Application#exitFullscreen} instead.
 */
export function exitFullscreen() {
	warning("device.exitFullscreen", "Application#exitFullscreen", "19.7.0");
	if (!hasFullscreenSupport || !isFullscreen()) {
		return;
	}
	const doc: PrefixedDocument = globalThis.document;
	/* eslint-disable @typescript-eslint/unbound-method -- called on the document below */
	const exit =
		doc.exitFullscreen ||
		doc.webkitExitFullscreen ||
		doc.mozCancelFullScreen ||
		doc.msExitFullscreen;
	/* eslint-enable @typescript-eslint/unbound-method */
	const result = exit?.call(doc);
	if (result instanceof Promise) {
		result.catch(console.error);
	}
}

/**
 * add collision mesh based on a JSON object
 * (this will also apply any physic properties defined in the given JSON file)
 * @param json - a JSON object as exported from a Physics Editor tool
 * @param [id] - an optional shape identifier within the given the json object
 * @returns how many shapes were added to the body
 * @deprecated since 20.7.0
 * @see Renderable#bodyDef
 * @example
 * // deprecated: reaches the builtin solver only
 * this.body.fromJSON(me.loader.getJSON("shapesdef"), "banana");
 *
 * // the portable replacement, resolved before any adapter sees it
 * // (preload with { name: "shapesdef", type: "json", src: … })
 * this.bodyDef = { type: "dynamic", shapes: "shapesdef", id: "banana" };
 */
(Body.prototype as any).fromJSON = function (
	json: object,
	id?: string,
): number {
	warning(
		"Body#fromJSON",
		"renderable.bodyDef = { type, shapes: <loader key>, id: <body name> }, which works on the builtin, matter and planck backends alike",
		"20.7.0",
	);
	return this._fromJSON(json, id);
};

/**
 * `collision.maxChildren` and `collision.maxDepth` sized the quadtree the world
 * used before 20.21.0; its broadphase, a tree that follows where the objects
 * are, needs no setting. Reading or setting either still works, does nothing
 * else, and says so in the console.
 * @deprecated since 20.21.0 — remove them
 * @ignore
 */
for (const name of ["maxChildren", "maxDepth"] as const) {
	let value = collision[name];
	const deprecated = () => {
		warning(
			`collision.${name}`,
			"nothing (the world's broadphase sizes itself: remove it)",
			"20.21.0",
		);
	};
	Object.defineProperty(collision, name, {
		get() {
			deprecated();
			return value;
		},
		set(next) {
			deprecated();
			value = next;
		},
		enumerable: true,
		configurable: true,
	});
}
