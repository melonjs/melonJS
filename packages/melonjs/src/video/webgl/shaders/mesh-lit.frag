#version 300 es
// Lit mesh fragment shader: half-Lambert diffuse from directional lights
// plus an ambient floor.
//
// GLSL ES 3.00 because the light data arrives in a uniform block, which does
// not exist in ES 1.00. That is what lifted the light cap: uniform arrays are
// charged against MAX_FRAGMENT_UNIFORM_VECTORS, a small driver-reported
// budget, while a block is charged against MAX_UNIFORM_BLOCK_SIZE.
//
// `__MAX_LIGHTS__` is replaced with the MAX_LIGHTS constant
// (src/video/webgl/lighting/constants.ts) by LitMeshBatcher._shaderSources at
// load time, so the array size can't drift from the uniform packer. (Used
// directly rather than via a #define so it survives the GLSL preprocessor
// regardless of how it handles macros.)
//
// The block's layout is std140 and is written by
// src/video/webgl/lighting/std140.ts. The two must agree byte for byte — a
// mismatch does not fail to link, it silently shifts every light.
//
// No `precision` line here on purpose. Colours are at the precision the
// application asked for (`highPrecisionShader`), injected by `setPrecision`.
// What places them is `highp` whatever it asked: positions, directions,
// texture coordinates and the fog's distance, which a phone's medium
// precision rounds visibly, and the guards against a division by zero, which
// it rounds to zero.

uniform sampler2D uSampler;
uniform float uAlphaCutoff;               // alpha cutout threshold (0 = disabled)
uniform vec3 uEmissive;                   // self-illumination color (0 = none)
uniform vec3 uSpecular;                   // specular color (0 = purely diffuse)
uniform float uShininess;                 // specular exponent (0 = no highlight)
uniform float uToonBands;                 // cel-shading bands (< 2 = smooth)
uniform vec3 uRim;                        // rim light, colour x strength (0 = none)
uniform highp vec3 uEyePosition;          // camera position, world space
uniform sampler2D uAlphaMap;              // per-texel opacity (MTL map_d)
uniform float uHasAlphaMap;               // 0 = uAlphaMap is filler, ignore it
uniform sampler2D uNormalMap;             // tangent-space normals (MTL map_bump)
uniform float uHasNormalMap;              // 0 = uNormalMap is filler, ignore it
uniform float uNormalMapY;                // its green's sign: -1 OpenGL-style, 1 DirectX-style
// The camera's sky (Camera3d#setSky), an equirectangular panorama: x = its
// intensity (0 = no sky), y = its turn about the vertical (radians), z = its
// last mip level, w = 1 while drawing the sky itself rather than a surface
uniform highp vec4 uSky;
uniform sampler2D uSkyMap;
uniform vec2 uMetalRough;                 // Mesh#metallic (x) and #roughness (y)
uniform sampler2D uMetalRoughMap;         // metallic (b) and roughness (g) per texel
uniform float uHasMetalRoughMap;          // 0 = uMetalRoughMap is filler, ignore it
// The texture projection (Mesh#uvMapping): x = mode (0 the mesh's own
// coordinates, 1 "object", 2 "world"), y = blend sharpness, z = 1 for an
// unlit mesh drawn here only for the projection, w = the sign the axis bridge
// gives z. Under a projection, uUVTransform carries (scale x, scale y, cos,
// sin) and uUVOffset the offset applied after turning. Shared with the
// vertex stage, which has to declare it at the same precision.
uniform highp vec4 uUVMapping;
uniform highp vec4 uUVTransform;
uniform highp vec2 uUVOffset;

// One light, type inferred from sentinels (see std140.ts):
// posRange.w < 0 -> directional (dirCone.xyz = surface->light, normalized);
// otherwise positional at posRange.xyz with quadratic falloff over
// posRange.w, plus a spot cone when dirCone.w > -1 (dirCone.xyz = the cone
// axis / travel direction, w = cos(outer), colorInner.w = cos(inner)).
// colorInner.rgb is premultiplied by intensity.
struct Light3dData {
    highp vec4 posRange;
    highp vec4 dirCone;
    vec4 colorInner;
};

