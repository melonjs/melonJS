import {
	BitmapText,
	Bounds,
	Camera2d,
	Camera3d,
	Color,
	Container,
	Entity,
	game,
	ImageLayer,
	Matrix3d,
	Mesh,
	math,
	plugin,
	Renderable,
	Text,
	Vector2d,
	Vector3d,
} from "melonjs";

/**
 * Shared scratch `Bounds` for `adapter.getBodyAABB()` and `Vector2d`
 * for `adapter.getVelocity()`. Both adapter methods take an `out`
 * parameter so the debug plugin can poll every frame without
 * allocating — across many renderables a single reused scratch is
 * fine because we draw immediately after the call and never hand the
 * reference outside the patch.
 */
const sharedBodyAABB = new Bounds();
const sharedBodyVel = new Vector2d();

// Scratch for the 3D overlay. The 8 box corners (world space) and their
// projected screen positions are reused every frame; the two matrices
// save/restore the perspective projection around the screen-space pass that
// strokes the outlines. Single-instance is safe — drawing is synchronous.
const _meshCorners = Array.from({ length: 8 }, () => {
	return new Vector3d();
});
const _meshScreen = Array.from({ length: 8 }, () => {
	return new Vector2d();
});
const _bodyMin = new Vector3d();
const _bodyMax = new Vector3d();
const _meshSavedProj = new Matrix3d();
const _meshScreenProj = new Matrix3d();
// Scratch for the Sphere wireframe: three great circles, one per world
// plane, projected one point at a time
const SPHERE_SEGMENTS = 24;
const _ringWorld = new Vector3d();
const _ringScreen = Array.from({ length: 3 * (SPHERE_SEGMENTS + 1) }, () => {
	return new Vector2d();
});
const _ringDrawable = [false, false, false];
// Scratch for the Capsule3d wireframe: its two end rings and its outline in
// the two upright planes, projected like the sphere's rings.
const CAPSULE_LOOPS = 4;
const _loopScreen = Array.from(
	{ length: CAPSULE_LOOPS * (SPHERE_SEGMENTS + 1) },
	() => {
		return new Vector2d();
	},
);
const _loopDrawable = [false, false, false, false];
// Scratch for the TriangleMesh3d wireframe. A mesh's edges are found once
// (each one once, though two triangles share it) and kept with the mesh; its
// vertices are projected each frame into `_wireScreen`, grown to fit.
const _wireEdges = new WeakMap();
const _wireScreenPoint = new Vector2d();
let _wireScreen = new Float32Array(0);
let _wireSeen = new Uint8Array(0);
// Past this many edges the wireframe would cost more than the scene it is
// drawn over: such a mesh is drawn as the box around it
const WIRE_EDGE_LIMIT = 6000;

// the 12 edges of a box, indexing the 8 corners laid out by
// `outlineBox`: near face (z=min) 0-3, far face (z=max) 4-7.
const BOX_EDGES = [
	[0, 1],
	[1, 2],
	[2, 3],
	[3, 0], // near face
	[4, 5],
	[5, 6],
	[6, 7],
	[7, 4], // far face
	[0, 4],
	[1, 5],
	[2, 6],
	[3, 7], // connecting edges
];

/**
 * The lines of one colour of the 3D overlay, in the camera's pixels.
 *
 * Under a `Camera3d` every outline is projected point by point and stroked
 * against a screen ortho. Stroked one shape at a time, each shape switched
 * the renderer to that ortho and back, and flushed: a draw call per shape, in
 * the middle of the world. The lines are collected here instead, while the
 * world draws, and stroked all at once when its camera is done with it
 * ({@link strokeOutlines}).
 */
class Outlines {
	/**
	 * @param {Color} color - the colour the lines are stroked in
	 */
	constructor(color) {
		this.color = color;
		// x0, y0, x1, y1 for each line, grown to fit
		this.points = new Float32Array(1024);
		this.count = 0;
	}

