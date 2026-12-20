import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	boot,
	Camera3d,
	Container,
	Light3d,
	Mesh,
	state,
	TextureAtlas,
} from "../src/index.js";
import { GLSamplerCache } from "../src/video/webgl/utils/samplercache.js";
import {
	getWebGLRenderer,
	releaseWebGLRenderer,
	requireWebGL,
} from "./helpers/webgl-context.js";

/**
 * Mesh-texture mipmaps on the WebGL backend: `createTexture2D` has always
 * generated the chain for plain image uploads, and the mesh path samples it,
 * trilinear and anisotropic. "nearest" meshes opt out (crisp pixel-art
 * models), and the upgrade is mesh-path-only: sprite-created textures keep
 * their plain min filter.
 *
 * Read from the SAMPLER bound on the unit, which is what a draw samples
 * through: `uploadTexture` binds a sampler object, and a bound sampler
 * overrides the texture's own parameters. From 20.0 the upgrade set only the
 * texture's own min filter, so these tests (which read that parameter) passed
 * while no mesh ever sampled its chain.
 */
describe("WebGL mesh texture mipmaps", () => {
	let renderer;

	beforeAll(async () => {
		renderer = await getWebGLRenderer(128, 128);
	});

	afterAll(() => {
		releaseWebGLRenderer();
	});

	const makeTexturedMesh = (settings = {}) => {
		const canvas = document.createElement("canvas");
		canvas.width = 32;
		canvas.height = 32;
		canvas.getContext("2d").fillRect(0, 0, 32, 32);
		return new Mesh(0, 0, {
			vertices: [-8, -8, 0, 8, -8, 0, 8, 8, 0, -8, 8, 0],
			uvs: [0, 0, 1, 0, 1, 1, 0, 1],
			indices: [0, 1, 2, 0, 2, 3],
			width: 16,
			height: 16,
			texture: canvas,
			...settings,
		});
	};

	// the sampler on the active unit, or null when none is bound
	const boundSampler = () => {
		return renderer.gl.getParameter(renderer.gl.SAMPLER_BINDING);
	};

	// the min filter a draw on the active unit samples with: its sampler's,
	// which overrides the texture's own, or the texture's when none is bound
	const boundMinFilter = () => {
		const gl = renderer.gl;
		const sampler = boundSampler();
		return sampler !== null
			? gl.getSamplerParameter(sampler, gl.TEXTURE_MIN_FILTER)
			: gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER);
	};

	it("a linear-filtered mesh texture upgrades to trilinear minification (+ anisotropy)", (ctx) => {
		requireWebGL(ctx, renderer);
		const gl = renderer.gl;
		const mesh = makeTexturedMesh({ textureFilter: "linear" });
		try {
			renderer.drawMesh(mesh);
			// applyMeshMaterial leaves the mesh texture bound on the active
			// unit — the chain generated at upload is now actually sampled
			expect(boundMinFilter()).toBe(gl.LINEAR_MIPMAP_LINEAR);
			// and anisotropic where the driver offers it (headless software
			// rasterizers may not — the upgrade is best-effort)
			const ext = gl.getExtension("EXT_texture_filter_anisotropic");
			if (ext) {
				expect(
					gl.getSamplerParameter(
						boundSampler(),
						ext.TEXTURE_MAX_ANISOTROPY_EXT,
					),
				).toBeGreaterThan(1);
			}
		} finally {
			renderer.deleteMeshGeometry?.(mesh);
		}
	});

	it("a mip sampler is anisotropic from its creation, the one a sprite uses too", (ctx) => {
		requireWebGL(ctx, renderer);
		const gl = renderer.gl;
		const ext = gl.getExtension("EXT_texture_filter_anisotropic");
		if (!ext || gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT) <= 1) {
			ctx.skip();
		}
		const anisotropyOf = (sampler) => {
			return gl.getSamplerParameter(sampler, ext.TEXTURE_MAX_ANISOTROPY_EXT);
		};
		// a cache no mesh has drawn through: its mip sampler (the one a sprite
		// gets under "linear-mipmap") is anisotropic already. It used to be
		// made so by the first mesh draw, which changed the shared sampler
		// under every sprite using it, depending on what drew first.
		const fresh = new GLSamplerCache(gl);
		try {
			expect(anisotropyOf(fresh.get(gl.LINEAR, "no-repeat", true))).toBe(
				Math.min(4, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)),
			);
			// a flat sampler stays plain
			expect(anisotropyOf(fresh.get(gl.LINEAR, "no-repeat", false))).toBe(1);
		} finally {
			fresh.releaseAll(true);
		}
		// and a mesh draw binds that same sampler, leaving it as it was
		const shared = renderer.samplerCache.get(gl.LINEAR, "repeat-y", true);
		const before = anisotropyOf(shared);
		const mesh = makeTexturedMesh({
			textureFilter: "linear",
			textureRepeat: "repeat-y",
		});
		try {
			renderer.drawMesh(mesh);
			expect(boundSampler()).toBe(shared);
			expect(anisotropyOf(shared)).toBe(before);
		} finally {
			renderer.deleteMeshGeometry?.(mesh);
		}
	});

	it("keeps the wrap the mesh asked for on its mip sampler", (ctx) => {
		requireWebGL(ctx, renderer);
		const gl = renderer.gl;
		const mesh = makeTexturedMesh({
			textureFilter: "linear",
			textureRepeat: "repeat",
		});
		try {
			renderer.drawMesh(mesh);
			const sampler = boundSampler();
			expect(gl.getSamplerParameter(sampler, gl.TEXTURE_MIN_FILTER)).toBe(
				gl.LINEAR_MIPMAP_LINEAR,
			);
			expect(gl.getSamplerParameter(sampler, gl.TEXTURE_WRAP_S)).toBe(
				gl.REPEAT,
			);
			expect(gl.getSamplerParameter(sampler, gl.TEXTURE_WRAP_T)).toBe(
				gl.REPEAT,
			);
		} finally {
			renderer.deleteMeshGeometry?.(mesh);
		}
	});

	it("leaves a texture with a single level on the upload's own sampler", (ctx) => {
		// a compressed texture uploaded without its chain: a mip sampler over
		// one level is mipmap-incomplete under ES3 and samples opaque black
		requireWebGL(ctx, renderer);
		const gl = renderer.gl;
		const mesh = makeTexturedMesh({ textureFilter: "linear" });
		try {
			renderer.drawMesh(mesh);
			const batcher = renderer.currentBatcher;
			const unit = batcher.currentSamplerUnit;
			const single = gl.createTexture();
			gl.activeTexture(gl.TEXTURE0 + unit);
			gl.bindTexture(gl.TEXTURE_2D, single);
			gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 4, 4);
			const plain = renderer.samplerCache.get(gl.LINEAR, "no-repeat", false);
			renderer.samplerCache.bind(unit, plain);
			const held = batcher.boundTextures[unit];
			batcher.boundTextures[unit] = single;
			try {
				batcher.ensureTrilinear(mesh.texture, unit, "no-repeat");
				expect(boundMinFilter()).toBe(gl.LINEAR);
			} finally {
				batcher.boundTextures[unit] = held;
				gl.deleteTexture(single);
			}
		} finally {
			renderer.deleteMeshGeometry?.(mesh);
		}
	});

	it("a nearest-filtered mesh keeps hard level-0 minification (opt-out)", (ctx) => {
		requireWebGL(ctx, renderer);
		const gl = renderer.gl;
		const mesh = makeTexturedMesh({ textureFilter: "nearest" });
		try {
			renderer.drawMesh(mesh);
			expect(boundMinFilter()).toBe(gl.NEAREST);
		} finally {
			renderer.deleteMeshGeometry?.(mesh);
		}
	});

	it("a TextureResource-backed source keeps plain LINEAR (no generated chain to sample)", (ctx) => {
		requireWebGL(ctx, renderer);
		const gl = renderer.gl;
		const mesh = makeTexturedMesh({ textureFilter: "linear" });
		// a resource-owned upload: `createTexture2D` skips generateMipmap
		// for these, so a mipmap min filter would be mipmap-incomplete
		// under ES3 and sample opaque black
		mesh.texture.getTexture = () => {
			return {
				width: 32,
				height: 32,
				upload() {},
			};
		};
		try {
			renderer.drawMesh(mesh);
			expect(boundMinFilter()).toBe(gl.LINEAR);
		} finally {
			renderer.deleteMeshGeometry?.(mesh);
		}
	});

	it("a video texture re-applies the trilinear upgrade after a forced re-upload", (ctx) => {
		requireWebGL(ctx, renderer);
		const gl = renderer.gl;
		const mesh = makeTexturedMesh({ textureFilter: "linear" });
		// video-shaped source with no decoded frame: the frameless guard
		// allocates blank (generateMipmap still runs), and the per-frame
		// forced re-upload binds the upload's own plain sampler each time
		mesh.texture.getTexture = () => {
			return {
				width: 0,
				height: 0,
				videoWidth: 32,
				videoHeight: 32,
				readyState: 0,
			};
		};
		try {
			renderer.drawMesh(mesh);
			expect(boundMinFilter()).toBe(gl.LINEAR_MIPMAP_LINEAR);
			// simulate the video path's per-frame forced re-upload (resets
			// the min filter), then draw the mesh again
			renderer.currentBatcher.uploadTexture(
				mesh.texture,
				undefined,
				undefined,
				true,
				true,
				mesh.textureRepeat,
			);
			expect(boundMinFilter()).toBe(gl.LINEAR);
			renderer.drawMesh(mesh);
			// the mesh draw binds the mip sampler again
			expect(boundMinFilter()).toBe(gl.LINEAR_MIPMAP_LINEAR);
		} finally {
			renderer.deleteMeshGeometry?.(mesh);
		}
	});

	it("`textureFilter` reaches the normal, opacity and metallic-roughness maps", (ctx) => {
		requireWebGL(ctx, renderer);
		const gl = renderer.gl;
		const map = () => {
			const canvas = document.createElement("canvas");
			canvas.width = 8;
			canvas.height = 8;
			return new TextureAtlas(
				{ framewidth: 8, frameheight: 8, image: canvas },
				canvas,
			);
		};
		for (const [filter, glFilter] of [
			["nearest", gl.NEAREST],
			["linear", gl.LINEAR],
		]) {
			const mesh = makeTexturedMesh({
				textureFilter: filter,
				normalMap: map(),
				alphaMap: map(),
				metallicRoughnessMap: map(),
			});
			expect(mesh.normalMap.filter).toBe(glFilter);
			expect(mesh.alphaMap.filter).toBe(glFilter);
			expect(mesh.metallicRoughnessMap.filter).toBe(glFilter);
		}
	});

	it("a lit mesh's normal map and metallic-roughness map minify through their mips too", async (ctx) => {
		// sampled at level 0 from afar, a normal-mapped wall sparkles
		requireWebGL(ctx, renderer);
		await boot();
		const gl = renderer.gl;
		const map = () => {
			const canvas = document.createElement("canvas");
			canvas.width = 32;
			canvas.height = 32;
			canvas.getContext("2d").fillRect(0, 0, 32, 32);
			return new TextureAtlas(
				{ framewidth: 32, frameheight: 32, image: canvas },
				canvas,
			);
		};
		const mesh = makeTexturedMesh({
			textureFilter: "linear",
			lit: true,
			normals: [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1],
			normalMap: map(),
			metallicRoughnessMap: map(),
		});
		const stage = state.current();
		const saved = stage._activeLights3d;
		const root = new Container(0, 0, Infinity, Infinity);
		root.autoDepth = false;
		root.root = true;
		root.addChild(mesh, 300);
		mesh.inViewport = true;
		mesh._useWorldSpace = true;
		stage._activeLights3d = new Set([
			new Light3d({ type: "ambient", intensity: 1 }),
		]);
		try {
			const cam = new Camera3d(0, 0, 128, 128);
			cam.setPosition(0, 0, 0);
			cam.update(0);
			cam.draw(renderer, root);
			renderer.flush();
			const batcher = renderer.currentBatcher;
			const minFilterOn = (unit) => {
				gl.activeTexture(gl.TEXTURE0 + unit);
				return boundMinFilter();
			};
			expect(batcher.currentHasNormalMap).toBe(1);
			expect(batcher.currentHasMetalRough).toBe(1);
			expect(minFilterOn(batcher.currentNormalMapUnit)).toBe(
				gl.LINEAR_MIPMAP_LINEAR,
			);
			expect(minFilterOn(batcher.currentMetalRoughUnit)).toBe(
				gl.LINEAR_MIPMAP_LINEAR,
			);
		} finally {
			stage._activeLights3d = saved;
			renderer.deleteMeshGeometry?.(mesh);
		}
	});
});
