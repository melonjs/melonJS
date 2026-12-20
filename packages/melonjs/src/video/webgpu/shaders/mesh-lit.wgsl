// melonJS WebGPU lit mesh shader — the WGSL port of mesh-lit.vert /
// mesh-lit.frag: half-Lambert diffuse from directional Light3d lights plus
// an ambient floor, over the mesh tier's uniform-driven placement.
//
// Vertex layout (48-byte stride, shared with the WebGL backend): the
// 36-byte unlit layout plus
//   @location(3) aNormal float32x3 offset 36
// aNormal is MODEL-space on the retained path (rotated below by the model
// matrix's upper 3×3) and world-space on the accumulated path — which
// supplies an identity model matrix, so one shader serves both.
//
// The std140 Light3dBlock binds at group 2 with a dynamic offset — one
// snapshot per light change per frame, per the queue-write ordering law.
// Its layout is written by src/video/webgl/lighting/std140.ts and the two
// must agree byte for byte — a mismatch does not fail validation, it
// silently shifts every light.

struct FrameUniforms {
	projection : mat4x4<f32>,
	// unused by this shader; part of the shared frame-globals block
	lineWidth : f32,
};

struct MeshUniforms {
	model : mat4x4<f32>,
	view : mat4x4<f32>,
	tint : vec4f,
	// x = alpha cutout threshold (0 = disabled), y = 1 when an opacity map
	// is bound (0 = the second sampler is filler), z = 1 when a normal map
	// is; w = the rim light's red (colour x strength)
	params : vec4f,
	// self-illumination added AFTER lighting (r, g, b); w = the rim light's
	// green
	emissive : vec4f,
	// specular color (rgb) and exponent (w); w = 0 means no highlight
	specular : vec4f,
	// the camera's world position (xyz), for the specular half-vector —
	// nothing else in this shader needs it; w = cel-shading bands (< 2 = smooth)
	eye : vec4f,
	// straight (unpremultiplied) fog colour (rgb); w = the rim light's blue
	fogColor : vec4f,
	// x = mode (0 off / 1 linear / 2 exp2), y = near, z = 1/(far - near),
	// w = density
	fogParams : vec4f,
	// xyz = height falloff x the world-up axis, in VIEW space;
	// w = exp(k * (cameraY - fogHeight)), pre-baked on the CPU
	fogHeight : vec4f,
	// the UV transform (uvScale / uvOffset / uvRotation / uvPivot) folded on
	// the CPU into one affine map, uv' = uv + M * uv + offset: xy and zw are
	// the rows of M, its 2x2 part LESS the identity, so all zeros is the
	// identity
	uvTransform : vec4f,
	// xy = the UV offset; z = the sign a normal map's green is read with,
	// -1 OpenGL-style (the default), 1 DirectX-style (normalMapInvertY);
	// w reserved
	uvOffset : vec4f,
	// the texture projection (Mesh#uvMapping): x = mode (0 the mesh's own
	// coordinates, 1 "object", 2 "world"), y = blend sharpness, z = 1 for an
	// unlit mesh drawn by the lit tier only for the projection, w = the sign
	// the axis bridge gives z. Under a projection, uvTransform carries
	// (scale x, scale y, cos, sin) and uvOffset.xy the offset after turning.
	uvMapping : vec4f,
	// Mesh#metallic (x) and Mesh#roughness (y); z = 1 when a
	// metallic-roughness map is bound (Mesh#metallicRoughnessMap); w reserved
	pbr : vec4f,
	// the camera's sky (Camera3d#setSky): x = its intensity (0 = no sky),
	// y = its turn about the vertical (radians), z = its last mip level,
	// w = 1 while drawing the sky itself rather than a surface
	sky : vec4f,
};

// One light, type inferred from sentinels (see std140.ts):
// posRange.w < 0 → directional (dirCone.xyz = surface→light, normalized);
// otherwise positional at posRange.xyz with quadratic falloff over
// posRange.w, plus a spot cone when dirCone.w > -1 (dirCone.xyz = the
// cone axis / travel direction, w = cos(outer), colorInner.w =
// cos(inner)). colorInner.rgb is premultiplied by intensity.
struct Light3dData {
	posRange : vec4f,
	dirCone : vec4f,
	colorInner : vec4f,
};

