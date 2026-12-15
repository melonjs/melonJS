import {
	type Camera2d,
	Camera3d,
	Container,
	PlacedTileLayer,
	type Renderable,
	Vector2d,
} from "melonjs";

import { tileAt } from "../levels/tileLayers.ts";

const worldPoint = new Vector2d();

// a hit of the camera's ray on a mesh, as far as this reads it
interface Hit {
	renderable: Renderable;
}

// `Camera3d#pickAll`, which a later engine has and an earlier one does not
interface PicksAll {
	pickAll: (
		x: number,
		y: number,
		container: Container,
		options?: { includeUnpickable?: boolean },
	) => Hit[];
}

// a layer of tiles, which is only hit where it has a tile
function isTileSource(target: Renderable): boolean {
	return (
		target instanceof PlacedTileLayer ||
		typeof (target as { getTile?: unknown }).getTile === "function"
	);
}

// Whether a renderable is painted at all: one that is not (a trigger zone, a
// hidden layer) can still be picked, after everything that is.
function isDrawn(target: Renderable): boolean {
	return target.getOpacity() > 0 && target.visibilityLayer !== 0;
}

interface PickQuery {
	/** the point on the screen, for what is drawn in screen space */
	screenX: number;
	screenY: number;
	/** the same point in the world, as bounds are measured */
	worldX: number;
	worldY: number;
	/** the same point, from the world container's origin, as layers read it */
	localX: number;
	localY: number;
	/** whether to test what is in the world, or only what is in screen space */
	world: boolean;
	drawn: Renderable[];
	hidden: Renderable[];
}

function collect(container: Container, query: PickQuery): void {
	// children are drawn from the last to the first: the first is on top
	for (const child of container.getChildren()) {
		if (child instanceof Container) {
			collect(child, query);
			continue;
		}
		const bounds = child.getBounds();
		if (!bounds.isFinite()) {
			continue;
		}
		const floating = child.isFloating;
		if (!floating && !query.world) {
			continue;
		}
		const x = floating ? query.screenX : query.worldX;
		const y = floating ? query.screenY : query.worldY;
		if (!bounds.contains(x, y)) {
			continue;
		}
		if (
			!floating &&
			isTileSource(child) &&
			tileAt(child, query.localX, query.localY) === undefined
		) {
			continue;
		}
		(isDrawn(child) ? query.drawn : query.hidden).push(child);
	}
}

/**
 * Everything under a point of the screen, the one on top first.
 *
 * Under a 2D camera this is every leaf renderable whose bounds hold the
 * point, in the order they are drawn, and a tile layer only where it has a
 * tile; those that paint nothing come last. Nothing needs registering for
 * pointer events. Containers are not returned: what is in them is.
 *
 * Under a `Camera3d` it is whatever is drawn in screen space there (a HUD),
 * then every mesh the camera's ray goes through, the nearest first, those
 * that set `pickable` to false included (`Camera3d#pickAll`): an inspector
 * selects a floor too. On an engine without `pickAll` it is the nearest
 * mesh alone, and none that opted out.
 * @param world - the container to search, usually `app.world`
 * @param camera - the camera the point is seen through
 * @param screenX - x on the game's screen, in renderer pixels
 * @param screenY - y on the game's screen, in renderer pixels
 * @returns the renderables under the point, front to back
 */
export function pickAll(
	world: Container,
	camera: Camera2d,
	screenX: number,
	screenY: number,
): Renderable[] {
	if (camera instanceof Camera3d) {
		const query: PickQuery = {
			screenX,
			screenY,
			worldX: 0,
			worldY: 0,
			localX: 0,
			localY: 0,
			world: false,
			drawn: [],
			hidden: [],
		};
		collect(world, query);
		const hits = query.drawn.concat(query.hidden);
		const lister = camera as unknown as Partial<PicksAll>;
		if (lister.pickAll !== undefined) {
			for (const hit of lister.pickAll(screenX, screenY, world, {
				includeUnpickable: true,
			})) {
				// a model answers once for each of its parts the ray meets
				if (!hits.includes(hit.renderable)) {
					hits.push(hit.renderable);
				}
			}
		} else {
			const hit = camera.pick(screenX, screenY, world);
			if (hit !== null) {
				hits.push(hit.renderable);
			}
		}
		return hits;
	}
	// in the coordinates of the world's children; bounds also count the
	// world container's own position
	const local = camera.localToWorld(screenX, screenY, worldPoint);
	const query: PickQuery = {
		screenX,
		screenY,
		worldX: local.x + world.pos.x,
		worldY: local.y + world.pos.y,
		localX: local.x,
		localY: local.y,
		world: true,
		drawn: [],
		hidden: [],
	};
	collect(world, query);
	return query.drawn.concat(query.hidden);
}
