import { describe, expect, it } from "vitest";
import { InstancedMesh, Matrix3d, Mesh } from "../src/index.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { grabFrame } from "./helpers/pixels.js";

/**
 * Distance fog is measured per fragment, on each GPU backend.
 *
 * It was measured at the vertices and interpolated, which is right only while
 * the distance changes linearly across a triangle, and it does not: a floor
 * of two triangles reaching past the fog had all four corners fully fogged,
 * so every pixel between them was too, the ones at the camera's feet
 * included. A quad far wider than the fog's range is drawn here, and its
 * middle must fog exactly as a small quad at the same place does.
 *
 * WebGPU needs an adapter: a headless browser on a software device has none,
 * and its half skips there, visibly. Run it in a browser with a GPU to check
 * the WGSL.
 */

const SIZE = 128;
/** how far in front of the camera the quads stand */
const DEPTH = 300;

/** linear fog from 0 to 1000, white, as a camera resolves it */
const FOG = {
	mode: 1,
	near: 0,
	invRange: 1 / 1000,
	density: 0,
	color: new Float32Array([1, 1, 1]),
	heightAxis: new Float32Array([0, 0, 0]),
	heightBase: 1,
};

const red = () => {
	const c = document.createElement("canvas");
	c.width = 1;
	c.height = 1;
	const g = c.getContext("2d");
	g.fillStyle = "#ff0000";
	g.fillRect(0, 0, 1, 1);
	return c;
};

// facing the camera: render space looks along +z
const TOWARD = [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1];

/** a red quad centred on the frame, `DEPTH` in front of the camera */
const quad = (half, extra = {}, Kind = Mesh) => {
	const mesh = new Kind(0, 0, {
		vertices: [-half, -half, 0, half, -half, 0, half, half, 0, -half, half, 0],
		uvs: [0, 0, 1, 0, 1, 1, 0, 1],
		indices: [0, 1, 2, 0, 2, 3],
		normals: TOWARD,
		texture: red(),
		width: half * 2,
		height: half * 2,
		...extra,
	});
	mesh.pos.set(SIZE / 2, SIZE / 2, DEPTH);
	mesh._useWorldSpace = true;
	mesh.cullBackFaces = false;
	if (mesh instanceof InstancedMesh) {
		mesh.setInstance(0, new Matrix3d());
	}
	return mesh;
};

/**
 * Draw one mesh in fog on a black frame, and read the middle pixel.
 * @param renderer - the renderer
 * @param mesh - the mesh
 * @param [away] - how much further away a parent container moves it
 * @param [fog] - the fog, `FOG` by default
 */
const middle = async (renderer, mesh, away = 0, fog = FOG) => {
	renderer.backgroundColor.parseCSS("#000000");
	renderer.clear();
	renderer.setFog(fog);
	renderer.save();
	// what a parent container does: the mesh's own placement is unchanged,
	// the view carries the move
	renderer.currentTransform.translate(0, 0, away);
	mesh.preDraw(renderer);
	mesh.draw(renderer);
	mesh.postDraw(renderer);
	renderer.restore();
	const image = await grabFrame(renderer);
	const o = ((SIZE / 2) * image.width + SIZE / 2) * 4;
	renderer.setFog(null);
	return Array.from(image.data.subarray(o, o + 4));
};