layout(std140) uniform Light3dBlock {
    // `count` is a float: mixing int and float members would stop the staging
    // buffer being a single Float32Array view, and the cast below is free. The
    // vec3 that follows aligns to 16 bytes, so the three floats after `count`
    // are padding either way.
    float uLightCount;
    vec3 uAmbient;
    Light3dData uLights[__MAX_LIGHTS__];
};

in vec4 vColor;
in highp vec2 vRegion;
in highp vec3 vNormal;
in highp vec3 vWorldPos;
in highp vec3 vMapPos;     // the position a projection reads (unread in mode 0)
in highp vec3 vMapNormal;  // and the normal it blends by
#ifdef INSTANCE_DATA
// per-instance custom slot — read as emissive by this built-in shading
in vec4 vInstanceData;
#endif

out vec4 fragColor;

// The sky seen along a world-space direction, at a mip level (0 = sharp).
// World y runs DOWN: the panorama's top row is straight up (-y), its middle
// column straight ahead (+z), and it runs to the right toward +x. The level
// is given rather than derived, so the seam where the longitude wraps (where
// the coordinate jumps from 1 to 0) does not drop to the smallest mip.
vec3 skyAt(highp vec3 dir, float lod) {
    highp vec3 d = normalize(dir);
    highp float u = fract(atan(d.x, d.z) * 0.15915494 + 0.5 - uSky.y * 0.15915494);
    highp float v = acos(clamp(-d.y, -1.0, 1.0)) * 0.31830989;
    return textureLod(uSkyMap, vec2(u, v), lod).rgb * uSky.x;
}

// Distance fog is a COMPILED VARIANT, not a runtime branch: the batcher
// injects `#define FOG` only while a camera has fog enabled. A software
// rasterizer predicates both sides of a branch, so an `exp()` guarded at
// runtime still costs every fragment of every scene — including the scenes
// that never asked for fog.
#ifdef FOG
uniform vec3 uFogColor;   // straight (unpremultiplied) fog colour
uniform highp vec4 uFogParams;  // x = mode (0 off / 1 linear / 2 exp2),
                          // y = near, z = 1/(far - near), w = density
uniform highp vec4 uFogHeight;  // xyz = falloff x world-up axis, in VIEW space;
                          // w = exp(k * (cameraY - fogHeight)), pre-baked
// The view-space position, interpolated. The fog distance is measured from
// it here, per fragment, rather than at the vertices: a distance does not
// interpolate across a triangle, and a position does. Measured at the
// vertices, a floor of two triangles reaching past the fog had all four
// corners fogged, and every pixel between them with them, the ones at the
// camera's feet included.
in highp vec3 vFogPos;

// How much the height falloff scales the fog along this view ray.
//
// Density falls off exponentially with altitude, and an exponential integrates
// analytically along a straight segment, so the whole ray costs one `exp` and
// no marching. The result multiplies the distance, which leaves both fog
// curves exactly as they are.
//
// Takes the VIEW-space position, not a height. The only position the vertex
// stage has is pre-view — `uModelMatrix * position` — and that is the mesh's
// parent space rather than the world, because `Container.draw` folds every
// ancestor into the view matrix. Reading a height straight off it put the
// fog floor at the wrong altitude for anything under a scaled container.
// Dotting the view-space position against the world-up axis expressed in
// view space gives the height above the camera whatever those ancestors did,
// since they are inside the very matrix that produced this position.
// `uFogHeight.xyz` carries the falloff too, so the exponent is one dot
// product.
//
// Render space is Y-DOWN: density rises as height INCREASES, the opposite
// sign to every published form of this. The axis is signed that way round,
// and there is a test that catches it being flipped.
//
// A falloff of 0 gives exactly 1: the axis is all zero, so `kdy` is 0, the
// series limit is taken, and the pre-baked term is exp(0) — uniform fog is
// not a special case, it is this with the dial at zero.
highp float fogHeightFactor(highp vec3 viewPos) {
    highp float kdy = dot(uFogHeight.xyz, viewPos);
    // (exp(x) - 1) / x is 0/0 at x = 0, and a horizontal view ray — looking
    // straight across a valley — is exactly that case. Take the limit rather
    // than guarding, or the fog steps as the ray approaches horizontal.
    highp float t = abs(kdy) < 1e-4 ? 1.0 : (exp(kdy) - 1.0) / kdy;
    return uFogHeight.w * t;
}

