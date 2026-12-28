import { state as engine } from "melonjs";
import packageJson from "../../../package.json" with { type: "json" };
import { pauseGame } from "../../util/gamePause.ts";
import type { Cell } from "../../util/store.ts";
import type { InspectorCommands } from "../commands.ts";
import type { DockLayout } from "../docks/dockLayout.ts";
import { Button } from "../widgets/button.tsx";
import { useCell } from "../widgets/hooks.ts";
import { LogoMark } from "../widgets/logoMark.tsx";

/** what the toolbar shows */
export interface ToolbarState {
	/** whether the game is paused */
	paused: boolean;
	/** whether something is selected */
	hasSelection: boolean;
	/** whether the view is the inspector's to move: not while the game runs */
	canMoveView: boolean;
	/** whether each dock is showing */
	sceneShowing: boolean;
	inspectorShowing: boolean;
	/** the key that closes the inspector, as it is printed on a keyboard */
	toggleKey: string;
	/** whether there is a selection to go back to, and one to go forward to */
	canGoBack: boolean;
	canGoForward: boolean;
	/** whether a click on the game selects: off, the pointer is the game's */
	picking: boolean;
}

// run the game if it is paused, pause it if it runs
function togglePause(): void {
	if (engine.isPaused()) {
		engine.resume();
	} else {
		pauseGame();
	}
}

/**
 * The bar over everything, laid out as editors lay theirs: the name on the
 * left with the way back through what was selected, the play control in
 * the middle with the step of one frame and who the pointer belongs to, and on the right the view,
 * the docks and the way out. It holds no state of its own: it draws the
 * one it is given and reports the buttons pressed.
 *
 * A narrow screen keeps the name, the play control, who the pointer
 * belongs to (a phone's game is played by touch) and the way out: the view
 * goes back from the viewport's header, and the docks are tabs under the
 * game. The rest is `mji-wide-only`.
 * @param props - the bar
 * @param props.state - what to show
 * @param props.commands - what its buttons ask of the inspector
 * @param props.layout - where the docks are, which two of its buttons change
 * @param props.shortcuts - whether the list of keys shows, which its `?` button toggles
 */
export function Toolbar(props: {
	state: Cell<ToolbarState>;
	commands: InspectorCommands;
	layout: DockLayout;
	shortcuts: Cell<boolean>;
}) {
	const state = useCell(props.state);
	const shortcutsShown = useCell(props.shortcuts);
	const { commands, layout } = props;
	return (
		<div className="mji-toolbar">
			<span className="mji-title">
				<LogoMark />
				<span>
					<b>melonJS</b> Inspector
					<span className="mji-version mji-wide-only">
						{" "}
						{packageJson.version}
					</span>
				</span>
			</span>
			<Button
				className="mji-wide-only"
				title="Back to what was selected before ([)"
				label="Back to what was selected before"
				disabled={!state.canGoBack}
				onClick={() => {
					commands.selectionBack();
				}}
			>
				←
			</Button>
			<Button
				className="mji-wide-only"
				title="Forward to what was selected after (])"
				label="Forward to what was selected after"
				disabled={!state.canGoForward}
				onClick={() => {
					commands.selectionForward();
				}}
			>
				→
			</Button>
			<span className="mji-spacer" />
			<Button
				className="mji-run"
				title={state.paused ? "Run the game" : "Pause the game and its sounds"}
				pressed={!state.paused}
				onClick={togglePause}
			>
				{state.paused ? "▶  Play" : "❚❚  Pause"}
			</Button>
			<Button
				className="mji-step mji-wide-only"
				title={
					state.paused
						? "Run one frame of the game, and stay paused (N)"
						: "Pause the game to run it a frame at a time"
				}
				label="Step one frame"
				disabled={!state.paused}
				onClick={() => {
					commands.step();
				}}
			>
				❚▶ Step
			</Button>
			<Button
				className="mji-pick"
				title={
					state.picking
						? "A click on the game selects. Turn off to give the pointer and touches to the game, and play it"
						: "The pointer and touches are the game's. Turn on to select by clicking on the game"
				}
				pressed={state.picking}
				onClick={() => {
					commands.togglePick();
				}}
			>
				⌖ Pick
			</Button>
			<span className="mji-spacer" />
			<Button
				className="mji-wide-only"
				title="Back to the view the game had (Home)"
				disabled={!state.canMoveView}
				onClick={() => {
					commands.resetView();
				}}
			>
				Reset view
			</Button>
			<Button
				className="mji-wide-only"
				title="Centre the view on the selection (F)"
				disabled={!state.canMoveView || !state.hasSelection}
				onClick={() => {
					commands.frameSelection();
				}}
			>
				Frame selection
			</Button>
			<Button
				className="mji-dock-toggle mji-wide-only"
				title="Show or hide the Scene dock"
				pressed={state.sceneShowing}
				onClick={() => {
					layout.toggle("scene");
				}}
			>
				◧ Scene
			</Button>
			<Button
				className="mji-dock-toggle mji-wide-only"
				title="Show or hide the Inspector dock"
				pressed={state.inspectorShowing}
				onClick={() => {
					layout.toggle("inspector");
				}}
			>
				Inspector ◨
			</Button>
			<Button
				className="mji-icon-button mji-wide-only"
				title="Keyboard shortcuts (?)"
				label="Keyboard shortcuts"
				pressed={shortcutsShown}
				onClick={() => {
					commands.toggleShortcuts();
				}}
			>
				?
			</Button>
			<Button
				title={`Close the inspector (${state.toggleKey})`}
				label="Close the inspector"
				onClick={() => {
					commands.close();
				}}
			>
				✕
			</Button>
		</div>
	);
}
