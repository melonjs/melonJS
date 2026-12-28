import { box3dPool } from "./geometries/box3d";
import { capsule3dPool } from "./geometries/capsule3d";
import { ellipsePool } from "./geometries/ellipse";
import { linePool } from "./geometries/line";
import { pointPool } from "./geometries/point";
import { polygonPool } from "./geometries/polygon";
import { rectPool } from "./geometries/rectangle";
import { roundedRectanglePool } from "./geometries/roundrect";
import { spherePool } from "./geometries/sphere";
import { colorPool } from "./math/color";
import { matrix2dPool } from "./math/matrix2d";
import { matrix3dPool } from "./math/matrix3d";
import { vector2dPool } from "./math/vector2d";
import { vector3dPool } from "./math/vector3d";
import type ParticleEmitter from "./particles/emitter";
import type Particle from "./particles/particle";
import { boundsPool } from "./physics/bounds";
// `textPool` / `colorLayerPool` register themselves in their own modules,
// the same way `particlePool` does, so these are types only
import type { colorLayerPool } from "./renderable/colorlayer.ts";
import { bitmapTextDataPool } from "./renderable/text/bitmaptextdata";
import type { textPool } from "./renderable/text/text.js";
import type { Pool } from "./system/pool";
import { getRegisteredPools, registerPool } from "./system/pool";
import { tweenPool } from "./tweens/tween";

// Register all pools that don't have circular dependency issues
registerPool("vector2d", vector2dPool);
registerPool("vector3d", vector3dPool);
registerPool("point", pointPool);
registerPool("matrix2d", matrix2dPool);
registerPool("matrix3d", matrix3dPool);
registerPool("bounds", boundsPool);
registerPool("color", colorPool);
registerPool("polygon", polygonPool);
registerPool("line", linePool);
registerPool("rectangle", rectPool);
registerPool("roundedRectangle", roundedRectanglePool);
registerPool("ellipse", ellipsePool);
registerPool("sphere", spherePool);
registerPool("box3d", box3dPool);
registerPool("capsule3d", capsule3dPool);
registerPool("tween", tweenPool);
registerPool("bitmapTextData", bitmapTextDataPool);
// Note: particlePool registers itself in particles/particle.ts to avoid circular dependencies

// Type map derived from actual pool instances for type-safe getPool()
// particlePool uses import() type to avoid circular runtime dependency
interface PoolMap {
	vector2d: typeof vector2dPool;
	vector3d: typeof vector3dPool;
	point: typeof pointPool;
	matrix2d: typeof matrix2dPool;
	matrix3d: typeof matrix3dPool;
	bounds: typeof boundsPool;
	color: typeof colorPool;
	polygon: typeof polygonPool;
	line: typeof linePool;
	rectangle: typeof rectPool;
	roundedRectangle: typeof roundedRectanglePool;
	ellipse: typeof ellipsePool;
	sphere: typeof spherePool;
	box3d: typeof box3dPool;
	capsule3d: typeof capsule3dPool;
	tween: typeof tweenPool;
	text: typeof textPool;
	colorLayer: typeof colorLayerPool;
	particle: Pool<Particle, [emitter: ParticleEmitter]>;
	bitmapTextData: typeof bitmapTextDataPool;
}

type PoolKey = keyof PoolMap;

/**
 * One of the pools the engine itself uses: objects to borrow with `get()`,
 * which takes the arguments of their constructor, and to give back with
 * `release()`. A shape's `clone()` comes from the pool of its class.
 * @param key - the pool's name: `"vector2d"`, `"vector3d"`, `"matrix2d"`,
 * `"matrix3d"`, `"color"`, `"point"`, `"line"`, `"rectangle"`,
 * `"roundedRectangle"`, `"polygon"`, `"ellipse"`, `"sphere"`, `"box3d"`,
 * `"capsule3d"`, `"bounds"`, `"tween"`, `"text"`, `"bitmapTextData"`,
 * `"colorLayer"` or `"particle"`
 * @returns the pool
 * @category Application
 * @example
 * const box = getPool("box3d").get(0, 0, 0, 2, 2, 2);
 * // ... and once done with it
 * getPool("box3d").release(box);
 */
export const getPool = <K extends PoolKey>(key: K): PoolMap[K] => {
	return getRegisteredPools()[key] as PoolMap[K];
};

export const getTotalPoolSize = (): number => {
	const pools = getRegisteredPools();
	let totalSize = 0;
	for (const key in pools) {
		totalSize += pools[key].size();
	}
	return totalSize;
};

export { createPool, registerPool } from "./system/pool";