	/**
	 * Add one line.
	 * @param {number} x0
	 * @param {number} y0
	 * @param {number} x1
	 * @param {number} y1
	 */
	add(x0, y0, x1, y1) {
		const o = this.count * 4;
		if (o + 4 > this.points.length) {
			const grown = new Float32Array(this.points.length * 2);
			grown.set(this.points);
			this.points = grown;
		}
		const p = this.points;
		p[o] = x0;
		p[o + 1] = y0;
		p[o + 2] = x1;
		p[o + 3] = y1;
		this.count++;
	}

	/**
	 * Stroke every line, under the projection already set.
	 * @param {*} renderer
	 */
	stroke(renderer) {
		if (this.count === 0) {
			return;
		}
		renderer.setColor(this.color);
		const p = this.points;
		const end = this.count * 4;
		for (let o = 0; o < end; o += 4) {
			renderer.strokeLine(p[o], p[o + 1], p[o + 2], p[o + 3]);
		}
	}
}

// green: a mesh's own geometry box; red: what a body collides as
const _geometryLines = new Outlines(new Color(0, 128, 0));
const _shapeLines = new Outlines(new Color(255, 0, 0));
// the camera the lines were projected through: the one to stroke them
let _outlineCamera;

/**
 * Stroke the 3D overlay's lines, once the camera they were projected through
 * has drawn the world: one switch to the screen ortho, and one flush, for
 * the whole overlay. Called as each camera finishes; another camera (a
 * minimap) drops the lines its own draw collected, which were projected
 * through the game's camera and do not belong in its view.
 *
 * Swaps to a screen-space ortho projection so the projected pixel
 * coordinates draw 1:1. The projection isn't part of the save/restore stack,
 * so it's saved/restored explicitly (same pattern as the renderer's own blit
 * path), and the lines are flushed under the ortho before it is put back, or
 * they'd be re-projected on the next flush.
 * @param {*} renderer
 * @param {import("melonjs").Camera2d} camera - the camera done drawing
 */
function strokeOutlines(renderer, camera) {
	if (
		camera === _outlineCamera &&
		(_geometryLines.count > 0 || _shapeLines.count > 0)
	) {
		renderer.save();
		_meshSavedProj.copy(renderer.projectionMatrix);
		renderer.currentTransform.identity();
		_meshScreenProj.ortho(0, camera.width, camera.height, 0, -1, 1);
		renderer.setProjection(_meshScreenProj);
		renderer.lineWidth = 1;
		_geometryLines.stroke(renderer);
		_shapeLines.stroke(renderer);
		renderer.flush();
		renderer.setProjection(_meshSavedProj);
		renderer.restore();
	}
	_geometryLines.count = 0;
	_shapeLines.count = 0;
	_outlineCamera = undefined;
}

/**
 * Outline a {@link Mesh}'s world-space 3D bounding box in green, under a
 * `Camera3d`: the 8 corners of `mesh.getBounds3d()` are projected to the
 * screen via `camera.worldToScreen`, and its 12 edges added to the lines
 * stroked once the world is drawn, so they land exactly where the
 * perspective-projected mesh is drawn.
 *
 * This replaces the flat 2D `getBounds()` rectangle the generic overlay would
 * draw, which cannot describe a 3D mesh's extent.
 * @param {import("./index").DebugPanelPlugin} panel
 * @param {import("melonjs").Mesh} mesh
 * @param {import("melonjs").Camera3d} camera
 */
function outlineMesh(panel, mesh, camera) {
	const box = mesh.getBounds3d();
	if (!box.isFinite()) {
		return;
	}
	outlineBox(panel, camera, box.min, box.max, _geometryLines);
}

/**
 * Outline an axis-aligned world-space box, in SCREEN space.
 *
 * Under a `Camera3d` the renderer is mid-perspective-projection, so the flat
 * `renderer.stroke(shape)` the 2D overlay uses draws nothing meaningful — the
 * box has to be projected corner by corner and stroked against a screen ortho.
 * That is why a 3D scene's debug overlay cannot simply reuse the 2D path.
 * @param {import("./index").DebugPanelPlugin} panel
 * @param {Camera3d} camera
 * @param {Vector3d} min - world-space minimum corner
 * @param {Vector3d} max - world-space maximum corner
 * @param {Outlines} lines - the lines to add it to
 */
