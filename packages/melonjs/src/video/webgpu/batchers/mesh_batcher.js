import { warnOnce } from "../../../lang/console.ts";
import { Matrix3d } from "../../../math/matrix3d.ts";
import {
	instanceAttributes,
	writePackedColor,
} from "../../gpu/instancerecord.ts";
import {
	assignIndex,
	beginChunk,
	ensureRemapCapacity,
	remapIndex,
} from "../../gpu/meshchunk.ts";
import {
	meshHasNormalMap,
	meshMetallic,
	meshNormalMapY,
	meshRoughness,
	meshSamplerRepeat,
	meshUVMappingInto,
	meshUVTransformInto,
} from "../../gpu/meshmaterial.js";
import {
	canHoldMesh,
	GROUP_LAYOUT,
	GROUP_MODEL,
	MeshRun,
} from "../../gpu/meshrun.js";
import { buildMeshVertexData } from "../../gpu/meshvertex.ts";
import {
	releaseAllRetainedGeometry,
	releaseRetainedGeometry,
	retainedGeometryFor,
} from "../../gpu/retainedgeometry.js";
import WebGPUInstanceBuffer from "../buffer/instance_buffer.js";
import WebGPURetainedGeometry from "../buffer/retained_geometry.js";
import meshWGSL from "../shaders/mesh.wgsl";
import {
	buildInstancedMeshWGSL,
	UNLIT_INSTANCED,
} from "../shaders/mesh-instanced.js";
import meshShadowInstancedWGSL from "../shaders/mesh-shadow-instanced.wgsl";
import WebGPUBatcher from "./webgpu_batcher.js";

/**
 * Scratch for inverting the view when the eye position is needed.
 *
 * One for the whole backend: `setPlacementUniforms` is not re-entrant, and the
 * value is consumed before the next call. Never invert the view in place — the
 * batcher holds a live reference to `renderer.currentTransform`.
 * @ignore
 * @internal
 */
const _INVERSE_VIEW = new Matrix3d();

// Automatic instancing (#1890): the transform a run is drawn back under
const _SAVED_TRANSFORM = new Matrix3d();

/**
 * Byte size of the per-draw mesh uniform block:
 * mat4x4 model (64) + mat4x4 view (64) + vec4 tint (16) + vec4 params
 * (alphaCutoff, hasAlphaMap, hasNormalMap, rim red) (16) + vec4 emissive
 * (rgb + rim green) (16) + vec4 specular (rgb + shininess) (16) + vec4 eye
 * (camera world position; w = cel-shading bands) (16) + vec4 fogColor
 * (rgb + rim blue) (16) + vec4 fogParams (16) + vec4 fogHeight (16) + vec4
 * uvTransform (the UV transform's 2×2 part less the identity, row by row)
 * (16) + vec4 uvOffset (its offset in xy; z the normal map's green sign; w
 * reserved) (16) + vec4
 * uvMapping (the texture projection: mode, blend sharpness, unlit flag, z
 * sign) (16) + vec4 pbr (metallic, roughness) (16) + vec4 sky (the camera's
 * sky: intensity, turn, last mip level, 1 while drawing the sky itself)
 * (16) → 336.
 *
 * The rim light took the last three free `w` slots, so the UV transform
 * grows the block past 256 bytes. The uniform offset alignment (256 bytes
 * by default) rounds each draw's region up to 512 in the arena, as it would
 * any block from 257 to 512 bytes, while the bytes actually written grow by
 * 48:
 * the arena pages hold half as many draws, and the upload grows by about a
 * fifth.
 * @ignore
 * @internal
 */
export const MESH_UNIFORM_SIZE = 336;

// Shared identity model matrix for draws whose vertices are already placed
// (the 2D-camera path pre-projects them on the CPU). Never mutated.
const IDENTITY_MATRIX = new Matrix3d();

// Scratch for assembling one MeshUniforms snapshot; sized from the block
// above, so growing the block grows this with it.
// Reused — setPlacementUniforms runs synchronously and never re-enters.
const UNIFORM_SCRATCH = new Float32Array(MESH_UNIFORM_SIZE / 4);
// the rim light for one draw, colour x strength (see Mesh#_rimInto)
const RIM_SCRATCH = new Float32Array(3);
// one draw's UV transform, as `meshUVTransformInto` writes it
const UV_SCRATCH = new Float32Array(6);
// one draw's texture projection, as `meshUVMappingInto` writes it
const UV_MAPPING_SCRATCH = new Float32Array(4);

/**
 * The WebGPU mesh batcher — textured triangle meshes with the same
 * geometry contract as the WebGL `MeshBatcher` (36-byte unlit layout,
 * model-space retained geometry, uniform-driven placement) realized on
 * this backend's recording model:
 *
 * - mesh mode is PIPELINE state, not device state: every mesh flush looks
 *   its pipeline up with the mesh axes (depth write + LEQUAL, per-mesh
 *   cull/frontFace from `renderer.drawMesh`) and blend forced "none" —
 *   there is no `bind()`/`unbind()` state to own, and the depth clear is
 *   the pass's `depthLoadOp` (see `resolveDepthOps`), not a draw-time op
 * - placement/tint/cutoff/emissive ride ONE per-draw uniform snapshot
 *   (group 3, dynamic offset into the effect uniform arena) — the
 *   queue-write law: a shared region would be retroactively clobbered for
 *   draws already recorded this frame
 * - the accumulated path chunks through the shared versioned-remap dedup
 *   (`gpu/meshchunk.ts`) into the frame's vertex arena plus a per-frame
 *   INDEX arena (`renderer.indexArena`) — one `drawIndexed` per chunk
 * @augments WebGPUBatcher
 * @category Rendering
 */
export default class WebGPUMeshBatcher extends WebGPUBatcher {
	/**
	 * @param {import("../webgpu_renderer.js").default} renderer - the owning renderer
	 * @override
	 */
	init(renderer, settings) {
		super.init(renderer, settings ?? this.defaultSettings());
		const cache = renderer.pipelineCache;

		// group-3 layout for the per-draw uniform snapshot, cached by shape
		// signature (shared with the lit subclass and across device losses
		// via the pipeline cache's own lifecycle)
		this.meshLayout = cache.getEffectLayout(this.uniformSignature(), [
			{
				binding: 0,
				visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
				buffer: {
					type: "uniform",
					hasDynamicOffset: true,
					minBindingSize: MESH_UNIFORM_SIZE,
				},
			},
		]);

		// register the family: it rides this batcher's own vertex layout
		// (the key the base init just registered the layout under), with
		// the subclass-controlled module text and group-layout list. A
		// re-init against a SURVIVING cache (reset with a valid device)
		// short-circuits on the module text — registerShader would dedupe
		// anyway, but evaluating bindGroupLayoutList first would orphan a
		// fresh lit lightsLayout per re-init
		const vertexLayoutKey = this.shaderKey;
		const source = this.shaderSource();
		const registered = cache.registeredModules.get(source);
		if (typeof registered !== "undefined") {
			this.shaderKey = registered;
		} else {
			this.shaderKey = cache.registerShader(source, {
				bindGroupLayouts: this.bindGroupLayoutList(cache),
				vertexLayoutKey,
				label: `melonJS ${vertexLayoutKey} shader`,
			});
		}
		// the host identity for custom modules: a hosted custom shader is
		// registered against this batcher's vertex layout and group list
		this.vertexLayoutKey = vertexLayoutKey;
		// the custom shader hosted for the NEXT draw (a WGSL-carrying
		// GLShader routed by `renderer.drawMesh`, cleared after each mesh),
		// or null
		this.customShader = null;
		this.hostedEffect = null;
		/**
		 * the blend mode of a mesh drawn without a matrix (the 2D-camera
		 * path), `null` when it is opaque, and whether it is depth tested
		 * @type {string|null}
		 * @ignore
		 * @internal
		 */
		this.flatBlend = null;
		/**
		 * @type {boolean|undefined}
		 * @ignore
		 * @internal
		 */
		this.flatDepthTest = undefined;

		// CPU index staging for the accumulated path (uint32 — matches the
		// backend's index convention and keeps writeBuffer 4-byte aligned)
		this.indexData = new Uint32Array(this.vertexData.maxVertex * 6);
		this.indexCount = 0;

		// the material bind group the pending vertices were queued under
		this.currentMaterial = null;
		// per-draw uniform snapshot binding: {bindGroup, dynamicOffset}
		this.uniformBinding = null;
		// uniform bind group per arena page (pages persist across frames)
		this.uniformBindGroups = new Map();
		// the same, for a draw that hosts an effect — keyed by mesh page, then
		// effect page, then effect. Three keys because the two uniform regions
		// are separate arena allocations and can land on different pages, and
		// because two effects differ in both layout and contents.
		this.effectBindGroups = new Map();
		// the mesh pass axes for the NEXT flush — mutated in place by
		// `renderer.drawMesh` per mesh (read synchronously at pipeline lookup)
		this.meshState = { cullMode: "back", frontFace: "ccw" };

		// Retained geometry per mesh (model-space buffers uploaded once). A
		// re-init means a new device or a fresh batcher life, so anything
		// held is stale — release it rather than leak it.
		if (this.retained !== undefined) {
			this.releaseAllRetained();
		}
		this.retained = new Map();
		// the geometry meshes share by content (see `gpu/retainedgeometry.js`)
		this.sharedGeometry = new Map();

		// Per-mesh instance record buffers, and the pipeline-cache family key
		// per declared slot combination. Same lifetime rule as `retained`: a
		// re-init means a new device, so drop what is held.
		if (this.instanced !== undefined) {
			this.releaseAllInstanced();
		}
		this.instanced = new Map();
		this.instancedKeys = new Map();
		// Automatic instancing (#1890): the run of opaque draws held until the
		// next flush
		this.meshRun = new MeshRun();
		// ground-shadow families, keyed by record shape like `instancedKeys`
		// — the module is shared, the instance buffer's stride is not
		this.shadowFamilyKeys = new Map();
	}

