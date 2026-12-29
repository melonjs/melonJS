// Colours are at the precision the application asked for (`highPrecisionShader`),
// injected by `setPrecision`. What places them is `highp` whatever it asked:
// positions, directions, texture coordinates and the fog's distance, which a
// phone's medium precision rounds visibly.
uniform sampler2D uSampler;
uniform float uAlphaCutoff;   // alpha cutout threshold (0 = disabled)
uniform vec3 uEmissive;       // self-illumination color added on top (0 = none)
uniform sampler2D uAlphaMap;  // per-texel opacity (MTL map_d)
uniform float uHasAlphaMap;   // 0 = uAlphaMap is filler, ignore it
varying vec4 vColor;
varying highp vec2 vRegion;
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
varying highp vec3 vFogPos;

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

// Fold distance fog into a PREMULTIPLIED colour.
//
// `rgb` here is already multiplied by `a` (the vertex stage premultiplies
// vColor), so the fog colour has to be scaled by the fragment's own coverage.
// A plain mix toward uFogColor would paint full-strength fog onto
// near-transparent fragments — grey halos around every alpha-cutout leaf, and
// unattenuated fog added on the blended shadow pass.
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
        // linear: 1 at `near`, reaching 0 at `far`
        f = 1.0 - clamp((fogDepth - uFogParams.y) * uFogParams.z, 0.0, 1.0);
    } else {
        // exponential squared: survival = exp(-(density * d)^2)
        highp float dd = fogDepth * uFogParams.w;
        f = exp(-dd * dd);
    }
    return mix(uFogColor * a, rgb, f);
}
#endif


#ifdef INSTANCE_DATA
// per-instance custom slot. The built-in shading reads its rgb as emissive,
// so a forest can glow per tree without a uniform per instance; a CUSTOM mesh
// shader is free to read the same slot as anything else entirely.
varying vec4 vInstanceData;
#endif

// The mesh-hosted ShaderEffect hook (#1658). Identity by default — every
// compiler inlines it away, so an un-effected mesh pays nothing. When an
// effect is hosted, `spliceEffect` replaces this definition with one that
// calls the effect's `apply()`, and pastes the effect body above it.
//
// Deliberately a FUNCTION and not a marker comment: the shader pipeline
// strips comments, so a comment cannot be relied on to reach the splicer.
vec4 ME_effect(vec4 c, vec2 uv) { return c; }

void main(void) {
    vec4 texel = texture2D(uSampler, vRegion);
    // per-texel opacity (MTL map_d) multiplies in BEFORE the cutout, so one
    // material can cut out to the shape of a leaf rather than at a single
    // threshold across the whole surface. Red channel: the format stores a
    // greyscale map, and every channel carries the same value.
    // Sampled unconditionally and WEIGHTED rather than branched: when no map
    // is bound the second sampler is filler (the diffuse texture), so the
    // value is thrown away — and both backends run the identical expression
    // instead of one branching and the other not.
    texel.a *= mix(1.0, texture2D(uAlphaMap, vRegion).r, uHasAlphaMap);
    // hard alpha cutout (glTF alphaMode MASK): drop fully-transparent texels
    // so foliage / fences / decals read crisp without blending or sorting.
    // Thresholded on the MATERIAL's own alpha, deliberately BEFORE the tint
    // multiply. The cutout describes the shape of the surface, and that shape
    // does not change when the object fades: testing the drawn alpha instead
    // makes a cutout mesh vanish completely the moment its opacity crosses its
    // own threshold — and `Sprite3d` defaults that threshold to 0.5, so half a
    // fade-out was a hard pop.
    if (texel.a < uAlphaCutoff) {
        discard;
    }
    vec4 color = texel * vColor;
    color = ME_effect(color, vRegion);
    // emissive adds a self-lit color on top (neon, lava, screens); the unlit
    // path has no lighting, so it's simply added to the base color. The
    // colour is premultiplied, so the glow is weighted by the alpha too: a
    // see-through texel, or a faded mesh, glows only as much as it shows.
    vec3 emissive = uEmissive;
#ifdef INSTANCE_DATA
    emissive += vInstanceData.rgb;
#endif
#ifdef FOG
    gl_FragColor = vec4(applyFog(color.rgb + emissive * color.a, color.a), color.a);
#else
    gl_FragColor = vec4(color.rgb + emissive * color.a, color.a);
#endif
}
