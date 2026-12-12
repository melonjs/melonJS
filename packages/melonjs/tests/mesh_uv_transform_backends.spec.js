import { describe, expect, it } from "vitest";
import { InstancedMesh, Matrix3d } from "../src/index.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { grabFrame } from "./helpers/pixels.js";
import {
	colours,
	splitTexture,
	tiltedQuad,
	uvQuad,
} from "./helpers/uv-quads.js";

/**
 * The UV transform and the texture projection (#1891), drawn for real on each
 * GPU backend and read back: the same checks on WebGL 2 and on WebGPU, so the
 * GLSL and the WGSL cannot drift apart.
 *
 * WebGPU needs an adapter: a headless browser on a software device has none,
 * and these skip there, visibly. Run them in a browser with a GPU to check
 * the WGSL (see `mesh_uv_transform.spec.js` for the WebGL-only details).
 */

const SIZE = 128;

/** draw the meshes on a black frame, and name the colour of its pixels */
const frame = async (renderer, ...meshes) => {
	renderer.backgroundColor.parseCSS("#000000");
	renderer.clear();
	for (const mesh of meshes) {
		renderer.save();
		mesh.preDraw(renderer);
		mesh.draw(renderer);
		mesh.postDraw(renderer);
		renderer.restore();
	}
	return colours(await grabFrame(renderer));
};

/** a string read backwards */
const reversed = (text) => {
	return [...text].reverse().join("");
};

