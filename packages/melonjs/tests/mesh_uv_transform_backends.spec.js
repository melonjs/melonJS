import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	InstancedMesh,
	Matrix3d,
	Mesh,
	video,
} from "../src/index.js";
import { drawOffscreen, grabFrame } from "./helpers/pixels.js";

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

/** 4×4: left half red and right half blue, or top red and bottom blue */
const split = (vertical = false) => {
	const c = document.createElement("canvas");
	c.width = 4;
	c.height = 4;
	const g = c.getContext("2d");
	g.fillStyle = "#ff0000";
	g.fillRect(0, 0, vertical ? 4 : 2, vertical ? 2 : 4);
	g.fillStyle = "#0000ff";
	g.fillRect(
		vertical ? 0 : 2,
		vertical ? 2 : 0,
		vertical ? 4 : 2,
		vertical ? 2 : 4,
	);
	return c;
};

// facing the camera: render space looks along +z
const TOWARD = [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1];

const quad = (half, x, y, extra = {}, Kind = Mesh) => {
	const mesh = new Kind(0, 0, {
		vertices: [-half, -half, 0, half, -half, 0, half, half, 0, -half, half, 0],
		uvs: [0, 0, 1, 0, 1, 1, 0, 1],
		indices: [0, 1, 2, 0, 2, 3],
		normals: TOWARD,
		texture: split(),
		width: half * 2,
		height: half * 2,
		...extra,
	});
	mesh.pos.set(x, y, 0);
	mesh._useWorldSpace = true;
	mesh.cullBackFaces = false;
	return mesh;
};

/** draw the meshes on a black frame, and return a reader of its pixels */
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
	let read;
	if (renderer.type === "WebGPU") {
		const image = await grabFrame(renderer);
		read = (x, y) => {
			const o = (y * image.width + x) * 4;
			return image.data.subarray(o, o + 4);
		};
	} else {
		renderer.flush();
		const gl = renderer.gl;
		const px = new Uint8Array(4);
		read = (x, y) => {
			gl.readPixels(x, SIZE - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
			return px;
		};
	}
	const colour = (x, y) => {
		const p = read(x, y);
		return p[0] > 200 && p[2] < 60
			? "R"
			: p[2] > 200 && p[0] < 60
				? "B"
				: p[0] + p[1] + p[2] < 60
					? "."
					: "?";
	};
	return {
		row(y, x0, x1) {
			let out = "";
			for (let x = x0; x < x1; x++) {
				out += colour(x, y);
			}
			return out;
		},
		column(x, y0, y1) {
			let out = "";
			for (let y = y0; y < y1; y++) {
				out += colour(x, y);
			}
			return out;
		},
	};
};

for (const [name, renderer] of [
	["WebGL 2", video.WEBGL],
	["WebGPU", video.WEBGPU],
]) {
	describe(`UV transform and texture projection on ${name}`, () => {
		let app;
		let available = false;

		beforeAll(async () => {
			boot();
			try {
				app = new Application(SIZE, SIZE, {
					parent: "screen",
					renderer,
					consoleHeader: false,
					failIfMajorPerformanceCaveat: false,
				});
				await app.init();
				available =
					renderer === video.WEBGPU
						? app.renderer.type === "WebGPU"
						: app.renderer.type.startsWith("WebGL");
				if (available) {
					const r = drawOffscreen(app.renderer);
					r.projectionMatrix.ortho(0, SIZE, SIZE, 0, -1000, 1000);
					r.setProjection(r.projectionMatrix);
				}
			} catch {
				available = false;
			}
		});

		afterAll(() => {
			app?.destroy();
		});

		const getRenderer = (ctx) => {
			if (!available) {
				ctx.skip(`${name} not available in this environment`);
			}
			return app.renderer;
		};

		it("uvOffset shifts the texture, and it repeats past 1", async (ctx) => {
			const r = getRenderer(ctx);
			const f = await frame(r, quad(24, 64, 64, { uvOffset: [0.5, 0] }));
			// the quad spans 40..88: its left half now shows blue, its right
			// half red (0.75 + 0.5 repeats to 0.25)
			expect(f.row(64, 44, 60)).toBe("B".repeat(16));
			expect(f.row(64, 68, 84)).toBe("R".repeat(16));
		});

		it("the lit pipeline applies it too", async (ctx) => {
			const r = getRenderer(ctx);
			const f = await frame(
				r,
				quad(24, 64, 64, { lit: true, uvOffset: [0.5, 0] }),
			);
			expect(f.row(64, 44, 60)).toBe("B".repeat(16));
			expect(f.row(64, 68, 84)).toBe("R".repeat(16));
		});

		it("an InstancedMesh applies it to every instance", async (ctx) => {
			const r = getRenderer(ctx);
			const set = quad(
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
				quad(48, 64, 32, settings),
				quad(24, 64, 96, settings),
			);
			const big = f.row(32, 40, 88);
			expect(big).toBe("BBBBBBBBRRRRRRRR".repeat(3));
			expect(f.row(96, 40, 88)).toBe(big);
		});

		it("object: the texture moves with the mesh", async (ctx) => {
			const r = getRenderer(ctx);
			const mesh = quad(24, 64, 64, { uvMapping: "object", uvScale: 2 });
			const before = (await frame(r, mesh)).row(64, 44, 76);
			expect(before).toBe("R".repeat(8) + "B".repeat(12) + "R".repeat(12));
			mesh.pos.x += 4;
			expect((await frame(r, mesh)).row(64, 48, 80)).toBe(before);
		});

		it("a wall stands upright, and a floor tiles x and z alike", async (ctx) => {
			const r = getRenderer(ctx);
			const wall = await frame(
				r,
				quad(24, 64, 64, {
					texture: split(true),
					uvMapping: "world",
					uvScale: 1 / 48,
				}),
			);
			// y 48 to 71 is the top half of a repeat: red, the image's top
			expect(wall.column(64, 52, 70)).toBe("R".repeat(18));
			expect(wall.column(64, 74, 86)).toBe("B".repeat(12));

			const half = 24;
			const floor = new Mesh(0, 0, {
				vertices: [
					-half,
					-half,
					-half,
					half,
					-half,
					-half,
					half,
					half,
					half,
					-half,
					half,
					half,
				],
				uvs: [0, 0, 1, 0, 1, 1, 0, 1],
				indices: [0, 1, 2, 0, 2, 3],
				normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
				texture: split(true),
				width: half * 2,
				height: half * 2,
				uvMapping: "world",
				uvScale: [1 / 16, 1 / 48],
			});
			floor.pos.set(64, 64, 0);
			floor._useWorldSpace = true;
			floor.cullBackFaces = false;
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
				quad(24, 64, 64, {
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
			const set = quad(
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
