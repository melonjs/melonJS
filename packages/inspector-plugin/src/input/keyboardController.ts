import { event, input } from "melonjs";
import type { OverlayName } from "../geometry/sceneOverlays.ts";

/** how far an arrow key moves the view, in screen pixels */
const KEY_STEP = 40;

/** what the keys ask for */
export interface KeyboardActions {
	/** the key that opens and closes the inspector: read at all times */
	onToggle: () => void;
	/**
	 * Whether the other keys are the inspector's: not while it is closed,
	 * nor while the game runs, when the keyboard is the game's.
	 */
	isActive: () => boolean;
	/** Escape: select nothing */
	onDeselect: () => void;
	/** F: bring the selection to the middle of the view */
	onFrame: () => void;
	/** B, C and V: draw an overlay, or stop drawing it */
	onOverlay: (name: OverlayName) => void;
	/** H: hide the selection or show it again; with Shift, show everything */
	onHide: (all: boolean) => void;
	/** [ and ]: back to what was selected before, and forward again */
	onHistory: (back: boolean) => void;
	/** O: outline the selection over the game, or stop */
	onOutline: () => void;
	/** P and E: the panels under the viewport */
	onProfiler: () => void;
	onEvents: () => void;
	/** Home: back to the game's view */
	onResetView: () => void;
	/** N: the next frame of the paused game, and again while the key is held */
	onStepFrame: () => void;
	/** + and -: one notch closer, or further */
	onStep: (closer: boolean) => void;
	/** an arrow: a drag of the view, the other kind with Shift */
	onDrag: (dx: number, dy: number, secondary: boolean) => void;
	/** ?: the list of these keys, or put it away */
	onShortcuts: () => void;
}

/** a key of the inspector, and what it does: a line of its list of keys */
export interface Shortcut {
	/** the keys, as a keyboard prints them */
	keys: string[];
	/** what they do */
	does: string;
}

/**
 * The inspector's keys, as the `?` key lists them: what the controller
 * below reads, in the same order. A key added there is added here.
 * @param toggleKey - the key that opens and closes, as a keyboard prints it
 * @returns the keys, and what each does
 */
export function shortcutList(toggleKey: string): Shortcut[] {
	return [
		{ keys: [toggleKey], does: "open or close the inspector" },
		{ keys: ["?"], does: "this list of keys" },
		{ keys: ["Esc"], does: "select nothing (or put this list away)" },
		{ keys: ["[", "]"], does: "back and forward through what was selected" },
		{ keys: ["F"], does: "bring the selection to the middle of the view" },
		{ keys: ["Home"], does: "back to the view the game had" },
		{ keys: ["+", "−"], does: "closer, further" },
		{
			keys: ["←", "→", "↑", "↓"],
			does: "move the view (turn it in 3D); with Shift, slide it",
		},
		{ keys: ["N"], does: "the next frame of the paused game, while held" },
		{ keys: ["B"], does: "draw every bounding box" },
		{ keys: ["C"], does: "draw every collision shape" },
		{ keys: ["V"], does: "draw how each body moves" },
		{ keys: ["L"], does: "draw the lights" },
		{ keys: ["O"], does: "outline the selection" },
		{
			keys: ["H"],
			does: "hide the selection, or show it again; with Shift, show all",
		},
		{ keys: ["P"], does: "the profiler" },
		{ keys: ["E"], does: "the engine's events" },
	];
}

/**
 * The name of a key, as `input.KEY` spells it.
 * @param keyCode - the key's code
 * @returns its name, or its code when it has none
 */
export function keyName(keyCode: number): string {
	const keys = input.KEY as Record<string, number>;
	return (
		Object.keys(keys).find((name) => keys[name] === keyCode) ?? String(keyCode)
	);
}

/** the kinds of `input` that take no text: a key pressed on one is not typed */
const NOT_TYPED = new Set(["checkbox", "radio", "button", "submit", "reset"]);

/**
 * Whether the keyboard is busy writing somewhere: in a filter of the
 * inspector, in a field of the game's own page. A letter typed there is not
 * a shortcut.
 *
 * Told by what the element is called rather than by its class: an element
 * of another window (a pane moved out) is no instance of this window's
 * classes.
 * @param [page] - the document that has the keyboard: the game's own
 * unless given
 */
export function isTyping(page: Document = document): boolean {
	const active:
		| (Element & { type?: unknown; isContentEditable?: unknown })
		| null = page.activeElement;
	if (active === null) {
		return false;
	}
	const tag = active.tagName.toUpperCase();
	if (tag === "INPUT") {
		return !NOT_TYPED.has(String(active.type));
	}
	return (
		tag === "TEXTAREA" || tag === "SELECT" || active.isContentEditable === true
	);
}

/**
 * Reads the inspector's keys from the engine's own keyboard events, so that
 * they follow the engine's key codes. It knows nothing of what a key does:
 * it reports each to whoever made it.
 */
