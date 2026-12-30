import { Color, Matrix3d } from "../../src/index.js";
import Renderer from "../../src/video/renderer.js";

/**
 * A mock WebGPU renderer for unit-testing batchers without a GPU device:
 * every GPU-facing surface a batcher touches (queue writes, pipeline
 * lookups, the open pass, the frame-globals slot) records into `calls`
 * so tests can assert the exact work a draw produced.
 */
export function createMockWebGPURenderer() {
	const calls = {
		// one entry per queue.writeBuffer: byte size + decoded views
		writes: [],
		// draw / drawIndexed vertex counts, in recording order
		draws: [],
		drawIndexed: [],
		// the same drawIndexed calls with every argument, for the paths that
		// record a sub-range (per-material texture splits, #1573)
		drawIndexedArgs: [],
		// pipeline-cache lookups (full key) and actual setPipeline count
		pipelineKeys: [],
		setPipeline: 0,
		// group-1 (material) bind groups as recorded by the quad batcher
		materialBinds: [],
		// every setBindGroup: {index, group, dynamicOffsets}
		bindGroups: [],
		pushFrameGlobals: 0,
		captureFrames: 0,
		// one entry per queue.writeTexture
		textureWrites: [],
		// one entry per textureStore.getBinding: {texture, options}
		textureBindings: [],
		// one entry per device.createBuffer: the descriptor
		createdBuffers: [],
		// buffers handed to renderer.retireBuffer, in order
		retiredBuffers: [],
		// pass.setVertexBuffer / setIndexBuffer arguments, in order
		vertexBufferBinds: [],
		indexBufferBinds: [],
	};

	const pass = {
		setPipeline() {
			calls.setPipeline++;
		},
		setBindGroup(index, group, dynamicOffsets) {
			calls.bindGroups.push({ index, group, dynamicOffsets });
			if (index === 1) {
				calls.materialBinds.push(group);
			}
		},
		setVertexBuffer(slot, buffer, offset, size) {
			calls.vertexBufferBinds.push({ slot, buffer, offset, size });
		},
		setIndexBuffer(buffer, format, offset, size) {
			calls.indexBufferBinds.push({ buffer, format, offset, size });
		},
		draw(count) {
			calls.draws.push(count);
		},
		drawIndexed(count, instanceCount, firstIndex) {
			calls.drawIndexed.push(count);
			calls.drawIndexedArgs.push({ count, instanceCount, firstIndex });
		},
	};

	const pipelines = new Map();
	const materialBindings = new Map();
	const meshBindings = new Map();
	const flatNormalAtlas = { id: "flatNormal" };

	const renderer = {
		calls,
		pass,
		// frame stamp consumed by the same-frame re-upload rules and the
		// light-binding staleness gate; tests advance it to cross frames
		frameId: 1,
		device: {
			limits: { minUniformBufferOffsetAlignment: 256 },
			queue: {
				writeBuffer(buffer, offset, data, dataOffset, size) {
					// snapshot the bytes like the real queue does (data may be
					// a TypedArray view or a raw ArrayBuffer, per the real
					// overloads)
					const bytes =
						data instanceof ArrayBuffer
							? new Uint8Array(data)
							: new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
					const copy = bytes.slice(dataOffset, dataOffset + size);
					calls.writes.push({
						buffer,
						offset,
						size,
						floats: new Float32Array(copy.buffer, 0, size >> 2),
						view: new DataView(copy.buffer),
					});
				},
				copyExternalImageToTexture() {},
				writeTexture(destination, data, layout, size) {
					calls.textureWrites.push({
						texture: destination.texture,
						bytes: data.length,
						size,
					});
				},
			},
			createBuffer(descriptor) {
				calls.createdBuffers.push(descriptor);
				return {
					size: descriptor.size,
					label: descriptor.label,
					destroy() {},
					getMappedRange() {
						return new ArrayBuffer(descriptor.size);
					},
					unmap() {},
				};
			},
			createBindGroup(descriptor) {
				return { layout: descriptor.layout, entries: descriptor.entries };
			},
			createBindGroupLayout(descriptor) {
				return { label: descriptor.label, entries: descriptor.entries };
			},
			createTexture(descriptor) {
				return {
					size: descriptor.size,
					destroy() {},
					createView() {
						return { texture: this };
					},
				};
			},
		},
		pipelineCache: {
			epoch: 1,
			emptyBindGroup: { empty: true },
			registeredModules: new Map(),
			effectLayouts: new Map(),
			registerVertexLayout() {},
			registerShader(code, options = {}) {
				// keyed by (source, vertex layout) exactly as the real cache is:
				// one module may serve several vertex layouts, and keying on the
				// source alone hands every later caller the first layout
				const alias = options.vertexLayoutKey ?? "quad";
				const cacheKey = `${alias}\u0000${code}`;
				let key = this.registeredModules.get(cacheKey);
				if (typeof key === "undefined") {
					key = `effect:${this.registeredModules.size}`;
					this.registeredModules.set(cacheKey, key);
					this.modules[key] = { code };
				}
				return key;
			},
			modules: {},
			getEffectLayout(signature) {
				if (!this.effectLayouts.has(signature)) {
					this.effectLayouts.set(signature, { signature });
				}
				return this.effectLayouts.get(signature);
			},
			frameLayout: {},
			materialLayout: {},
			meshMaterialLayout: {},
			multiMaterialLayout: {},
			emptyLayout: {},
			get(
				shaderKey,
				topology,
				blendMode,
				premultipliedAlpha,
				stencilMode,
				meshState,
			) {
				// the mesh-axes suffix appends ONLY when the axis is present —
				// existing 2D key assertions stay byte-identical
				let key = `${shaderKey}|${topology}|${blendMode}|${premultipliedAlpha}|${stencilMode}`;
				if (meshState) {
					key += `|mesh:${meshState.cullMode}:${meshState.frontFace}`;
				}
				calls.pipelineKeys.push(key);
				if (!pipelines.has(key)) {
					pipelines.set(key, { key });
				}
				return pipelines.get(key);
			},
		},
		vertexArena: {
			page: { label: "vertex page 0" },
			alloc() {
				return { buffer: this.page, offset: 0 };
			},
		},
		// per-frame index regions for the accumulated mesh path — bump
		// allocator so consecutive flushes get distinct offsets
		indexArena: {
			offset: 0,
			page: { label: "index page 0" },
			alloc(byteLength) {
				const region = { buffer: this.page, offset: this.offset };
				this.offset += (byteLength + 3) & ~3;
				return region;
			},
			reset() {
				this.offset = 0;
			},
		},
		// bump allocator over labeled fake pages, alignment-honoring — the
		// effect-uniform snapshot path exercises this
		effectUniformArena: {
			offset: 0,
			page: { label: "effect page 0" },
			alloc(byteLength, alignment = 4) {
				this.offset = (this.offset + alignment - 1) & ~(alignment - 1);
				const region = { buffer: this.page, offset: this.offset };
				this.offset += (byteLength + 3) & ~3;
				return region;
			},
			reset() {
				this.offset = 0;
			},
		},
		captureTexture: undefined,
		customShader: undefined,
		toFrameTexture() {
			calls.captureFrames++;
			this.captureTexture = {
				view: { capture: calls.captureFrames },
				generation: calls.captureFrames,
			};
			return this.captureTexture;
		},
		stubView: { stub: true },
		getStubTextureView() {
			return this.stubView;
		},
		retireTexture() {},
		retireBuffer(buffer) {
			calls.retiredBuffers.push(buffer);
		},
		// the 1x1 flat-normal filler the mesh path binds where a material has
		// no normal map of its own. One stable object, so a mesh without one
		// does not read as a material change
		getFlatNormalAtlas() {
			return flatNormalAtlas;
		},
		textureStore: {
			// one stable bind-group token per atlas object
			getBinding(texture, options) {
				calls.textureBindings.push({ texture, options });
				if (!materialBindings.has(texture)) {
					materialBindings.set(texture, { texture });
				}
				return materialBindings.get(texture);
			},
			// the mesh family's eight-binding group: one stable token per
			// (diffuse, alpha, normal, metallic-roughness), so a test can tell
			// "same diffuse, new opacity map" from "same material" the way the
			// real store does — and also "same material, new normal map" and
			// "new metallic-roughness map"
			getMeshBinding(
				texture,
				alphaTexture,
				normalTexture,
				metalRoughTexture,
				options,
			) {
				calls.textureBindings.push({
					texture,
					alphaTexture,
					normalTexture,
					metalRoughTexture,
					options,
				});
				let byAlpha = meshBindings.get(texture);
				if (byAlpha === undefined) {
					byAlpha = new Map();
					meshBindings.set(texture, byAlpha);
				}
				const key = `${alphaTexture?.id ?? "-"}|${normalTexture?.id ?? "-"}|${metalRoughTexture?.id ?? "-"}`;
				if (!byAlpha.has(key)) {
					byAlpha.set(key, { texture, alphaTexture, normalTexture });
				}
				return byAlpha.get(key);
			},
			// one stable record per atlas object (the lit batcher composes
			// combined bind groups from the raw view)
			records: new Map(),
			// options are recorded like getBinding's; a record gains a mip
			// chain the first time a draw asks for one, as in the real store
			residentOptions: [],
			getResidentRecord(texture, options) {
				this.residentOptions.push({ texture, options });
				if (!this.records.has(texture)) {
					this.records.set(texture, {
						view: { texture },
						width: 64,
						height: 64,
						mipLevelCount: 1,
					});
				}
				const record = this.records.get(texture);
				if (options?.mipmaps === true) {
					record.mipLevelCount = 7;
				}
				return record;
			},
			// the real store's pairing: mipmaps only for a linear filter over
			// a record that has a chain
			viewAndSampler(record, texture, wrap, wantMips) {
				const filter =
					typeof texture.filter === "string" ? texture.filter : "linear";
				const mip =
					wantMips === true && record.mipLevelCount > 1 && filter === "linear";
				return {
					view: record.view,
					sampler: this.getSampler(filter, wrap, mip),
					key: `${filter}|${wrap}|${mip ? "mip" : "flat"}`,
				};
			},
			samplers: new Map(),
			getSampler(filter, repeat, mipmaps = false) {
				// cached per combo like the real store — composition caches
				// key on sampler identity
				const key = `${filter}|${repeat}|${mipmaps}`;
				if (!this.samplers.has(key)) {
					this.samplers.set(key, { filter, repeat, mipmaps });
				}
				return this.samplers.get(key);
			},
		},
		getDefaultTextureFilter() {
			return "linear";
		},
		// the application settings the batchers read
		settings: { textureFilter: "auto" },
		// the real pixel snapping: with `subPixel` unset here, it leaves
		// every draw where it is given
		// outside an effect chain
		_effectSpace: { space: null, scale: null },
		_pixelSnapBegin: Renderer.prototype._pixelSnapBegin,
		_pixelSnapEnd: Renderer.prototype._pixelSnapEnd,
		_snapsToPixels: Renderer.prototype._snapsToPixels,
		wantsMipmaps(texture) {
			return Renderer.prototype.wantsMipmaps.call(this, texture);
		},
		ensurePass() {
			return pass;
		},
		currentPipeline: null,
		currentFrameBinding: { bindGroup: {}, dynamicOffset: 0 },
		currentBlendMode: "normal",
		premultipliedAlpha: true,
		stencilMode: "none",
		currentTransform: new Matrix3d(),
		currentDepth: 0,
		currentColor: new Color(255, 255, 255, 1),
		getGlobalAlpha() {
			return 1;
		},
		// as `Renderer#packedFillColor`: the colour's alpha times the global one
		packedFillColor() {
			return this.currentColor.toUint32(
				this.currentColor.alpha * this.getGlobalAlpha(),
			);
		},
		lineWidth: 1,
		currentFrameLineWidth: 1,
		pushFrameGlobals() {
			calls.pushFrameGlobals++;
			this.currentFrameLineWidth = this.lineWidth;
		},
	};

	return renderer;
}
