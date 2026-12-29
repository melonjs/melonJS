#version 300 es
// Vertices are always placed at full precision, whatever the application asked
// for: at medium precision a phone rounds positions, and a model wobbles.
precision highp float;
// Instanced lit mesh vertex shader (#1508).
//
// The lit mesh vertex stage drawn many times from one copy of the geometry:
// `aVertex`/`aRegion`/`aColor`/`aNormal` advance per vertex, the `aInstance*`
// attributes once per INSTANCE (their buffer is declared with a divisor of 1):
//
//   clip = projection × view × model(group) × instance × vertex
//
// GLSL ES 3.00 for the same reason mesh-lit.vert is — the fragment stage reads
// light data from a uniform block, and both stages of a program must share a
// dialect. (The UNLIT instanced shader stays ES 1.00: `attribute mat4`/`vec4`
// are legal there, so instancing itself forces no dialect change.)
//
// The instance transform arrives as three ROW-major vec4 rows rather than a
// full mat4 — the bottom row of an affine matrix is always (0,0,0,1), so
// storing it would waste 16 bytes and an attribute slot per instance. GLSL's
// mat4 constructor takes COLUMNS, hence the transpose below.
in vec3 aVertex;
in vec2 aRegion;
in vec4 aColor;
in vec3 aNormal;

in vec4 aInstanceRow0;
in vec4 aInstanceRow1;
in vec4 aInstanceRow2;
#ifdef INSTANCE_COLORS
in vec4 aInstanceColor;
#endif
#ifdef INSTANCE_DATA
in vec4 aInstanceData;
#endif

uniform mat4 uProjectionMatrix;
uniform mat4 uViewMatrix;
uniform mat4 uModelMatrix;
uniform vec4 uTint;
// The mesh's UV transform (uvScale / uvOffset / uvRotation / uvPivot), folded
// on the CPU into one affine map: uv' = uv + M * uv + uUVOffset, where xy and
// zw are the rows of M, the 2x2 part LESS the identity. Stored that way so
// that zero, which is what a uniform nobody wrote reads, is the identity.
uniform vec4 uUVTransform;
uniform vec2 uUVOffset;
// The texture projection (Mesh#uvMapping): x = mode (0 the mesh's own
// coordinates, 1 "object", 2 "world"), y = blend sharpness, z = 1 for an
// unlit mesh drawn here only for the projection, w = the sign the axis bridge
// gives z. Zero, which is what a uniform nobody wrote reads, is mode 0.
uniform vec4 uUVMapping;

out vec2 vRegion;
out vec4 vColor;
out vec3 vNormal;
out vec3 vWorldPos;
// what a projection reads: the model's own position and normal for "object",
// the placed ones for "world" (unread in mode 0)
out vec3 vMapPos;
out vec3 vMapNormal;
#ifdef FOG
out vec3 vFogPos;  // view-space position, the fog measured from it per fragment
#endif
#ifdef INSTANCE_DATA
out vec4 vInstanceData;
#endif

mat4 instanceMatrix() {
    return mat4(
        vec4(aInstanceRow0.x, aInstanceRow1.x, aInstanceRow2.x, 0.0),
        vec4(aInstanceRow0.y, aInstanceRow1.y, aInstanceRow2.y, 0.0),
        vec4(aInstanceRow0.z, aInstanceRow1.z, aInstanceRow2.z, 0.0),
        vec4(aInstanceRow0.w, aInstanceRow1.w, aInstanceRow2.w, 1.0));
}

void main(void) {
    mat4 instance = instanceMatrix();
    vec4 worldPos = uModelMatrix * instance * vec4(aVertex, 1.0);
    gl_Position = uProjectionMatrix * uViewMatrix * worldPos;
    vWorldPos = worldPos.xyz;
#ifdef FOG
    // The view-space position, for the fragment stage to measure the fog
    // distance from: a distance taken here would be interpolated across the
    // triangle, and a distance is not linear across one, where a position is.
    // The clip position above keeps its own product: re-associating it could
    // shift vertices by an ulp, and a scene without fog must be unchanged.
    vec3 viewPos = (uViewMatrix * worldPos).xyz;
    vFogPos = viewPos;
#endif

    vec4 tinted = aColor * uTint;
#ifdef INSTANCE_COLORS
    tinted *= aInstanceColor;
#endif
    vColor = vec4(tinted.rgb * tinted.a, tinted.a);

    // Rotate the normal into world space through BOTH transforms, in the same
    // order the position takes them. Uniform scale cancels when the fragment
    // shader renormalizes; non-uniform scale is approximated exactly as the
    // non-instanced path approximates it (an exact result would need the
    // inverse-transpose) — so an instanced mesh shades like its uninstanced
    // twin rather than subtly differently.
    vNormal = mat3(uModelMatrix) * mat3(instance) * aNormal;
    // the mesh's own coordinates through its UV transform; under a
    // projection they are left as they are, and the fragment stage projects
    vRegion = uUVMapping.x < 0.5
        ? aRegion + vec2(dot(uUVTransform.xy, aRegion), dot(uUVTransform.zw, aRegion)) + uUVOffset
        : aRegion;
    vMapPos = uUVMapping.x < 1.5 ? aVertex : worldPos.xyz;
    vMapNormal = uUVMapping.x < 1.5 ? aNormal : vNormal;
#ifdef INSTANCE_DATA
    vInstanceData = aInstanceData;
#endif
}