// header = count + pad (vec4), ambient rgb + pad (vec4), then 32 lights
// of 3 vec4 each — 1568 bytes total (BLOCK3D_BYTES)
struct Light3dBlock {
	countPad : vec4f,
	ambient : vec4f,
	lights : array<Light3dData, 32>,
};

@group(0) @binding(0) var<uniform> uFrame : FrameUniforms;
@group(1) @binding(0) var uTexture : texture_2d<f32>;
@group(1) @binding(1) var uSampler : sampler;
// per-texel opacity (MTL map_d). When no map is bound this pair is filler —
// the diffuse texture again — and `params.y` is 0, so its sample is weighted
// away rather than branched around.
@group(1) @binding(2) var uAlphaMap : texture_2d<f32>;
@group(1) @binding(3) var uAlphaSampler : sampler;
// tangent-space normal map (MTL `map_bump`); `uMesh.params.z` is 0 when the
// bound texture is the diffuse filler rather than a real map
@group(1) @binding(4) var uNormalMap : texture_2d<f32>;
@group(1) @binding(5) var uNormalSampler : sampler;
// metallic (blue) and roughness (green) per texel (glTF
// `metallicRoughnessTexture`); `uMesh.pbr.z` is 0 when the bound texture is
// the diffuse filler rather than a real map
@group(1) @binding(6) var uMetalRoughMap : texture_2d<f32>;
@group(1) @binding(7) var uMetalRoughSampler : sampler;
@group(2) @binding(0) var<uniform> uLights : Light3dBlock;
// the camera's sky panorama (Camera3d#setSky), or a one-pixel filler when it
// has none (`uMesh.sky.x` is then 0 and nothing samples it)
@group(2) @binding(1) var uSkyMap : texture_2d<f32>;
@group(2) @binding(2) var uSkySampler : sampler;
@group(3) @binding(0) var<uniform> uMesh : MeshUniforms;

struct VSOut {
	@builtin(position) position : vec4f,
	@location(0) vRegion : vec2f,
	@location(1) vColor : vec4f,
	@location(2) vNormal : vec3f,
	// world-space fragment position — positional lights (point / spot)
	// fall off with distance, so the fragment stage needs where the
	// surface IS
	@location(3) vWorldPos : vec3f,
	// view-space position: the fog distance is measured from it per fragment
	@location(4) vFogPos : vec3f,
	// what a texture projection reads (Mesh#uvMapping): the model's own
	// position and normal for "object", the placed ones for "world"
	@location(5) vMapPos : vec3f,
	@location(6) vMapNormal : vec3f,
};

// Distance fog is behind a PIPELINE-OVERRIDABLE CONSTANT rather than a plain
// runtime test. `enable_fog` is fixed when the pipeline is created, so the
// implementation can fold the branch and drop the dead side — the same result
// the WebGL backend gets from `#define FOG`, without WGSL needing a
// preprocessor or the engine deriving a second module. A scene that never
// enables fog pays for none of the work below.
override enable_fog : bool = false;

// How much the height falloff scales the fog along this view ray. Twin of
// `fogHeightFactor` in the GLSL mesh shaders — keep them in step.
//
// Density falls off exponentially with altitude, and an exponential integrates
// analytically along a straight segment, so the ray costs one `exp` and no
// marching. The result multiplies the distance, leaving both curves untouched.
//
// Takes the VIEW-space position, not a height. The only position this stage
// has is pre-view — `model * position` — and that is the mesh's parent space
// rather than the world, because `Container.draw` folds every ancestor into
// the view matrix. Reading a height straight off it put the fog floor at the
// wrong altitude for anything under a scaled container. Dotting the view-space
// position against the world-up axis expressed in view space gives the height
// above the camera whatever those ancestors did, since they are inside the
// very matrix that produced this position. `fogHeight.xyz` carries the falloff
// too, so the exponent is one dot product.
//
// Render space is Y-DOWN: density rises as height INCREASES, the opposite sign
// to every published form of this.
//
// A falloff of 0 gives exactly 1, so uniform fog is this with the dial at zero
// rather than a special case.
fn fog_height_factor(viewPos : vec3f) -> f32 {
	let kdy = dot(uMesh.fogHeight.xyz, viewPos);
	// (exp(x) - 1) / x is 0/0 at x = 0, which is a horizontal view ray — take
	// the limit rather than guarding, or the fog steps as the ray flattens
	var t = 1.0;
	if (abs(kdy) >= 1e-4) {
		t = (exp(kdy) - 1.0) / kdy;
	}
	return uMesh.fogHeight.w * t;
}