function outlineBox(panel, camera, min, max, lines) {
	// near face (z = min): 0..3, far face (z = max): 4..7
	_meshCorners[0].set(min.x, min.y, min.z);
	_meshCorners[1].set(max.x, min.y, min.z);
	_meshCorners[2].set(max.x, max.y, min.z);
	_meshCorners[3].set(min.x, max.y, min.z);
	_meshCorners[4].set(min.x, min.y, max.z);
	_meshCorners[5].set(max.x, min.y, max.z);
	_meshCorners[6].set(max.x, max.y, max.z);
	_meshCorners[7].set(min.x, max.y, max.z);
	for (let i = 0; i < 8; i++) {
		// worldToScreen returns null for a corner at/behind the camera —
		// projecting it would mirror the point and draw edges shooting across
		// the screen, so skip the whole box when the mesh straddles the camera.
		if (camera.worldToScreen(_meshCorners[i], _meshScreen[i]) === null) {
			return;
		}
	}

	for (const [a, b] of BOX_EDGES) {
		lines.add(
			_meshScreen[a].x,
			_meshScreen[a].y,
			_meshScreen[b].x,
			_meshScreen[b].y,
		);
	}
	panel.counters.inc("shapes");
}

/**
 * Outline a sphere as three great circles, one in each world plane.
 *
 * A cube around it would be easier and says the wrong thing: the corners of
 * that cube stick out by 73% of the radius, so a shape that reads as touching
 * its neighbour in the overlay is still clear of it in the simulation, and the
 * reader cannot tell the box IS a sphere. Three rings are unambiguous at a
 * glance and show the real radius in every direction.
 * @param {import("./index").DebugPanelPlugin} panel
 * @param {Camera3d} camera
 * @param {Vector3d} centre - the sphere's world centre
 * @param {number} radius - its radius in world units
 * @param {Outlines} lines - the lines to add it to
 */
function outlineSphere(panel, camera, centre, radius, lines) {
	for (let ring = 0; ring < 3; ring++) {
		_ringDrawable[ring] = true;
		for (let i = 0; i <= SPHERE_SEGMENTS; i++) {
			const a = (i / SPHERE_SEGMENTS) * math.TAU;
			const c = Math.cos(a) * radius;
			const s2 = Math.sin(a) * radius;
			if (ring === 0) {
				_ringWorld.set(centre.x + c, centre.y + s2, centre.z);
			} else if (ring === 1) {
				_ringWorld.set(centre.x + c, centre.y, centre.z + s2);
			} else {
				_ringWorld.set(centre.x, centre.y + c, centre.z + s2);
			}
			const out = _ringScreen[ring * (SPHERE_SEGMENTS + 1) + i];
			// null for a point at or behind the camera: projecting it mirrors
			// the point and throws an edge across the screen, so that ring is
			// dropped rather than drawn wrong
			if (camera.worldToScreen(_ringWorld, out) === null) {
				_ringDrawable[ring] = false;
				break;
			}
		}
	}
	if (!_ringDrawable[0] && !_ringDrawable[1] && !_ringDrawable[2]) {
		return;
	}

	for (let ring = 0; ring < 3; ring++) {
		if (!_ringDrawable[ring]) {
			continue;
		}
		const base = ring * (SPHERE_SEGMENTS + 1);
		for (let i = 0; i < SPHERE_SEGMENTS; i++) {
			const a = _ringScreen[base + i];
			const b = _ringScreen[base + i + 1];
			lines.add(a.x, a.y, b.x, b.y);
		}
	}
	panel.counters.inc("shapes");
}

/**
 * Outline an upright capsule: the ring at each end of its straight part, and
 * its outline in the two upright world planes.
 *
 * As for a sphere, the box around it would say the wrong thing: a capsule is
 * what a character uses BECAUSE it has no corners, and the overlay is where
 * one checks that it clears the corner of a wall.
 * @param {import("./index").DebugPanelPlugin} panel
 * @param {Camera3d} camera
 * @param {Vector3d} centre - the capsule's world centre
 * @param {number} radius - its radius in world units
 * @param {number} halfSegment - half the length of its straight part
 * @param {Outlines} lines - the lines to add it to
 */
