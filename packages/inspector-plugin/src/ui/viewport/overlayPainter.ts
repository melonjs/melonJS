import { type Application, Camera2d, type Renderable } from "melonjs";
import {
	allBounds,
	allShapes,
	allVelocities,
	type OverlayName,
	shapeLines,
} from "../../geometry/sceneOverlays.ts";
import {
	type ScreenRect,
	screenBoundsOf,
} from "../../geometry/screenBounds.ts";
import { labelOf } from "../../scene/nodeKind.ts";
import type { ViewControl } from "../../view/viewControl.ts";
import type { SelectionOverlay } from "./selectionOverlay.ts";

/** what is drawn over the game */
export interface OverlayState {
	/** false to draw nothing: the inspector is closed */
	showing: boolean;
	/** which overlays are drawn over the whole scene */
	overlays: Record<OverlayName, boolean>;
	/** the inspector's view, or `null` while the camera is the game's */
	view: ViewControl | null;
	/** what is selected, or `null` */
	selected: Renderable | null;
	/** false to leave the selection without its outline */
	outline: boolean;
}

/**
 * Works out what is drawn over the game, from the scene as it is now, and
 * hands it to the layer that draws it: the outline of the selection and its
 * collision shapes, the overlays over the whole scene, and the game's own
 * view once the inspector's has moved away from it.
 */
export class OverlayPainter {
	private readonly app: Application;
	private readonly layer: SelectionOverlay;

	/**
	 * @param app - the application whose scene is drawn over
	 * @param layer - what draws
	 */
	constructor(app: Application, layer: SelectionOverlay) {
		this.app = app;
		this.layer = layer;
	}

	/**
	 * Draw over the game again: after a frame, a move of the view, a change
	 * of selection.
	 * @param state - what to draw
	 */
	paint(state: OverlayState): void {
		const { world, viewport: camera } = this.app;
		const { width, height } = this.app.renderer;
		const layer = this.layer;
		const shown = (name: OverlayName): boolean =>
			state.showing && state.overlays[name];
		layer.showBounds(
			shown("bounds") ? allBounds(world, camera, width, height) : [],
		);
		layer.showAllShapes(shown("shapes") ? allShapes(world, camera) : []);
		layer.showVelocities(shown("velocity") ? allVelocities(world, camera) : []);
		layer.showGameFrame(state.showing ? this.gameFrame(state.view) : null);
		layer.showGameCamera(
			state.showing ? (state.view?.gameCamera() ?? null) : null,
		);
		const target = state.selected;
		// a camera is the view itself: there is nothing to outline
		if (
			target === null ||
			!state.showing ||
			!state.outline ||
			target instanceof Camera2d
		) {
			layer.show(null);
			layer.showShapes([]);
			return;
		}
		layer.showShapes(shapeLines(target, camera, world));
		layer.show(screenBoundsOf(target, camera, world), labelOf(target));
	}

	// The frame of the game's own view, once the inspector's has moved away
	// from it: while the two are the same, it would only outline the canvas.
	private gameFrame(view: ViewControl | null): ScreenRect | null {
		const frame = view?.gameFrame() ?? null;
		if (frame === null) {
			return null;
		}
		const { width, height } = this.app.renderer;
		const same =
			Math.abs(frame.x) < 1 &&
			Math.abs(frame.y) < 1 &&
			Math.abs(frame.width - width) < 1 &&
			Math.abs(frame.height - height) < 1;
		return same ? null : frame;
	}
}