	/**
	 * The instanced variant options for this tier (unlit by default) — where
	 * its instance attributes start and how its vertex stage places them.
	 * @ignore
	 * @internal
	 */
	instancedVariant() {
		return UNLIT_INSTANCED;
	}

	/**
	 * The pipeline-cache family for a given record layout, registered on
	 * first use.
	 *
	 * WGSL has no preprocessor, so the variant is a module DERIVED from this
	 * tier's ordinary source (see `buildInstancedMeshWGSL`) rather than the
	 * same text compiled with different defines. Its vertex layout is two
	 * groups: this batcher's geometry layout, plus the instance records
	 * stepping once per instance.
	 * @param {object} layout - the instance record layout
	 * @returns {string} the family key
	 * @ignore
	 * @internal
	 */
	instancedFamilyFor(layout) {
		const key = (layout.hasColor ? 1 : 0) | (layout.hasData ? 2 : 0);
		let familyKey = this.instancedKeys.get(key);
		if (familyKey !== undefined) {
			return familyKey;
		}
		const cache = this.renderer.pipelineCache;
		const variant = this.instancedVariant();
		const source = buildInstancedMeshWGSL(this.shaderSource(), {
			...variant,
			hasColor: layout.hasColor,
			hasData: layout.hasData,
		});
		const layoutKey = `${this.vertexLayoutKey}Instanced${key}`;
		cache.registerVertexLayout(layoutKey, [
			{
				stride: this.stride,
				attributes: this.attributes,
			},
			{
				stride: layout.stride,
				stepMode: "instance",
				attributes: instanceAttributes(layout, variant.baseLocation),
			},
		]);
		familyKey = cache.registerShader(source, {
			bindGroupLayouts: this.bindGroupLayoutList(cache),
			vertexLayoutKey: layoutKey,
			label: `melonJS ${layoutKey} shader`,
		});
		this.instancedKeys.set(key, familyKey);
		return familyKey;
	}

	/**
	 * Set every per-draw axis of the mesh pipeline state at once, so no draw
	 * inherits one from the draw before it. Each takes `undefined` for its
	 * default: the pipeline key grows a suffix only for a value that differs
	 * from it, so an ordinary draw keeps the pipeline it always had.
	 * @param {boolean|undefined} depthWrite - `false` for a blended draw
	 * @param {boolean|undefined} depthTest - `false` for `Mesh#depthTest`
	 * off, in the transparent pass
	 * @param {boolean|undefined} overlay - `true` for an overlay's depth bias
	 * (`Mesh#overlay`), in the transparent pass
	 * @ignore
	 * @internal
	 */
	setDrawAxes(depthWrite, depthTest, overlay) {
		const state = this.meshState;
		state.depthWrite = depthWrite;
		state.depthTest = depthTest;
		state.overlay = overlay;
		// fog is a pipeline axis too, and follows the camera drawing
		state.fog = this.renderer._fog3d != null ? true : undefined;
	}

	/**
	 * Get (creating on first use) the GPU instance buffer for one mesh, with
	 * its dirty span already uploaded.
	 * @param {InstancedMesh} mesh - the mesh being drawn
	 * @returns {WebGPUInstanceBuffer} the up-to-date buffer
	 * @ignore
	 * @internal
	 */
	instanceBufferFor(mesh) {
		let buffer = this.instanced.get(mesh);
		if (buffer === undefined) {
			buffer = new WebGPUInstanceBuffer(this.renderer);
			this.instanced.set(mesh, buffer);
		}
		const plan = mesh.instanceUpload(buffer.uploadedRevision ?? -1);
		if (plan.full) {
			// this buffer missed edits the span no longer describes
			buffer.capacity = 0;
		}
		buffer.upload(
			mesh.instanceBuffer,
			plan.first,
			plan.count,
			mesh.instanceCount * mesh.instanceLayout.stride,
		);
		buffer.uploadedRevision = plan.revision;
		mesh.clearInstanceDirty();
		return buffer;
	}

	/**
	 * Draw every visible instance of a mesh in one recorded call.
	 * @param {InstancedMesh} mesh - the mesh to draw
	 * @param {Matrix3d} modelMatrix - where the group sits in the world
	 * @param {number} tint - tint colour in UINT32 (argb) format
	 * @ignore
	 * @internal
	 */
	drawInstancedMesh(mesh, modelMatrix, tint) {
		const count = mesh.visibleInstanceCount;
		if (count === 0) {
			return;
		}
		// anything queued must land first, or this draw would reorder ahead
		this.flush();

		this.updatePassState();
		// on the split path every range resolves its own binding below, so
		// resolving the mesh-level one here would reserve a texture unit (and
		// possibly run a first-use upload plus mip generation) for a binding
		// that is immediately overwritten
		if (mesh.textureGroups === undefined) {
			this.applyMeshMaterial(mesh);
		}
		this.setPlacementUniforms(modelMatrix, tint, mesh);

		const renderer = this.renderer;
		// A custom mesh shader is not hosted on the instanced path: the
		// instanced families own their vertex layout (geometry group +
		// per-instance group at pinned locations), which a custom module does
		// not declare. Same limitation as the WebGL backend, warned the same
		// way, so the two agree rather than one silently ignoring it.
		if (this.customShader != null) {
			warnOnce(
				"melonJS: a custom shader cannot be hosted on an InstancedMesh — the mesh draws with the built-in instanced shading",
			);
		}
		const pass = renderer.ensurePass();
		const geometry = this.retainedGeometryFor(mesh);
		const instances = this.instanceBufferFor(mesh);

		// see the WebGL batcher: an instanced mesh is routed into the
		// transparent pass by the same predicate, so it replays by the same
		// rules — its own blend mode, depth test on, depth writes off
		const blend = renderer._replayBlend ?? null;
		const blended = blend !== null;
		this.setDrawAxes(
			blended ? false : undefined,
			mesh.depthTest === false ? false : undefined,
			blended && mesh.overlay === true ? true : undefined,
		);
		const pipeline = renderer.pipelineCache.get(
			this.instancedFamilyFor(mesh.instanceLayout),
			"triangle-list",
			blend ?? "none",
			blended ? true : renderer.premultipliedAlpha,
			renderer.stencilMode,
			this.meshState,
		);
		if (pipeline !== renderer.currentPipeline) {
			pass.setPipeline(pipeline);
			renderer.currentPipeline = pipeline;
		}
		const frame = renderer.currentFrameBinding;
		pass.setBindGroup(0, frame.bindGroup, [frame.dynamicOffset]);
		this.bindLights(pass);
		pass.setBindGroup(
			3,
			this.uniformBinding.bindGroup,
			this.uniformBinding.offsets,
		);
		pass.setVertexBuffer(0, geometry.vertexBuffer);
		pass.setVertexBuffer(1, instances.buffer);
		pass.setIndexBuffer(geometry.indexBuffer, geometry.indexFormat);
		const slices = mesh.textureGroups;
		if (slices === undefined) {
			pass.setBindGroup(1, this.currentMaterial);
			pass.drawIndexed(geometry.indexCount, count);
		} else {
			// a multi-material prototype: every instance draws the same split
			// (#1573), so each range is one instanced draw over the whole set
			for (let i = 0; i < slices.length; i++) {
				this.applyMeshMaterial(mesh, slices[i].texture, slices[i].normalMap);
				pass.setBindGroup(1, this.currentMaterial);
				pass.drawIndexed(slices[i].count, count, slices[i].start);
			}
		}

		// stamp both halves: an edit later this frame must go to fresh buffers
		geometry.lastDrawnFrameId = renderer.frameId;
		instances.lastDrawnFrameId = renderer.frameId;
	}

