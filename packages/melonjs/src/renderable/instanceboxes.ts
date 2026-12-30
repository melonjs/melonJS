import type { AABB3d } from "../physics/broadphase/aabb3d.ts";

// a transform as the instance records hold it: three rows of four
const TRANSFORM = 12;
const BOX = 6;

/**
 * The box of each instance of an `InstancedMesh`, kept with the transform it
 * was measured from: an instance that did not move is not measured again.
 * @ignore
 * @internal
 */
export class InstanceBoxes {
	private transforms = new Float32Array(0);
	private boxes = new Float64Array(0);
	/** how many instances, counted from the first, have a box */
	private kept = 0;

	/**
	 * Make room for that many instances, keeping the boxes there are.
	 * @param count - how many instances there are
	 */
	reserve(count: number) {
		if (count * BOX <= this.boxes.length) {
			return;
		}
		// room for twice as many, so a set that grows one by one copies little
		const room = Math.max(count, (this.boxes.length / BOX) * 2);
		const transforms = new Float32Array(room * TRANSFORM);
		const boxes = new Float64Array(room * BOX);
		transforms.set(this.transforms);
		boxes.set(this.boxes);
		this.transforms = transforms;
		this.boxes = boxes;
	}

	/**
	 * Read the box of an instance, if it still stands where it was measured.
	 * @param index - the instance
	 * @param records - the instance records
	 * @param offset - where its transform starts in them
	 * @param out - the box to write into
	 * @returns false when the instance has to be measured
	 */
	read(index: number, records: Float32Array, offset: number, out: AABB3d) {
		if (index >= this.kept) {
			return false;
		}
		const transforms = this.transforms;
		const from = index * TRANSFORM;
		for (let i = 0; i < TRANSFORM; i++) {
			if (transforms[from + i] !== records[offset + i]) {
				return false;
			}
		}
		const b = this.boxes;
		const at = index * BOX;
		out.setMinMax(b[at], b[at + 1], b[at + 2], b[at + 3], b[at + 4], b[at + 5]);
		return true;
	}

	/**
	 * Keep the box just measured for an instance. Instances are kept in order.
	 * @param index - the instance
	 * @param records - the instance records
	 * @param offset - where its transform starts in them
	 * @param box - its box
	 */
	keep(index: number, records: Float32Array, offset: number, box: AABB3d) {
		const from = index * TRANSFORM;
		for (let i = 0; i < TRANSFORM; i++) {
			this.transforms[from + i] = records[offset + i];
		}
		const b = this.boxes;
		const at = index * BOX;
		b[at] = box.min.x;
		b[at + 1] = box.min.y;
		b[at + 2] = box.min.z;
		b[at + 3] = box.max.x;
		b[at + 4] = box.max.y;
		b[at + 5] = box.max.z;
		this.kept = Math.max(this.kept, index + 1);
	}
}
