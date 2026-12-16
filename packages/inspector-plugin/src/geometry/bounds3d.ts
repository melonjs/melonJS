import { Container, type Renderable } from "melonjs";

/** a box in the world, along its three axes */
export interface Box3d {
	minX: number;
	minY: number;
	minZ: number;
	maxX: number;
	maxY: number;
	maxZ: number;
}

/** what `Mesh#getBounds3d` returns, as far as this reads it */
interface MeshBox {
	min: { x: number; y: number; z: number };
	max: { x: number; y: number; z: number };
	isFinite: () => boolean;
}

interface HasBounds3d {
	getBounds3d: () => MeshBox;
}

function hasBounds3d(target: object): target is HasBounds3d {
	return typeof (target as Partial<HasBounds3d>).getBounds3d === "function";
}

function grow(box: Box3d, other: Box3d): void {
	box.minX = Math.min(box.minX, other.minX);
	box.minY = Math.min(box.minY, other.minY);
	box.minZ = Math.min(box.minZ, other.minZ);
	box.maxX = Math.max(box.maxX, other.maxX);
	box.maxY = Math.max(box.maxY, other.maxY);
	box.maxZ = Math.max(box.maxZ, other.maxZ);
}

/**
 * The box a renderable takes in a 3D world: a mesh's own, a container's
 * around everything in it, and for anything flat (a sprite under a
 * `Camera3d`) its 2D bounds at its depth.
 * @param target - the renderable
 * @returns the box, or `null` when it has no size
 */
export function worldBoxOf(target: Renderable): Box3d | null {
	if (hasBounds3d(target)) {
		const box = target.getBounds3d();
		return box.isFinite()
			? {
					minX: box.min.x,
					minY: box.min.y,
					minZ: box.min.z,
					maxX: box.max.x,
					maxY: box.max.y,
					maxZ: box.max.z,
				}
			: null;
	}
	if (target instanceof Container) {
		let all: Box3d | null = null;
		for (const child of target.getChildren()) {
			if (child.isFloating) {
				continue;
			}
			const box = worldBoxOf(child);
			if (box === null) {
				continue;
			}
			if (all === null) {
				all = box;
			} else {
				grow(all, box);
			}
		}
		return all;
	}
	const bounds = target.getBounds();
	if (!bounds.isFinite()) {
		return null;
	}
	const z = target.getAbsolutePosition().z;
	return {
		minX: bounds.left,
		minY: bounds.top,
		minZ: z,
		maxX: bounds.right,
		maxY: bounds.bottom,
		maxZ: z,
	};
}
