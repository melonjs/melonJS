import type { OverlayName } from "../../geometry/sceneOverlays.ts";
import { button } from "../widgets/button.ts";
import { el } from "../widgets/dom.ts";

/** what the viewport header's controls ask for */
export interface ViewBarActions {
	/** one notch closer, or further */
	onStep: (closer: boolean) => void;
	/** back to the view the game had */
	onReset: () => void;
	/** draw an overlay over the scene, or stop drawing it */
	onOverlay: (name: OverlayName, show: boolean) => void;
	/** outline the selection over the game, or stop */
	onOutline: (show: boolean) => void;
}

/** what the viewport header shows */
export interface ViewBarState {
	/**
	 * how far in the view is, as its control words it; `null` while the
	 * game runs and the camera is its own, which hides the zoom controls
	 */
	readout: string | null;
	/** which overlays are drawn */
	overlays: Record<OverlayName, boolean>;
	/** whether the selection is outlined */
	outline: boolean;
}

/** the overlays, as the menu lists them */
const OVERLAYS: { name: OverlayName; label: string; hint: string }[] = [
	{ name: "bounds", label: "Bounding boxes", hint: "B" },
	{ name: "shapes", label: "Collision shapes", hint: "C" },
	{ name: "velocity", label: "Velocity", hint: "V" },
];

/**
 * The header of the viewport, as editors have over theirs: on the left the
 * view (closer, further, back to the game's), then an Overlays menu of what
 * is drawn over the scene, the selection's own outline first. It holds no
 * camera and no overlay: it draws the
 * state it is given and reports its controls.
 */
export class ViewBar {
	readonly element: HTMLElement;
	private readonly zoom: HTMLElement;
	private readonly readout: HTMLButtonElement;
	private readonly menuButton: HTMLButtonElement;
	private readonly menu: HTMLElement;
	private readonly boxes = new Map<OverlayName, HTMLInputElement>();
	private readonly outline: HTMLInputElement;
	private menuOpen = false;

	/** @param actions - what each control does */
	constructor(actions: ViewBarActions) {
		this.element = el("div", "mji-viewbar");

		this.zoom = el("div", "mji-viewbar-group");
		const further = button({
			text: "−",
			title: "Further (−)",
			label: "Further",
			onClick: () => {
				actions.onStep(false);
			},
		});
		this.readout = button({
			className: "mji-viewbar-readout",
			title: "Back to the game's view (Home)",
			onClick: actions.onReset,
		});
		const closer = button({
			text: "+",
			title: "Closer (+)",
			label: "Closer",
			onClick: () => {
				actions.onStep(true);
			},
		});
		this.zoom.append(further, this.readout, closer);

		const overlays = el("div", "mji-viewbar-group mji-menu-anchor");
		this.menuButton = button({
			text: "Overlays ▾",
			title: "What is drawn over the scene",
			onClick: () => {
				this.setMenuOpen(!this.menuOpen);
			},
		});
		this.menuButton.setAttribute("aria-haspopup", "true");
		this.menuButton.setAttribute("aria-expanded", "false");
		this.menu = el("div", "mji-menu");
		this.menu.hidden = true;
		// a line of the menu: a box to tick, what it draws, and its key
		const item = (
			label: string,
			hint: string,
			onChange: (checked: boolean) => void,
		): HTMLInputElement => {
			const row = el("label", "mji-menu-item");
			const box = el("input", "");
			box.type = "checkbox";
			box.addEventListener("change", () => {
				onChange(box.checked);
				box.blur();
			});
			row.append(
				box,
				el("span", "mji-menu-label", label),
				el("span", "mji-menu-hint", hint),
			);
			row.title = `${label} (${hint})`;
			this.menu.append(row);
			return box;
		};
		// the selection's own, then what is drawn over the whole scene
		this.outline = item("Selection outline", "O", actions.onOutline);
		this.menu.append(el("div", "mji-menu-line"));
		for (const overlay of OVERLAYS) {
			this.boxes.set(
				overlay.name,
				item(overlay.label, overlay.hint, (checked) => {
					actions.onOverlay(overlay.name, checked);
				}),
			);
		}
		overlays.append(this.menuButton, this.menu);
		this.element.append(this.zoom, overlays);

		// A click anywhere else closes the menu. Heard on the window, where
		// a click on the game is heard too: it goes no further than that.
		this.onOutside = (event) => {
			if (
				this.menuOpen &&
				event.target instanceof Node &&
				!overlays.contains(event.target)
			) {
				this.setMenuOpen(false);
			}
		};
		globalThis.addEventListener("pointerdown", this.onOutside, true);
	}

	/**
	 * Draw a state.
	 * @param state - what to show
	 */
	update(state: ViewBarState): void {
		this.zoom.hidden = state.readout === null;
		this.readout.textContent = state.readout ?? "";
		let on = 0;
		for (const [name, box] of this.boxes) {
			box.checked = state.overlays[name];
			on += box.checked ? 1 : 0;
		}
		this.outline.checked = state.outline;
		// the button says how many are on, so a closed menu still tells; the
		// outline is not counted: it is on unless turned off
		this.menuButton.textContent =
			on === 0 ? "Overlays ▾" : `Overlays (${String(on)}) ▾`;
	}

	/** stop listening to the page */
	destroy(): void {
		globalThis.removeEventListener("pointerdown", this.onOutside, true);
	}

	private readonly onOutside: (event: PointerEvent) => void;

	private setMenuOpen(open: boolean): void {
		this.menuOpen = open;
		this.menu.hidden = !open;
		this.menuButton.setAttribute("aria-expanded", String(open));
	}
}
