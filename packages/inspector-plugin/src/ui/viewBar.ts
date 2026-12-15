import { el } from "./dom.ts";

/** what the camera bar's buttons ask for */
export interface ViewBarActions {
	/** one notch closer, or further */
	onStep: (closer: boolean) => void;
	/** back to the view the game had */
	onReset: () => void;
	/** one of the presets, by its place in the list */
	onPreset: (index: number) => void;
}

/** a button for a view to go to in one step */
export interface ViewBarPreset {
	label: string;
	title: string;
}

/** what the camera bar shows */
export interface ViewBarState {
	/** how far in the view is, as its control words it */
	readout: string;
	/** the views to go to in one step: none hides that part of the bar */
	presets: readonly ViewBarPreset[];
}

/**
 * The camera bar, in the corner of the viewport: closer, further, back to
 * the game's view, and the views a 3D camera can go to in one step. It
 * holds no camera: it draws the state it is given and reports its buttons.
 */
export class ViewBar {
	readonly element: HTMLElement;
	private readonly actions: ViewBarActions;
	private readonly readout: HTMLButtonElement;
	private readonly presets: HTMLElement;
	/** the labels the preset buttons were last built from */
	private built = "";

	/** @param actions - what each button does */
	constructor(actions: ViewBarActions) {
		this.actions = actions;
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

		this.presets = el("div", "mji-viewbar-group");
		this.presets.hidden = true;
		this.element.append(zoom, this.presets);
	}

	/**
	 * Draw a state.
	 * @param state - what to show
	 */
	update(state: ViewBarState): void {
		this.readout.textContent = state.readout;
		const labels = state.presets.map((preset) => preset.label).join("|");
		if (labels === this.built) {
			return;
		}
		this.built = labels;
		this.presets.hidden = state.presets.length === 0;
		this.presets.replaceChildren(
			...state.presets.map((preset, index) =>
				this.button(preset.label, preset.title, () => {
					this.actions.onPreset(index);
				}),
			),
		);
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
