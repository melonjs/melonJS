import { describe, expect, it } from "vitest";
import { Camera3d, Light3d } from "../src/index.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { drawFrame, litQuad, rgbAt, solidAtlas } from "./helpers/lit-quad.js";

/**
 * Which way a normal map leans the surface, on both GPU backends.
 *
 * Read OpenGL-style by default, the convention glTF fixes and Blender bakes:
 * red leans the surface toward the right of the image (increasing u), green
 * toward its TOP (decreasing v). `normalMapInvertY` reads a DirectX-style map,
 * green toward the bottom, which is how every map was read before 20.22.
 *
 * The shaders derive the tangent frame from how the texture coordinates
 * change across the screen, so nothing in the data states the convention: a
 * change to that derivation, to the sign, or to how a loader orients its
 * coordinates could flip an axis, and every bump would look lit from the
 * wrong side. WebGPU did exactly that before 20.22: its `dpdy` runs the other
 * way from GL's `dFdy`, and its maps were drawn as dents. Pinned at the pixel
 * for all eight ways a texture can lie on the surface (four turns, each
 * mirrored), lighting one quad from each side in turn and asking which side
 * the leaning surface faces.
 *
 * WebGPU needs an adapter: a headless browser has none, and those skip
 * (`webgpu_normal_map_y.spec.js` pins the WGSL there).
 */
const SIZE = 128;

// a sun shining FROM each side as seen (Y-down world, the camera looking
// down +z): its direction is where the light travels
const SUNS = {
	up: [0, 1, 1],
	down: [0, -1, 1],
	left: [1, 0, 1],
	right: [-1, 0, 1],
};

const sun = (direction) => {
	return new Light3d({ type: "directional", direction, intensity: 1 });
};

/** the lit quad, showing `normalMap` laid out by `uvs` */
const quad = (normalMap, uvs, invertY) => {
	return litQuad({
		uvs: new Float32Array(uvs),
		normalMap,
		normalMapInvertY: invertY,
	});
};

/** the side a gradient (dx right, dy down, as seen) points to */
const side = (dx, dy) => {
	if (Math.abs(dx) > Math.abs(dy)) {
		return dx > 0 ? "right" : "left";
	}
	return dy > 0 ? "down" : "up";
};

// texture coordinates of the corners top-left, top-right, bottom-right,
// bottom-left: the image upright, turned a quarter at a time, and each of
// those mirrored
const LAYOUTS = {
	upright: [0, 0, 1, 0, 1, 1, 0, 1],
	"turned 90°": [0, 1, 0, 0, 1, 0, 1, 1],
	"turned 180°": [1, 1, 0, 1, 0, 0, 1, 0],
	"turned 270°": [1, 0, 1, 1, 0, 1, 0, 0],
	mirrored: [1, 0, 0, 0, 0, 1, 1, 1],
	"mirrored, turned 90°": [0, 0, 0, 1, 1, 1, 1, 0],
	"mirrored, turned 180°": [0, 1, 1, 1, 1, 0, 0, 0],
	"mirrored, turned 270°": [1, 1, 1, 0, 0, 0, 0, 1],
};

// the way the image's right (+u) and its top (-v) point across the quad
const imageAxes = (uv) => {
	const dudx = uv[2] - uv[0];
	const dudy = uv[6] - uv[0];
	const dvdx = uv[3] - uv[1];
	const dvdy = uv[7] - uv[1];
	return { right: side(dudx, dudy), top: side(-dvdx, -dvdy) };
};
const flip = { up: "down", down: "up", left: "right", right: "left" };

for (const [name, backend] of GPU_BACKENDS) {
	describe(`normal map direction on ${name}`, () => {
		const getRenderer = useGPUBackend(backend, SIZE, {
			failIfMajorPerformanceCaveat: false,
		});

		const camera = () => {
			const cam = new Camera3d(0, 0, SIZE, SIZE);
			cam.setPosition(0, 0, 0);
			cam.update(0);
			return cam;
		};

		/** red channel of the centre pixel, `meshes` lit by `light` alone */
		const centre = async (renderer, cam, meshes, light) => {
			const frame = await drawFrame(renderer, cam, meshes, [light]);
			return rgbAt(frame, SIZE / 2, SIZE / 2)[0];
		};

		/** the side the surface leans toward: the sun that lights it best */
		const leansToward = async (renderer, normalMap, uvs, invertY) => {
			const cam = camera();
			let best;
			let brightest = -1;
			for (const [toward, direction] of Object.entries(SUNS)) {
				const value = await centre(
					renderer,
					cam,
					[quad(normalMap, uvs, invertY)],
					sun(direction),
				);
				if (value > brightest) {
					brightest = value;
					best = toward;
				}
			}
			return best;
		};

		for (const [layout, uv] of Object.entries(LAYOUTS)) {
			it(`OpenGL-style by default, the image ${layout}`, async (ctx) => {
				const renderer = getRenderer(ctx);
				const axes = imageAxes(uv);
				// +X leans toward the image's right, +Y toward its top
				expect(
					await leansToward(
						renderer,
						solidAtlas("rgb(218,128,218)"),
						uv,
						false,
					),
				).toBe(axes.right);
				expect(
					await leansToward(
						renderer,
						solidAtlas("rgb(128,218,218)"),
						uv,
						false,
					),
				).toBe(axes.top);
			});

			it(`DirectX-style under normalMapInvertY, the image ${layout}`, async (ctx) => {
				const renderer = getRenderer(ctx);
				const axes = imageAxes(uv);
				// +X unchanged, +Y toward the image's BOTTOM
				expect(
					await leansToward(renderer, solidAtlas("rgb(218,128,218)"), uv, true),
				).toBe(axes.right);
				expect(
					await leansToward(renderer, solidAtlas("rgb(128,218,218)"), uv, true),
				).toBe(flip[axes.top]);
			});
		}

		it("keeps each lit program's reading as the draws move between them", async (ctx) => {
			const renderer = getRenderer(ctx);
			// two cameras on one view, one with fog far beyond the quads: fog
			// is a compiled variant, so it changes the program (not the
			// colour) for everything that camera draws
			const clear = camera();
			const fogged = camera();
			fogged.setFog({ near: 50000, far: 60000 });
			const map = solidAtlas("rgb(128,218,218)");
			const uv = LAYOUTS.upright;
			// the fogged program is handed a DirectX-style map, then the plain
			// one an OpenGL-style one, then the fogged one an OpenGL-style
			// one: it must not keep the DirectX sign it was handed last
			await centre(renderer, fogged, [quad(map, uv, true)], sun(SUNS.up));
			const plain = await centre(
				renderer,
				clear,
				[quad(map, uv, false)],
				sun(SUNS.up),
			);
			const back = await centre(
				renderer,
				fogged,
				[quad(map, uv, false)],
				sun(SUNS.up),
			);
			// leaning up, toward the light, as on the plain program
			expect(back).toBe(plain);
		});

		it("can be changed between draws", async (ctx) => {
			const renderer = getRenderer(ctx);
			const cam = camera();
			const mesh = quad(solidAtlas("rgb(128,218,218)"), LAYOUTS.upright, false);
			const before = await centre(renderer, cam, [mesh], sun(SUNS.up));
			mesh.normalMapInvertY = true;
			const after = await centre(renderer, cam, [mesh], sun(SUNS.up));
			// leaning toward the light, then away from it
			expect(before).toBeGreaterThan(after + 50);
		});
	});
}