function outlineCapsule(panel, camera, centre, radius, halfSegment, lines) {
	for (let loop = 0; loop < CAPSULE_LOOPS; loop++) {
		_loopDrawable[loop] = true;
		for (let i = 0; i <= SPHERE_SEGMENTS; i++) {
			const a = (i / SPHERE_SEGMENTS) * math.TAU;
			const c = Math.cos(a) * radius;
			const s2 = Math.sin(a) * radius;
			if (loop < 2) {
				// the ring round each end of the straight part
				const y = centre.y + (loop === 0 ? -halfSegment : halfSegment);
				_ringWorld.set(centre.x + c, y, centre.z + s2);
			} else {
				// a half circle on each end; closing the loop from one half
				// to the other draws the two straight sides
				const y =
					centre.y + s2 + (i < SPHERE_SEGMENTS / 2 ? 1 : -1) * halfSegment;
				if (loop === 2) {
					_ringWorld.set(centre.x + c, y, centre.z);
				} else {
					_ringWorld.set(centre.x, y, centre.z + c);
				}
			}
			const out = _loopScreen[loop * (SPHERE_SEGMENTS + 1) + i];
			// a point at or behind the camera: drop the loop, as for a sphere
			if (camera.worldToScreen(_ringWorld, out) === null) {
				_loopDrawable[loop] = false;
				break;
			}
		}
	}
	if (
		!_loopDrawable.some((drawable) => {
			return drawable;
		})
	) {
		return;
	}

	for (let loop = 0; loop < CAPSULE_LOOPS; loop++) {
		if (!_loopDrawable[loop]) {
			continue;
		}
		const base = loop * (SPHERE_SEGMENTS + 1);
		for (let i = 0; i < SPHERE_SEGMENTS; i++) {
			const a = _loopScreen[base + i];
			const b = _loopScreen[base + i + 1];
			lines.add(a.x, a.y, b.x, b.y);
		}
		if (loop >= 2) {
			// the two half circles are 2 × halfSegment apart: stepping from
			// one to the other half way round drew one straight side, and
			// the last point back to the first is the other
			const a = _loopScreen[base + SPHERE_SEGMENTS];
			const b = _loopScreen[base];
			lines.add(a.x, a.y, b.x, b.y);
		}
	}
	panel.counters.inc("shapes");
}

/**
 * The edges of a triangle mesh, each once, as pairs of vertex indices.
 * @param {import("melonjs").TriangleMesh3d} mesh
 * @returns {Uint32Array}
 */
function edgesOf(mesh) {
	const cached = _wireEdges.get(mesh);
	if (cached !== undefined && cached.indices === mesh.indices) {
		return cached.edges;
	}
	const idx = mesh.indices;
	const count = mesh.vertices.length / 3;
	const seen = new Set();
	const edges = [];
	for (let t = 0; t + 2 < idx.length; t += 3) {
		for (let k = 0; k < 3; k++) {
			const a = idx[t + k];
			const b = idx[t + ((k + 1) % 3)];
			const key = a < b ? a * count + b : b * count + a;
			if (!seen.has(key)) {
				seen.add(key);
				edges.push(a, b);
			}
		}
	}
	const list = Uint32Array.from(edges);
	_wireEdges.set(mesh, { indices: idx, edges: list });
	return list;
}

/**
 * Outline a triangle mesh's own triangles: the surface a body lands on and
 * walks, which the box around it says nothing about (a ramp and the air
 * above it are the same box).
 * @param {import("./index").DebugPanelPlugin} panel
 * @param {Camera3d} camera
 * @param {import("melonjs").TriangleMesh3d} mesh
 * @param {number} ox - world position of the mesh's own origin
 * @param {number} oy
 * @param {number} oz
 * @param {Outlines} lines - the lines to add it to
 * @returns {boolean} false when the mesh has too many edges to draw
 */
