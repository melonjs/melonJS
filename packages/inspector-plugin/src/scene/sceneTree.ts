import { Camera2d, type Container, type Renderable, state } from "melonjs";
import { parentOf } from "./nodeKind.ts";

/**
 * The cameras of the stage that is running: they look at the world, and are
 * not in it.
 * @returns the cameras, in the order the stage has them
 */
export function stageCameras(): Camera2d[] {
	const stage = state.current() as
		| { cameras?: Map<string, Camera2d> }
		| undefined;
	return stage?.cameras === undefined ? [] : Array.from(stage.cameras.values());
}

/**
 * Whether a renderable is still part of the game: in the world, however
 * deep, or one of the stage's cameras.
 * @param target - the renderable
 * @param world - the root container
 */
export function isInScene(target: Renderable, world: Container): boolean {
	if (target instanceof Camera2d && stageCameras().includes(target)) {
		return true;
	}
	let node: Renderable | undefined = target;
	while (node !== undefined && node !== world) {
		node = parentOf(node);
	}
	return node !== undefined;
}
