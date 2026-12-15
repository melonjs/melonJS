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
}

/**
 * The bar over everything, laid out as editors lay theirs: the name on the
 * left, the play control in the middle, and on the right the view, the docks
 * and the way out. It holds no state of its own: it draws the one it is given and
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

	/** @param actions - what each button does */
	constructor(actions: ToolbarActions) {
		this.element = el("div", "mji-toolbar");

		const title = el("span", "mji-title");
		title.append(el("b", "", "melonJS"), " Inspector");

		this.run = button({
			className: "mji-run",
			onClick: actions.onTogglePause,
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

		// A narrow screen keeps the name, the play control and the way out:
		// the view goes back from the viewport's header, and the docks are
		// tabs under the game.
		for (const button of [this.reset, this.frame, this.scene, this.inspector]) {
			button.classList.add("mji-wide-only");
		}
		this.element.append(
			title,
			el("span", "mji-spacer"),
			this.run,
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
	}
}
