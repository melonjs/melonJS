import { type Application, event } from "melonjs";
import { DrawCounter, type DrawStats } from "./drawCounter.ts";

/** who wants the draws counted: the inspector while open, a monitoring */
export type DrawHolder = "inspector" | "monitor";

/** what one frame took */
export interface FrameSample {
	/** how long its update took, in milliseconds */
	updateTime: number;
	/** how long its draw took, in milliseconds */
	drawTime: number;
	/** what it asked of the graphics card, or `null` where that is not counted */
	drawn: DrawStats | null;
}

/**
 * How much memory the page uses, where the browser tells: Chromium ones do,
 * through a `performance.memory` that is in no standard.
 * @returns the size of the heap in bytes, or `undefined`
 */
export function heapBytes(): number | undefined {
	const memory = (
		globalThis.performance as { memory?: { usedJSHeapSize?: unknown } }
	).memory;
	return typeof memory?.usedJSHeapSize === "number"
		? memory.usedJSHeapSize
		: undefined;
}

/**
 * Measures each frame of a game as the engine draws it: how long its update
 * and its draw took, and, while it counts, what it asked of the graphics
 * card. It draws nothing: it hands each frame to whoever made it.
 */
export class FrameMeter {
	private readonly app: Application;
	private readonly onFrame: (measured: boolean) => void;
	private readonly drawCounter = new DrawCounter();
	/** who wants the draws counted */
	private readonly drawHolders = new Set<DrawHolder>();
	/** when the frame being drawn started */
	private drawStart = 0;
	private sample: FrameSample = { updateTime: 0, drawTime: 0, drawn: null };

	/**
	 * @param app - the application to measure
	 * @param onFrame - called after each frame is drawn; `measured` is false
	 * for a frame drawn outside the game's loop, which has no times
	 */
	constructor(app: Application, onFrame: (measured: boolean) => void) {
		this.app = app;
		this.onFrame = onFrame;
		event.on(event.GAME_BEFORE_DRAW, this.onBeforeDraw);
		event.on(event.GAME_AFTER_DRAW, this.onAfterDraw);
	}

	/** the last frame that was measured */
	get last(): FrameSample {
		return this.sample;
	}

	/**
	 * Count what each frame asks of the graphics card, or stop: it listens
	 * in on the renderer while it does. Each one that asks holds the count,
	 * the inspector while it is open and a monitoring while it runs, and it
	 * stops when none holds it.
	 * @param count - true to count
	 * @param [holder] - who asks
	 */
	countDraws(count: boolean, holder: DrawHolder = "inspector"): void {
		const counting = this.drawHolders.size > 0;
		if (count) {
			this.drawHolders.add(holder);
		} else {
			this.drawHolders.delete(holder);
		}
		if (!counting && this.drawHolders.size > 0) {
			this.drawCounter.install(this.app.renderer);
		} else if (counting && this.drawHolders.size === 0) {
			this.drawCounter.remove();
		}
	}

	/** stop measuring, and give the renderer back as it was */
	destroy(): void {
		event.off(event.GAME_BEFORE_DRAW, this.onBeforeDraw);
		event.off(event.GAME_AFTER_DRAW, this.onAfterDraw);
		this.drawHolders.clear();
		this.drawCounter.remove();
	}

	private readonly onBeforeDraw = (time: number): void => {
		this.drawStart = time;
	};

	private readonly onAfterDraw = (time?: number): void => {
		const measured = typeof time === "number";
		if (measured) {
			this.sample = {
				updateTime: this.app.lastUpdateDelta,
				drawTime: time - this.drawStart,
				drawn: this.drawCounter.take(),
			};
		}
		this.onFrame(measured);
	};
}