	/**
	 * The instanced ground-shadow family (#1515), registered on first use.
	 *
	 * ONE family, not one per record layout: the module reads only the three
	 * transform rows, so `hasColor` / `hasData` make no difference — and the
	 * vertex layout declares only those rows, leaving the instance buffer's
	 * stride and offsets exactly as the mesh pass uses them.
	 * @param {object} layout - the mesh's instance record layout
	 * @returns {string} the pipeline family key
	 * @ignore
	 * @internal
	 */
	instancedShadowFamily(layout) {
		// Keyed by the record shape, exactly as `instancedFamilyFor` is, and
		// for a sharper reason: the shadow reads only the three transform
		// rows, so ONE module serves every layout — but the instance buffer's
		// `arrayStride` is baked into the vertex layout, and it is 48 / 64 / 80
		// bytes depending on which optional slots the records carry. Caching a
		// single family would hand the second scatter the first one's stride
		// and its blobs would land at garbage positions.
		const key = (layout.hasColor ? 1 : 0) | (layout.hasData ? 2 : 0);
		let familyKey = this.shadowFamilyKeys.get(key);
		if (familyKey !== undefined) {
			return familyKey;
		}
		const cache = this.renderer.pipelineCache;
		const layoutKey = `${this.vertexLayoutKey}InstancedShadow${key}`;
		cache.registerVertexLayout(layoutKey, [
			{
				stride: this.stride,
				// TRIMMED to position / region / colour, at the original stride
				// so the offsets still land. The lit tier carries `aNormal` at
				// location 3, which is where the instance rows start — declaring
				// the full layout collides with them and the pipeline is
				// rejected outright ("shader location used more than once"). A
				// flat blob has no use for a normal, so dropping it is also what
				// lets ONE module serve both tiers.
				attributes: this.attributes.slice(0, 3),
			},
			{
				stride: layout.stride,
				stepMode: "instance",
				// the three rows only — the shadow reads no colour, no data
				attributes: instanceAttributes(layout, 3).slice(0, 3),
			},
		]);
		familyKey = cache.registerShader(meshShadowInstancedWGSL, {
			bindGroupLayouts: this.bindGroupLayoutList(cache),
			vertexLayoutKey: layoutKey,
			label: `melonJS instanced mesh shadow ${key}`,
		});
		this.shadowFamilyKeys.set(key, familyKey);
		return familyKey;
	}

	/**
	 * Record one flat blob per instance, in a single call, over the same
	 * instance buffer the mesh itself drew from (#1515).
	 * @param {InstancedMesh} mesh - the mesh casting the shadows
	 * @param {Matrix3d} shadowMatrix - the group matrix flattened onto the ground
	 * @param {number} tint - tint colour in UINT32 (argb) format
	 * @param {object} quad - the shared shadow quad
	 * @param {Float32Array} [params] - the values the blobs are built from
	 * (see `InstancedMesh#_drawInstancedGroundShadow`)
	 * @ignore
	 * @internal
	 */
	drawInstancedShadow(
		mesh,
		shadowMatrix,
		tint,
		quad,
		params = mesh._shadowParams,
	) {
		const count = mesh.visibleInstanceCount;
		if (count === 0) {
			return;
		}
		this.flush();
		this.updatePassState();
		this.applyMeshMaterial(quad);
		// what the set shares, from which each blob is built
		this.setPlacementUniforms(shadowMatrix, tint, quad, params);

		// Cull state is a PIPELINE axis here, and `meshState.cullMode` /
		// `frontFace` are written only by `WebGPURenderer.drawMesh` — which this
		// path bypasses. Left alone the blob inherits whatever the last ordinary
		// mesh set, and since the shadow matrix's horizontal block has negative
		// determinant under the glTF bridge, an inherited `"back"` can cull the
		// blobs outright. A ground quad is seen from above and, on a mirrored
		// bridge, from whichever side the winding lands on — never cull it.
		this.meshState.cullMode = "none";
		this.meshState.frontFace = "ccw";

		const renderer = this.renderer;
		const pass = renderer.ensurePass();
		const quadGeometry = this.retainedGeometryFor(quad);
		const instances = this.instanceBufferFor(mesh);

		// blended, and no depth write: overlapping blobs blend rather than
		// fight under LEQUAL. Depth tested, and not biased, whatever the
		// entry before it asked for
		this.setDrawAxes(false, undefined, undefined);
		const pipeline = renderer.pipelineCache.get(
			this.instancedShadowFamily(mesh.instanceLayout),
			"triangle-list",
			"normal",
			renderer.premultipliedAlpha,
			renderer.stencilMode,
			this.meshState,
		);
		this.meshState.depthWrite = undefined;
		if (pipeline !== renderer.currentPipeline) {
			pass.setPipeline(pipeline);
			renderer.currentPipeline = pipeline;
		}
		const frame = renderer.currentFrameBinding;
		pass.setBindGroup(0, frame.bindGroup, [frame.dynamicOffset]);
		pass.setBindGroup(1, this.currentMaterial);
		this.bindLights(pass);
		pass.setBindGroup(
			3,
			this.uniformBinding.bindGroup,
			this.uniformBinding.offsets,
		);
		pass.setVertexBuffer(0, quadGeometry.vertexBuffer);
		pass.setVertexBuffer(1, instances.buffer);
		pass.setIndexBuffer(quadGeometry.indexBuffer, quadGeometry.indexFormat);
		pass.drawIndexed(quadGeometry.indexCount, count);

		quadGeometry.lastDrawnFrameId = renderer.frameId;
		instances.lastDrawnFrameId = renderer.frameId;
	}

	/**
	 * Release the instance buffer held for one mesh, if any.
	 * @param {object} mesh - the mesh whose instance records should be freed
	 * @ignore
	 * @internal
	 */
	releaseInstanced(mesh) {
		const buffer = this.instanced?.get(mesh);
		if (buffer !== undefined) {
			buffer.destroy();
			this.instanced.delete(mesh);
		}
	}