for (const [name, backend] of GPU_BACKENDS) {
	describe(`fog per fragment on ${name}`, () => {
		const getRenderer = useGPUBackend(backend, SIZE, {
			failIfMajorPerformanceCaveat: false,
		});

		/**
		 * The middle of a quad 12000 wide, its corners some 8500 away and far
		 * past the fog, against a quad 8 wide at the same place.
		 */
		const compare = async (r, extra = {}, Kind = Mesh, fog = FOG) => {
			const small = await middle(r, quad(4, extra, Kind), 0, fog);
			const large = await middle(r, quad(6000, extra, Kind), 0, fog);
			return { small, large };
		};

		it("fogs the middle of a huge quad as it fogs a small one", async (ctx) => {
			const r = getRenderer(ctx);
			const { small, large } = await compare(r);
			// about 313 away with the fog reaching 1000: red, about a third
			// of the way to white. Fogged at the corners, the huge quad was
			// all white.
			expect(small[0]).toBeGreaterThan(240);
			expect(small[1]).toBeGreaterThan(55);
			expect(small[1]).toBeLessThan(105);
			for (const c of [0, 1, 2]) {
				expect(Math.abs(large[c] - small[c]), `channel ${c}`).toBeLessThan(4);
			}
		});

		it("thins with height per fragment too", async (ctx) => {
			const r = getRenderer(ctx);
			// the falloff along the view's y and z: at the middle, (64, 64,
			// 300) in view space, the distance of 313 is stretched by
			// (e^1 - 1) / 1, to about 540. The huge quad's corners, 6000 up
			// and down, are stretched by factors 30 orders of magnitude
			// apart, so a falloff taken at the corners misses the middle.
			const height = {
				...FOG,
				heightAxis: new Float32Array([0, 0.004, 0.0025]),
			};
			for (const extra of [{}, { lit: true }]) {
				const { small, large } = await compare(r, extra, Mesh, height);
				const plain = await middle(r, quad(4, extra));
				// further into the fog than without the falloff
				expect(small[1] - plain[1], `lit: ${!!extra.lit}`).toBeGreaterThan(30);
				for (const c of [0, 1, 2]) {
					expect(
						Math.abs(large[c] - small[c]),
						`lit: ${!!extra.lit}, channel ${c}`,
					).toBeLessThan(4);
				}
			}
		});

		it("measures from the camera, through what a parent container does", async (ctx) => {
			const r = getRenderer(ctx);
			// 200 further away under the parent: about 500, half way to white.
			// Measured in the mesh's own parent space, it stays at 313.
			const moved = await middle(r, quad(6000), 200);
			expect(moved[1]).toBeGreaterThan(115);
			expect(moved[1]).toBeLessThan(150);
			const lit = await middle(r, quad(6000, { lit: true }), 200);
			const near = await middle(r, quad(6000, { lit: true }));
			expect(lit[1] - near[1]).toBeGreaterThan(25);
		});

		it("the lit pipeline too", async (ctx) => {
			const r = getRenderer(ctx);
			const { small, large } = await compare(r, { lit: true });
			expect(small[1]).toBeGreaterThan(20);
			expect(small[1]).toBeLessThan(200);
			for (const c of [0, 1, 2]) {
				expect(Math.abs(large[c] - small[c]), `channel ${c}`).toBeLessThan(4);
			}
		});

		it("a texture projection too (it draws through the lit pipeline)", async (ctx) => {
			const r = getRenderer(ctx);
			const { small, large } = await compare(r, {
				uvMapping: "world",
				uvScale: 1 / 16,
			});
			expect(small[1]).toBeGreaterThan(55);
			expect(small[1]).toBeLessThan(105);
			for (const c of [0, 1, 2]) {
				expect(Math.abs(large[c] - small[c]), `channel ${c}`).toBeLessThan(4);
			}
		});

		it("an InstancedMesh too", async (ctx) => {
			const r = getRenderer(ctx);
			const { small, large } = await compare(
				r,
				{ instanceCount: 1 },
				InstancedMesh,
			);
			expect(small[1]).toBeGreaterThan(55);
			expect(small[1]).toBeLessThan(105);
			for (const c of [0, 1, 2]) {
				expect(Math.abs(large[c] - small[c]), `channel ${c}`).toBeLessThan(4);
			}
		});

		it("a lit InstancedMesh too", async (ctx) => {
			const r = getRenderer(ctx);
			const { small, large } = await compare(
				r,
				{ instanceCount: 1, lit: true },
				InstancedMesh,
			);
			expect(small[1]).toBeGreaterThan(20);
			expect(small[1]).toBeLessThan(200);
			for (const c of [0, 1, 2]) {
				expect(Math.abs(large[c] - small[c]), `channel ${c}`).toBeLessThan(4);
			}
		});
	});
}