// Fold distance fog into a PREMULTIPLIED colour. Twin of `apply_fog` in
// mesh.wgsl and `applyFog` in the GLSL mesh shaders — keep them in step. WGSL
// has no preprocessor and the build loads shaders as raw text, so the block is
// duplicated rather than shared.
//
// `rgb` is already multiplied by `a`, so the fog colour must be scaled by the
// fragment's own coverage — a plain mix would paint fog onto near-transparent
// fragments and halo every alpha-cutout leaf. Mode 0 returns the input
// untouched, so a scene with no fog is bit-identical.
fn apply_fog(rgb : vec3f, a : f32, viewPos : vec3f) -> vec3f {
	if (!enable_fog) {
		return rgb;
	}
	let mode = uMesh.fogParams.x;
	if (mode < 0.5) {
		return rgb;
	}
	// measured here, per fragment, from the interpolated position: a
	// distance does not interpolate across a triangle, and a position does.
	// Radial rather than view-space z, so the fog holds steady as the
	// camera turns, and stretched by the height falloff.
	let fogDepth = length(viewPos) * fog_height_factor(viewPos);
	var f : f32;
	if (mode < 1.5) {
		f = 1.0 - clamp((fogDepth - uMesh.fogParams.y) * uMesh.fogParams.z, 0.0, 1.0);
	} else {
		let dd = fogDepth * uMesh.fogParams.w;
		f = exp(-dd * dd);
	}
	return mix(uMesh.fogColor.rgb * a, rgb, f);
}

// The mesh-hosted ShaderEffect hook (#1658). Identity by default — every
// compiler inlines it away, so an un-effected mesh pays nothing. When an
// effect is hosted, `spliceEffect` replaces this definition with one that
// calls the effect's `apply()`, and pastes the effect body above it.
//
// Deliberately a FUNCTION and not a marker comment: the shader pipeline
// strips comments, so a comment cannot be relied on to reach the splicer.
//
// Declared ABOVE `@vertex` on purpose: `buildInstancedMeshWGSL` assembles the
// instanced variant as `source.slice(0, vertexAt)` + a generated vertex stage
// + `source.slice(fragmentAt)`, so anything BETWEEN the two stages is dropped.
// Defined there, the instanced module kept the call and lost the definition,
// and every frame drawing an instanced lit mesh failed to compile.
fn ME_effect(c : vec4f, uv : vec2f) -> vec4f { return c; }

// One projected coordinate: turned by uvRotation about uvPivot and moved by
// uvOffset, both folded on the CPU into the cos / sin and the offset. Twin of
// `projectUV` in mesh-lit.frag. Above `@vertex`, like ME_effect, so the
// instanced module keeps it.
fn project_uv(c : vec2f) -> vec2f {
	let t = uMesh.uvTransform;
	return vec2f(t.z * c.x + t.w * c.y, -t.w * c.x + t.z * c.y)
		+ uMesh.uvOffset.xy;
}

// The three projected coordinates of a fragment (triplanar mapping), and
// their weights: |normal|^sharpness, summed to 1. Twin of `triplanar` in
// mesh-lit.frag, which explains the axes and signs.
struct Triplanar {
	x : vec2f,
	y : vec2f,
	z : vec2f,
	weights : vec3f,
};