	/**
	 * Release every instance buffer this batcher holds.
	 * @ignore
	 * @internal
	 */
	releaseAllInstanced() {
		this.instanced?.forEach((buffer) => {
			buffer.destroy();
		});
		this.instanced?.clear();
		// held draws go with it
		this.meshRun?.clear();
	}

	/**
	 * the first-init settings — the lit subclass overrides the key and
	 * appends its normal attribute
	 * @ignore
	 * @internal
	 */
	defaultSettings() {
		return {
			shaderKey: "mesh",
			topology: "triangle-list",
			attributes: this.attributeLayout(),
		};
	}

	/**
	 * the WGSL module text of this family
	 * @ignore
	 * @internal
	 */
	shaderSource() {
		return meshWGSL;
	}

	/**
	 * The vertex attribute layout — identical to the WebGL mesh batcher's:
	 * `aVertex` (3) + `aRegion` (2) + `aColor` (4 floats, deliberately not
	 * unorm8x4 — the layout is shared with GL, where float colors dodge
	 * NaN-pattern canonicalization on Metal-backed drivers) = 9 floats.
	 * @ignore
	 * @internal
	 */
	attributeLayout() {
		return [
			{
				name: "aVertex",
				format: "float32x3",
				offset: 0 * Float32Array.BYTES_PER_ELEMENT,
			},
			{
				name: "aRegion",
				format: "float32x2",
				offset: 3 * Float32Array.BYTES_PER_ELEMENT,
			},
			{
				name: "aColor",
				format: "float32x4",
				offset: 5 * Float32Array.BYTES_PER_ELEMENT,
			},
		];
	}

	/**
	 * the shape signature keying the group-3 layout in the pipeline cache
	 * @ignore
	 * @internal
	 */
	uniformSignature() {
		return `mesh:u${MESH_UNIFORM_SIZE}`;
	}

	/**
	 * The group-3 layout when a `ShaderEffect` is hosted on the mesh (#1658).
	 *
	 * `uMesh` keeps binding 0 — the spliced module is the engine's own mesh
	 * shader and still declares it there — and the effect's own uniform block
	 * takes binding 1, its texture/sampler pairs following at their declared
	 * bindings shifted by the same one. That shift is why the body is rewritten
	 * rather than pasted: a quad effect declares its block at
	 * `@group(3) @binding(0)`, which is exactly where `uMesh` lives.
	 * @param {object} effect - the hosted effect
	 * @returns {GPUBindGroupLayout} the combined layout
	 * @ignore
	 * @internal
	 */
	hostedEffectLayout(effect) {
		const realization = effect.wgslRealization;
		const entries = [
			{
				binding: 0,
				visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
				buffer: {
					type: "uniform",
					hasDynamicOffset: true,
					minBindingSize: MESH_UNIFORM_SIZE,
				},
			},
		];
		let signature = `${this.uniformSignature()}|fx${realization.structSize}`;
		if (realization.structSize > 0) {
			entries.push({
				binding: 1,
				visibility: GPUShaderStage.FRAGMENT,
				buffer: {
					type: "uniform",
					hasDynamicOffset: true,
					minBindingSize: realization.structSize,
				},
			});
		}
		// no texture entries: a body declaring its own samplers is refused
		// before it ever gets here (see `meshHostingBlocker`)
		return this.renderer.pipelineCache.getEffectLayout(signature, entries);
	}

	/**
	 * Build the group-3 binding for a draw that hosts an effect: `uMesh`
	 * plus a fresh snapshot of the effect's uniform mirror, plus its
	 * textures.
	 * @param {GPUDevice} device - the device
	 * @param {object} renderer - the owning renderer
	 * @param {object} effect - the hosted effect
	 * @param {object} meshRegion - the arena region already holding `uMesh`
	 * @returns {{bindGroup: GPUBindGroup, offsets: number[]}} the binding
	 * @ignore
	 * @internal
	 */
	bindHostedEffect(device, renderer, effect, meshRegion) {
		const realization = effect.wgslRealization;
		const entries = [
			{
				binding: 0,
				resource: { buffer: meshRegion.buffer, size: MESH_UNIFORM_SIZE },
			},
		];
		const offsets = [meshRegion.offset];
		if (realization.structSize > 0) {
			const region = renderer.effectUniformArena.alloc(
				realization.structSize,
				device.limits.minUniformBufferOffsetAlignment,
			);
			device.queue.writeBuffer(
				region.buffer,
				region.offset,
				realization.cpu,
				0,
				realization.structSize,
			);
			entries.push({
				binding: 1,
				resource: { buffer: region.buffer, size: realization.structSize },
			});
			offsets.push(region.offset);
		}
		// Cached exactly like the plain path, and for the same reason: both
		// bindings are `hasDynamicOffset`, so the group names the BUFFERS and
		// the per-draw byte offsets ride along at bind time. One group
		// therefore serves every draw from the same pair of arena pages, and
		// rebuilding it per draw was one driver allocation per hosted mesh per
		// frame for no difference in what was drawn.
		const effectBuffer = offsets.length > 1 ? entries[1].resource.buffer : null;
		let byEffectPage = this.effectBindGroups.get(meshRegion.buffer);
		if (byEffectPage === undefined) {
			byEffectPage = new Map();
			this.effectBindGroups.set(meshRegion.buffer, byEffectPage);
		}
		let byEffect = byEffectPage.get(effectBuffer);
		if (byEffect === undefined) {
			byEffect = new Map();
			byEffectPage.set(effectBuffer, byEffect);
		}
		let bindGroup = byEffect.get(effect._effectId);
		if (bindGroup === undefined) {
			bindGroup = device.createBindGroup({
				label: "melonJS mesh uniforms + hosted effect",
				layout: this.hostedEffectLayout(effect),
				entries,
			});
			byEffect.set(effect._effectId, bindGroup);
		}
		return { bindGroup, offsets };
	}

	/**
	 * The shader family for the next recorded draw: the built-in family,
	 * or the hosted custom module when `renderer.drawMesh` routed a
	 * WGSL-carrying {@link GLShader} here — registered lazily against
	 * THIS host's vertex layout and group list, so one instance serves
	 * the unlit and lit hosts as distinct families. An invalid module
	 * (failed async validation) falls back to the built-in family: the
	 * mesh keeps drawing, default-shaded — the ShaderEffect
	 * warn-and-degrade contract.
	 * @returns {string} the pipeline-cache family key
	 * @ignore
	 * @internal
	 */
	activeShaderKey() {
		const effect = this.hostedEffect;
		if (effect != null) {
			// a hosted ShaderEffect: register the spliced mesh module under
			// this host's vertex layout and (effect-extended) group list
			const cache = this.renderer.pipelineCache;
			if (this._effectKeys?.epoch !== cache.epoch) {
				this._effectKeys = { epoch: cache.epoch, keys: new Map() };
			}
			const host = `${this.vertexLayoutKey}|fx${effect._effectId}`;
			let key = this._effectKeys.keys.get(host);
			if (typeof key === "undefined") {
				key = cache.registerShader(
					effect.wgslRealization.meshModule(this.shaderSource()),
					{
						bindGroupLayouts: this.bindGroupLayoutList(cache),
						vertexLayoutKey: this.vertexLayoutKey,
						label: `melonJS ${this.vertexLayoutKey} + hosted effect`,
					},
				);
				this._effectKeys.keys.set(host, key);
			}
			return key;
		}
		const custom = this.customShader;
		if (custom === null) {
			return this.shaderKey;
		}
		// registerWGSL owns the epoch/validity bookkeeping (a fresh device
		// re-validates an invalidated module) and returns null while invalid
		const cache = this.renderer.pipelineCache;
		const key = custom.registerWGSL(
			cache,
			this.vertexLayoutKey,
			this.bindGroupLayoutList(cache),
			this.vertexLayoutKey,
		);
		return key ?? this.shaderKey;
	}

	/**
	 * the positional bind-group-layout list for this family — the lit
	 * subclass swaps the group-2 filler for its light-block layout
	 * @ignore
	 * @internal
	 */
	bindGroupLayoutList(cache) {
		return [
			cache.frameLayout,
			cache.meshMaterialLayout,
			cache.emptyLayout,
			this.perDrawLayout(),
		];
	}

