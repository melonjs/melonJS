import type { OverlayName } from "../geometry/sceneOverlays.ts";
import type { RendererName } from "../perf/backends.ts";

/**
 * What the inspector's controls ask of it: the calls a button, a menu or a
 * key ends in. The plugin is what answers them (these are its own public
 * methods); what draws only knows this much of it.
 */
export interface InspectorCommands {
	/** hide the inspector */
	close: () => void;
	/** run the paused game for some frames, and leave it paused */
	step: (frames?: number) => boolean;
	/** back to the view the game had when the inspector opened */
	resetView: () => void;
	/** centre the view on the selection */
	frameSelection: () => void;
	/** select what was selected before */
	selectionBack: () => void;
	/** select again what was selected before going back */
	selectionForward: () => void;
	/** give the pointer on the game to the inspector, or to the game */
	togglePick: (pick?: boolean) => void;
	/** show the profiler under the viewport, or hide it */
	toggleProfiler: (show?: boolean) => void;
	/** show the Events panel under the viewport, or hide it */
	toggleEvents: (show?: boolean) => void;
	/** draw an overlay over the whole scene, or stop */
	toggleOverlay: (name: OverlayName, show?: boolean) => void;
	/** outline the selection over the game, or stop */
	toggleOutline: (show?: boolean) => void;
	/** show the list of the inspector's keys, or put it away */
	toggleShortcuts: (show?: boolean) => void;
	/** load the page again on another renderer, or on the game's own choice */
	reloadOn: (renderer: RendererName | null) => void;
	/** measure what each class costs a frame, or stop */
	recordCosts: (record: boolean) => void;
}
