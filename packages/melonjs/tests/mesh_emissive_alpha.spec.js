import { describe, expect, it } from "vitest";
import { Camera3d, Light3d, Mesh, state, Vector3d } from "../src/index.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { grabFrame } from "./helpers/pixels.js";

/**
 * A mesh's glow (`emissive`) and its highlight (`specular`) are weighted by
 * its alpha, as its colour is.
 *
 * The mesh shaders write premultiplied colour, and added the glow and the
 * highlight on top of it at full strength: a see-through texel, or a faded
 * mesh, glowed and shone as brightly as an opaque one. A glTF material with
 * `alphaMode: "BLEND"` and an emissive colour, a shaft of light or a glowing
 * mist, drew as a solid block of that colour, the clear parts of its texture
 * included; foam laid on water as an `overlay` caught a lamp's highlight
 * across the whole of its quad.
 *
 * Each case is drawn in the transparent pass over a black frame, whose
 * result is the mesh's own premultiplied colour: what the shader wrote.
 *
 * WebGPU needs an adapter: a headless browser has none, and those skip.
 */

const SIZE = 64;

// facing the camera: render space looks along +z
const TOWARD = [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1];

/** a 4x4 texture of one colour, alpha included */
const swatch = (css) => {
	const c = document.createElement("canvas");
	c.width = 4;
	c.height = 4;
	const g = c.getContext("2d");
	g.fillStyle = css;
	g.fillRect(0, 0, 4, 4);
	return c;
};

/** a square filling the middle of the frame, see-through, glowing */
const square = (texture, emissive, extra = {}) => {
	const h = SIZE / 4;
	const mesh = new Mesh(0, 0, {
		vertices: [-h, -h, 0, h, -h, 0, h, h, 0, -h, h, 0],
		uvs: [0, 0, 1, 0, 1, 1, 0, 1],
		indices: [0, 1, 2, 0, 2, 3],
		normals: TOWARD,
		texture,
		emissive,
		transparent: true,
		normalize: false,
		scale: 1,
		cullBackFaces: false,
		castGroundShadow: false,
		...extra,
	});
	// the world-space (Camera3d) path, without a live stage
	mesh._useWorldSpace = true;
	mesh.pos.set(SIZE / 2, SIZE / 2, 0);
	return mesh;
};

/** draw a mesh over black, under an orthographic view, and read its middle */
const middle = async (renderer, mesh) => {
	renderer.projectionMatrix.ortho(0, SIZE, SIZE, 0, -1000, 1000);
	renderer.setProjection(renderer.projectionMatrix);
	renderer.currentTransform.identity();
	renderer.backgroundColor.parseCSS("#000000");
	renderer.clear();
	renderer.save();
	mesh.preDraw(renderer);
	mesh.draw(renderer);
	mesh.postDraw(renderer);
	renderer.restore();
	renderer.flushTransparent();
	const image = await grabFrame(renderer);
	const o = ((SIZE / 2) * image.width + SIZE / 2) * 4;
	return Array.from(image.data.subarray(o, o + 3));
};

for (const [name, backend] of GPU_BACKENDS) {
	describe(`a mesh's glow and its alpha on ${name}`, () => {
		const getRenderer = useGPUBackend(backend, SIZE, {
			failIfMajorPerformanceCaveat: false,
		});

		for (const lit of [false, true]) {
			const path = lit ? "lit" : "unlit";

			it(`a clear texel does not glow (${path})`, async (ctx) => {
				const r = getRenderer(ctx);
				const [red, green, blue] = await middle(
					r,
					square(swatch("rgba(0, 0, 0, 0)"), [1, 1, 1], { lit }),
				);
				// it glowed white
				expect(Math.max(red, green, blue)).toBeLessThan(6);
			});

			it(`a half see-through texel glows half as much (${path})`, async (ctx) => {
				const r = getRenderer(ctx);
				const [red, green, blue] = await middle(
					r,
					square(swatch("rgba(0, 0, 0, 0.5)"), [1, 0, 0], { lit }),
				);
				// it glowed at 255
				expect(Math.abs(red - 128)).toBeLessThan(10);
				expect(Math.max(green, blue)).toBeLessThan(6);
			});

			it(`a faded mesh's glow fades with it (${path})`, async (ctx) => {
				const r = getRenderer(ctx);
				const mesh = square(swatch("#000000"), [0, 1, 0], { lit });
				mesh.setOpacity(0.25);
				const [red, green, blue] = await middle(r, mesh);
				expect(Math.abs(green - 64)).toBeLessThan(10);
				expect(Math.max(red, blue)).toBeLessThan(6);
			});

			it(`an opaque mesh glows at full strength, as it did (${path})`, async (ctx) => {
				const r = getRenderer(ctx);
				const [red, green, blue] = await middle(
					r,
					square(swatch("#000000"), [0, 0, 1], { lit }),
				);
				expect(blue).toBeGreaterThan(248);
				expect(Math.max(red, green)).toBeLessThan(6);
			});
		}
	});
}

