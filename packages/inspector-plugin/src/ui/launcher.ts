import { installTheme } from "./theme.ts";

/** how far in from the canvas's corner the button sits, in CSS pixels */
const MARGIN = 12;

/** how often the button follows the canvas, should the page move it */
const FOLLOW_INTERVAL = 500;

/** how the button is made */
export interface LauncherOptions {
	/** the game's canvas, whose corner the button sits in */
	canvas: HTMLCanvasElement;
	/** the key that opens the inspector, as a keyboard prints it */
	keyName: string;
	/** what a click on it does */
	onOpen: () => void;
}

/**
 * The button that opens the inspector, in the bottom-left corner of the
 * game while the inspector is closed: the way in on a screen without a
 * keyboard, and a sign that the inspector is there. It is an element of its
 * own, on `<html>` beside the inspector's: that one is hidden while the
 * inspector is closed. It follows the canvas, which the page can move.
 */
export class Launcher {
	private readonly button: HTMLButtonElement;
	private readonly canvas: HTMLCanvasElement;
	private timer: ReturnType<typeof setInterval> | undefined;

	/** @param options - its canvas, its key, and what it does */
	constructor(options: LauncherOptions) {
		installTheme();
		this.canvas = options.canvas;
		const button = document.createElement("button");
		button.type = "button";
		button.className = "mji-launch";
		button.title = `Open the inspector (${options.keyName})`;
		const name = document.createElement("b");
		name.textContent = "Inspector";
		const key = document.createElement("span");
		key.className = "mji-launch-key";
		key.textContent = `(${options.keyName})`;
		button.append(name, key);
		button.addEventListener("click", () => {
			button.blur();
			options.onOpen();
		});
		button.hidden = true;
		this.button = button;
		document.documentElement.appendChild(button);
	}

	/** the button itself */
	get element(): HTMLButtonElement {
		return this.button;
	}

	/** show it, in the canvas's corner, and keep it there */
	show(): void {
		if (!this.button.hidden) {
			return;
		}
		this.place();
		this.button.hidden = false;
		globalThis.addEventListener("resize", this.place);
		globalThis.addEventListener("scroll", this.place, true);
		this.timer = setInterval(this.place, FOLLOW_INTERVAL);
	}

	/** hide it: the inspector opened */
	hide(): void {
		this.button.hidden = true;
		globalThis.removeEventListener("resize", this.place);
		globalThis.removeEventListener("scroll", this.place, true);
		clearInterval(this.timer);
		this.timer = undefined;
	}

	/** take it off the page for good */
	destroy(): void {
		this.hide();
		this.button.remove();
	}

	// In the corner of the part of the canvas that shows: on the screen, and
	// inside a parent that clips it (a page that frames the game). Out of
	// sight while the canvas is.
	private readonly place = (): void => {
		const rect = this.canvas.getBoundingClientRect();
		const style = this.button.style;
		if (rect.width === 0 || rect.height === 0) {
			style.visibility = "hidden";
			return;
		}
		let left = rect.left;
		let bottom = rect.bottom;
		const parent = this.canvas.parentElement;
		if (parent !== null && getComputedStyle(parent).overflow !== "visible") {
			const frame = parent.getBoundingClientRect();
			left = Math.max(left, frame.left);
			bottom = Math.min(bottom, frame.bottom);
		}
		style.visibility = "";
		style.left = `${String(Math.max(left, 0) + MARGIN)}px`;
		style.bottom = `${String(
			Math.max(globalThis.innerHeight - bottom, 0) + MARGIN,
		)}px`;
	};
}