fn triplanar(mapPos : vec3f, mapNormal : vec3f) -> Triplanar {
	var axes = vec3f(1.0);
	if (uMesh.uvMapping.x < 1.5) {
		axes = vec3f(1.0, -1.0, uMesh.uvMapping.w);
	}
	let p = mapPos * axes;
	let n = mapNormal * axes;
	let a = pow(max(abs(n), vec3f(1e-5)), vec3f(uMesh.uvMapping.y));
	var out : Triplanar;
	out.weights = a / (a.x + a.y + a.z);
	// uvScale.x along both horizontal axes, uvScale.y along the vertical
	let s = p * vec3f(uMesh.uvTransform.x, uMesh.uvTransform.y, uMesh.uvTransform.x);
	out.x = project_uv(vec2f(select(s.z, -s.z, n.x < 0.0), s.y));
	out.y = project_uv(vec2f(select(-s.x, s.x, n.y < 0.0), -s.z));
	out.z = project_uv(vec2f(select(-s.x, s.x, n.z < 0.0), s.y));
	return out;
}

// Above `@vertex` for the very same reason as `ME_effect` right above: the
// instanced module keeps `slice(0, vertexAt)` and `slice(fragmentAt)`, so a
// helper the FRAGMENT stage calls has to live in the head or its definition
// is spliced away and every instanced lit draw fails to compile.
// Tangent frame from screen-space derivatives — the WGSL twin of
// `perturbNormal` in mesh-lit.frag, deliberately the same construction so the
// two backends shade a normal map identically. No authored tangent attribute,
// so the mesh vertex layout — a declared contract on this backend (#1492) —
// is untouched.
fn perturbNormal(rawN : vec3f, worldPos : vec3f, uv : vec2f) -> vec3f {
	// Every derivative and the fetch run unconditionally — no branch above
	// them, and none between them. WGSL only permits `dpdx`/`dpdy` and an
	// implicit-LOD sample in uniform control flow, and a test on an
	// interpolated value is not uniform, so the degenerate cases below are
	// resolved with `select` rather than an early return.
	// A WebGPU framebuffer's y runs DOWN where a GL window's runs up, so
	// `dpdy` is the negative of GLSL's `dFdy`. Negated here so both backends
	// build the same frame: left as it was, the frame below turns both axes
	// of the map around, and every bump is lit as a dent.
	let dp1 = dpdx(worldPos);
	let dp2 = -dpdy(worldPos);
	let duv1 = dpdx(uv);
	let duv2 = -dpdy(uv);
	// the frame below sends +Y toward increasing v, the bottom of the image:
	// an OpenGL-style map (green toward the top) is read with -1
	let sampled = textureSample(uNormalMap, uNormalSampler, uv).xyz * 2.0 - 1.0;
	let mapped = vec3f(sampled.x, sampled.y * uMesh.uvOffset.z, sampled.z);

	let nl = length(rawN);
	let n = rawN / max(nl, 1e-6);

	let dp2perp = cross(dp2, n);
	let dp1perp = cross(n, dp1);
	let tang = dp2perp * duv1.x + dp1perp * duv2.x;
	let bitan = dp2perp * duv1.y + dp1perp * duv2.y;

	let det = max(dot(tang, tang), dot(bitan, bitan));
	let invmax = inverseSqrt(max(det, 1e-12));
	let perturbed = mat3x3f(tang * invmax, bitan * invmax, n) * mapped;
	// guarded rather than `normalize()`, as in the GLSL twin: a texel of
	// exactly (128, 128, 128) decodes to the zero vector, and normalize(0) is
	// NaN — which would then be selected below and poison the lighting sum
	let frame = perturbed / max(length(perturbed), 1e-12);

	// a face with no UV variation, or a mesh with no usable normal, keeps what
	// it came in with — returned at the input LENGTH so the caller's own
	// normalize behaves the same either way
	return select(rawN, frame * nl, det >= 1e-12 && nl > 1e-6);
}

// The sky seen along a world-space direction, at a mip level (0 = sharp).
// World y runs DOWN: the panorama's top row is straight up (-y), its middle
// column straight ahead (+z), and it runs to the right toward +x. The level
// is given rather than derived, so the seam where the longitude wraps does
// not drop to the smallest mip. Twin of mesh-lit.frag. Defined above
// `@vertex`, where the instanced build keeps it.
fn skyAt(dir : vec3f, lod : f32) -> vec3f {
	let d = normalize(dir);
	let u = fract(atan2(d.x, d.z) * 0.15915494 + 0.5 - uMesh.sky.y * 0.15915494);
	let v = acos(clamp(-d.y, -1.0, 1.0)) * 0.31830989;
	return textureSampleLevel(uSkyMap, uSkySampler, vec2f(u, v), lod).rgb * uMesh.sky.x;
}