function outlineTriangles(panel, camera, mesh, ox, oy, oz, lines) {
	const edges = edgesOf(mesh);
	if (edges.length / 2 > WIRE_EDGE_LIMIT) {
		return false;
	}
	const v = mesh.vertices;
	const count = v.length / 3;
	if (_wireScreen.length < count * 2) {
		_wireScreen = new Float32Array(count * 2);
		_wireSeen = new Uint8Array(count);
	}
	// each vertex projected once; one at or behind the camera is marked, and
	// its edges are left out
	for (let i = 0; i < count; i++) {
		_ringWorld.set(ox + v[i * 3], oy + v[i * 3 + 1], oz + v[i * 3 + 2]);
		if (camera.worldToScreen(_ringWorld, _wireScreenPoint) === null) {
			_wireSeen[i] = 0;
		} else {
			_wireSeen[i] = 1;
			_wireScreen[i * 2] = _wireScreenPoint.x;
			_wireScreen[i * 2 + 1] = _wireScreenPoint.y;
		}
	}

	for (let e = 0; e < edges.length; e += 2) {
		const a = edges[e];
		const b = edges[e + 1];
		if (_wireSeen[a] === 1 && _wireSeen[b] === 1) {
			lines.add(
				_wireScreen[a * 2],
				_wireScreen[a * 2 + 1],
				_wireScreen[b * 2],
				_wireScreen[b * 2 + 1],
			);
		}
	}
	panel.counters.inc("shapes");
	return true;
}

/**
 * Outline a renderable's collision shapes as 3D wireframes, for a scene under
 * a `Camera3d`.
 *
 * The 2D overlay strokes `shape` directly, which a perspective projection
 * turns into nothing viewable — and a `Box3d` has a DEPTH the flat path could
 * not show even if it drew. Shapes come from the adapter in renderable-local
 * coordinates, so world space is the renderable's absolute position plus the
 * shape's own offset.
 *
 * A 2D shape in a 3D scene is drawn as a flat box at the renderable's depth,
 * which is what it collides as.
 * @param {import("./index").DebugPanelPlugin} panel
 * @param {import("melonjs").PhysicsAdapter} adapter
 * @param {import("melonjs").default.Renderable} renderable
 * @param {Camera3d} camera
 */
function outlineBodyShapes(panel, adapter, renderable, camera) {
	const origin = renderable.getAbsolutePosition();
	// `getAbsolutePosition()` only carries z from melonJS 20.2; before that it
	// was 2D, and reading `.z` off it would project the whole box to NaN. The
	// renderable's own depth is the same value for anything not nested under a
	// depth-shifted ancestor, which is the overlay's common case.
	const originZ = origin.z ?? renderable.depth ?? 0;
	for (const shape of adapter.getBodyShapes(renderable)) {
		if (shape.type === "Box3d") {
			const half = shape.halfExtents;
			_bodyMin.set(
				origin.x + shape.pos.x - half.x,
				origin.y + shape.pos.y - half.y,
				originZ + shape.pos.z - half.z,
			);
			_bodyMax.set(
				origin.x + shape.pos.x + half.x,
				origin.y + shape.pos.y + half.y,
				originZ + shape.pos.z + half.z,
			);
		} else if (shape.type === "Sphere") {
			// drawn as a sphere, not as the box around it
			_bodyMin.set(
				origin.x + shape.pos.x,
				origin.y + shape.pos.y,
				originZ + shape.pos.z,
			);
			outlineSphere(
				panel,
				camera,
				_bodyMin,
				Math.abs(shape.radius),
				_shapeLines,
			);
			continue;
		} else if (shape.type === "Capsule3d") {
			// drawn as a capsule, not as the box around it
			_bodyMin.set(
				origin.x + shape.pos.x,
				origin.y + shape.pos.y,
				originZ + shape.pos.z,
			);
			outlineCapsule(
				panel,
				camera,
				_bodyMin,
				Math.abs(shape.radius),
				shape.halfSegment,
				_shapeLines,
			);
			continue;
		} else if (
			shape.type === "TriangleMesh3d" &&
			outlineTriangles(
				panel,
				camera,
				shape,
				origin.x + shape.pos.x,
				origin.y + shape.pos.y,
				originZ + shape.pos.z,
				_shapeLines,
			)
		) {
			// drawn as its own triangles
			continue;
		} else if (typeof shape.getBounds3d === "function") {
			// any other shape with depth (a hull, on a 3D physics adapter, or
			// a mesh of too many triangles to draw): the box around it, at
			// its own depth
			const box = shape.getBounds3d();
			_bodyMin.set(
				origin.x + box.min.x,
				origin.y + box.min.y,
				originZ + box.min.z,
			);
			_bodyMax.set(
				origin.x + box.max.x,
				origin.y + box.max.y,
				originZ + box.max.z,
			);
		} else {
			// flat: its footprint, sitting at the renderable's own depth
			const box = shape.getBounds();
			_bodyMin.set(origin.x + box.left, origin.y + box.top, originZ);
			_bodyMax.set(
				origin.x + box.left + box.width,
				origin.y + box.top + box.height,
				originZ,
			);
		}
		outlineBox(panel, camera, _bodyMin, _bodyMax, _shapeLines);
	}
}

