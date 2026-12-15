import { formatNumber } from "../format.ts";
import { el } from "./dom.ts";

/** what the status bar shows */
export interface StatusBarState {
	/** the frames drawn in the last second */
	fps: number;
	/** how long the last update took, in milliseconds */
	updateTime: number;
	/** how long the last draw took, in milliseconds */
	drawTime: number;
	/** how many renderables there are in the world */
	objects: number;
	/** how many of them a camera shows */
	drawn: number;
}

/**
 * The strip under the viewport: how fast the game runs, and how much it
 * holds. It measures nothing itself: it prints the numbers it is given.
 */
export class StatusBar {
	readonly element: HTMLElement;
	private readonly cells: Record<keyof StatusBarState, HTMLElement>;

	constructor() {
		this.element = el("div", "mji-status");
		const cell = (label: string, title: string): HTMLElement => {
			const wrap = el("span", "mji-status-item");
			wrap.title = title;
			const value = el("b", "");
			wrap.append(value, ` ${label}`);
			this.element.append(wrap);
			return value;
		};
		this.cells = {
			fps: cell("fps", "Frames drawn in the last second"),
			updateTime: cell("ms update", "How long the last update took"),
			drawTime: cell("ms draw", "How long the last draw took"),
			objects: cell("objects", "Renderables in the world"),
			drawn: cell("drawn", "Renderables a camera shows"),
		};
	}

	/**
	 * Print a state.
	 * @param state - the numbers to show
	 */
	update(state: StatusBarState): void {
		this.cells.fps.textContent = String(Math.round(state.fps));
		this.cells.updateTime.textContent = formatNumber(
			Math.round(state.updateTime * 10) / 10,
		);
		this.cells.drawTime.textContent = formatNumber(
			Math.round(state.drawTime * 10) / 10,
		);
		this.cells.objects.textContent = String(state.objects);
		this.cells.drawn.textContent = String(state.drawn);
	}
}
