import { Matrix3d } from "../../math/matrix3d.ts";
import {
	instanceRecordLayout,
	writeInstanceTransform,
	writePackedColor,
} from "./instancerecord.ts";
import { sameMeshMaterial } from "./meshmaterial.js";

/**
 * The record of a grouped draw: each mesh's placement and its tint
 * @ignore
 * @internal
 */
export const GROUP_LAYOUT = instanceRecordLayout(true, false);

/**
 * What a group itself is placed and tinted with: nothing, since each mesh
 * brings its own placement and tint in its record. Never modified.
 * @ignore
 * @internal
 */
export const GROUP_MODEL = new Matrix3d();

/**
 * Whether a retained mesh draw may wait in a run, as far as the mesh and the
 * renderer go: an opaque, depth-tested, single-material mesh, outside a
 * blended replay, on a renderer that instances, and not opted out. Each
 * batcher adds its own check that the draw uses its built-in shading.
 * @param {object} renderer - the renderer drawing
 * @param {object} mesh - the mesh
 * @returns {boolean} whether its draw may be held
 * @ignore
 * @internal
 */
export function canHoldMesh(renderer, mesh) {
	return (
		renderer.supportsInstancing === true &&
		(renderer._replayBlend ?? null) === null &&
		mesh.textureGroups === undefined &&
		mesh.depthTest !== false &&
		mesh._autoInstances?.(renderer) === true
	);
}

/**
 * A run of opaque mesh draws held back by a mesh batcher, so that the ones
 * which can share a draw are drawn as one instanced draw (automatic
 * instancing, #1890).
 *
 * The batcher holds a draw instead of issuing it, and draws the whole run
 * when it flushes. A batcher is flushed before anything that could change
 * what a held draw would look like (another batcher's draw, a projection,
 * a mask, a render target), so a run only ever spans draws that the depth
 * buffer orders by itself: holding them changes nothing but the number of
 * draw calls.
 *
 * Each draw is sorted into its group as it is held, while the mesh it
 * draws is still in the CPU's cache from being drawn. What a draw needs at
 * the time it is drawn and that can change before the run is (its
 * placement, its tint, the view, the per-draw texture projection flag) is
 * copied when it is held; the rest is the mesh's own state, read when the
 * run is drawn.
 * @ignore
 * @internal
 */
export class MeshRun {
	constructor() {
		/**
		 * the held draws, pooled across runs: only the first `length` are live
		 * @type {object[]}
		 */
		this.entries = [];
		this.length = 0;
		/** the groups of this run, in the order each was started */
		this.list = [];
		/** every group made so far, reused run after run */
		this.groupPool = [];
		/** this run's groups by geometry */
		this.byGeometry = new Map();
		/** the records {@link MeshRun#records} writes, grown as needed */
		this.data = new Float32Array(0);
	}

	/**
	 * Hold one draw.
	 * @param {object} mesh - the mesh
	 * @param {Matrix3d} model - its model matrix (copied)
	 * @param {Matrix3d} view - the view it is drawn under (copied when it
	 * starts a group)
	 * @param {number} tint - its tint, packed ARGB
	 * @param {object} geometry - its retained geometry
	 */
	hold(mesh, model, view, tint, geometry) {
		// the group it joins: one of this geometry's with the same view and
		// material ({@link sameMeshMaterial}). The texture projection flag
		// needs no comparing: a held draw is a 3D one, where the flag is
		// `uvMapping !== "uv"`, and the material compares `uvMapping`.
		let candidates = this.byGeometry.get(geometry);
		let target;
		if (candidates !== undefined) {
			for (let c = 0; c < candidates.length; c++) {
				const leader = candidates[c].entries[0];
				if (leader.view.equals(view) && sameMeshMaterial(leader.mesh, mesh)) {
					target = candidates[c];
					break;
				}
			}
		} else {
			candidates = [];
			this.byGeometry.set(geometry, candidates);
		}

		let entry = this.entries[this.length];
		if (entry === undefined) {
			entry = {
				mesh: null,
				model: new Matrix3d(),
				view: new Matrix3d(),
				tint: 0,
				mapping: false,
				geometry: null,
			};
			this.entries.push(entry);
		}
		entry.mesh = mesh;
		entry.model.copy(model);
		entry.tint = tint;
		entry.mapping = mesh._mappingActive === true;
		entry.geometry = geometry;
		this.length++;

		if (target === undefined) {
			// a group of its own, drawn under its view: the draws that
			// join it share that view, and keep no copy
			entry.view.copy(view);
			target = this.groupPool[this.list.length];
			if (target === undefined) {
				target = { entries: [], count: 0 };
				this.groupPool.push(target);
			}
			target.count = 0;
			candidates.push(target);
			this.list.push(target);
		}
		target.entries[target.count++] = entry;
	}

	/**
	 * The groups the held draws were sorted into, each one draw: in the
	 * order each group's first draw was held, each keeping its draws in
	 * order. A group's first draw holds the view the group is drawn under.
	 * @returns {object[]} the groups, each `{ entries, count }`
	 */
	groups() {
		return this.list;
	}

	/**
	 * Write the records of `n` held draws from `first`, in
	 * {@link GROUP_LAYOUT}: each one's placement and tint.
	 * @param {object[]} entries - a group's draws
	 * @param {number} first - the first to write
	 * @param {number} n - how many
	 * @returns {Float32Array} the records, from index 0; the array is reused
	 * by the next call
	 */
	records(entries, first, n) {
		const stride = GROUP_LAYOUT.floats;
		const floats = n * stride;
		if (this.data.length < floats) {
			this.data = new Float32Array(Math.max(floats, this.data.length * 2));
		}
		const data = this.data;
		for (let i = 0; i < n; i++) {
			const entry = entries[first + i];
			const o = i * stride;
			writeInstanceTransform(data, o, entry.model);
			writePackedColor(data, o + GROUP_LAYOUT.colorOffset, entry.tint);
		}
		return data;
	}

	/** forget the held draws, keeping the pools */
	clear() {
		for (let i = 0; i < this.length; i++) {
			// no mesh or geometry kept alive past its run
			this.entries[i].mesh = null;
			this.entries[i].geometry = null;
		}
		this.length = 0;
		this.list.length = 0;
		this.byGeometry.clear();
	}
}
