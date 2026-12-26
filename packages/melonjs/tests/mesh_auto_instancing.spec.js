import { afterEach, describe, expect, it, vi } from "vitest";
import { ColorMatrixEffect } from "../src/index.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { grabFrame } from "./helpers/pixels.js";
import { diff } from "./helpers/tile-layer-compare.js";
import { splitTexture, uvQuad } from "./helpers/uv-quads.js";

/**
 * Automatic instancing (#1890): opaque meshes drawn one after another that
 * share a geometry and a material are drawn as one instanced draw, with each
 * one's placement and tint per instance.
 *
 * Grouping must change nothing but the number of draw calls, so every case
 * here draws the same scene with grouping off and on and compares the two
 * frames pixel for pixel, and counts the GPU draw calls each made.
 *
 * WebGPU needs an adapter: a headless browser has none, and those skip.
 */

const SIZE = 64;

/** one canvas for every mesh: the texture cache hands them one atlas */
const TEXTURE = splitTexture();
const OTHER_TEXTURE = splitTexture(true);

/** a quad `half * 2` across at (x, y), facing the camera, on `TEXTURE` */
const quad = (x, y, extra = {}, half = 3) => {
	const mesh = uvQuad(half, x, y, { texture: TEXTURE, ...extra });
	// `uvQuad` turns culling off: a test asking for it gets it back
	mesh.cullBackFaces = extra.cullBackFaces ?? false;
	return mesh;
};

/** a 4 x 4 grid of quads, each tinted and turned its own way */
const grid = (extra = {}) => {
	const meshes = [];
	for (let i = 0; i < 16; i++) {
		const mesh = quad(8 + (i % 4) * 16, 8 + Math.floor(i / 4) * 16, extra);
		mesh.tint.setColor(255 - i * 8, 128 + i * 4, 64 + i * 10);
		mesh.rotate(i * 0.2);
		meshes.push(mesh);
	}
	return meshes;
};

/**
 * Draw a frame and count the GPU draw calls it made: single draws, and
 * instanced draws with their instance counts.
 */
const frame = async (renderer, meshes, between, end) => {
	const draws = { single: 0, instanced: [] };
	const restore = [];
	if (renderer.type === "WebGPU") {
		const original = GPURenderPassEncoder.prototype.drawIndexed;
		vi.spyOn(GPURenderPassEncoder.prototype, "drawIndexed").mockImplementation(
			function (indexCount, instanceCount = 1, ...rest) {
				if (instanceCount > 1) {
					draws.instanced.push(instanceCount);
				} else {
					draws.single++;
				}
				return original.call(this, indexCount, instanceCount, ...rest);
			},
		);
	} else {
		const gl = renderer.gl;
		const drawElements = gl.drawElements;
		const drawElementsInstanced = gl.drawElementsInstanced;
		gl.drawElements = (...args) => {
			draws.single++;
			return drawElements.apply(gl, args);
		};
		gl.drawElementsInstanced = (...args) => {
			draws.instanced.push(args[4]);
			return drawElementsInstanced.apply(gl, args);
		};
		restore.push(() => {
			gl.drawElements = drawElements;
			gl.drawElementsInstanced = drawElementsInstanced;
		});
	}
	try {
		renderer.backgroundColor.parseCSS("#000000");
		renderer.clear();
		// a transform a test sets between draws stays in its own frame
		renderer.save();
		meshes.forEach((mesh, i) => {
			renderer.save();
			mesh.preDraw(renderer);
			mesh.draw(renderer);
			mesh.postDraw(renderer);
			renderer.restore();
			between?.(i);
		});
		renderer.restore();
		end?.();
		const image = await grabFrame(renderer);
		return { image, draws };
	} finally {
		vi.restoreAllMocks();
		for (const undo of restore) {
			undo();
		}
	}
};

/** the same scene, one by one and grouped */
const both = async (renderer, makeMeshes, between, end) => {
	renderer.settings.autoInstancing = false;
	const alone = await frame(renderer, makeMeshes(), between, end);
	renderer.settings.autoInstancing = true;
	const grouped = await frame(renderer, makeMeshes(), between, end);
	return { alone, grouped };
};