// The fog distance along this fragment's view ray: radial rather than
// view-space z, so the fog holds steady as the camera turns, and stretched
// by the height falloff. Measured on a scaled-down copy of the position:
// at medium precision the squares inside `length` overflow past a distance
// of 256.
highp float fogDistance() {
    return length(vFogPos * (1.0 / 1024.0)) * 1024.0 * fogHeightFactor(vFogPos);
}

// Fold distance fog into a PREMULTIPLIED colour. Twin of the block in
// mesh.frag — keep the two in step; they are duplicated rather than shared
// because the production build loads each shader as raw text (no preprocessor
// include), and this shader is ES 3.00 while its twin is ES 1.00.
//
// `rgb` is already multiplied by `a`, so the fog colour has to be scaled by
// the fragment's own coverage. A plain mix toward uFogColor would paint
// full-strength fog onto near-transparent fragments — grey halos around every
// alpha-cutout leaf.
//
// Mode 0 returns the input untouched, so a scene with no fog is bit-identical
// to one built before fog existed.
vec3 applyFog(vec3 rgb, float a) {
    float mode = uFogParams.x;
    if (mode < 0.5) {
        return rgb;
    }
    float f; // fraction of the scene colour that survives
    highp float fogDepth = fogDistance();
    if (mode < 1.5) {
        f = 1.0 - clamp((fogDepth - uFogParams.y) * uFogParams.z, 0.0, 1.0);
    } else {
        highp float dd = fogDepth * uFogParams.w;
        f = exp(-dd * dd);
    }
    return mix(uFogColor * a, rgb, f);
}
#endif



// The mesh-hosted ShaderEffect hook (#1658). Identity by default — every
// compiler inlines it away, so an un-effected mesh pays nothing. When an
// effect is hosted, `spliceEffect` replaces this definition with one that
// calls the effect's `apply()`, and pastes the effect body above it.
//
// Deliberately a FUNCTION and not a marker comment: the shader pipeline
// strips comments, so a comment cannot be relied on to reach the splicer.
// Tangent frame from screen-space derivatives, so a normal map needs no
// authored tangent attribute and therefore no change to the vertex format —
// which on the WebGPU side is a declared contract (#1492), not a local choice.
//
// The cotangent frame is recovered from how position and UV change across the
// fragment's 2x2 quad: solving that pair of gradients gives the two directions
// in which u and v grow along the surface. Less exact than authored tangents
// where UVs are severely stretched or mirrored; indistinguishable on the
// low-poly props this format ships with.
highp vec3 perturbNormal(highp vec3 rawN, highp vec3 worldPos, highp vec2 uv) {
    // Derivatives and the fetch run unconditionally, with the degenerate
    // cases resolved by mix() rather than an early return — the shape WGSL
    // requires, kept here so the two backends read the same.
    highp vec3 dp1 = dFdx(worldPos);
    highp vec3 dp2 = dFdy(worldPos);
    highp vec2 duv1 = dFdx(uv);
    highp vec2 duv2 = dFdy(uv);
    highp vec3 mapped = texture(uNormalMap, uv).xyz * 2.0 - 1.0;
    // the frame below sends +Y toward increasing v, the bottom of the image:
    // an OpenGL-style map (green toward the top) is read with -1
    mapped.y *= uNormalMapY;

    highp float nl = length(rawN);
    highp vec3 N = rawN / max(nl, 1e-6);

    highp vec3 dp2perp = cross(dp2, N);
    highp vec3 dp1perp = cross(N, dp1);
    highp vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
    highp vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;

    highp float det = max(dot(T, T), dot(B, B));
    highp float invmax = inversesqrt(max(det, 1e-12));
    highp vec3 perturbed = mat3(T * invmax, B * invmax, N) * mapped;
    // Normalized through a guarded length rather than normalize(): a face with
    // no UV variation collapses the frame to mat3(0, 0, N), and a texel whose
    // blue channel is exactly 128 makes `mapped.z` zero — together they give
    // the zero vector, and normalize(0) is NaN. `mix` below evaluates BOTH of
    // its operands, unlike the WGSL twin's `select`, so a NaN here would
    // survive the blend as NaN * 0.0 and poison the whole lighting sum.
    highp vec3 frame = perturbed / max(length(perturbed), 1e-12);

    // no UV variation, or no usable normal: keep the input, at its own length
    highp float ok = (det >= 1e-12 && nl > 1e-6) ? 1.0 : 0.0;
    return mix(rawN, frame * nl, ok);
}