for (const [name, backend] of GPU_BACKENDS) {
	describe(`UV transform and texture projection on ${name}`, () => {
		const getRenderer = useGPUBackend(backend, SIZE, {
			failIfMajorPerformanceCaveat: false,
		});

		it("uvOffset shifts the texture, and it repeats past 1", async (ctx) => {
			const r = getRenderer(ctx);
			const f = await frame(r, uvQuad(24, 64, 64, { uvOffset: [0.5, 0] }));
			// the quad spans 40..88: its left half now shows blue, its right
			// half red (0.75 + 0.5 repeats to 0.25)
			expect(f.row(64, 44, 60)).toBe("B".repeat(16));
			expect(f.row(64, 68, 84)).toBe("R".repeat(16));
		});

		it("the lit pipeline applies it too", async (ctx) => {
			const r = getRenderer(ctx);
			const f = await frame(
				r,
				uvQuad(24, 64, 64, { lit: true, uvOffset: [0.5, 0] }),
			);
			expect(f.row(64, 44, 60)).toBe("B".repeat(16));
			expect(f.row(64, 68, 84)).toBe("R".repeat(16));
		});

		it("an InstancedMesh applies it to every instance", async (ctx) => {
			const r = getRenderer(ctx);
			const set = uvQuad(
				24,
				64,
				64,
				{ instanceCount: 1, uvOffset: [0.5, 0] },
				InstancedMesh,
			);
			set.setInstance(0, new Matrix3d());
			const f = await frame(r, set);
			expect(f.row(64, 44, 60)).toBe("B".repeat(16));
			expect(f.row(64, 68, 84)).toBe("R".repeat(16));
		});

		it("world: two meshes of different sizes tile at one density, in step", async (ctx) => {
			const r = getRenderer(ctx);
			const settings = { uvMapping: "world", uvScale: 1 / 16 };
			const f = await frame(
				r,
				uvQuad(48, 64, 32, settings),
				uvQuad(24, 64, 96, settings),
			);
			const big = f.row(32, 40, 88);
			expect(big).toBe("BBBBBBBBRRRRRRRR".repeat(3));
			expect(f.row(96, 40, 88)).toBe(big);
		});

		it("object: the texture moves with the mesh", async (ctx) => {
			const r = getRenderer(ctx);
			const mesh = uvQuad(24, 64, 64, { uvMapping: "object", uvScale: 2 });
			const before = (await frame(r, mesh)).row(64, 44, 76);
			expect(before).toBe("R".repeat(8) + "B".repeat(12) + "R".repeat(12));
			mesh.pos.x += 4;
			expect((await frame(r, mesh)).row(64, 48, 80)).toBe(before);
		});

		it("a wall stands upright, and a floor tiles x and z alike", async (ctx) => {
			const r = getRenderer(ctx);
			const wall = await frame(
				r,
				uvQuad(24, 64, 64, {
					texture: splitTexture(true),
					uvMapping: "world",
					uvScale: 1 / 48,
				}),
			);
			// y 48 to 71 is the top half of a repeat: red, the image's top
			expect(wall.column(64, 52, 70)).toBe("R".repeat(18));
			expect(wall.column(64, 74, 86)).toBe("B".repeat(12));

			// its depth follows the frame's y; facing up (the source is Y-up)
			const floor = tiltedQuad(24, 64, 64, "floor", [0, 1, 0], {
				texture: splitTexture(true),
				uvMapping: "world",
				uvScale: [1 / 16, 1 / 48],
			});
			const runs = (await frame(r, floor))
				.column(64, 44, 84)
				.match(/R+|B+|\?+|\.+/g)
				.slice(1, -1)
				.map((run) => {
					return run.length;
				});
			expect(runs.length).toBeGreaterThanOrEqual(3);
			for (const length of runs) {
				expect(length).toBe(8);
			}
		});

		it("a floor reads left to right as a wall facing the camera does", async (ctx) => {
			const r = getRenderer(ctx);
			const settings = { uvMapping: "world", uvScale: 1 / 16 };
			const wall = (await frame(r, uvQuad(24, 64, 64, settings))).row(
				64,
				40,
				88,
			);
			const floor = (
				await frame(r, tiltedQuad(24, 64, 64, "floor", [0, 1, 0], settings))
			).row(64, 40, 88);
			// red where the world x falls in the first half of a repeat
			expect(wall).toBe("BBBBBBBBRRRRRRRR".repeat(3));
			expect(floor).toBe(wall);
		});

		it("a wall seen from its left runs its texture away from the camera", async (ctx) => {
			const r = getRenderer(ctx);
			// its depth follows the frame's x, from z -24 on the left to 24:
			// facing -x, the viewer's right is -z, so U grows towards the left
			const side = await frame(
				r,
				tiltedQuad(24, 64, 64, "side", [-1, 0, 0], {
					uvMapping: "world",
					uvScale: 1 / 16,
				}),
			);
			expect(side.row(64, 40, 88)).toBe("RRRRRRRRBBBBBBBB".repeat(3));
		});

		it("each face reads the right way round from outside: its back is the mirror of its front", async (ctx) => {
			const r = getRenderer(ctx);
			const settings = { uvMapping: "world", uvScale: 1 / 16 };
			// the quads are centred on x 64, a whole number of repeats, so
			// the mirror of the row 40..88 is the row read backwards
			for (const [tilt, normal] of [
				["flat", [0, 0, -1]],
				["floor", [0, 1, 0]],
				["side", [-1, 0, 0]],
			]) {
				const make = (n) => {
					return tilt === "flat"
						? uvQuad(24, 64, 64, {
								...settings,
								normals: [...n, ...n, ...n, ...n],
							})
						: tiltedQuad(24, 64, 64, tilt, n, settings);
				};
				const front = (await frame(r, make(normal))).row(64, 40, 88);
				const back = (
					await frame(
						r,
						make(
							normal.map((c) => {
								return -c;
							}),
						),
					)
				).row(64, 40, 88);
				expect(back, tilt).toBe(reversed(front));
				expect(back, tilt).not.toBe(front);
			}
		});

		it("uvRotation turns a projected texture: a quarter turn lays its top and bottom halves side by side", async (ctx) => {
			const r = getRenderer(ctx);
			const f = await frame(
				r,
				uvQuad(24, 64, 64, {
					texture: splitTexture(true),
					uvMapping: "world",
					uvScale: 1 / 16,
					uvRotation: Math.PI / 2,
				}),
			);
			// unturned, a row would be one colour; turned, V follows -x, so
			// the image's top (red) comes first along each repeat
			expect(f.row(64, 40, 88)).toBe("RRRRRRRRBBBBBBBB".repeat(3));
		});

		it("the alpha map is projected with the texture", async (ctx) => {
			const r = getRenderer(ctx);
			const mask = document.createElement("canvas");
			mask.width = 4;
			mask.height = 4;
			const g = mask.getContext("2d");
			g.fillStyle = "#ffffff";
			g.fillRect(0, 0, 2, 4);
			g.fillStyle = "#000000";
			g.fillRect(2, 0, 2, 4);
			const f = await frame(
				r,
				uvQuad(24, 64, 64, {
					uvMapping: "world",
					uvScale: 1 / 16,
					alphaMap: mask,
					alphaCutoff: 0.5,
				}),
			);
			expect(f.row(64, 48, 80)).toBe("RRRRRRRR........".repeat(2));
		});

		it("an instanced set projects each instance where it stands", async (ctx) => {
			const r = getRenderer(ctx);
			const set = uvQuad(
				16,
				64,
				64,
				{ instanceCount: 2, uvMapping: "world", uvScale: 1 / 16 },
				InstancedMesh,
			);
			set.setInstance(0, new Matrix3d().translate(-0.8, 0, 0));
			set.setInstance(1, new Matrix3d().translate(0.85, 0, 0));
			const f = await frame(r, set);
			expect(f.row(64, 32, 48)).toBe("RRRRRRRRBBBBBBBB");
			expect(f.row(64, 80, 96)).toBe("RRRRRRRRBBBBBBBB");
		});
	});
}
