import "./helpers/webgpu-globals.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { emit, GPU_TEXTURE_CACHE_RESET } from "../src/system/event.ts";
import { TextureStore } from "../src/video/gpu/texturestore.js";
import WebGPUTextureStore from "../src/video/webgpu/texture/store.js";

/**
 * Unit tests for the WebGPU texture store against a mock device — the
 * record lifecycle here carries the backend's subtlest invariants:
 *
 * - a TextureCache unit number is NOT a stable identity (units are
 *   recycled across stage switches), so records revalidate their SOURCE
 * - queue writes execute before every draw recorded in a frame, so a
 *   record already sampled this frame must get a FRESH texture on a
 *   content change (an in-place re-upload would apply retroactively)
 * - destroying a GPUTexture referenced by recorded draws invalidates the
 *   whole submit, so replaced textures retire until frame end
 */
describe("WebGPUTextureStore", () => {
	let renderer;
	let store;
	let createdTextures;
	let uploads;

	function makeSource(width, height) {
		return { width, height };
	}

	function makeAtlas(source, options = {}) {
		return {
			getTexture() {
				return source;
			},
			repeat: options.repeat ?? "no-repeat",
			premultipliedAlpha: options.premultipliedAlpha,
			filter: options.filter,
			__unit: options.unit ?? 0,
		};
	}

	beforeEach(() => {
		createdTextures = [];
		uploads = [];
		const device = {
			createTexture(descriptor) {
				const texture = {
					label: descriptor.label,
					size: descriptor.size,
					destroyed: false,
					destroy() {
						this.destroyed = true;
					},
					createView() {
						return { texture: this };
					},
				};
				createdTextures.push(texture);
				return texture;
			},
			createSampler(descriptor) {
				return { descriptor };
			},
			createBindGroup(descriptor) {
				return { descriptor };
			},
			queue: {
				copyExternalImageToTexture(src, dst, size) {
					uploads.push({
						source: src.source,
						texture: dst.texture,
						premultipliedAlpha: dst.premultipliedAlpha,
						size,
					});
				},
			},
		};
		renderer = {
			device,
			frameId: 1,
			commandEncoder: null,
			retiredTextures: [],
			retireTexture(texture) {
				if (this.commandEncoder !== null) {
					this.retiredTextures.push(texture);
				} else {
					texture.destroy();
				}
			},
			cache: {
				getUnit(texture) {
					return texture.__unit;
				},
				peekAllUnits(texture) {
					return [texture.__unit];
				},
			},
			pipelineCache: { materialLayout: {}, meshMaterialLayout: {} },
			getDefaultTextureFilter() {
				return "nearest";
			},
		};
		store = new WebGPUTextureStore(renderer);
	});

	afterEach(() => {
		// unsubscribe from GPU_TEXTURE_CACHE_RESET so stores from earlier
		// tests don't react to the event-emission test below
		store.destroy();
	});

	it("first use creates a texture at source size and uploads once", () => {
		const atlas = makeAtlas(makeSource(64, 32));
		const binding = store.getBinding(atlas);

		expect(createdTextures).toHaveLength(1);
		expect(createdTextures[0].size).toEqual([64, 32]);
		expect(uploads).toHaveLength(1);
		expect(uploads[0].size).toEqual([64, 32]);
		// UNPACK_PREMULTIPLY_ALPHA_WEBGL parity: premultiplied by default
		expect(uploads[0].premultipliedAlpha).toBe(true);

		// second lookup: resident — no new texture, no re-upload, same group
		const again = store.getBinding(atlas);
		expect(again).toBe(binding);
		expect(createdTextures).toHaveLength(1);
		expect(uploads).toHaveLength(1);
	});

	it("premultipliedAlpha: false on the atlas is honored on upload", () => {
		store.getBinding(
			makeAtlas(makeSource(8, 8), { premultipliedAlpha: false }),
		);
		expect(uploads[0].premultipliedAlpha).toBe(false);
	});

	it("video sources fall back to videoWidth/videoHeight", () => {
		const video = { width: 0, height: 0, videoWidth: 320, videoHeight: 240 };
		store.getBinding(makeAtlas(video));
		expect(createdTextures[0].size).toEqual([320, 240]);
	});

	it("two same-size sources on one unit stay independent", () => {
		// Inverted by #1585. Records are keyed by SOURCE now, not by texture
		// unit, so a recycled unit cannot make two sources share a GPU texture.
		// That sharing was the clobber-then-re-upload mechanism in disguise:
		// the second source overwrote the first's pixels in place, and drawing
		// the first again had to upload it all over. On this backend it was
		// unreachable anyway — the cache is built with no capacity here, so
		// units are never recycled.
		const first = makeAtlas(makeSource(32, 32), { unit: 3 });
		store.getBinding(first);

		renderer.frameId = 2;
		const second = makeAtlas(makeSource(32, 32), { unit: 3 });
		store.getBinding(second);

		expect(createdTextures).toHaveLength(2);
		expect(uploads).toHaveLength(2);
		expect(uploads[1].source).toBe(second.getTexture());
		// and the first is untouched — re-resolving it uploads nothing
		store.getBinding(first);
		expect(uploads).toHaveLength(2);
	});

	it("a recycled unit with a DIFFERENT-size source gets a fresh texture", () => {
		const first = makeAtlas(makeSource(32, 32), { unit: 3 });
		store.getBinding(first);

		renderer.frameId = 2;
		const second = makeAtlas(makeSource(64, 64), { unit: 3 });
		store.getBinding(second);

		expect(createdTextures).toHaveLength(2);
		expect(createdTextures[1].size).toEqual([64, 64]);
	});

	it("a same-frame content change gets a FRESH texture, never an in-place clobber", () => {
		const source = makeSource(16, 16);
		const atlas = makeAtlas(source);
		store.getBinding(atlas);

		// same frame, same source object, content changed (Text/gradient
		// canvas mutated) — force re-upload
		store.getBinding(atlas, { force: true });

		// an in-place upload would retroactively change the earlier draws
		expect(createdTextures).toHaveLength(2);
		expect(uploads).toHaveLength(2);
		expect(uploads[1].texture).toBe(createdTextures[1]);
	});

	it("a forced re-upload on a LATER frame reuses the resident texture", () => {
		const atlas = makeAtlas(makeSource(16, 16));
		store.getBinding(atlas);

		renderer.frameId = 2;
		store.getBinding(atlas, { force: true });

		expect(createdTextures).toHaveLength(1);
		expect(uploads).toHaveLength(2);
	});

	it("a source whose version moved re-uploads once, with nothing forcing it", () => {
		// how a canvas painted again, a new video frame and an animated
		// texture announce themselves (`CanvasRenderTarget#invalidate`)
		const source = makeSource(16, 16);
		const atlas = makeAtlas(source);
		store.getBinding(atlas);

		renderer.frameId = 2;
		source.version = 1;
		store.getBinding(atlas);
		store.getBinding(atlas);
		expect(uploads).toHaveLength(2);
		// in place, on a later frame
		expect(createdTextures).toHaveLength(1);

		// and in a texture of its own when already drawn this frame
		source.version = 2;
		store.getBinding(atlas);
		expect(uploads).toHaveLength(3);
		expect(createdTextures).toHaveLength(2);
	});

	it("replaced textures retire while a frame is recording, destroy otherwise", () => {
		const atlas = makeAtlas(makeSource(16, 16));
		store.getBinding(atlas);

		// no encoder → nothing recorded references the old texture
		store.getBinding(atlas, { force: true });
		expect(createdTextures[0].destroyed).toBe(true);
		expect(renderer.retiredTextures).toHaveLength(0);

		// encoder open → recorded draws may reference it: park, don't destroy
		renderer.commandEncoder = {};
		store.getBinding(atlas, { force: true });
		expect(createdTextures[1].destroyed).toBe(false);
		expect(renderer.retiredTextures).toEqual([createdTextures[1]]);
	});

	it("samplers map per-axis repeat modes and are cached per combination", () => {
		const repeatX = store.getSampler("nearest", "repeat-x");
		expect(repeatX.descriptor.addressModeU).toBe("repeat");
		expect(repeatX.descriptor.addressModeV).toBe("clamp-to-edge");

		const repeatY = store.getSampler("nearest", "repeat-y");
		expect(repeatY.descriptor.addressModeU).toBe("clamp-to-edge");
		expect(repeatY.descriptor.addressModeV).toBe("repeat");

		const repeat = store.getSampler("linear", "repeat");
		expect(repeat.descriptor.addressModeU).toBe("repeat");
		expect(repeat.descriptor.addressModeV).toBe("repeat");

		// cache hit: same combination returns the same sampler object
		expect(store.getSampler("nearest", "repeat-x")).toBe(repeatX);
	});

	it("invalidateBindGroups drops pairings but keeps textures resident", () => {
		const atlas = makeAtlas(makeSource(8, 8));
		const before = store.getBinding(atlas);

		store.invalidateBindGroups();
		const after = store.getBinding(atlas);

		expect(after).not.toBe(before);
		expect(createdTextures).toHaveLength(1);
		expect(uploads).toHaveLength(1);
	});

	it("destroyTexture sweeps every unit of the source", () => {
		const atlas = makeAtlas(makeSource(8, 8), { unit: 5 });
		store.getBinding(atlas);

		store.destroyTexture(atlas);
		expect(createdTextures[0].destroyed).toBe(true);

		// gone: next lookup re-creates
		store.getBinding(atlas);
		expect(createdTextures).toHaveLength(2);
	});

	it("is a TextureStore, so both backends share the lifetime policy", () => {
		// #1585: the WebGPU store predates the shared base and used to carry its
		// own records map, generation and release code. Subclassing removes that
		// duplication — the reuse-vs-upload DECISION stays backend-specific for
		// a documented reason (queue writes execute before recorded draws, so a
		// same-frame content change needs a fresh texture here and does not on
		// WebGL), but everything around it is now one implementation.
		expect(store).toBeInstanceOf(TextureStore);
	});

	it("records carry the fields the base walks", () => {
		// a record missing `handle` or `generation` is silently never released —
		// the base skips it, and nothing errors. Cheap to assert, invisible
		// otherwise.
		const atlas = makeAtlas(makeSource(8, 8));
		store.getBinding(atlas);
		const record = store.peek(atlas.getTexture());
		expect(record).toBeDefined();
		expect(record.handle).toBe(record.texture);
		expect(record.generation).toBe(store.generation);
	});

	it("GPU_TEXTURE_CACHE_RESET releases every record", () => {
		const atlas = makeAtlas(makeSource(8, 8));
		store.getBinding(atlas);

		emit(GPU_TEXTURE_CACHE_RESET);
		expect(createdTextures[0].destroyed).toBe(true);

		store.getBinding(atlas);
		expect(createdTextures).toHaveLength(2);
	});

	it("destroy unsubscribes from the cache-reset event", () => {
		store.destroy();
		// a later emit must not touch (or resurrect) anything
		expect(() => {
			emit(GPU_TEXTURE_CACHE_RESET);
		}).not.toThrow();
	});

	it("a video element without a decoded frame skips the upload instead of throwing", () => {
		// a real <video> with no source: readyState 0 (HAVE_NOTHING) — a
		// copyExternalImageToTexture against it would throw "no back
		// resource" mid-frame where GL's texImage2D silently no-ops
		const video = document.createElement("video");
		Object.defineProperty(video, "videoWidth", { value: 64 });
		Object.defineProperty(video, "videoHeight", { value: 32 });
		const atlas = makeAtlas(video);

		const binding = store.getBinding(atlas, { force: true });
		// resident texture allocated, binding served — but no copy queued
		expect(binding).toBeDefined();
		expect(createdTextures).toHaveLength(1);
		expect(uploads).toHaveLength(0);
	});
	/**
	 * The mesh material bind group (#1573 diffuse + #1575 `map_d` + #1574
	 * `map_bump`) — six entries over three textures.
	 *
	 * The cache key is the whole contract here. Two materials routinely share
	 * a diffuse and differ only in one of the other two maps, so a key that
	 * collapses them hands the second material the first one's cut-outs or
	 * the first one's surface detail — no error, no validation failure, just
	 * the wrong pixels.
	 */
	describe("getMeshBinding", () => {
		it("lays the four pairs out at bindings 0-7", () => {
			// the store and the pipeline layout have to agree on this and
			// nothing else checks it — a mismatch surfaces only as a runtime
			// validation failure inside a real device
			const diffuse = makeAtlas(makeSource(8, 8), { unit: 0 });
			const alpha = makeAtlas(makeSource(8, 8), { unit: 1 });
			const normal = makeAtlas(makeSource(8, 8), { unit: 2 });
			const metalRough = makeAtlas(makeSource(8, 8), { unit: 3 });
			const group = store.getMeshBinding(diffuse, alpha, normal, metalRough);

			const entries = group.descriptor.entries;
			expect(
				entries.map((e) => {
					return e.binding;
				}),
			).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
			expect(entries[0].resource.texture).toBe(createdTextures[0]);
			expect(entries[2].resource.texture).toBe(createdTextures[1]);
			expect(entries[4].resource.texture).toBe(createdTextures[2]);
			expect(entries[6].resource.texture).toBe(createdTextures[3]);
			expect(group.descriptor.layout).toBe(
				renderer.pipelineCache.meshMaterialLayout,
			);
		});

		it("re-uses one bind group for the same three textures", () => {
			const diffuse = makeAtlas(makeSource(8, 8), { unit: 0 });
			const alpha = makeAtlas(makeSource(8, 8), { unit: 1 });
			const normal = makeAtlas(makeSource(8, 8), { unit: 2 });
			expect(store.getMeshBinding(diffuse, alpha, normal)).toBe(
				store.getMeshBinding(diffuse, alpha, normal),
			);
		});

		it("separates two normal maps over one diffuse and one alpha", () => {
			// the reachable case: a multi-material model whose materials share
			// a `map_Kd` and differ only in `map_bump`. Keying on anything the
			// two normal maps have in common — a sampler config, or a field
			// the record does not carry — serves the second the first's group
			const diffuse = makeAtlas(makeSource(8, 8), { unit: 0 });
			const alpha = makeAtlas(makeSource(8, 8), { unit: 1 });
			const normalA = makeAtlas(makeSource(8, 8), { unit: 2 });
			const normalB = makeAtlas(makeSource(8, 8), { unit: 3 });

			const a = store.getMeshBinding(diffuse, alpha, normalA);
			const b = store.getMeshBinding(diffuse, alpha, normalB);
			expect(a).not.toBe(b);
			expect(a.descriptor.entries[4].resource.texture).not.toBe(
				b.descriptor.entries[4].resource.texture,
			);
			// and each still resolves back to its own on a second ask
			expect(store.getMeshBinding(diffuse, alpha, normalA)).toBe(a);
			expect(store.getMeshBinding(diffuse, alpha, normalB)).toBe(b);
		});

		it("separates a mapped material from an unmapped one over one diffuse", () => {
			// what an unmapped range actually asks for is the flat-normal
			// filler, so the pair is (diffuse, flat) versus (diffuse, map) —
			// the same collision, and the one the shipped multi-material
			// example hits
			const diffuse = makeAtlas(makeSource(8, 8), { unit: 0 });
			const flat = makeAtlas(makeSource(1, 1), { unit: 9 });
			const normal = makeAtlas(makeSource(8, 8), { unit: 2 });

			const unmapped = store.getMeshBinding(diffuse, diffuse, flat);
			const mapped = store.getMeshBinding(diffuse, diffuse, normal);
			expect(unmapped).not.toBe(mapped);
			expect(unmapped.descriptor.entries[4].resource.texture).not.toBe(
				mapped.descriptor.entries[4].resource.texture,
			);
		});

		it("separates two alpha maps over one diffuse and one normal map", () => {
			// the same guarantee on the axis that already had it, so a future
			// change to the key cannot trade one for the other
			const diffuse = makeAtlas(makeSource(8, 8), { unit: 0 });
			const alphaA = makeAtlas(makeSource(8, 8), { unit: 1 });
			const alphaB = makeAtlas(makeSource(8, 8), { unit: 4 });
			const normal = makeAtlas(makeSource(8, 8), { unit: 2 });
			expect(store.getMeshBinding(diffuse, alphaA, normal)).not.toBe(
				store.getMeshBinding(diffuse, alphaB, normal),
			);
		});

		it("separates two metallic-roughness maps over the same other three", () => {
			const diffuse = makeAtlas(makeSource(8, 8), { unit: 0 });
			const alpha = makeAtlas(makeSource(8, 8), { unit: 1 });
			const normal = makeAtlas(makeSource(8, 8), { unit: 2 });
			const mrA = makeAtlas(makeSource(8, 8), { unit: 3 });
			const mrB = makeAtlas(makeSource(8, 8), { unit: 5 });
			const a = store.getMeshBinding(diffuse, alpha, normal, mrA);
			const b = store.getMeshBinding(diffuse, alpha, normal, mrB);
			expect(a).not.toBe(b);
			expect(store.getMeshBinding(diffuse, alpha, normal, mrA)).toBe(a);
		});

		it("stands the diffuse texture in for a mesh with no metallic-roughness map", () => {
			const diffuse = makeAtlas(makeSource(8, 8), { unit: 0 });
			const alpha = makeAtlas(makeSource(8, 8), { unit: 1 });
			const normal = makeAtlas(makeSource(8, 8), { unit: 2 });
			const group = store.getMeshBinding(diffuse, alpha, normal);
			const entries = group.descriptor.entries;
			expect(entries[6].resource.texture).toBe(entries[0].resource.texture);
		});
	});
});
