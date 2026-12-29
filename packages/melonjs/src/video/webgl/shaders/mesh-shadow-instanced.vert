// Instanced ground-shadow vertex shader (#1515).
//
// One flat blob per instance, drawn from the SAME instance buffer the mesh
// itself uses — so a forest of a hundred thousand trees costs one extra draw
// call, not a hundred thousand.
//
// This is a STANDALONE shader, not a variant of the instanced mesh family,
// and that is the whole trick. It reads only the three transform rows, never
// `aInstanceColor` or `aInstanceData`, which means:
//
//   * one shader serves every record layout — no hasColor/hasData matrix;
//   * a forest with per-instance colour and per-instance emissive cannot end
//     up with coloured, glowing shadows, because neither slot is read;
//   * the vertex layout can declare just the rows, leaving the buffer's
//     stride and offsets untouched.
//
// Each blob is built here from its own instance, the steps the per-object
// tier takes on the CPU (`footprintAxes` in renderable/groundshadow.js): the
// prototype's box, turned and scaled by the instance, flattened onto the
// ground; the shadow of the ellipsoid filling it; the shorter axis held to
// half the longer; a fade as the instance rises above a named floor; then the
// set's stretch and tilt, and the whole moved under the middle of the model.
// So a blob turns with its instance, follows one tipped over, and fades as it
// rises, though the set shares one quad and one plane.
//
// Flattening onto the ground is `uModelMatrix`'s job: the caller passes the
// group matrix with its Y ROW replaced by the floor's plane equation (zero on
// level ground, the slope's gradient otherwise) and its translation Y set to
// the ground height, so whatever Y this stage produces is discarded and every
// blob is projected onto the floor. The tilt in `uShadowWarp` turns a blob
// into the plane first, and a vector in the plane projects onto itself.
// Vertices are always placed at full precision, whatever the application asked
// for: at medium precision a phone rounds positions, and a model wobbles.
precision highp float;
attribute vec3 aVertex;
attribute vec2 aRegion;
attribute vec4 aColor;

attribute vec4 aInstanceRow0;
attribute vec4 aInstanceRow1;
attribute vec4 aInstanceRow2;

uniform mat4 uProjectionMatrix;
uniform mat4 uViewMatrix;
uniform mat4 uModelMatrix;
uniform vec4 uTint;
// what the set shares (see InstancedMesh#_drawInstancedGroundShadow):
// the prototype's half-sizes, w = 2 x spread x shadowScale
uniform vec4 uShadowSize;
// the middle of the prototype's box, w = 1 / the fade span (0: no fade)
uniform vec4 uShadowCentre;
// the stretch then the tilt, a 2x2 matrix by columns
uniform vec4 uShadowWarp;
// a group-local point's height above the floor: dot(uShadowPlane, (p, 1))
uniform vec4 uShadowPlane;

varying vec2 vRegion;
varying vec4 vColor;
#ifdef FOG
varying vec3 vFogPos;  // view-space position, the fog measured from it per fragment
#endif

void main(void) {
    vec3 instancePos = vec3(aInstanceRow0.w, aInstanceRow1.w, aInstanceRow2.w);
    vec3 axisX = vec3(aInstanceRow0.x, aInstanceRow1.x, aInstanceRow2.x);
    vec3 axisY = vec3(aInstanceRow0.y, aInstanceRow1.y, aInstanceRow2.y);
    vec3 axisZ = vec3(aInstanceRow0.z, aInstanceRow1.z, aInstanceRow2.z);

    // the box's three half-axes, turned and scaled by this instance, on the
    // ground; the shadow of the ellipsoid filling the box is the ellipse
    // a aT + b bT + c cT, whose axes are its eigenvectors
    vec2 a = axisX.xz * uShadowSize.x;
    vec2 b = axisY.xz * uShadowSize.y;
    vec2 c = axisZ.xz * uShadowSize.z;
    float p = a.x * a.x + b.x * b.x + c.x * c.x;
    float q = a.x * a.y + b.x * b.y + c.x * c.y;
    float r = a.y * a.y + b.y * b.y + c.y * c.y;
    // atan(0, 0) is undefined in GLSL; a round blob takes any axes
    float angle = 0.0;
    if (abs(q) + abs(p - r) > 0.0) {
        angle = 0.5 * atan(2.0 * q, p - r);
    }
    vec2 e1 = vec2(cos(angle), sin(angle));
    vec2 e2 = vec2(-e1.y, e1.x);
    float l1 = sqrt(max(p * e1.x * e1.x + 2.0 * q * e1.x * e1.y + r * e1.y * e1.y, 0.0));
    float l2 = sqrt(max(p * e2.x * e2.x + 2.0 * q * e2.x * e2.y + r * e2.y * e2.y, 0.0));
    // never thinner than half its length (SHADOW_MIN_AXIS_RATIO)
    float least = 0.5 * max(l1, l2);
    l1 = max(l1, least);
    l2 = max(l2, least);

    // the middle of the model's box, from the instance's origin
    vec3 centre = axisX * uShadowCentre.x + axisY * uShadowCentre.y
        + axisZ * uShadowCentre.z;

    // the fade as the instance rises above the floor, measured from its
    // origin in blob radii, as a single mesh's is
    float extent = 0.5 * (l1 + l2);
    float strength = 1.0;
    if (uShadowCentre.w > 0.0 && extent > 0.0) {
        float height = dot(uShadowPlane, vec4(instancePos, 1.0));
        strength = clamp(1.0 - height * uShadowCentre.w / extent, 0.0, 1.0);
        // wholly under the floor, nothing of it is there to darken it: the
        // highest point of its box, as Mesh#_isUnderFloor
        float top = height + dot(uShadowPlane.xyz, centre)
            + abs(dot(uShadowPlane.xyz, axisX)) * uShadowSize.x
            + abs(dot(uShadowPlane.xyz, axisY)) * uShadowSize.y
            + abs(dot(uShadowPlane.xyz, axisZ)) * uShadowSize.z;
        if (top < -extent * 0.001) {
            strength = 0.0;
        }
    }

    // this corner of the quad (a unit square, +-0.5), then the set's stretch
    // and tilt, under the middle of the model
    vec2 corner = (e1 * (l1 * aVertex.x) + e2 * (l2 * aVertex.z))
        * (uShadowSize.w * (0.5 + 0.5 * strength));
    corner = mat2(uShadowWarp.xy, uShadowWarp.zw) * corner;
    vec3 local = instancePos + centre + vec3(corner.x, 0.0, corner.y);

    gl_Position = uProjectionMatrix * uViewMatrix * uModelMatrix
        * vec4(local, 1.0);
#ifdef FOG
    // The view-space position, for the fragment stage to measure the fog
    // distance from: a distance taken here would be interpolated across the
    // triangle, and a distance is not linear across one, where a position is.
    // The clip position above keeps its own product: re-associating it could
    // shift vertices by an ulp, and a scene without fog must be unchanged.
    vec4 viewPos = uViewMatrix * uModelMatrix * vec4(local, 1.0);
    vFogPos = viewPos.xyz;
#endif

    // tint first, then premultiply — matches the fragment shader's expectation
    vec4 tinted = aColor * uTint;
    vColor = vec4(tinted.rgb * tinted.a, tinted.a) * strength;
    vRegion = aRegion;
}