/**
 * Stroke the orange body AABB and the red collision shapes for the
 * given renderable. Caller is responsible for positioning the renderer
 * at the body's local-coordinate origin (i.e. the renderable origin
 * for general renderables, or the anchor-shifted body origin for
 * entities). Used by both the Renderable and Entity patches.
 * @param {*} renderer
 * @param {import("./index").DebugPanelPlugin} panel
 * @param {import("melonjs").PhysicsAdapter} adapter
 * @param {import("melonjs").default.Renderable} renderable
 * @param {Bounds} aabb
 */
function strokeBodyHitbox(renderer, panel, adapter, renderable, aabb) {
	renderer.setColor("orange");
	renderer.stroke(aabb);
	renderer.setColor("red");
	for (const shape of adapter.getBodyShapes(renderable)) {
		if (shape.type === "Box3d") {
			// `Renderer#stroke` only learned this shape in melonJS 20.5, and
			// threw `Invalid geometry` before that. The plugin supports older
			// engines, so it draws the XY footprint itself rather than making
			// the overlay depend on which engine is underneath.
			const footprint = shape.getBounds();
			renderer.strokeRect(
				footprint.left,
				footprint.top,
				footprint.width,
				footprint.height,
			);
		} else if (shape.type === "Sphere") {
			// Same story one version later: `Sphere` became a body shape in
			// melonJS 20.8 and `stroke` threw on it before that. Its XY
			// silhouette is a circle of its own radius, so this is the exact
			// outline rather than a bounding approximation.
			const r = Math.abs(shape.radius);
			renderer.strokeEllipse(shape.pos.x, shape.pos.y, r, r);
		} else if (shape.type === "Capsule3d") {
			// A body shape of its own since melonJS 20.19, which is also when
			// `stroke` learned it. Its XY outline, exact: a rectangle rounded
			// by its radius.
			const r = Math.abs(shape.radius);
			const h = shape.halfSegment + r;
			renderer.strokeRoundRect(
				shape.pos.x - r,
				shape.pos.y - h,
				r * 2,
				h * 2,
				r,
			);
		} else {
			renderer.stroke(shape);
		}
		panel.counters.inc("shapes");
	}
}

/**
 * Stroke a blue velocity arrow from `(originX, originY)` along the
 * body's current velocity vector. Scales by `(hW, hH)` so the arrow
 * length is visually proportional to the body's size regardless of
 * scale. Skips the draw entirely (and the counter increment) when
 * the body is at rest. Used by both the Renderable and Entity patches.
 * @param {*} renderer
 * @param {import("./index").DebugPanelPlugin} panel
 * @param {import("melonjs").PhysicsAdapter} adapter
 * @param {import("melonjs").default.Renderable} renderable
 * @param {number} originX
 * @param {number} originY
 * @param {number} hW
 * @param {number} hH
 */
function strokeBodyVelocity(
	renderer,
	panel,
	adapter,
	renderable,
	originX,
	originY,
	hW,
	hH,
) {
	const v = adapter.getVelocity(renderable, sharedBodyVel);
	if (v.x === 0 && v.y === 0) {
		return;
	}
	renderer.save();
	renderer.lineWidth = 1;
	renderer.setColor("blue");
	renderer.translate(originX, originY);
	renderer.strokeLine(0, 0, Math.trunc(v.x * hW), Math.trunc(v.y * hH));
	panel.counters.inc("velocity");
	renderer.restore();
}

