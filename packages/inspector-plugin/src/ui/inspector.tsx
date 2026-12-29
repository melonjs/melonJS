import type { UserActions } from "../actions/userActions.ts";
import type { EventLog } from "../events/eventLog.ts";
import type { ProfilerData } from "../perf/profilerData.ts";
import { saveJson } from "../util/saveFile.ts";
import type { Cell, Store } from "../util/store.ts";
import type { CameraHold } from "../view/cameraHold.ts";
import type { BarsModel } from "./bars/barsModel.ts";
import { ShortcutsSheet } from "./bars/shortcutsSheet.tsx";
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
import { Pane, PopOutButton } from "./popout/pane.tsx";
import type { Popouts } from "./popout/popouts.ts";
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
	/** whether the list of the inspector's keys shows */
	shortcuts: Cell<boolean>;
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
	/** the panes that were moved to a window of their own */
	popouts: Popouts;
	/** what the controls ask of the inspector */
	commands: InspectorCommands;
}

// The strip under the viewport: the profiler or the events, one at a time.
// One that was moved to a window of its own shows there, whatever the
// strip holds.
function BottomStrip(props: { ui: InspectorUi }) {
	const { ui } = props;
	const panels = useStore(ui.panels);
	return (
		<>
			<Pane name="profiler" popouts={ui.popouts}>
				{(out) => (
					<ProfilerPanel
						data={ui.profiler}
						showing={out || panels.isShowing("profiler")}
						resized={ui.fitted}
						corner={
							out ? undefined : (
								<PopOutButton name="profiler" popouts={ui.popouts} />
							)
						}
						actions={{
							onRecord: (record) => {
								ui.commands.recordCosts(record);
							},
							onDownload: () => {
								const { recorded } = ui.profiler;
								if (recorded !== null) {
									saveJson(recorded.fileName, recorded.report());
								}
							},
							onDiscard: () => {
								ui.profiler.discardRecording();
							},
							onClass: (name) => {
								// the instances of that class, in the Scene panel
								ui.leftTabs.show("Scene");
								ui.layout.showTab("scene");
								ui.scene.setFilter(name);
							},
						}}
					/>
				)}
			</Pane>
			<Pane name="events" popouts={ui.popouts}>
				{(out) => (
					<EventsPanel
						log={ui.events}
						showing={out || panels.isShowing("events")}
						tick={ui.tick}
						corner={
							out ? undefined : (
								<PopOutButton name="events" popouts={ui.popouts} />
							)
						}
					/>
				)}
			</Pane>
		</>
	);
}

/** the pane each tab of the two docks is */
const LEFT_PANES = { Scene: "scene", Assets: "assets" } as const;
const RIGHT_PANES = { Inspector: "inspector", Actions: "actions" } as const;

/**
 * The inspector, whole: what is laid over the game, the dock on each side,
 * the bars, the panel under the viewport and the gizmo, in the order they
 * are stacked. It is drawn once: each part listens to the stores it shows,
 * and is drawn again on its own. A pane that was moved out is drawn in its
 * own window, and is still part of this tree.
 * @param props - the inspector
 * @param props.ui - what it is drawn from
 */
export function Inspector(props: { ui: InspectorUi }) {
	const { ui } = props;
	const { popouts } = ui;
	return (
		<>
			<ViewportOverlay overlay={ui.overlay} />
			<TabbedDock
				className="mji-scene"
				side="scene"
				layout={ui.layout}
				tabs={ui.leftTabs}
				panes={LEFT_PANES}
				popouts={popouts}
			>
				{(active) => (
					<>
						<Pane name="scene" popouts={popouts}>
							{(out) => (
								<SceneDock
									model={ui.scene}
									hidden={!out && active !== "Scene"}
								/>
							)}
						</Pane>
						<Pane name="assets" popouts={popouts}>
							{(out) => (
								<AssetsDock
									model={ui.assets}
									hidden={!out && active !== "Assets"}
								/>
							)}
						</Pane>
					</>
				)}
			</TabbedDock>
			<TabbedDock
				className="mji-inspector"
				side="inspector"
				layout={ui.layout}
				tabs={ui.rightTabs}
				panes={RIGHT_PANES}
				popouts={popouts}
			>
				{(active) => (
					<>
						<Pane name="inspector" popouts={popouts}>
							{(out) => (
								<InspectorDock
									model={ui.inspector}
									hidden={!out && active !== "Inspector"}
								/>
							)}
						</Pane>
						<Pane name="actions" popouts={popouts}>
							{(out) => (
								<ActionsPanel
									runner={ui.actions}
									user={ui.userActions}
									hidden={!out && active !== "Actions"}
								/>
							)}
						</Pane>
					</>
				)}
			</TabbedDock>
			<Toolbar
				state={ui.bars.toolbar}
				commands={ui.commands}
				layout={ui.layout}
				shortcuts={ui.shortcuts}
			/>
			<ShortcutsSheet
				shown={ui.shortcuts}
				toolbar={ui.bars.toolbar}
				commands={ui.commands}
			/>
			<BottomStrip ui={ui} />
			<StatusBar
				state={ui.bars.status}
				commands={ui.commands}
				renderers={() => ui.bars.renderers()}
			/>
			<ViewBar
				state={ui.bars.viewBar}
				commands={ui.commands}
				camera={ui.camera}
			/>
			<AxisGizmo
				orientation={ui.bars.orientation}
				suns={ui.bars.suns}
				camera={ui.camera}
			/>
			<ResizeHandle layout={ui.layout} side="scene" />
			<ResizeHandle layout={ui.layout} side="inspector" />
			<SheetTabs layout={ui.layout} />
		</>
	);
}