// One projected coordinate: turned by uvRotation about uvPivot and moved by
// uvOffset, both folded on the CPU into the cos / sin and the offset.
highp vec2 projectUV(highp vec2 c) {
    return vec2(
        uUVTransform.z * c.x + uUVTransform.w * c.y,
        -uUVTransform.w * c.x + uUVTransform.z * c.y
    ) + uUVOffset;
}

// The three projected coordinates of this fragment (triplanar mapping), and
// the weight of each: |normal|^sharpness, summed to 1. Render space is Y-down
// like a texture, so a wall's texture stands upright with V = y; the sign of
// the normal turns U over on the back faces, so that each face reads the
// right way round from outside rather than mirrored. A floor (normal -y)
// reads with its top away from a camera looking along +z.
//
// "object" reads the model's own axes, which are Y-up like every source
// model: the bridge the model matrix applies (y negated, and z under
// `rightHanded`) is applied here, so both modes project in the same axes.
void triplanar(out highp vec2 uvX, out highp vec2 uvY, out highp vec2 uvZ, out highp vec3 weights) {
    highp vec3 axes = uUVMapping.x < 1.5 ? vec3(1.0, -1.0, uUVMapping.w) : vec3(1.0);
    highp vec3 p = vMapPos * axes;
    highp vec3 n = vMapNormal * axes;
    highp vec3 a = pow(max(abs(n), vec3(1e-5)), vec3(uUVMapping.y));
    weights = a / (a.x + a.y + a.z);
    // uvScale.x along both horizontal axes, uvScale.y along the vertical
    highp vec3 s = p * vec3(uUVTransform.x, uUVTransform.y, uUVTransform.x);
    uvX = projectUV(vec2(n.x < 0.0 ? -s.z : s.z, s.y));
    uvY = projectUV(vec2(n.y < 0.0 ? s.x : -s.x, -s.z));
    uvZ = projectUV(vec2(n.z < 0.0 ? s.x : -s.x, s.y));
}

vec4 ME_effect(vec4 c, vec2 uv) { return c; }

