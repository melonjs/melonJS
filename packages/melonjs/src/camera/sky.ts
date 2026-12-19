import type Renderer from "../video/renderer.js";
import type { TextureAtlas } from "../video/texture/atlas.js";
import type Texture2d from "../video/texture/texture2d.ts";

/**
 * Options for {@link Camera3d#setSky}.
 */
export interface SkyOptions {
	/**
	 * The sky as one equirectangular panorama (twice as wide as it is high,
	 * covering every direction): a loader key, an image, a canvas, an
	 * `ImageBitmap`, a {@link Texture2d} or a {@link TextureAtlas}. Its top
	 * row is straight up, its middle column straight ahead (+z).
	 */
	panorama:
		| string
		| HTMLImageElement
		| HTMLCanvasElement
		| ImageBitmap
		| OffscreenCanvas
		| Texture2d
		| TextureAtlas;
	/**
	 * How bright the sky is drawn and reflected: 1 as the image is, 0 for
	 * black.
	 * @default 1
	 */
	intensity?: number;
	/**
	 * How far the sky is turned about the vertical, in radians, toward +x
	 * (to the right as you look ahead).
	 * @default 0
	 */
	rotation?: number;
	/**
	 * Whether the panorama is also drawn behind the scene. `false` keeps it
	 * for reflections only: an indoor scene gives its shiny surfaces a
	 * picture of the room to reflect, and what shows behind is whatever the
	 * scene draws (the clear colour, a `ColorLayer`, the walls).
	 * @default true
	 */
	background?: boolean;
}

/**
 * The sky as the renderer reads it for one frame, resolved by the camera
 * drawing it. `null` reaches the renderer when the camera has none.
 * @ignore
 */
export interface Sky3dState {
	/** the panorama, resolved to the atlas the GPU backends upload */
	texture: TextureAtlas;
	/** brightness multiplier */
	intensity: number;
	/** turn about the vertical, radians */
	rotation: number;
	/** the panorama's last mip level, which a fully rough surface reads */
	maxLod: number;
}

/**
 * What a camera draws its sky with: a quad across its view, far out, whose
 * fragments read the panorama along the direction from the eye.
 * @ignore
 */
export interface SkyBackdrop {
	/** the panorama, resolved to an atlas */
	texture: TextureAtlas;
	/** lay the quad across the camera's view */
	cover(camera: object): void;
	preDraw(renderer: Renderer): void;
	draw(renderer: Renderer, viewport?: object): void;
	postDraw(renderer: Renderer): void;
}

type SkyBackdropFactory = (panorama: SkyOptions["panorama"]) => SkyBackdrop;

let backdropFactory: SkyBackdropFactory | undefined;

/**
 * Register how a sky backdrop is built. The backdrop is a `Mesh`, and the
 * mesh module already imports the camera, so the camera cannot import it
 * back: the library's entry module hands it over here instead.
 * @param factory - builds a backdrop for a panorama
 * @ignore
 */
export function setSkyBackdropFactory(factory: SkyBackdropFactory): void {
	backdropFactory = factory;
}

/**
 * Build a sky backdrop for a panorama, or `undefined` when nothing has
 * registered how.
 * @param panorama - the sky, as given to `setSky`
 * @returns the backdrop
 * @ignore
 */
export function createSkyBackdrop(
	panorama: SkyOptions["panorama"],
): SkyBackdrop | undefined {
	return backdropFactory?.(panorama);
}