	/**
	 * The group-3 layout for the draw being recorded: `uMesh` alone, or
	 * `uMesh` plus a hosted effect's own block.
	 *
	 * A single accessor on purpose. Every subclass builds its own positional
	 * layout list — the lit tier swaps group 2 for its light block — and when
	 * this choice was inlined into the base list only, the lit subclass kept
	 * handing over the plain layout while the module declared the effect's
	 * binding. The pipeline then failed to validate with "Binding doesn't
	 * exist", every frame drawing that mesh was dropped, and the scene
	 * flickered. Subclasses override the list; they must not re-decide this.
	 * @returns {GPUBindGroupLayout} the group-3 layout
	 * @ignore
	 * @internal
	 */
	perDrawLayout() {
		return this.hostedEffect != null
			? this.hostedEffectLayout(this.hostedEffect)
			: this.meshLayout;
	}

	/**
	 * Resolve the group-1 material for a mesh: its texture through the
	 * texture store, honouring the mesh's own `textureRepeat` wrap override
	 * (#1503 — sampler state per use, never a mutation of the shared
	 * per-image atlas). A material change with vertices pending flushes
	 * them under the previous binding.
	 * @param {object} mesh - the mesh whose material should be applied
	 * @param {TextureAtlas} [texture] - bind this texture instead of the mesh's
	 * own — how a multi-material model's per-material `map_Kd` reaches the
	 * sampler, one draw range at a time (#1573)
	 * @param {TextureAtlas} [normalMap] - bind this normal map instead of the
	 * mesh's own, the same way and for the same reason: `map_bump` is declared
	 * per material, so a multi-material model has no single mesh-level map to
	 * fall back on (#1574). The wrap override stays a property of the mesh,
	 * not of the material group.
	 * @ignore
	 * @internal
	 */
	applyMeshMaterial(mesh, texture = mesh.texture, normalMap = mesh.normalMap) {
		const renderer = this.renderer;
		const filter =
			typeof texture.filter === "string"
				? texture.filter
				: renderer.getDefaultTextureFilter();
		// Four bindings always. A mesh with no `map_d` binds its own diffuse
		// texture into the second pair as filler: the shader weights that
		// sample by `hasAlphaMap`, so the value is discarded, and reusing a
		// texture already resident costs no extra unit and no extra upload.
		const material = renderer.textureStore.getMeshBinding(
			texture,
			mesh.alphaMap ?? texture,
			normalMap ?? renderer.getFlatNormalAtlas(),
			mesh.metallicRoughnessMap ?? texture,
			{
				// the mesh's own wrap, or "repeat" while it carries a UV
				// transform (see `meshSamplerRepeat`)
				repeat: meshSamplerRepeat(mesh),
				// mesh textures sample a generated mip chain — trilinear
				// minification keeps distant geometry from shimmering, while
				// "nearest" opts out (crisp pixel-art models) and 2D consumers
				// of the same image stay lod-clamped to level 0
				mipmaps: filter === "linear",
			},
		);
		// a source that never became resident returns null — keep the previous
		// binding rather than recording a draw against nothing
		if (material !== null && material !== this.currentMaterial) {
			this.flush();
			this.currentMaterial = material;
		}
	}

	/**
	 * Snapshot the per-draw uniforms — placement (`model`, `view`), tint,
	 * and the mesh's material scalars (alpha cutoff, emissive) — into a
	 * fresh dynamic-offset region of the effect uniform arena. The draws
	 * recorded after this bind against exactly these bytes.
	 * @param {Matrix3d} modelMatrix - the mesh's own placement, or identity
	 *   when its vertices are already positioned
	 * @param {number} tint - tint colour in UINT32 (argb) format
	 * @param {object} mesh - the mesh (alphaCutoff / emissive source)
	 * @param {Float32Array} [shadow] - an instanced shadow's set values (see
	 * `InstancedMesh#_drawInstancedGroundShadow`), written over the material
	 * slots its module does not read
	 * @ignore
	 * @internal
	 */
	setPlacementUniforms(modelMatrix, tint, mesh, shadow) {
		const renderer = this.renderer;
		const device = this.device;
		const scratch = UNIFORM_SCRATCH;
		scratch.set(modelMatrix.val, 0);
		scratch.set(renderer.currentTransform.val, 16);
		writePackedColor(scratch, 32, tint);
		scratch[36] = mesh.alphaCutoff || 0;
		scratch[37] = 0;
		scratch[38] = 0;
		scratch[39] = 0;
		scratch[37] = mesh.alphaMap !== undefined ? 1 : 0;
		// "does any part of this mesh carry a normal map" — a group without one
		// binds the flat-normal filler, whose perturbation is the identity, so
		// one mesh-level flag stays correct across a mixed multi-material model
		scratch[38] = meshHasNormalMap(mesh) ? 1 : 0;
		const em = mesh.emissive;
		scratch[40] = em ? em[0] : 0;
		scratch[41] = em ? em[1] : 0;
		scratch[42] = em ? em[2] : 0;
		scratch[43] = 0;
		// specular: rgb = Ks, w = Ns. Gated on the exponent, not the colour —
		// `Ns` of 0 is the format's "no highlight" however bright `Ks` is.
		const shininess = mesh.shininess || 0;
		const ks = shininess > 0 ? mesh.specular : undefined;
		scratch[44] = ks ? ks[0] : 0;
		scratch[45] = ks ? ks[1] : 0;
		scratch[46] = ks ? ks[2] : 0;
		scratch[47] = shininess;
		// The camera's world position, which the specular half-vector needs.
		// The translation column of the view's INVERSE — see the WebGL twin for
		// why -Rᵀ·t was wrong once an ancestor carried a scale, and why this
		// inverts into a scratch rather than in place.
		const v = _INVERSE_VIEW.copy(renderer.currentTransform).invert().val;
		scratch[48] = v[12];
		scratch[49] = v[13];
		scratch[50] = v[14];
		// cel-shading bands, read by the lit shader (< 2 = smooth)
		scratch[51] = mesh?.toonBands || 0;

		// Distance fog, resolved by the camera drawing this frame.
		// `mesh.fog === false` exempts this object; with no fog installed every
		// float below stays zero, which is mode 0 — the shader returns the
		// colour untouched, so a scene without fog is unchanged.
		const fog = mesh?.fog === false ? null : renderer._fog3d;
		if (fog !== null && fog !== undefined) {
			scratch[52] = fog.color[0];
			scratch[53] = fog.color[1];
			scratch[54] = fog.color[2];
			scratch[55] = 0;
			scratch[56] = fog.mode;
			scratch[57] = fog.near;
			scratch[58] = fog.invRange;
			scratch[59] = fog.density;
			// xyz = the falloff folded into the world-up axis in VIEW space,
			// w = the pre-baked altitude term. Resolved on the camera, so the
			// height integral needs no world position — which the vertex stage
			// does not have once an ancestor container is folded into `view`.
			scratch[60] = fog.heightAxis[0];
			scratch[61] = fog.heightAxis[1];
			scratch[62] = fog.heightAxis[2];
			scratch[63] = fog.heightBase;
		} else {
			scratch[52] = 0;
			scratch[53] = 0;
			scratch[54] = 0;
			scratch[55] = 0;
			scratch[56] = 0;
			scratch[57] = 0;
			scratch[58] = 0;
			scratch[59] = 0;
			scratch[60] = 0;
			scratch[61] = 0;
			scratch[62] = 0;
			// neutral, not 0: this is a multiplier on the whole height factor
			scratch[63] = 1;
		}

		// the rim light, colour x strength, in the three free `w` slots (see
		// MESH_UNIFORM_SIZE); written last, over the zeros the fog and
		// emissive writes above leave there
		const rim =
			typeof mesh?._rimInto === "function"
				? mesh._rimInto(RIM_SCRATCH)
				: RIM_SCRATCH.fill(0);
		scratch[39] = rim[0];
		scratch[43] = rim[1];
		scratch[55] = rim[2];

		// the UV transform, as the difference from the identity: all zeros
		// for a mesh that sets none (a ground-shadow quad has no fields at
		// all), which the shader reads as the coordinates untouched
		const uv = meshUVTransformInto(mesh, UV_SCRATCH);
		scratch[64] = uv[0];
		scratch[65] = uv[1];
		scratch[66] = uv[2];
		scratch[67] = uv[3];
		scratch[68] = uv[4];
		scratch[69] = uv[5];
		// the sign the normal map's green is read with (OpenGL-style -1 by
		// default, DirectX-style 1 under `normalMapInvertY`)
		scratch[70] = meshNormalMapY(mesh);
		scratch[71] = 0;
		// the texture projection (`uvMapping`): all zeros, mode 0, for a mesh
		// using its own coordinates
		const map = meshUVMappingInto(mesh, UV_MAPPING_SCRATCH);
		scratch[72] = map[0];
		scratch[73] = map[1];
		scratch[74] = map[2];
		scratch[75] = map[3];
		// the surface (Mesh#metallic / #roughness), and the camera's sky
		// (Camera3d#setSky): read by the lit shader alone
		scratch[76] = meshMetallic(mesh);
		scratch[77] = meshRoughness(mesh);
		// 1 when the metallic-roughness pair is a real map, not filler
		scratch[78] = mesh.metallicRoughnessMap !== undefined ? 1 : 0;
		scratch[79] = 0;
		const sky = renderer._sky3d;
		scratch[80] = sky ? sky.intensity : 0;
		scratch[81] = sky ? sky.rotation : 0;
		scratch[82] = sky ? sky.maxLod : 0;
		scratch[83] = sky && mesh?._skyBackdrop === true ? 1 : 0;

		// an instanced shadow's set values, over the four material slots
		// (params, emissive, specular, eye) its module reads them from
		if (shadow !== undefined) {
			scratch.set(shadow, 36);
		}

		const region = renderer.effectUniformArena.alloc(
			MESH_UNIFORM_SIZE,
			device.limits.minUniformBufferOffsetAlignment,
		);
		device.queue.writeBuffer(
			region.buffer,
			region.offset,
			scratch.buffer,
			0,
			MESH_UNIFORM_SIZE,
		);
		const effect = this.hostedEffect;
		if (effect !== null && effect !== undefined) {
			// A hosted ShaderEffect rides the SAME group as `uMesh`: WebGPU
			// caps a pipeline at four bind groups and all four are already
			// spoken for (frame / material / lights / per-draw), so the
			// effect's own block takes binding 1 here and its textures follow.
			//
			// Snapshotted per bind for the same reason `uMesh` is:
			// `queue.writeBuffer` data lands before EVERY draw recorded in the
			// frame, so two meshes sharing one effect with different uniform
			// values must each get their own bytes.
			this.uniformBinding = this.bindHostedEffect(
				device,
				renderer,
				effect,
				region,
			);
			return;
		}
		let bindGroup = this.uniformBindGroups.get(region.buffer);
		if (typeof bindGroup === "undefined") {
			bindGroup = device.createBindGroup({
				label: "melonJS mesh uniforms",
				layout: this.meshLayout,
				entries: [
					{
						binding: 0,
						resource: { buffer: region.buffer, size: MESH_UNIFORM_SIZE },
					},
				],
			});
			this.uniformBindGroups.set(region.buffer, bindGroup);
		}
		this.uniformBinding = { bindGroup, offsets: [region.offset] };
	}

