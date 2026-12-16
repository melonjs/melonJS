import { button, setPressed } from "../widgets/button.ts";
import { el } from "../widgets/dom.ts";

/** what the toolbar's buttons ask for */
export interface ToolbarActions {
	onTogglePause: () => void;
	onResetView: () => void;
	onFrameSelection: () => void;
	onClose: () => void;
	/** show or hide the Scene dock */
	onToggleScene: () => void;
	/** show or hide the Inspector dock */
	onToggleInspector: () => void;
	/** back to what was selected before, or forward again */
	onHistory: (back: boolean) => void;
	/** a click on the game selects, or goes to the game */
	onTogglePick: () => void;
}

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

/**
 * The bar over everything, laid out as editors lay theirs: the name on the
 * left with the way back through what was selected, the play control in
 * the middle with who the pointer belongs to, and on the right the view,
 * the docks and the way out. It holds no state of its own: it draws the one it is given and
 * reports the buttons pressed.
 */
export class Toolbar {
	readonly element: HTMLElement;
	private readonly run: HTMLButtonElement;
	private readonly reset: HTMLButtonElement;
	private readonly frame: HTMLButtonElement;
	private readonly close: HTMLButtonElement;
	private readonly scene: HTMLButtonElement;
	private readonly inspector: HTMLButtonElement;
	private readonly back: HTMLButtonElement;
	private readonly forward: HTMLButtonElement;
	private readonly pick: HTMLButtonElement;

	/** @param actions - what each button does */
	constructor(actions: ToolbarActions) {
		this.element = el("div", "mji-toolbar");

		const title = el("span", "mji-title");
		title.append(el("b", "", "melonJS"), " Inspector");

		this.back = button({
			text: "←",
			title: "Back to what was selected before ([)",
			label: "Back to what was selected before",
			onClick: () => {
				actions.onHistory(true);
			},
		});
		this.forward = button({
			text: "→",
			title: "Forward to what was selected after (])",
			label: "Forward to what was selected after",
			onClick: () => {
				actions.onHistory(false);
			},
		});
		this.run = button({
			className: "mji-run",
			onClick: actions.onTogglePause,
		});
		this.pick = button({
			className: "mji-pick",
			text: "⌖ Pick",
			onClick: actions.onTogglePick,
		});
		this.reset = button({
			text: "Reset view",
			title: "Back to the view the game had (Home)",
			onClick: actions.onResetView,
		});
		this.frame = button({
			text: "Frame selection",
			title: "Centre the view on the selection (F)",
			onClick: actions.onFrameSelection,
		});
		this.scene = button({
			className: "mji-dock-toggle",
			text: "◧ Scene",
			title: "Show or hide the Scene dock",
			onClick: actions.onToggleScene,
		});
		this.inspector = button({
			className: "mji-dock-toggle",
			text: "Inspector ◨",
			title: "Show or hide the Inspector dock",
			onClick: actions.onToggleInspector,
		});
		this.close = button({
			text: "✕",
			label: "Close the inspector",
			onClick: actions.onClose,
		});

		// A narrow screen keeps the name, the play control, who the pointer
		// belongs to (a phone's game is played by touch) and the way out:
		// the view goes back from the viewport's header, and the docks are
		// tabs under the game.
		for (const button of [
			this.back,
			this.forward,
			this.reset,
			this.frame,
			this.scene,
			this.inspector,
		]) {
			button.classList.add("mji-wide-only");
		}
		this.element.append(
			title,
			this.back,
			this.forward,
			el("span", "mji-spacer"),
			this.run,
			this.pick,
			el("span", "mji-spacer"),
			this.reset,
			this.frame,
			this.scene,
			this.inspector,
			this.close,
		);
	}

	/**
	 * Draw a state.
	 * @param state - what to show
	 */
	update(state: ToolbarState): void {
		this.run.textContent = state.paused ? "▶  Play" : "❚❚  Pause";
		this.run.title = state.paused ? "Run the game" : "Pause the game";
		setPressed(this.run, !state.paused);
		this.reset.disabled = !state.canMoveView;
		this.frame.disabled = !state.canMoveView || !state.hasSelection;
		setPressed(this.scene, state.sceneShowing);
		setPressed(this.inspector, state.inspectorShowing);
		this.close.title = `Close the inspector (${state.toggleKey})`;
		this.back.disabled = !state.canGoBack;
		this.forward.disabled = !state.canGoForward;
		setPressed(this.pick, state.picking);
		this.pick.title = state.picking
			? "A click on the game selects. Turn off to give the pointer and touches to the game, and play it"
			: "The pointer and touches are the game's. Turn on to select by clicking on the game";
	}
}
