import { TextureAtlas } from "melonjs";

/**
 * additional import for TypeScript
 * @import { Texture } from "@esotericsoftware/spine-core";
 */

// one engine texture for each page: the engine knows a texture by the object
// it is given, and would upload the page again for another
const textures = new WeakMap();

/**
 * Return the engine's texture of an atlas page, created on first use.
 * @param {Texture} page - the page, as the Spine runtime loaded it
 * @param {boolean} premultipliedAlpha - whether the page's colors are premultiplied
 * @returns {TextureAtlas} the texture, premultiplied on the GPU either way
 * @ignore
 */
export function pageTexture(page, premultipliedAlpha) {
	let texture = textures.get(page);
	if (typeof texture === "undefined") {
		// a real single-frame TextureAtlas over the page image — the
		// same wrap the engine's own createPattern uses, so the texture
		// cache and store treat it like any engine texture
		const image = page.getImage();
		texture = new TextureAtlas(
			{
				meta: {
					app: "melonJS",
					size: { w: image.width, h: image.height },
					repeat: "no-repeat",
					image: "default",
				},
				frames: [
					{
						filename: "default",
						frame: { x: 0, y: 0, w: image.width, h: image.height },
					},
				],
			},
			image,
		);
		// Every page is premultiplied on the GPU, as the Spine WebGL
		// runtime has them: the engine multiplies the colors of a page
		// by its alpha as it uploads it, unless told not to, and a page
		// the atlas declares premultiplied already is. Multiplied a
		// second time, whatever is translucent came out darker: glass,
		// clouds, soft edges.
		texture.premultipliedAlpha = !premultipliedAlpha;
		textures.set(page, texture);
	}
	return texture;
}