void main(void) {
    // the sky itself, drawn behind everything by Camera3d#setSky: what lies
    // along the direction from the eye through this fragment
    if (uSky.w > 0.5) {
        fragColor = vec4(skyAt(vWorldPos - uEyePosition, 0.0), 1.0);
        return;
    }
    vec4 base;
    // a branch on a uniform: every fragment of the draw takes the same side,
    // so the samples inside keep their derivatives, and a mesh with no
    // projection pays one comparison
    bool projected = uUVMapping.x > 0.5;
    if (projected) {
        highp vec2 uvX;
        highp vec2 uvY;
        highp vec2 uvZ;
        highp vec3 w;
        triplanar(uvX, uvY, uvZ, w);
        base = texture(uSampler, uvX) * w.x
            + texture(uSampler, uvY) * w.y
            + texture(uSampler, uvZ) * w.z;
        // the opacity map is projected alike, so a cutout keeps its shape
        float mapped = texture(uAlphaMap, uvX).r * w.x
            + texture(uAlphaMap, uvY).r * w.y
            + texture(uAlphaMap, uvZ).r * w.z;
        base.a *= mix(1.0, mapped, uHasAlphaMap);
    } else {
        base = texture(uSampler, vRegion);
        // per-texel opacity (MTL map_d) multiplies in BEFORE the cutout, so
        // one material can cut out to the shape of a leaf rather than at a
        // single threshold across the whole surface. Red channel: the format
        // stores a greyscale map, and every channel carries the same value.
        // Sampled unconditionally and WEIGHTED rather than branched: when no
        // map is bound the second sampler is filler (the diffuse texture), so
        // the value is thrown away — and both backends run the identical
        // expression instead of one branching and the other not.
        base.a *= mix(1.0, texture(uAlphaMap, vRegion).r, uHasAlphaMap);
    }

    // Resolved HERE, above the cutout, to match the WGSL twin: the tangent
    // frame comes from dFdx/dFdy, and a `discard` leaves derivatives
    // undefined for every fragment after it. GLSL does not reject that the
    // way WGSL does — it simply produces garbage on some drivers — so both
    // backends take the same shape rather than one relying on leniency.
    // A normal map is not applied under a projection: its detail follows the
    // mesh's own coordinates, which the projection does not.
    highp vec3 shadingNormal = vNormal;
    if (uHasNormalMap > 0.5 && !projected) {
        shadingNormal = perturbNormal(vNormal, vWorldPos, vRegion);
    }
    // metallic (blue) and roughness (green) per texel, scaling the mesh's
    // own (Mesh#metallicRoughnessMap): sampled above the cutout to match the
    // WGSL twin, and weighted rather than branched (with no map the sampler is
    // filler). Not under a projection, which the map's coordinates do not follow.
    vec2 metalRough = mix(
        vec2(1.0),
        texture(uMetalRoughMap, vRegion).bg,
        projected ? 0.0 : uHasMetalRoughMap
    );

    // hard alpha cutout (glTF alphaMode MASK) — discard before any shading
    // so cut-away texels cost nothing and never write depth.
    // Thresholded on the MATERIAL's own alpha, deliberately BEFORE the tint
    // multiply. The cutout describes the shape of the surface, and that shape
    // does not change when the object fades: testing the drawn alpha instead
    // makes a cutout mesh vanish completely the moment its opacity crosses its
    // own threshold — and `Sprite3d` defaults that threshold to 0.5, so half a
    // fade-out was a hard pop.
    if (base.a < uAlphaCutoff) {
        discard;
    }
    base *= vColor;
    base = ME_effect(base, vRegion);

    // A mesh marked `lit` with no usable normals — the 2D-camera path,
    // which leaves world normals unwritten, or geometry that supplied none —
    // would normalize a zero vector to NaN and render BLACK. Degrade to
    // unlit instead: wrong, but recognisably the model rather than a hole.
    // An unlit mesh drawn here only for its texture projection takes the same
    // way out, so it is shaded exactly as the unlit pipeline would.
    highp float nLength = length(vNormal);
    if (nLength < 1e-6 || uUVMapping.z > 0.5) {
        // the emissive term is built exactly as the lit path below builds
        // it, per-instance slot included — degrading to unlit must not also
        // drop an instance's glow
        vec3 unlitEmissive = uEmissive;
#ifdef INSTANCE_DATA
        unlitEmissive += vInstanceData.rgb;
#endif
#ifdef FOG
        fragColor = vec4(applyFog(base.rgb + unlitEmissive * base.a, base.a), base.a);
#else
        fragColor = vec4(base.rgb + unlitEmissive * base.a, base.a);
#endif
        return;
    }
    // `shadingNormal` carries the perturbation resolved above the cutout and
    // keeps `vNormal`'s length, so this divide normalizes both cases alike
    highp vec3 N = shadingNormal / nLength;
    vec3 lit = uAmbient;
    // Blinn-Phong specular, accumulated alongside the diffuse term. Gated on
    // the exponent rather than the colour: `Ns` of 0 is the format's "no
    // highlight", and exporters happily write a non-black `Ks` next to it.
    // The half-vector form (rather than reflect()) is the cheaper of the two
    // and is what the fixed-function pipeline this format predates used.
    vec3 specular = vec3(0.0);
    bool hasSpecular = uShininess > 0.0;
    highp vec3 V = hasSpecular ? normalize(uEyePosition - vWorldPos) : vec3(0.0);
    // ES 3.00 allows a non-constant loop bound, so this runs exactly as many
    // iterations as there are live lights — unused capacity costs nothing,
    // which is what makes a larger cap safe.
    // clamped to the array size, not just taken on trust: if the block ever
    // read as something other than what the writer put there, an unbounded
    // trip count would also index `uLights` out of range
    int count = min(int(uLightCount), __MAX_LIGHTS__);
    for (int i = 0; i < count; i++) {
        highp vec4 pr = uLights[i].posRange;
        highp vec4 dc = uLights[i].dirCone;
        highp vec3 L;
        float atten = 1.0;
        if (pr.w < 0.0) {
            // directional: dirCone.xyz is already the surface->light vector
            L = dc.xyz;
        } else {
            // positional: quadratic falloff over range (the Light2d model —
            // stylized, not physical inverse-square, which is unusable in
            // pixel-unit worlds with unit intensities)
            highp vec3 toLight = pr.xyz - vWorldPos;
            highp float dist = max(length(toLight), 1e-4);
            L = toLight / dist;
            highp float linearAtt = max(0.0, 1.0 - dist / pr.w);
            atten = linearAtt * linearAtt;
            if (dc.w > -1.0) {
                // spot cone: -L is the light->surface direction; fade from
                // the inner cone cosine to the outer
                highp float cd = dot(-L, dc.xyz);
                atten *= smoothstep(dc.w, uLights[i].colorInner.w, cd);
            }
        }
        // Half-Lambert ("wrap") diffuse: dot * 0.5 + 0.5. Softens the
        // terminator and lifts the shadowed side, for a gentler, more
        // diffuse look than hard Lambert (which reads as harsh noon).
        float ndl = dot(N, L) * 0.5 + 0.5;
        float diffuse = ndl * ndl;
        if (uToonBands >= 2.0) {
            // cel shading: the wrapped ramp cut into flat bands, from unlit
            // (ambient alone) up to fully lit. Cut BEFORE the squaring, whose
            // curve would push the terminator (ndl = 0.5) down to a quarter
            // and leave most of a lit surface in the darkest band
            diffuse = min(floor(ndl * uToonBands) / (uToonBands - 1.0), 1.0);
        }
        diffuse *= atten;
        lit += uLights[i].colorInner.rgb * diffuse;
        if (hasSpecular) {
            // masked by the UNWRAPPED Lambert term: half-Lambert lifts the
            // shadowed side, and a highlight on a surface facing away from
            // the light reads as a rendering error
            float facing = max(dot(N, L), 0.0);
            highp vec3 H = normalize(L + V);
            highp float spec = pow(max(dot(N, H), 0.0), uShininess);
            if (uToonBands >= 2.0) {
                // a toon highlight is a hard-edged spot, not a falloff
                spec = step(0.5, spec);
                facing = step(1e-4, facing);
            }
            specular += uLights[i].colorInner.rgb * (spec * facing * atten);
        }
    }

    // Rim light: a glow along the silhouette, where the surface turns away
    // from the eye. Added after the lighting, like the emissive term, so it
    // also picks out the shadowed side. A uniform branch: no rim, no cost.
    vec3 rim = vec3(0.0);
    if (dot(uRim, uRim) > 0.0) {
        float rimEdge = 1.0 - clamp(dot(N, normalize(uEyePosition - vWorldPos)), 0.0, 1.0);
        // toon: a hard-edged band, as the highlight is a hard-edged spot
        rimEdge = uToonBands >= 2.0 ? step(0.6, rimEdge) : rimEdge * rimEdge * rimEdge;
        rim = uRim * rimEdge;
    }

    // the highlight is weighted by the alpha, as the colour is (premultiplied):
    // a see-through texel shines only as much as it shows
    vec3 color = base.rgb * lit + specular * uSpecular * base.a;
    // The sky reflected (Camera3d#setSky), weighted by Fresnel: more of it at
    // grazing angles, and toward the surface's own colour on a metal, which
    // keeps none of its diffuse. Roughness blurs it (a smaller mip) and holds
    // back the grazing boost. A uniform branch: no sky, no cost.
    if (uSky.x > 0.0) {
        highp vec3 toEye = normalize(uEyePosition - vWorldPos);
        float metallic = uMetalRough.x * metalRough.x;
        float roughness = uMetalRough.y * metalRough.y;
        float facing = clamp(dot(N, toEye), 0.0, 1.0);
        vec3 f0 = mix(vec3(0.04), base.rgb, metallic);
        vec3 fresnel = f0 + (max(vec3(1.0 - roughness), f0) - f0) * pow(1.0 - facing, 5.0);
        vec3 sky = skyAt(reflect(-toEye, N), roughness * uSky.z);
        color = base.rgb * lit * (1.0 - metallic) + specular * uSpecular * base.a + sky * fresnel * base.a;
    }

    // emissive self-illuminates: added AFTER lighting so it glows at full
    // strength regardless of the scene lights (neon, lava, glowing eyes).
    // Weighted by the alpha, as the sky is above: the colour is
    // premultiplied, and a see-through texel or a faded mesh glows only as
    // much as it shows.
    vec3 emissive = uEmissive + rim;
#ifdef INSTANCE_DATA
    emissive += vInstanceData.rgb;
#endif
#ifdef FOG
    fragColor = vec4(applyFog(color + emissive * base.a, base.a), base.a);
#else
    fragColor = vec4(color + emissive * base.a, base.a);
#endif
}