export class KeyboardController {
	private readonly toggleKey: number;
	private readonly actions: KeyboardActions;
	/** whether Shift is down, for the arrow keys and H */
	private shiftHeld = false;
	// the keys that are down: the engine reports each repeat of a held key
	// it has no binding for as a new press
	private readonly held = new Set<number>();

	/**
	 * @param toggleKey - the key that opens and closes, an `input.KEY` code
	 * @param actions - what each key does
	 */
	constructor(toggleKey: number, actions: KeyboardActions) {
		this.toggleKey = toggleKey;
		this.actions = actions;
		event.on(event.KEYDOWN, this.onKeyDown);
		event.on(event.KEYUP, this.onKeyUp);
		globalThis.addEventListener("blur", this.onBlur);
	}

	/**
	 * Read the keys of another window too: one a pane was moved to. The
	 * engine hears the game's window alone, so the inspector's keys would
	 * do nothing while that window has the keyboard. None of them goes to
	 * the game.
	 * @param view - the window
	 * @returns what stops reading it
	 */
	listenTo(view: Window): () => void {
		// the engine's key codes are the ones browsers give in `keyCode`
		const down = (pressed: KeyboardEvent): void => {
			// eslint-disable-next-line @typescript-eslint/no-deprecated
			this.pressed(pressed.keyCode, !pressed.repeat, view.document);
		};
		const up = (released: KeyboardEvent): void => {
			// eslint-disable-next-line @typescript-eslint/no-deprecated
			this.onKeyUp(undefined, released.keyCode);
		};
		view.addEventListener("keydown", down);
		view.addEventListener("keyup", up);
		return () => {
			view.removeEventListener("keydown", down);
			view.removeEventListener("keyup", up);
		};
	}

	/** stop reading the keyboard */
	destroy(): void {
		event.off(event.KEYDOWN, this.onKeyDown);
		event.off(event.KEYUP, this.onKeyUp);
		globalThis.removeEventListener("blur", this.onBlur);
	}

	// a key released while the window was away is never told of
	private readonly onBlur = (): void => {
		this.held.clear();
	};

	private readonly onKeyDown = (
		_action: string | undefined,
		keyCode: number,
		edge: boolean,
	): void => {
		const first = edge && !this.held.has(keyCode);
		this.held.add(keyCode);
		this.pressed(keyCode, first, document);
	};

	// a key went down, in the window of that document
	private pressed(keyCode: number, edge: boolean, page: Document): void {
		const { KEY } = input;
		// followed even while typing, or its release there would be missed
		if (keyCode === KEY.SHIFT) {
			this.shiftHeld = true;
			return;
		}
		if (isTyping(page)) {
			return;
		}
		const actions = this.actions;
		// a held key repeats: only its first press opens, closes or selects
		if (edge && keyCode === this.toggleKey) {
			actions.onToggle();
			return;
		}
		if (!actions.isActive()) {
			return;
		}
		// the view, a step at a time while the key is held
		switch (keyCode) {
			case KEY.HOME:
				actions.onResetView();
				return;
			case KEY.PLUS:
				actions.onStep(true);
				return;
			case KEY.MINUS:
				actions.onStep(false);
				return;
			// the view goes the way the arrow points, as if the scene were
			// dragged the other way
			case KEY.LEFT:
				actions.onDrag(KEY_STEP, 0, this.shiftHeld);
				return;
			case KEY.RIGHT:
				actions.onDrag(-KEY_STEP, 0, this.shiftHeld);
				return;
			case KEY.UP:
				actions.onDrag(0, KEY_STEP, this.shiftHeld);
				return;
			case KEY.DOWN:
				actions.onDrag(0, -KEY_STEP, this.shiftHeld);
				return;
			// the game, a frame at a time while the key is held
			case KEY.N:
				actions.onStepFrame();
				return;
			default:
				break;
		}
		if (!edge) {
			return;
		}
		switch (keyCode) {
			case KEY.ESC:
				actions.onDeselect();
				break;
			case KEY.F:
				actions.onFrame();
				break;
			case KEY.B:
				actions.onOverlay("bounds");
				break;
			case KEY.C:
				actions.onOverlay("shapes");
				break;
			case KEY.V:
				actions.onOverlay("velocity");
				break;
			case KEY.L:
				actions.onOverlay("lights");
				break;
			case KEY.H:
				actions.onHide(this.shiftHeld);
				break;
			case KEY.P:
				actions.onProfiler();
				break;
			case KEY.E:
				actions.onEvents();
				break;
			case KEY.O:
				actions.onOutline();
				break;
			case KEY.OPEN_BRACKET:
				actions.onHistory(true);
				break;
			case KEY.CLOSE_BRACKET:
				actions.onHistory(false);
				break;
			// ?, as Shift and the key it is on
			case KEY.FORWAND_SLASH:
				if (this.shiftHeld) {
					actions.onShortcuts();
				}
				break;
			default:
				break;
		}
	}

	private readonly onKeyUp = (
		_action: string | undefined,
		keyCode: number,
	): void => {
		this.held.delete(keyCode);
		if (keyCode === input.KEY.SHIFT) {
			this.shiftHeld = false;
		}
	};
}