	/**
	 * Write one vertex into the staging buffer. The base (unlit) layout is
	 * `x, y, z, u, v, color` — subclasses override to append per-vertex
	 * data matching their attribute layout.
	 * @ignore
	 * @internal
	 */
	pushVertex(vertexData, x, y, z, u, v, color, _mesh, _i3) {
		vertexData.pushMesh(x, y, z, u, v, color);
	}

	/**
	 * Add a textured mesh to the batch (the accumulated path: vertices
	 * already CPU-projected, identity model matrix). Chunks triangles
	 * across flushes through the shared versioned-remap dedup, exactly
	 * like the WebGL batcher. Multi-material vertex colors ride `aColor`;
	 * the runtime tint stays a uniform.
	 * @param {object} mesh - a Mesh with vertices, uvs, indices, texture
	 * @param {number} tint - tint color in UINT32 (argb) format
	 */
	addMesh(mesh, tint) {
		// held draws came first, and draw with uniforms of their own: they
		// land before this mesh sets its own (#1890)
		if (this.meshRun.length > 0) {
			this.flush();
		}
		this.updatePassState();

		const slices = mesh.textureGroups;
		if (slices === undefined) {
			this.applyMeshMaterial(mesh);
			this.setPlacementUniforms(IDENTITY_MATRIX, tint, mesh);
			this.accumulateRange(mesh, 0, mesh.indices.length);
			return;
		}
		// Multi-material with per-material textures (#1573): one accumulation
		// pass per range. `applyMeshMaterial` flushes on a material change, so
		// the previous range's vertices are recorded under the binding they
		// were accumulated for — and the uniforms are re-armed after that
		// flush, never before it.
		for (let i = 0; i < slices.length; i++) {
			this.applyMeshMaterial(mesh, slices[i].texture, slices[i].normalMap);
			this.setPlacementUniforms(IDENTITY_MATRIX, tint, mesh);
			this.accumulateRange(mesh, slices[i].start, slices[i].count);
		}
	}

	/**
	 * Accumulate one index range of a mesh into the batch, chunking triangles
	 * across flushes as the vertex / index staging arrays fill.
	 * @param {object} mesh - a Mesh with vertices, uvs, indices, texture
	 * @param {number} from - first index to accumulate
	 * @param {number} length - how many indices to accumulate
	 * @ignore
	 * @internal
	 */
	accumulateRange(mesh, from, length) {
		const vertices = mesh.vertices;
		const uvs = mesh.uvs;
		const indices = mesh.indices;
		const vertexColors = mesh.vertexColors;
		const until = from + length;

		const maxVerts = this.vertexData.maxVertex;
		const maxIndices = this.indexData.length;

		ensureRemapCapacity(mesh.vertexCount);

		let triIdx = from;
		while (triIdx < until) {
			const vertexData = this.vertexData;
			const availVerts = maxVerts - vertexData.vertexCount;
			const availIndices = maxIndices - this.indexCount;
			// each triangle needs at most 3 new vertices and 3 indices
			const maxTris = Math.min(
				Math.floor(availVerts / 3),
				Math.floor(availIndices / 3),
			);

			if (maxTris === 0) {
				this.flush();
				continue;
			}

			const endIdx = Math.min(triIdx + maxTris * 3, until);

			const baseOffset = vertexData.vertexCount;
			const chunkIndices = beginChunk();
			let localCount = 0;

			for (let j = triIdx; j < endIdx; j++) {
				const origIdx = indices[j];
				let localIdx = remapIndex(origIdx);
				if (localIdx === -1) {
					localIdx = localCount++;
					assignIndex(origIdx, localIdx);

					const i3 = origIdx * 3;
					const i2 = origIdx * 2;
					const vertColor = vertexColors ? vertexColors[origIdx] : 0xffffffff;
					this.pushVertex(
						vertexData,
						vertices[i3],
						vertices[i3 + 1],
						vertices[i3 + 2],
						uvs[i2],
						uvs[i2 + 1],
						vertColor,
						mesh,
						i3,
					);
				}
				chunkIndices.push(baseOffset + localIdx);
			}

			// append the chunk's absolute indices to the staging array
			let o = this.indexCount;
			for (let i = 0; i < chunkIndices.length; i++) {
				this.indexData[o++] = chunkIndices[i];
			}
			this.indexCount = o;
			triIdx = endIdx;
		}
	}