/**
 * Monkey-patch melonJS rendering classes to draw debug overlays
 * (hitboxes, bounding boxes, velocity vectors) and collect stats.
 *
 * @param {import("./index").DebugPanelPlugin} panel - the debug panel instance
 */
export function applyPatches(panel) {
	// patch Renderable
	plugin.patch(Renderable, "postDraw", function (renderer) {
		// biome-ignore lint/complexity/noArguments: needed to forward all arguments to patched method
		this._patched.apply(this, arguments);

		// a camera done drawing the world: the 3D overlay's lines, all at once
		if (this instanceof Camera2d) {
			strokeOutlines(renderer, this);
		}

		if (this.image !== undefined) {
			panel.counters.inc("sprites");
		}
		panel.counters.inc("bounds");
		if (this instanceof Container) {
			panel.counters.inc("children");
		}
		// `draws` mirrors what `Container.draw` does — count renderables
		// that got past the world's viewport/floating gate, since postDraw
		// only fires for children the world actually draws.
		if (this.ancestor === game.world) {
			panel.counters.inc("draws");
		}

		// Under a Camera3d the renderer is mid-perspective-projection, so the
		// flat 2D overlay below draws nothing viewable — every box has to be
		// projected corner by corner, and stroked against a screen ortho once
		// the camera has drawn the world (see `strokeOutlines`). That
		// applies to the BODY as much as to the geometry: a `GLTFModel` is a
		// Container, not a Mesh, so it used to fall through to the 2D path and
		// render nothing at all, and a mesh returned after its green geometry
		// box without ever drawing the collision shapes.
		//
		// Under a Camera2d a mesh self-projects to 2D, so it still falls
		// through to the generic box below.
		if (panel.options.hitbox) {
			const cam = this.parentApp?.viewport ?? game.viewport;
			if (cam instanceof Camera3d) {
				_outlineCamera = cam;
				// green: the mesh's own geometry box
				if (this instanceof Mesh) {
					outlineMesh(panel, this, cam);
				}
				// red: what it actually collides as
				const adapter3d = this.parentApp?.world.adapter;
				if (this.body !== undefined && adapter3d !== undefined) {
					outlineBodyShapes(panel, adapter3d, this, cam);
				}
				if (this instanceof Mesh || this.body !== undefined) {
					return;
				}
			}
		}

		// skip types that have their own dedicated patches, or when no
		// overlay is enabled (hitbox AND velocity both off ⇒ nothing
		// would be drawn). Note that hitbox and velocity are now
		// independent flags — flipping just velocity on will draw the
		// blue arrow without any other overlays. The panel's *visible*
		// state is NOT consulted: enabled overlays keep rendering even
		// when the user closes the panel window, so the panel is a
		// configuration UI rather than a master "everything off" switch.
		if (
			(!panel.options.hitbox && !panel.options.velocity) ||
			this instanceof Entity ||
			this.ancestor instanceof Entity ||
			this instanceof Text ||
			this instanceof BitmapText ||
			this instanceof Camera2d ||
			this instanceof ImageLayer
		) {
			return;
		}

		const bounds = this.getBounds();
		if (!bounds.isFinite()) {
			return;
		}

		renderer.save();

		// undo ancestor world transform for non-floating renderables
		if (this.ancestor !== undefined && !this.floating) {
			const absPos = this.ancestor.getAbsolutePosition();
			renderer.translate(-absPos.x, -absPos.y);
		}

		if (panel.options.hitbox) {
			// renderable bounding box (green)
			renderer.setColor("green");
			renderer.stroke(bounds);
			// sprite mask (orange)
			if (this.mask !== undefined) {
				renderer.setColor("orange");
				renderer.stroke(this.mask);
			}
		}

		// body bounds, collision shapes, and velocity — go through the
		// active physics adapter rather than reading `this.body.*`
		// directly. `getBodyAABB` and `getBodyShapes` are required on
		// the adapter contract and return geometry in renderable-local
		// coordinates regardless of which engine is driving it (builtin
		// SAT, matter, future ports), so this drawing code stays
		// adapter-agnostic.
		const adapter = this.parentApp?.world.adapter;
		if (this.body !== undefined && adapter !== undefined) {
			// Translate to the renderable's `pos` in world space, not to
			// `bounds.x/y`. The two only agree when anchorPoint is (0, 0):
			// `bounds.x = pos.x + ancestor.absPos.x - anchor.x * width`,
			// whereas the adapter returns the body's AABB in coords local
			// to `renderable.pos` (so we must offset by `pos`, not by the
			// anchored bounds origin). Using `bounds` here mis-drew the
			// hitbox by `-anchor * size` for any renderable with a non-zero
			// anchor (e.g., default-anchored 0.5/0.5 statics like a pool
			// table's invisible rails and pocket sensors).
			const absPos = this.getAbsolutePosition();
			renderer.translate(absPos.x, absPos.y);

			const aabb = adapter.getBodyAABB(this, sharedBodyAABB);
			if (aabb !== undefined) {
				if (panel.options.hitbox) {
					strokeBodyHitbox(renderer, panel, adapter, this, aabb);
				}
				if (panel.options.velocity) {
					const hW = aabb.width / 2;
					const hH = aabb.height / 2;
					strokeBodyVelocity(
						renderer,
						panel,
						adapter,
						this,
						aabb.x + hW,
						aabb.y + hH,
						hW,
						hH,
					);
				}
			}
		}

		renderer.restore();
	});

	// patch BitmapText
	plugin.patch(BitmapText, "draw", function (renderer) {
		// biome-ignore lint/complexity/noArguments: needed to forward all arguments to patched method
		this._patched.apply(this, arguments);

		if (!panel.options.hitbox) {
			return;
		}

		const bounds = this.getBounds();

		renderer.save();

		// adjust for anchor point offset since bounds position is already anchored
		if (this.ancestor !== undefined) {
			renderer.translate(
				this.anchorPoint.x * bounds.width,
				this.anchorPoint.y * bounds.height,
			);
		}

		renderer.setColor("green");
		renderer.stroke(bounds);

		renderer.restore();
	});

	// patch Text
	plugin.patch(Text, "draw", function (renderer) {
		// biome-ignore lint/complexity/noArguments: needed to forward all arguments to patched method
		this._patched.apply(this, arguments);

		if (!panel.options.hitbox) {
			return;
		}

		const bounds = this.getBounds();

		renderer.save();

		// undo ancestor world transform for floating text
		if (
			this.ancestor !== undefined &&
			!this.root &&
			!this.ancestor.root &&
			this.ancestor.isFloating
		) {
			const absPos = this.ancestor.getAbsolutePosition();
			renderer.translate(-absPos.x, -absPos.y);
		}

		renderer.setColor("green");
		renderer.stroke(bounds);

		renderer.restore();
	});

	// patch Entity — same adapter-API usage as the Renderable patch, but
	// with the anchor-point-aware translation Entity needs (its
	// renderable + body share an anchor point relative to which both
	// the green renderable box and the orange/red body overlays are
	// drawn).
	plugin.patch(Entity, "postDraw", function (renderer) {
		const adapter = this.parentApp?.world.adapter;
		if (adapter !== undefined) {
			const aabb = adapter.getBodyAABB(this, sharedBodyAABB);

			if (panel.options.hitbox && aabb !== undefined) {
				renderer.save();

				// entity renderable bounding box (green) — drawn in entity's
				// preDraw local space where origin = entity anchor point
				if (this.renderable instanceof Renderable) {
					const r = this.renderable;
					renderer.setColor("green");
					renderer.strokeRect(
						-r.anchorPoint.x * r.width,
						-r.anchorPoint.y * r.height,
						r.width,
						r.height,
					);
				}

				// move from anchor point to body origin for body/collision overlays
				renderer.translate(
					-this.anchorPoint.x * aabb.width,
					-this.anchorPoint.y * aabb.height,
				);

				strokeBodyHitbox(renderer, panel, adapter, this, aabb);
				renderer.restore();
			}

			if (panel.options.velocity && aabb !== undefined) {
				const hW = aabb.width / 2;
				const hH = aabb.height / 2;
				strokeBodyVelocity(renderer, panel, adapter, this, 0, -hH, hW, hH);
			}
		}

		// biome-ignore lint/complexity/noArguments: needed to forward all arguments to patched method
		this._patched.apply(this, arguments);
	});
}