for (const [name, backend] of GPU_BACKENDS) {
	describe(`a mesh's highlight and its alpha on ${name}`, () => {
		const getRenderer = useGPUBackend(backend, SIZE, {
			failIfMajorPerformanceCaveat: false,
		});

		/**
		 * A lit square, black, seen head on through a Camera3d's view and lit
		 * head on by a sun from behind the camera, so it shines white in its
		 * middle; that pixel.
		 */
		const shine = async (renderer, texture) => {
			const h = 40;
			const mesh = new Mesh(0, 0, {
				vertices: [-h, -h, 0, h, -h, 0, h, h, 0, -h, h, 0],
				uvs: [0, 0, 1, 0, 1, 1, 0, 1],
				indices: [0, 1, 2, 0, 2, 3],
				normals: TOWARD,
				texture,
				lit: true,
				specular: [1, 1, 1],
				shininess: 8,
				transparent: true,
				normalize: false,
				scale: 1,
				cullBackFaces: false,
				castGroundShadow: false,
			});
			mesh._useWorldSpace = true;
			// the eye 100 in front of it, looking at it
			const camera = new Camera3d(0, 0, SIZE, SIZE);
			camera.setPosition(0, 0, -100);
			camera.lookAt(new Vector3d(0, 0, 0));
			camera.update(0);
			camera._refreshOrientation();
			// travelling away from the eye: it lights the face turned to it
			const sun = new Light3d({
				type: "directional",
				direction: [0, 0, 1],
				intensity: 1,
			});
			const stage = state.current();
			const saved = stage._activeLights3d;
			stage._activeLights3d = new Set([sun]);
			try {
				renderer.backgroundColor.parseCSS("#000000");
				// twice: the first draw with a shader not yet built can be
				// held back while it compiles
				for (let i = 0; i < 2; i++) {
					renderer.setProjection(camera.projectionMatrix);
					renderer.currentTransform
						.copy(camera._viewRotation)
						.translate(-camera.pos.x, -camera.pos.y, -camera.depth);
					renderer.clear();
					renderer.save();
					mesh.preDraw(renderer);
					mesh.draw(renderer);
					mesh.postDraw(renderer);
					renderer.restore();
					renderer.flushTransparent();
				}
				const image = await grabFrame(renderer);
				const o = ((SIZE / 2) * image.width + SIZE / 2) * 4;
				return Array.from(image.data.subarray(o, o + 3));
			} finally {
				stage._activeLights3d = saved;
			}
		};

		it("an opaque mesh shines at full strength, as it did", async (ctx) => {
			const r = getRenderer(ctx);
			const [red] = await shine(r, swatch("#000000"));
			expect(red).toBeGreaterThan(200);
		});

		it("a clear texel does not shine", async (ctx) => {
			const r = getRenderer(ctx);
			const [red, green, blue] = await shine(r, swatch("rgba(0, 0, 0, 0)"));
			// it shone white
			expect(Math.max(red, green, blue)).toBeLessThan(6);
		});

		it("a half see-through texel shines half as much", async (ctx) => {
			const r = getRenderer(ctx);
			const [opaque] = await shine(r, swatch("#000000"));
			const [half] = await shine(r, swatch("rgba(0, 0, 0, 0.5)"));
			expect(opaque).toBeGreaterThan(200);
			expect(Math.abs(half - opaque / 2)).toBeLessThan(12);
		});
	});
}
