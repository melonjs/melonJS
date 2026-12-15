import { el } from "./dom.ts";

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

		this.run = this.button("mji-button mji-run", actions.onTogglePause);
		this.reset = this.button("mji-button", actions.onResetView, "Reset view");
		this.reset.title = "Back to the view the game had (Home)";
		this.frame = this.button(
			"mji-button",
			actions.onFrameSelection,
			"Frame selection",
		);
		this.frame.title = "Centre the view on the selection (F)";
		this.scene = this.button(
			"mji-button mji-dock-toggle",
			actions.onToggleScene,
			"◧ Scene",
		);
		this.scene.title = "Show or hide the Scene dock";
		this.inspector = this.button(
			"mji-button mji-dock-toggle",
			actions.onToggleInspector,
			"Inspector ◨",
		);
		this.inspector.title = "Show or hide the Inspector dock";
		this.close = this.button("mji-button", actions.onClose, "✕");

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
		this.run.setAttribute("aria-pressed", String(!state.paused));
		this.reset.disabled = !state.canMoveView;
		this.frame.disabled = !state.canMoveView || !state.hasSelection;
		this.scene.setAttribute("aria-pressed", String(state.sceneShowing));
		this.inspector.setAttribute("aria-pressed", String(state.inspectorShowing));
		this.close.title = `Close the inspector (${state.toggleKey})`;
	}

	private button(
		className: string,
		onClick: () => void,
		text?: string,
	): HTMLButtonElement {
		const button = el("button", className, text);
		button.type = "button";
		button.addEventListener("click", () => {
			onClick();
			// keep the keyboard on the game, not on the button
			button.blur();
		});
		return button;
	}
}