	/**
	 * Record the pending mesh vertices as one indexed draw: vertex bytes
	 * into the vertex arena, index bytes into the index arena, pipeline
	 * from the mesh family with the depth/cull axes, and no blending unless
	 * the mesh is `transparent` (the GL mesh mode disables BLEND).
	 * @override
	 */
	flush() {
		if (
			this.meshRun !== undefined &&
			this.meshRun.length > 0 &&
			this._drawingRun !== true
		) {
			this.drawRun();
		}
		this._flushVertices();
	}

	/**
	 * Draw what is accumulated on the dynamic path (not the held run).
	 * @ignore
	 * @internal
	 */
	_flushVertices() {
		const vertexData = this.vertexData;
		const vertexCount = vertexData.vertexCount;
		const indexCount = this.indexCount;
		if (vertexCount === 0 || indexCount === 0) {
			return;
		}
		const renderer = this.renderer;
		const device = this.device;
		const pass = renderer.ensurePass();

		const byteLength = vertexCount * this.stride;
		const vertexRegion = renderer.vertexArena.alloc(byteLength);
		device.queue.writeBuffer(
			vertexRegion.buffer,
			vertexRegion.offset,
			vertexData.toUint8(),
			0,
			byteLength,
		);

		const indexBytes = indexCount * 4;
		const indexRegion = renderer.indexArena.alloc(indexBytes);
		device.queue.writeBuffer(
			indexRegion.buffer,
			indexRegion.offset,
			this.indexData.buffer,
			0,
			indexBytes,
		);

		// opaque, unless `drawMesh` said this one is blended. Set for every
		// draw, so none inherits the state of the one before
		const blend = this.flatBlend;
		const blended = blend !== null;
		this.setDrawAxes(
			blended ? false : undefined,
			blended && this.flatDepthTest === false ? false : undefined,
			undefined,
		);
		const pipeline = renderer.pipelineCache.get(
			this.activeShaderKey(),
			"triangle-list",
			blend ?? "none",
			// the mesh shaders premultiply what they output
			blended ? true : renderer.premultipliedAlpha,
			renderer.stencilMode,
			this.meshState,
		);
		if (pipeline !== renderer.currentPipeline) {
			pass.setPipeline(pipeline);
			renderer.currentPipeline = pipeline;
		}
		const frame = renderer.currentFrameBinding;
		pass.setBindGroup(0, frame.bindGroup, [frame.dynamicOffset]);
		pass.setBindGroup(1, this.currentMaterial);
		this.bindLights(pass);
		pass.setBindGroup(
			3,
			this.uniformBinding.bindGroup,
			this.uniformBinding.offsets,
		);
		pass.setVertexBuffer(
			0,
			vertexRegion.buffer,
			vertexRegion.offset,
			byteLength,
		);
		pass.setIndexBuffer(
			indexRegion.buffer,
			"uint32",
			indexRegion.offset,
			indexBytes,
		);
		pass.drawIndexed(indexCount);

		vertexData.clear();
		this.indexCount = 0;
	}

	/**
	 * bind group 2 — the unlit family interposes the shared empty group;
	 * the lit subclass overrides with its light block
	 * @ignore
	 * @internal
	 */
	bindLights(pass) {
		pass.setBindGroup(2, this.renderer.pipelineCache.emptyBindGroup);
	}

	/**
	 * Write one mesh's model-space geometry into `out` in this batcher's
	 * vertex layout, returning how many floats were written — the shared
	 * neutral builder (`gpu/meshvertex.ts`), one copy for both backends.
	 * @param {object} mesh - the mesh to read geometry from
	 * @param {Float32Array} out - destination scratch
	 * @returns {number} number of floats written
	 * @ignore
	 * @internal
	 */
	buildRetainedVertexData(mesh, out) {
		return buildMeshVertexData(mesh, out, this.vertexSize);
	}

	/**
	 * Get this mesh's retained geometry, building or refreshing it when
	 * the mesh's geometry version has moved on. A mesh never edited shares
	 * one copy with every mesh of the same geometry (see
	 * `gpu/retainedgeometry.js`).
	 * @param {object} mesh - the mesh whose geometry is wanted
	 * @returns {WebGPURetainedGeometry} up-to-date geometry for the mesh
	 * @ignore
	 * @internal
	 */
	retainedGeometryFor(mesh) {
		return retainedGeometryFor(this, mesh);
	}

	/**
	 * A new, empty retained geometry for this batcher's device.
	 * @returns {WebGPURetainedGeometry} the geometry, not yet uploaded
	 * @ignore
	 * @internal
	 */
	createRetainedGeometry() {
		return new WebGPURetainedGeometry(this.renderer);
	}

	/**
	 * Draw a mesh from its retained geometry: bind the persistent buffers
	 * and record one indexed draw, with placement supplied entirely by the
	 * per-draw uniform snapshot. Unlike {@link WebGPUMeshBatcher#addMesh}
	 * this accumulates nothing and never chunks — the whole mesh is one
	 * draw regardless of size, except for a multi-material model whose
	 * materials carry different diffuse textures: that records one indexed
	 * range per entry in {@link Mesh#textureGroups} (#1573), over the same
	 * buffers, with only the group-1 material binding moving between them.
	 * @param {object} mesh - the mesh to draw
	 * @param {Matrix3d} modelMatrix - where the mesh sits in the world
	 * @param {number} tint - tint colour in UINT32 (argb) format
	 * @ignore
	 * @internal
	 */
	drawRetainedMesh(mesh, modelMatrix, tint) {
		if (this.canHold(mesh)) {
			// what is queued lands first; the draw itself waits for the run
			this._flushVertices();
			this.meshRun.hold(
				mesh,
				modelMatrix,
				this.renderer.currentTransform,
				tint,
				this.retainedGeometryFor(mesh),
			);
			return;
		}
		// anything queued must land first, held draws included, or this
		// draw would reorder ahead of it
		this.flush();
		this._drawRetainedNow(mesh, modelMatrix, tint);
	}

	/**
	 * Whether a retained draw can wait in the run for others to share an
	 * instanced draw with (#1890): see {@link canHoldMesh}, and drawn with
	 * the built-in shading (no custom shader, no hosted effect).
	 * @param {object} mesh - the mesh
	 * @returns {boolean} whether to hold it
	 * @ignore
	 * @internal
	 */
	canHold(mesh) {
		return (
			this.customShader == null &&
			this.hostedEffect == null &&
			canHoldMesh(this.renderer, mesh)
		);
	}

	/**
	 * Draw the held run: each group of draws sharing a geometry, a view and
	 * a material as one instanced draw, and a draw alone as it always was.
	 * What the renderer set up for whatever is flushing the run (the hosted
	 * shader, the culling axes, the transform) is put back afterwards.
	 * @ignore
	 * @internal
	 */
	drawRun() {
		const run = this.meshRun;
		const renderer = this.renderer;
		const state = this.meshState;
		this._drawingRun = true;
		const savedCustom = this.customShader;
		const savedEffect = this.hostedEffect;
		const savedCull = state.cullMode;
		const savedFront = state.frontFace;
		_SAVED_TRANSFORM.copy(renderer.currentTransform);
		this.customShader = null;
		this.hostedEffect = null;
		try {
			const groups = run.groups();
			for (let i = 0; i < groups.length; i++) {
				this.drawGroup(groups[i].entries, groups[i].count);
			}
		} finally {
			run.clear();
			renderer.currentTransform.copy(_SAVED_TRANSFORM);
			this.customShader = savedCustom;
			this.hostedEffect = savedEffect;
			state.cullMode = savedCull;
			state.frontFace = savedFront;
			this._drawingRun = false;
		}
	}

