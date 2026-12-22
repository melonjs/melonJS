/**
 * melonJS — Pet Parade: the camera's post effects.
 *
 * A soft glow on the brightest pixels (`BloomEffect`) and darker corners to
 * frame the meadow (`VignetteEffect`), each one line on the camera.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	BloomEffect,
	type Camera3d,
	type Renderer,
	VignetteEffect,
} from "melonjs";

/**
 * Add the post effects to the camera. Playing again keeps the camera, and
 * its effects: they are added once.
 * @param camera - the game's camera
 * @param renderer - the renderer the effects draw with
 */
export const addPostEffects = (camera: Camera3d, renderer: Renderer) => {
	if (camera.getPostEffect(BloomEffect)) {
		return;
	}
	camera.addPostEffect(
		new BloomEffect(renderer, { threshold: 0.88, intensity: 0.45, radius: 3 }),
	);
	camera.addPostEffect(new VignetteEffect(renderer));
};