@vertex
fn vertex_main(
	@location(0) aVertex : vec3f,
	@location(1) aRegion : vec2f,
	@location(2) aColor : vec4f,
	@location(3) aNormal : vec3f,
) -> VSOut {
	var out : VSOut;
	let worldPos = uMesh.model * vec4f(aVertex, 1.0);
	let clip = uFrame.projection * uMesh.view * worldPos;
	// GL-convention clip z in [-w, w] remapped to WebGPU's [0, w]
	out.position = vec4f(clip.xy, (clip.z + clip.w) * 0.5, clip.w);
	let tinted = aColor * uMesh.tint;
	out.vColor = vec4f(tinted.rgb * tinted.a, tinted.a);
	// the mesh's own coordinates through its UV transform; under a texture
	// projection (uvMapping.x > 0) they are left as they are
	out.vRegion = select(aRegion + vec2f(dot(uMesh.uvTransform.xy, aRegion), dot(uMesh.uvTransform.zw, aRegion)) + uMesh.uvOffset.xy, aRegion, uMesh.uvMapping.x > 0.5);
	out.vWorldPos = worldPos.xyz;
	if (enable_fog) {
		let viewPos = (uMesh.view * worldPos).xyz;
		out.vFogPos = viewPos;
	} else {
		out.vFogPos = vec3f(0.0);
	}
	// Rotate the normal into world space with the model matrix's upper
	// 3×3. Lighting is evaluated in world space, so the view transform is
	// deliberately excluded. Uniform scale cancels when the fragment
	// renormalizes; non-uniform scale is approximated — an exact result
	// would need the inverse-transpose.
	let m = uMesh.model;
	out.vNormal = mat3x3f(m[0].xyz, m[1].xyz, m[2].xyz) * aNormal;
	out.vMapPos = select(worldPos.xyz, aVertex, uMesh.uvMapping.x < 1.5);
	out.vMapNormal = select(out.vNormal, aNormal, uMesh.uvMapping.x < 1.5);
	return out;
}

