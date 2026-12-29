// Mesh vertex shader (retained-mode).
//
// Vertices arrive in MODEL space and are placed by uniforms rather than by
// CPU-side transformation, so moving/rotating/scaling a mesh costs a uniform
// update instead of re-uploading its geometry:
//
//   clip = projection × view × model × vertex
//
// `uModelMatrix` carries the mesh's own transform (including the Y/Z axis
// bridge and mesh scale); `uViewMatrix` carries the camera view plus any
// ancestor container transform. Both are always written before a draw — the
// accumulation path (2D camera, vertices pre-projected on the CPU) pushes
// identity explicitly. Note GLSL uniforms default to ZERO, not identity, so a
// path that reached this shader without setting them would collapse every
// vertex onto the origin rather than drawing untransformed.
// Vertices are always placed at full precision, whatever the application asked
// for: at medium precision a phone rounds positions, and a model wobbles.
precision highp float;
attribute vec3 aVertex;
attribute vec2 aRegion;
attribute vec4 aColor;

uniform mat4 uProjectionMatrix;
uniform mat4 uViewMatrix;
uniform mat4 uModelMatrix;
// Per-draw tint × global alpha. Kept out of the vertex data so that changing
// a mesh's tint never invalidates its retained geometry.
uniform vec4 uTint;
// The mesh's UV transform (uvScale / uvOffset / uvRotation / uvPivot), folded
// on the CPU into one affine map: uv' = uv + M * uv + uUVOffset, where xy and
// zw are the rows of M, the 2x2 part LESS the identity. Stored that way so
// that zero, which is what a uniform nobody wrote reads, is the identity.
uniform vec4 uUVTransform;
uniform vec2 uUVOffset;

varying vec2 vRegion;
varying vec4 vColor;
#ifdef FOG
varying vec3 vFogPos;  // view-space position, the fog measured from it per fragment
#endif

void main(void) {
    gl_Position =
        uProjectionMatrix * uViewMatrix * uModelMatrix * vec4(aVertex, 1.0);
#ifdef FOG
    // The view-space position, for the fragment stage to measure the fog
    // distance from: a distance taken here would be interpolated across the
    // triangle, and a distance is not linear across one, where a position is.
    // The clip position above keeps its own product: re-associating it could
    // shift vertices by an ulp, and a scene without fog must be unchanged.
    vec4 viewPos = uViewMatrix * uModelMatrix * vec4(aVertex, 1.0);
    vFogPos = viewPos.xyz;
#endif
    // tint first, then premultiply — matches the fragment shader's expectation
    vec4 tinted = aColor * uTint;
    vColor = vec4(tinted.rgb * tinted.a, tinted.a);
    vRegion = aRegion + vec2(dot(uUVTransform.xy, aRegion), dot(uUVTransform.zw, aRegion)) + uUVOffset;
}
