import type { InspectorPane } from "../../types.ts";

/** every pane that can be moved to a window of its own, in the order they are listed */
export const PANES: readonly InspectorPane[] = [
	"scene",
	"assets",
	"inspector",
	"actions",
	"profiler",
	"events",
];

/** what each pane is called, on its tab and on its window */
export const PANE_TITLES: Record<InspectorPane, string> = {
	scene: "Scene",
	assets: "Assets",
	inspector: "Inspector",
	actions: "Actions",
	profiler: "Profiler",
	events: "Events",
};