@fragment
fn fragment_main(in : VSOut) -> @location(0) vec4f {
	// the sky itself, drawn behind everything by Camera3d#setSky: what lies
	// along the direction from the eye through this fragment. A branch on a
	// uniform, so every sample below stays in uniform control flow.
	if (uMesh.sky.w > 0.5) {
		return vec4f(skyAt(in.vWorldPos - uMesh.eye.xyz, 0.0), 1.0);
	}
	// sampled before the discard, in uniform control flow: the projection
	// branch tests a uniform, so every fragment of a draw takes the same side
	let projected = uMesh.uvMapping.x > 0.5;
	var base : vec4f;
	if (projected) {
		let t = triplanar(in.vMapPos, in.vMapNormal);
		base = textureSample(uTexture, uSampler, t.x) * t.weights.x
			+ textureSample(uTexture, uSampler, t.y) * t.weights.y
			+ textureSample(uTexture, uSampler, t.z) * t.weights.z;
		// the opacity map is projected alike, so a cutout keeps its shape
		let mapped = textureSample(uAlphaMap, uAlphaSampler, t.x).r * t.weights.x
			+ textureSample(uAlphaMap, uAlphaSampler, t.y).r * t.weights.y
			+ textureSample(uAlphaMap, uAlphaSampler, t.z).r * t.weights.z;
		base.a = base.a * mix(1.0, mapped, uMesh.params.y);
	} else {
		base = textureSample(uTexture, uSampler, in.vRegion);
		// Per-texel opacity (MTL map_d), applied BEFORE the cutout so one
		// material can cut out to the shape of a leaf rather than at a single
		// threshold across the whole surface. Sampled unconditionally and
		// WEIGHTED: with no map bound the second pair is filler, and this
		// keeps the sample in uniform control flow (and identical to the GLSL
		// twin).
		base.a = base.a * mix(1.0, textureSample(uAlphaMap, uAlphaSampler, in.vRegion).r, uMesh.params.y);
	}
	// The perturbed shading normal is resolved HERE, above the cutout, because
	// the tangent frame is built from `dpdx`/`dpdy` and a `discard` makes
	// everything after it non-uniform control flow — where WGSL forbids
	// derivatives outright. Costs a frame's worth of work on texels that are
	// about to be discarded; the alternative is no normal mapping on a cutout
	// material at all.
	// not under a projection: the map's detail follows the mesh's own
	// coordinates, which the projection does not
	var shadingNormal = in.vNormal;
	if (uMesh.params.z > 0.5 && !projected) {
		shadingNormal = perturbNormal(in.vNormal, in.vWorldPos, in.vRegion);
	}
	// metallic (blue) and roughness (green) per texel, scaling the mesh's
	// own: sampled here, above the cutout, for the same reason as the normal
	// map, and weighted rather than branched (with no map the pair is filler).
	// Not under a projection, which the map's coordinates do not follow.
	let metalRoughSample = textureSample(uMetalRoughMap, uMetalRoughSampler, in.vRegion).bg;
	let metalRough = mix(vec2f(1.0), metalRoughSample, select(uMesh.pbr.z, 0.0, projected));
	// hard alpha cutout (glTF alphaMode MASK) — discard before any shading
	// so cut-away texels cost nothing and never write depth
	// Thresholded on the MATERIAL's own alpha, deliberately BEFORE the tint
	// multiply — see mesh.frag: the cutout is the surface's shape, and a
	// fading object must keep it rather than pop out at its own threshold.
	if (base.a < uMesh.params.x) {
		discard;
	}
	base = base * in.vColor;
	base = ME_effect(base, in.vRegion);

	// see mesh-lit.frag: a `lit` mesh with no usable normals must degrade to
	// unlit rather than normalize a zero vector to NaN and render black
	// An unlit mesh drawn here only for its texture projection takes the same
	// way out, so it is shaded exactly as the unlit tier would.
	let nLength = length(in.vNormal);
	if (nLength < 1e-6 || uMesh.uvMapping.z > 0.5) {
		return vec4f(
			apply_fog(base.rgb + uMesh.emissive.rgb * base.a, base.a, in.vFogPos),
			base.a
		);
	}
	// `shadingNormal` carries the normal-map perturbation resolved above the
	// cutout; it keeps `vNormal`'s length, so this divide normalizes both the
	// mapped and the plain case identically
	let n = shadingNormal / nLength;
	var lit = uLights.ambient.rgb;
	// Blinn-Phong specular, accumulated alongside the diffuse term. Gated on
	// the exponent rather than the colour: `Ns` of 0 is the MTL format's "no
	// highlight", and exporters happily write a non-black `Ks` next to it.
	var specular = vec3f(0.0);
	let shininess = uMesh.specular.w;
	let hasSpecular = shininess > 0.0;
	var viewDir = vec3f(0.0);
	if (hasSpecular) {
		viewDir = normalize(uMesh.eye.xyz - in.vWorldPos);
	}
	// clamped to the array size, not just taken on trust: if the block
	// ever read as something other than what the writer put there, an
	// unbounded trip count would also index out of range
	let count = min(i32(uLights.countPad.x), 32);
	for (var i = 0; i < count; i = i + 1) {
		let pr = uLights.lights[i].posRange;
		let dc = uLights.lights[i].dirCone;
		var lightDir : vec3f;
		var atten = 1.0;
		if (pr.w < 0.0) {
			// directional: dirCone.xyz is already the surface→light vector
			lightDir = dc.xyz;
		} else {
			// positional: quadratic falloff over range (the Light2d model —
			// stylized, not physical inverse-square, which is unusable in
			// pixel-unit worlds with unit intensities)
			let toLight = pr.xyz - in.vWorldPos;
			let dist = max(length(toLight), 1e-4);
			lightDir = toLight / dist;
			let linearAtt = max(0.0, 1.0 - dist / pr.w);
			atten = linearAtt * linearAtt;
			if (dc.w > -1.0) {
				// spot cone: -lightDir is the light→surface direction; fade
				// from the inner cone cosine to the outer
				let cd = dot(-lightDir, dc.xyz);
				atten = atten * smoothstep(dc.w, uLights.lights[i].colorInner.w, cd);
			}
		}
		// Half-Lambert ("wrap") diffuse: dot * 0.5 + 0.5, squared. Softens
		// the terminator and lifts the shadowed side — gentler than hard
		// Lambert, which reads as harsh noon.
		let ndl = dot(n, lightDir) * 0.5 + 0.5;
		var diffuse = ndl * ndl;
		let toonBands = uMesh.eye.w;
		if (toonBands >= 2.0) {
			// cel shading: the wrapped ramp cut into flat bands, from unlit
			// (ambient alone) up to fully lit. Cut BEFORE the squaring, whose
			// curve would push the terminator (ndl = 0.5) down to a quarter
			// and leave most of a lit surface in the darkest band
			diffuse = min(floor(ndl * toonBands) / (toonBands - 1.0), 1.0);
		}
		diffuse = diffuse * atten;
		lit = lit + uLights.lights[i].colorInner.rgb * diffuse;
		if (hasSpecular) {
			// masked by the UNWRAPPED Lambert term: half-Lambert lifts the
			// shadowed side, and a highlight on a surface facing away from
			// the light reads as a rendering error
			var facing = max(dot(n, lightDir), 0.0);
			let h = normalize(lightDir + viewDir);
			var spec = pow(max(dot(n, h), 0.0), shininess);
			if (toonBands >= 2.0) {
				// a toon highlight is a hard-edged spot, not a falloff
				spec = step(0.5, spec);
				facing = step(1e-4, facing);
			}
			specular = specular
				+ uLights.lights[i].colorInner.rgb * (spec * facing * atten);
		}
	}

	// Rim light: a glow along the silhouette, where the surface turns away
	// from the eye — see mesh-lit.frag. Its colour rides in the block's three
	// free `w` slots. A uniform branch: no rim, no cost.
	let rimColor = vec3f(uMesh.params.w, uMesh.emissive.w, uMesh.fogColor.w);
	var rim = vec3f(0.0);
	if (dot(rimColor, rimColor) > 0.0) {
		var rimEdge = 1.0 - clamp(dot(n, normalize(uMesh.eye.xyz - in.vWorldPos)), 0.0, 1.0);
		if (uMesh.eye.w >= 2.0) {
			// toon: a hard-edged band, as the highlight is a hard-edged spot
			rimEdge = step(0.6, rimEdge);
		} else {
			rimEdge = rimEdge * rimEdge * rimEdge;
		}
		rim = rimColor * rimEdge;
	}

	// the highlight is weighted by the alpha, as the colour is (premultiplied):
	// a see-through texel shines only as much as it shows
	var color = base.rgb * lit + specular * uMesh.specular.rgb * base.a;
	// The sky reflected (Camera3d#setSky), weighted by Fresnel — see
	// mesh-lit.frag. A uniform branch: no sky, no cost.
	if (uMesh.sky.x > 0.0) {
		let toEye = normalize(uMesh.eye.xyz - in.vWorldPos);
		let metallic = uMesh.pbr.x * metalRough.x;
		let roughness = uMesh.pbr.y * metalRough.y;
		let facing = clamp(dot(n, toEye), 0.0, 1.0);
		let f0 = mix(vec3f(0.04), base.rgb, metallic);
		let fresnel = f0 + (max(vec3f(1.0 - roughness), f0) - f0) * pow(1.0 - facing, 5.0);
		let sky = skyAt(reflect(-toEye, n), roughness * uMesh.sky.z);
		color = base.rgb * lit * (1.0 - metallic) + specular * uMesh.specular.rgb * base.a + sky * fresnel * base.a;
	}

	// emissive self-illuminates: added AFTER lighting so it glows at full
	// strength regardless of the scene lights (neon, lava, glowing eyes).
	// Weighted by the alpha, as the sky is above: the colour is
	// premultiplied, and a see-through texel or a faded mesh glows only as
	// much as it shows.
	return vec4f(
		apply_fog(color + (uMesh.emissive.rgb + rim) * base.a, base.a, in.vFogPos),
		base.a
	);
}