	/**
	 * Draw one group of held draws.
	 * @param {object[]} entries - the held draws, `count` of them used
	 * @param {number} count - how many
	 * @ignore
	 * @internal
	 */
	drawGroup(entries, count) {
		const leader = entries[0];
		const mesh = leader.mesh;
		// culled as `WebGPURenderer.drawMesh` culls a retained mesh draw
		const culling = mesh.cullBackFaces === true;
		this.meshState.cullMode = culling ? "back" : "none";
		this.meshState.frontFace =
			culling && mesh.rightHanded !== true ? "cw" : "ccw";
		// under the transform it was held with, and its texture projection flag
		this.renderer.currentTransform.copy(leader.view);
		const mapping = mesh._mappingActive;
		mesh._mappingActive = leader.mapping;
		try {
			// as many records per draw as one vertex arena page holds
			const chunk = Math.max(
				1,
				Math.floor(this.renderer.vertexArena.pageSize / GROUP_LAYOUT.stride),
			);
			for (let first = 0; first < count; first += chunk) {
				const n = Math.min(chunk, count - first);
				if (n === 1) {
					// alone: exactly the draw it would have been
					const entry = entries[first];
					this._drawRetainedNow(entry.mesh, entry.model, entry.tint);
				} else {
					this._drawGroupChunk(entries, first, n);
				}
			}
		} finally {
			mesh._mappingActive = mapping;
		}
	}

	/**
	 * One instanced draw for `n` held draws from `first`, their records
	 * written to the frame's vertex arena: a region of its own per draw, as
	 * the queue law needs (a buffer written twice in a frame would show the
	 * last write in every draw).
	 * @param {object[]} entries - the held draws
	 * @param {number} first - the first of them
	 * @param {number} n - how many
	 * @ignore
	 * @internal
	 */
	_drawGroupChunk(entries, first, n) {
		const renderer = this.renderer;
		const leader = entries[first];
		const mesh = leader.mesh;
		this.updatePassState();
		this.applyMeshMaterial(mesh);
		// placed and tinted per instance: the group itself is neither
		this.setPlacementUniforms(GROUP_MODEL, 0xffffffff, mesh);

		const data = this.meshRun.records(entries, first, n);
		const bytes = n * GROUP_LAYOUT.stride;
		const region = renderer.vertexArena.alloc(bytes);
		this.device.queue.writeBuffer(
			region.buffer,
			region.offset,
			data.buffer,
			data.byteOffset,
			bytes,
		);

		const pass = renderer.ensurePass();
		const geometry = leader.geometry;
		this.setDrawAxes(undefined, undefined, undefined);
		const pipeline = renderer.pipelineCache.get(
			this.instancedFamilyFor(GROUP_LAYOUT),
			"triangle-list",
			"none",
			renderer.premultipliedAlpha,
			renderer.stencilMode,
			this.meshState,
		);
		if (pipeline !== renderer.currentPipeline) {
			pass.setPipeline(pipeline);
			renderer.currentPipeline = pipeline;
		}
		const frame = renderer.currentFrameBinding;
		pass.setBindGroup(0, frame.bindGroup, [frame.dynamicOffset]);
		this.bindLights(pass);
		pass.setBindGroup(
			3,
			this.uniformBinding.bindGroup,
			this.uniformBinding.offsets,
		);
		pass.setVertexBuffer(0, geometry.vertexBuffer);
		pass.setVertexBuffer(1, region.buffer, region.offset, bytes);
		pass.setIndexBuffer(geometry.indexBuffer, geometry.indexFormat);
		pass.setBindGroup(1, this.currentMaterial);
		pass.drawIndexed(geometry.indexCount, n);
		geometry.lastDrawnFrameId = renderer.frameId;
	}

	/**
	 * The retained draw itself, with nothing pending ahead of it.
	 * @param {object} mesh - the mesh to draw
	 * @param {Matrix3d} modelMatrix - where the mesh sits in the world
	 * @param {number} tint - tint colour in UINT32 (argb) format
	 * @ignore
	 * @internal
	 */
	_drawRetainedNow(mesh, modelMatrix, tint) {
		this.updatePassState();
		// on the split path every range resolves its own binding below, so
		// resolving the mesh-level one here would reserve a texture unit (and
		// possibly run a first-use upload plus mip generation) for a binding
		// that is immediately overwritten
		if (mesh.textureGroups === undefined) {
			this.applyMeshMaterial(mesh);
		}
		this.setPlacementUniforms(modelMatrix, tint, mesh);

		const renderer = this.renderer;
		const pass = renderer.ensurePass();
		const geometry = this.retainedGeometryFor(mesh);

		// A blended mesh (the ground shadow, #1515) keeps the depth TEST but
		// stops writing depth, so overlapping shadows blend instead of
		// fighting. Set per draw, never left behind: an ordinary mesh must
		// resolve to exactly the pipeline it always did.
		const blend = renderer._replayBlend ?? null;
		const blended = blend !== null;
		this.setDrawAxes(
			blended ? false : undefined,
			mesh.depthTest === false ? false : undefined,
			blended && mesh.overlay === true ? true : undefined,
		);
		const pipeline = renderer.pipelineCache.get(
			this.activeShaderKey(),
			"triangle-list",
			blend ?? "none",
			// A replayed entry is ALWAYS premultiplied — the mesh vertex
			// stage premultiplies its own output unconditionally, whatever
			// `premultipliedAlpha` (which describes source TEXTURES) happens
			// to hold. It is not constant: anything drawing straight-alpha
			// content earlier in the frame leaves it `false`, which would
			// select `src-alpha` here and apply alpha a second time.
			blended ? true : renderer.premultipliedAlpha,
			renderer.stencilMode,
			this.meshState,
		);
		if (pipeline !== renderer.currentPipeline) {
			pass.setPipeline(pipeline);
			renderer.currentPipeline = pipeline;
		}
		const frame = renderer.currentFrameBinding;
		pass.setBindGroup(0, frame.bindGroup, [frame.dynamicOffset]);
		this.bindLights(pass);
		pass.setBindGroup(
			3,
			this.uniformBinding.bindGroup,
			this.uniformBinding.offsets,
		);
		pass.setVertexBuffer(0, geometry.vertexBuffer);
		pass.setIndexBuffer(geometry.indexBuffer, geometry.indexFormat);
		const slices = mesh.textureGroups;
		if (slices === undefined) {
			pass.setBindGroup(1, this.currentMaterial);
			pass.drawIndexed(geometry.indexCount);
		} else {
			for (let i = 0; i < slices.length; i++) {
				// nothing is queued at this point, so the flush this may run is
				// a no-op — it is here for the material tracking, not the flush
				this.applyMeshMaterial(mesh, slices[i].texture, slices[i].normalMap);
				pass.setBindGroup(1, this.currentMaterial);
				pass.drawIndexed(slices[i].count, 1, slices[i].start);
			}
		}

		// stamp: a version bump later this frame must go to fresh buffers
		geometry.lastDrawnFrameId = renderer.frameId;
	}

	/**
	 * Release the retained geometry held for one mesh, if any.
	 * @param {object} mesh - the mesh whose geometry should be freed
	 * @ignore
	 * @internal
	 */
	releaseRetained(mesh) {
		// a draw still held may be this mesh's: the run is drawn while its
		// geometry is alive, as the draw would have been without the run
		if (this.meshRun?.length > 0) {
			this.flush();
		}
		this.releaseInstanced(mesh);
		releaseRetainedGeometry(this, mesh);
	}

	/**
	 * Release every retained geometry this batcher holds.
	 * @ignore
	 * @internal
	 */
	releaseAllRetained() {
		this.releaseAllInstanced();
		releaseAllRetainedGeometry(this);
	}

	/**
	 * @override
	 */
	reset() {
		super.reset();
		this.indexCount = 0;
		this.currentMaterial = null;
		this.customShader = null;
		this.hostedEffect = null;
		this.uniformBinding = null;
		this.uniformBindGroups.clear();
		this.effectBindGroups.clear();
		this.releaseAllRetained();
	}

	/**
	 * @override
	 */
	destroy() {
		this.reset();
		super.destroy();
	}
}
