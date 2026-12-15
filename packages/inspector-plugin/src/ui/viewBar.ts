import { el } from "./dom.ts";

/** what the camera bar's buttons ask for */
export interface ViewBarActions {
	/** one notch closer, or further */
	onStep: (closer: boolean) => void;
	/** back to the view the game had */
	onReset: () => void;
}

/** what the camera bar shows */
export interface ViewBarState {
	/**
	 * how far in the view is, as its control words it; `null` while the
	 * game runs and the camera is its own, which hides the bar
	 */
	readout: string | null;
}

/**
 * The camera bar, in the corner of the viewport: closer, further, and back
 * to the game's view. It holds no camera: it draws the state it is given and reports its buttons.
 */
export class ViewBar {
	readonly element: HTMLElement;
	private readonly readout: HTMLButtonElement;

	/** @param actions - what each button does */
	constructor(actions: ViewBarActions) {
		this.element = el("div", "mji-viewbar");

		const zoom = el("div", "mji-viewbar-group");
		const further = this.button("−", "Further (−)", () => {
			actions.onStep(false);
		});
		this.readout = this.button("", "Back to the game's view (Home)", () => {
			actions.onReset();
		});
		this.readout.classList.add("mji-viewbar-readout");
		const closer = this.button("+", "Closer (+)", () => {
			actions.onStep(true);
		});
		zoom.append(further, this.readout, closer);

		this.element.append(zoom);
	}

	/**
	 * Draw a state.
	 * @param state - what to show
	 */
	update(state: ViewBarState): void {
		this.element.hidden = state.readout === null;
		this.readout.textContent = state.readout ?? "";
	}

	private button(
		text: string,
		title: string,
		onClick: () => void,
	): HTMLButtonElement {
		const button = el("button", "mji-button", text);
		button.type = "button";
		button.title = title;
		button.addEventListener("click", () => {
			onClick();
			// keep the keyboard on the game, not on the button
			button.blur();
		});
		return button;
	}
}