/** how many pixels of two frames differ at all */
const differing = (a, b) => {
	return diff(a, b).different;
};

for (const [name, backend] of GPU_BACKENDS) {
	describe(`automatic instancing on ${name}`, () => {
		const getRenderer = useGPUBackend(backend, SIZE, {
			failIfMajorPerformanceCaveat: false,
		});

		afterEach(() => {
			// whatever a test set, the next starts from the default
			const renderer = getRendererUnchecked();
			if (renderer !== undefined) {
				renderer.settings.autoInstancing = true;
				renderer.setFog(null);
			}
		});
		let current;
		const getRendererUnchecked = () => {
			return current;
		};
		const use = (ctx) => {
			current = getRenderer(ctx);
			return current;
		};

		it("draws identical meshes as one instanced draw, pixel for pixel as one by one", async (ctx) => {
			const renderer = use(ctx);
			const { alone, grouped } = await both(renderer, () => {
				return grid();
			});
			expect(alone.draws).toEqual({ single: 16, instanced: [] });
			expect(grouped.draws).toEqual({ single: 0, instanced: [16] });
			expect(differing(alone.image, grouped.image)).toBe(0);
		});

		it("lit meshes too", async (ctx) => {
			const renderer = use(ctx);
			const { alone, grouped } = await both(renderer, () => {
				return grid({ lit: true });
			});
			expect(grouped.draws).toEqual({ single: 0, instanced: [16] });
			expect(differing(alone.image, grouped.image)).toBe(0);
		});

		it("a mesh alone draws as it always did", async (ctx) => {
			const renderer = use(ctx);
			const { alone, grouped } = await both(renderer, () => {
				return [quad(32, 32)];
			});
			expect(grouped.draws).toEqual({ single: 1, instanced: [] });
			expect(differing(alone.image, grouped.image)).toBe(0);
		});

		it("draws what it holds before a blended mesh changes the state", async (ctx) => {
			const renderer = use(ctx);
			// what a textured Trail draws: no matrix, blended, no depth
			const ribbon = {
				vertices: new Float32Array([0, 0, 0, 8, 0, 0, 8, 8, 0]),
				uvs: new Float32Array([0, 0, 1, 0, 1, 1]),
				indices: new Uint16Array([0, 1, 2]),
				vertexCount: 3,
				cullBackFaces: false,
				alphaCutoff: 0,
				transparent: true,
				depthTest: false,
			};
			// one in front of the other, whichever is drawn first
			for (const depths of [
				[0, 5],
				[5, 0],
			]) {
				const { alone, grouped } = await both(
					renderer,
					() => {
						return depths.map((z, i) => {
							const mesh = quad(32, 32, {}, 12);
							mesh.pos.z = z;
							mesh.tint.setColor(i === 0 ? 255 : 0, 255, i === 0 ? 0 : 255);
							ribbon.texture = mesh.texture;
							return mesh;
						});
					},
					(i) => {
						if (i === 1) {
							renderer.drawMesh(ribbon);
						}
					},
				);
				expect(grouped.draws.instanced).toEqual([2]);
				expect(differing(alone.image, grouped.image)).toBe(0);
			}
		});

		// every property `sameMeshMaterial` compares, each against a twin
		// that differs in that one property alone
		it.for([
			["texture", {}, { texture: OTHER_TEXTURE }],
			["UV offset", {}, { uvOffset: [0.5, 0] }],
			["UV scale", {}, { uvScale: 2 }],
			["UV rotation", {}, { uvRotation: Math.PI / 2 }],
			[
				"UV pivot",
				{ uvRotation: 0.5 },
				{ uvRotation: 0.5, uvPivot: [0.5, 0.5] },
			],
			[
				"texture repeat",
				{ uvScale: 2 },
				{ uvScale: 2, textureRepeat: "no-repeat" },
			],
			["alpha cutoff", {}, { alphaCutoff: 0.75 }],
			["fog opt-out", {}, { fog: false }],
			// half of each group mirrored, so each holds quads facing both
			// ways: a group drawn with the other's culling loses some, or
			// shows some it should not, whichever way a renderer winds them
			[
				"face culling",
				{},
				{ cullBackFaces: true },
				(mesh, i) => {
					if (Math.floor(i / 2) % 2 === 1) {
						mesh.scale(-1, 1);
					}
				},
			],
			["handedness", {}, { rightHanded: true }],
			["emissive", { lit: true }, { lit: true, emissive: [0.3, 0, 0] }],
			[
				"specular",
				{ lit: true, shininess: 16 },
				{ lit: true, shininess: 16, specular: [1, 1, 1] },
			],
			[
				"shininess",
				{ lit: true, specular: [1, 1, 1], shininess: 16 },
				{ lit: true, specular: [1, 1, 1], shininess: 32 },
			],
			["toon bands", { lit: true }, { lit: true, toonBands: 3 }],
			["rim light", { lit: true }, { lit: true, rimLight: 0.5 }],
			[
				"rim colour",
				{ lit: true, rimLight: 0.5 },
				{ lit: true, rimLight: 0.5, rimColor: "#ff0000" },
			],
			["normal map", { lit: true }, { lit: true, normalMap: OTHER_TEXTURE }],
			[
				"normal map convention",
				{ lit: true, normalMap: OTHER_TEXTURE },
				{ lit: true, normalMap: OTHER_TEXTURE, normalMapInvertY: true },
			],
			["metallic", { lit: true }, { lit: true, metallic: 1 }],
			["roughness", { lit: true }, { lit: true, roughness: 0.2 }],
			[
				"metallic-roughness map",
				{ lit: true },
				{ lit: true, metallicRoughnessMap: OTHER_TEXTURE },
			],
			["alpha map", {}, { alphaMap: OTHER_TEXTURE }],
			// lit on both sides: a projected unlit mesh draws through the lit
			// pipeline, a batcher apart from a plain one
			["texture projection", { lit: true }, { lit: true, uvMapping: "object" }],
			[
				"projection blend",
				{ lit: true, uvMapping: "object" },
				{ lit: true, uvMapping: "object", uvBlendSharpness: 4 },
			],
		])(
			"meshes differing in their %s draw apart",
			async ([, base, other, prepare], ctx) => {
				const renderer = use(ctx);
				const { alone, grouped } = await both(renderer, () => {
					// alternating, so each half is spread through the run
					return grid(base).map((mesh, i) => {
						let drawn = mesh;
						if (i % 2 === 1) {
							drawn = quad(mesh.pos.x, mesh.pos.y, other);
							drawn.tint.copy(mesh.tint);
							drawn.rotate(i * 0.2);
						}
						prepare?.(drawn, i);
						return drawn;
					});
				});
				expect(grouped.draws.single).toBe(0);
				expect(grouped.draws.instanced).toEqual([8, 8]);
				expect(differing(alone.image, grouped.image)).toBe(0);
			},
		);

		it("meshes drawn under different transforms draw apart", async (ctx) => {
			const renderer = use(ctx);
			const { alone, grouped } = await both(
				renderer,
				() => {
					return grid();
				},
				(i) => {
					// the second half under a moved container
					if (i === 7) {
						renderer.translate(1, 0);
					}
				},
			);
			expect(grouped.draws.instanced).toEqual([8, 8]);
			expect(differing(alone.image, grouped.image)).toBe(0);
		});

		it("a 2D draw between meshes ends the run, and keeps its place", async (ctx) => {
			const renderer = use(ctx);
			const { alone, grouped } = await both(
				renderer,
				() => {
					return grid();
				},
				(i) => {
					if (i === 7) {
						// over the first half, under the second
						renderer.setColor("#ffffff");
						renderer.fillRect(0, 0, SIZE, SIZE / 2);
					}
				},
			);
			// the first eight, the rectangle, the last eight
			expect(grouped.draws.instanced).toEqual([8, 8]);
			expect(grouped.draws.single).toBe(alone.draws.single - 16);
			expect(differing(alone.image, grouped.image)).toBe(0);
		});

		it.for([
			["depthTest: false", { depthTest: false }],
			["autoInstancing: false", { autoInstancing: false }],
		])("meshes with %s draw on their own", async ([, extra], ctx) => {
			const renderer = use(ctx);
			const { alone, grouped } = await both(renderer, () => {
				return grid(extra);
			});
			expect(grouped.draws).toEqual({ single: 16, instanced: [] });
			expect(differing(alone.image, grouped.image)).toBe(0);
		});

		it("meshes hosting a ShaderEffect draw on their own", async (ctx) => {
			const renderer = use(ctx);
			const { alone, grouped } = await both(renderer, () => {
				return grid().map((mesh) => {
					mesh.addPostEffect(new ColorMatrixEffect(renderer).brightness(0.5));
					return mesh;
				});
			});
			expect(grouped.draws.instanced).toEqual([]);
			expect(differing(alone.image, grouped.image)).toBe(0);
		});

		it("a mesh whose geometry was edited draws on its own", async (ctx) => {
			const renderer = use(ctx);
			const { alone, grouped } = await both(renderer, () => {
				const meshes = grid();
				meshes[3].needsUpdate = true;
				return meshes;
			});
			expect(grouped.draws).toEqual({ single: 1, instanced: [15] });
			expect(differing(alone.image, grouped.image)).toBe(0);
		});

		it("a group larger than one vertex arena page draws in several", async (ctx) => {
			const renderer = use(ctx);
			if (renderer.type !== "WebGPU") {
				// WebGL's instance buffer grows to fit
				ctx.skip();
			}
			const arena = renderer.vertexArena;
			const pageSize = arena.pageSize;
			// five records a page (each 16 floats)
			arena.pageSize = 5 * 64;
			try {
				const { alone, grouped } = await both(renderer, () => {
					return grid();
				});
				expect(grouped.draws).toEqual({ single: 1, instanced: [5, 5, 5] });
				expect(differing(alone.image, grouped.image)).toBe(0);
			} finally {
				arena.pageSize = pageSize;
			}
		});

		it("an opted-out overlay keeps its place over the identical quad it covers", async (ctx) => {
			const renderer = use(ctx);
			// each overlay is the same quad as the tile under it, at the same
			// depth, so the one drawn last shows: grouping would draw every
			// tile after every overlay, and opting the overlays out keeps them
			// where they were
			const scene = () => {
				const meshes = [quad(4, 4, { texture: OTHER_TEXTURE })];
				for (let i = 1; i < 16; i++) {
					const x = 8 + (i % 4) * 16;
					const y = 8 + Math.floor(i / 4) * 16;
					meshes.push(quad(x, y));
					meshes.push(
						quad(x, y, { texture: OTHER_TEXTURE, autoInstancing: false }),
					);
				}
				return meshes;
			};
			const { alone, grouped } = await both(renderer, scene);
			expect(differing(alone.image, grouped.image)).toBe(0);
		});

		it("a mesh drawn through the 2D path between held draws keeps its own placement and tint", async (ctx) => {
			const renderer = use(ctx);
			const { alone, grouped } = await both(renderer, () => {
				const meshes = grid();
				// its vertices projected on the CPU, drawn with an identity
				// model matrix and its own tint, on the same texture
				const flat = quad(32, 32, {}, 6);
				flat._useWorldSpace = false;
				flat.tint.setColor(40, 220, 90);
				meshes.splice(8, 0, flat);
				return meshes;
			});
			expect(grouped.draws.instanced).toEqual([8, 8]);
			expect(differing(alone.image, grouped.image)).toBe(0);
		});

		it("a run waiting when a mesh hosting a ShaderEffect arrives is drawn before it", async (ctx) => {
			const renderer = use(ctx);
			const { alone, grouped } = await both(renderer, () => {
				return grid().map((mesh, i) => {
					if (i >= 8) {
						mesh.addPostEffect(new ColorMatrixEffect(renderer).brightness(0.5));
					}
					return mesh;
				});
			});
			expect(grouped.draws.instanced).toEqual([8]);
			expect(differing(alone.image, grouped.image)).toBe(0);
		});

		it("a mesh released between its draw and the flush is still drawn, and stays released", async (ctx) => {
			const renderer = use(ctx);
			let meshes;
			const { alone, grouped } = await both(
				renderer,
				() => {
					meshes = grid();
					return meshes;
				},
				(i) => {
					if (i === 7) {
						// what `Mesh#destroy` does first, in the middle of a frame
						renderer.deleteMeshGeometry(meshes[3]);
						renderer.deleteMeshGeometry(meshes[5]);
					}
				},
			);
			expect(grouped.draws.instanced).toEqual([8, 8]);
			expect(differing(alone.image, grouped.image)).toBe(0);
			// nothing was rebuilt for them when the run was drawn
			const batcher = renderer.batchers.get("mesh");
			expect(batcher.retained.has(meshes[3])).toBe(false);
			expect(batcher.retained.has(meshes[5])).toBe(false);
			if (renderer.gl !== undefined) {
				expect(renderer.gl.getError()).toBe(renderer.gl.NO_ERROR);
			}
		});

		it("releasing every grouped mesh frees their shared geometry", async (ctx) => {
			const renderer = use(ctx);
			// texture coordinates no other test draws, so these sixteen are
			// the geometry's only users (a quad's size does not tell it apart:
			// `uvQuad` normalizes its vertices)
			const uvs = [0, 0, 0.5, 0, 0.5, 0.5, 0, 0.5];
			const meshes = [];
			for (let i = 0; i < 16; i++) {
				meshes.push(
					quad(8 + (i % 4) * 16, 8 + Math.floor(i / 4) * 16, { uvs }),
				);
			}
			const { draws } = await frame(renderer, meshes);
			expect(draws.instanced).toEqual([16]);
			const batcher = renderer.batchers.get("mesh");
			const geometry = batcher.retained.get(meshes[0]);
			const key = geometry.shareKey;
			expect(batcher.sharedGeometry.get(key)).toBe(geometry);
			for (const mesh of meshes) {
				renderer.deleteMeshGeometry(mesh);
			}
			expect(batcher.sharedGeometry.has(key)).toBe(false);
			// and, on WebGL, the vertex state its grouped draws were built on
			expect(batcher.groupStates?.has(geometry) ?? false).toBe(false);
		});

		it("transparent meshes are drawn after the run, whichever side of it they are", async (ctx) => {
			const renderer = use(ctx);
			const glass = (z) => {
				const mesh = quad(32, 32, { transparent: true }, 26);
				mesh.pos.z = z;
				mesh.setOpacity(0.5);
				return mesh;
			};
			const { alone, grouped } = await both(
				renderer,
				() => {
					// one pane in front of the grid and one behind it: the one
					// behind shows only where nothing opaque drew. The lone quad,
					// in a gap of the grid, is a group of one: drawn as a plain
					// retained draw, it must not be drawn as part of the pass
					const lone = quad(16, 16, { texture: OTHER_TEXTURE }, 2);
					return [...grid(), lone, glass(-40), glass(40)];
				},
				undefined,
				() => {
					renderer.flushTransparent();
				},
			);
			expect(grouped.draws.instanced).toEqual([16]);
			expect(differing(alone.image, grouped.image)).toBe(0);
		});

		it("a group drawn with fog, after one without, is drawn as one by one", async (ctx) => {
			const renderer = use(ctx);
			// a frame without fog first: the group's vertex state is built
			// for the fogless program, and must follow the switch
			await frame(renderer, grid());
			renderer.setFog({
				mode: 1,
				near: 0,
				invRange: 1 / 1000,
				density: 0,
				color: new Float32Array([1, 1, 1]),
				heightAxis: new Float32Array([0, 0, 0]),
				heightBase: 1,
			});
			const { alone, grouped } = await both(renderer, () => {
				return grid();
			});
			expect(grouped.draws.instanced).toEqual([16]);
			expect(differing(alone.image, grouped.image)).toBe(0);
		});

		it("autoInstancing: true on a mesh groups it where the application setting is off", async (ctx) => {
			const renderer = use(ctx);
			renderer.settings.autoInstancing = false;
			const { draws } = await frame(renderer, grid({ autoInstancing: true }));
			expect(draws).toEqual({ single: 0, instanced: [16] });
		});
	});
}
