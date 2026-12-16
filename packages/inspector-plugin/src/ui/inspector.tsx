import type { UserActions } from "../actions/userActions.ts";
import type { EventLog } from "../events/eventLog.ts";
import type { ProfilerData } from "../perf/profilerData.ts";
import type { Store } from "../util/store.ts";
import type { CameraHold } from "../view/cameraHold.ts";
import type { BarsModel } from "./bars/barsModel.ts";
import { StatusBar } from "./bars/statusBar.tsx";
import { Toolbar } from "./bars/toolbar.tsx";
import { ViewBar } from "./bars/viewBar.tsx";
import type { InspectorCommands } from "./commands.ts";
import type { ActionRunner } from "./docks/actionRunner.ts";
import { ActionsPanel } from "./docks/actionsPanel.tsx";
import { AssetsDock } from "./docks/assetsDock.tsx";
import type { AssetsModel } from "./docks/assetsModel.ts";
import { ResizeHandle, SheetTabs } from "./docks/dockHandles.tsx";
import type { DockLayout } from "./docks/dockLayout.ts";
import type { DockTabs } from "./docks/dockTabs.ts";
import { InspectorDock } from "./docks/inspectorDock.tsx";
import type { InspectorModel } from "./docks/inspectorModel.ts";
import { SceneDock } from "./docks/sceneDock.tsx";
import type { SceneModel } from "./docks/sceneModel.ts";
import { TabbedDock } from "./docks/tabbedDock.tsx";
import type { BottomPanels } from "./panels/bottomPanels.ts";
import { EventsPanel } from "./panels/eventsPanel.tsx";
import { ProfilerPanel } from "./panels/profilerPanel.tsx";
import { AxisGizmo } from "./viewport/axisGizmo.tsx";
import type { SelectionOverlay } from "./viewport/selectionOverlay.ts";
import { ViewportOverlay } from "./viewport/viewportOverlay.tsx";
import { useStore } from "./widgets/hooks.ts";

/**
 * Everything the inspector draws, as what it is drawn from: the stores each
 * part reads, and what each part's controls ask for. The plugin makes it
 * once; nothing in it is React's.
 */
export interface InspectorUi {
	/** where the docks are, and how much room they take */
	layout: DockLayout;
	/** what tells that the game was fitted again: the room of a panel may have changed */
	fitted: Store;
	/** which panel of the left dock is in front */
	leftTabs: DockTabs<"Scene" | "Assets">;
	/** which panel of the right dock is in front */
	rightTabs: DockTabs<"Inspector" | "Actions">;
	/** which panel is under the viewport */
	panels: BottomPanels<"profiler" | "events">;
	/** the tree of the scene, as it was last read */
	scene: SceneModel;
	/** what the game has loaded, as it was last read */
	assets: AssetsModel;
	/** the selection's values, as they were last read */
	inspector: InspectorModel;
	/** the game's actions, and what became of each */
	actions: ActionRunner;
	/** the actions written in the Actions tab */
	userActions: UserActions;
	/** the frame times, the memory and the costs */
	profiler: ProfilerData;
	/** the engine's events */
	events: EventLog;
	/** what tells that the scene was read again, a few times a second */
	tick: Store;
	/** what draws over the game, a frame at a time */
	overlay: SelectionOverlay;
	/** what the bars and the gizmo show, worked out from everything else */
	bars: BarsModel;
	/** the view, which the viewport's header and the gizmo move */
	camera: CameraHold;
	/** what the controls ask of the inspector */
	commands: InspectorCommands;
}

// the strip under the viewport: the profiler or the events, one at a time
function BottomStrip(props: { ui: InspectorUi }) {
	const { ui } = props;
	const panels = useStore(ui.panels);
	return (
		<>
			<ProfilerPanel
				data={ui.profiler}
				showing={panels.isShowing("profiler")}
				resized={ui.fitted}
				actions={{
					onRecord: (record) => {
						ui.commands.recordCosts(record);
					},
					onClass: (name) => {
						// the instances of that class, in the Scene panel
						ui.leftTabs.show("Scene");
						ui.layout.showTab("scene");
						ui.scene.setFilter(name);
					},
				}}
			/>
			<EventsPanel
				log={ui.events}
				showing={panels.isShowing("events")}
				tick={ui.tick}
			/>
		</>
	);
}

/**
 * The inspector, whole: what is laid over the game, the dock on each side,
 * the bars, the panel under the viewport and the gizmo, in the order they
 * are stacked. It is drawn once: each part listens to the stores it shows,
 * and is drawn again on its own.
 * @param props - the inspector
 * @param props.ui - what it is drawn from
 */
export function Inspector(props: { ui: InspectorUi }) {
	const { ui } = props;
	return (
		<>
			<ViewportOverlay overlay={ui.overlay} />
			<TabbedDock
				className="mji-scene"
				side="scene"
				layout={ui.layout}
				tabs={ui.leftTabs}
			>
				{(active) => (
					<>
						<SceneDock model={ui.scene} hidden={active !== "Scene"} />
						<AssetsDock model={ui.assets} hidden={active !== "Assets"} />
					</>
				)}
			</TabbedDock>
			<TabbedDock
				className="mji-inspector"
				side="inspector"
				layout={ui.layout}
				tabs={ui.rightTabs}
			>
				{(active) => (
					<>
						<InspectorDock
							model={ui.inspector}
							hidden={active !== "Inspector"}
						/>
						<ActionsPanel
							runner={ui.actions}
							user={ui.userActions}
							hidden={active !== "Actions"}
						/>
					</>
				)}
			</TabbedDock>
			<Toolbar
				state={ui.bars.toolbar}
				commands={ui.commands}
				layout={ui.layout}
			/>
			<BottomStrip ui={ui} />
			<StatusBar state={ui.bars.status} commands={ui.commands} />
			<ViewBar
				state={ui.bars.viewBar}
				commands={ui.commands}
				camera={ui.camera}
			/>
			<AxisGizmo orientation={ui.bars.orientation} camera={ui.camera} />
			<ResizeHandle layout={ui.layout} side="scene" />
			<ResizeHandle layout={ui.layout} side="inspector" />
			<SheetTabs layout={ui.layout} />
		</>
	);
}
