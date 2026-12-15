import { formatNumber } from "../format.ts";
import { el } from "./dom.ts";

/** how many frames the frame-time graph keeps */
const FRAMES = 240;
/** how many readings the memory graph keeps */
const READINGS = 240;
/** a frame at 60 per second, in milliseconds: the line a game stays under */
const BUDGET = 1000 / 60;
/** the colors of the graphs */
const UPDATE = "#5b9dee";
const DRAW = "#f0a03c";
const HEAP = "#8eef97";
const GUIDE = "rgba(255, 255, 255, 0.25)";

/** a ring of numbers: the last few, oldest first when read */
class Ring {
	private readonly values: Float32Array;
	private next = 0;
	private count = 0;

	constructor(size: number) {
		this.values = new Float32Array(size);
	}

	push(value: number): void {
		this.values[this.next] = value;
		this.next = (this.next + 1) % this.values.length;
		this.count = Math.min(this.count + 1, this.values.length);
	}

	get length(): number {
		return this.count;
	}

	// the i-th value, the oldest first
	at(index: number): number {
		const size = this.values.length;
		return this.values[(this.next - this.count + index + size * 2) % size];
	}

	max(): number {
		let max = 0;
		for (let i = 0; i < this.count; i++) {
			max = Math.max(max, this.at(i));
		}
		return max;
	}

	mean(): number {
		let sum = 0;
		for (let i = 0; i < this.count; i++) {
			sum += this.at(i);
		}
		return this.count === 0 ? 0 : sum / this.count;
	}
}

/**
 * The profiler, in a panel along the bottom of the viewport as editors have
 * theirs: how long each frame's update and draw took, and how much memory
 * the page holds over time. It measures nothing: it is handed each frame's
 * times and each memory reading, and draws them.
 */
export class ProfilerPanel {
	readonly element: HTMLElement;
	private readonly frameCanvas: HTMLCanvasElement;
	private readonly frameLegend: HTMLElement;
	private readonly heapCanvas: HTMLCanvasElement;
	private readonly heapLegend: HTMLElement;
	private readonly updates = new Ring(FRAMES);
	private readonly draws = new Ring(FRAMES);
	private readonly heap = new Ring(READINGS);
	private pooled = 0;
	/** whether the browser tells how much memory the page uses */
	private heapKnown = false;

	constructor() {
		this.element = el("div", "mji-profiler");
		this.element.hidden = true;

		const frames = el("div", "mji-graph");
		this.frameLegend = el("div", "mji-graph-legend");
		this.frameCanvas = el("canvas", "mji-graph-canvas");
		frames.append(this.frameLegend, this.frameCanvas);

		const memory = el("div", "mji-graph");
		this.heapLegend = el("div", "mji-graph-legend");
		this.heapCanvas = el("canvas", "mji-graph-canvas");
		memory.append(this.heapLegend, this.heapCanvas);

		this.element.append(frames, memory);
	}

	/** whether the panel is showing */
	get showing(): boolean {
		return !this.element.hidden;
	}

	/**
	 * Show the panel, or hide it. It keeps collecting while hidden, so that
	 * it opens on what just happened.
	 * @param show - true to show it
	 */
	setShowing(show: boolean): void {
		this.element.hidden = !show;
		if (show) {
			this.render();
		}
	}

	/**
	 * One frame's times.
	 * @param updateTime - how long its update took, in milliseconds
	 * @param drawTime - how long its draw took, in milliseconds
	 */
	addFrame(updateTime: number, drawTime: number): void {
		this.updates.push(Math.max(updateTime, 0));
		this.draws.push(Math.max(drawTime, 0));
		if (this.showing) {
			this.renderFrames();
		}
	}

	/**
	 * A memory reading.
	 * @param heapBytes - the memory the page uses, or `undefined` where the
	 * browser does not tell (it is only told in Chromium browsers)
	 * @param pooled - how many objects wait in the engine's pools
	 */
	addMemory(heapBytes: number | undefined, pooled: number): void {
		this.pooled = pooled;
		if (heapBytes !== undefined) {
			this.heapKnown = true;
			this.heap.push(heapBytes / 1048576);
		}
		if (this.showing) {
			this.renderMemory();
		}
	}

	/** draw both graphs again: after the panel is shown, or resized */
	render(): void {
		this.renderFrames();
		this.renderMemory();
	}

	// a canvas sized to the room it has, at the screen's density
	private prepare(canvas: HTMLCanvasElement): {
		context: CanvasRenderingContext2D;
		width: number;
		height: number;
	} | null {
		const width = canvas.clientWidth;
		const height = canvas.clientHeight;
		const context = canvas.getContext("2d");
		if (width <= 0 || height <= 0 || context === null) {
			return null;
		}
		const ratio = globalThis.devicePixelRatio || 1;
		const pixelWidth = Math.round(width * ratio);
		const pixelHeight = Math.round(height * ratio);
		if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
			canvas.width = pixelWidth;
			canvas.height = pixelHeight;
		}
		context.setTransform(ratio, 0, 0, ratio, 0, 0);
		context.clearRect(0, 0, width, height);
		return { context, width, height };
	}

	private renderFrames(): void {
		const update = this.updates.mean();
		const draw = this.draws.mean();
		let peak = 0;
		for (let i = 0; i < this.updates.length; i++) {
			peak = Math.max(peak, this.updates.at(i) + this.draws.at(i));
		}
		this.frameLegend.replaceChildren(
			this.key(
				UPDATE,
				`update ${formatNumber(Math.round(update * 100) / 100)} ms`,
			),
			this.key(DRAW, `draw ${formatNumber(Math.round(draw * 100) / 100)} ms`),
			el(
				"span",
				"mji-graph-note",
				`peak ${formatNumber(Math.round(peak * 10) / 10)} ms`,
			),
		);
		const surface = this.prepare(this.frameCanvas);
		if (surface === null) {
			return;
		}
		const { context, width, height } = surface;
		// room for the slowest frame, and for the budget line at least
		const scale = height / Math.max(peak, BUDGET * 1.25);
		const step = width / FRAMES;
		const first = FRAMES - this.updates.length;
		for (let i = 0; i < this.updates.length; i++) {
			const x = (first + i) * step;
			const updateHeight = this.updates.at(i) * scale;
			const drawHeight = this.draws.at(i) * scale;
			context.fillStyle = UPDATE;
			context.fillRect(
				x,
				height - updateHeight,
				Math.max(step - 0.5, 0.5),
				updateHeight,
			);
			context.fillStyle = DRAW;
			context.fillRect(
				x,
				height - updateHeight - drawHeight,
				Math.max(step - 0.5, 0.5),
				drawHeight,
			);
		}
		// the 60 frames a second line
		const budget = height - BUDGET * scale;
		context.strokeStyle = GUIDE;
		context.setLineDash([4, 4]);
		context.beginPath();
		context.moveTo(0, budget);
		context.lineTo(width, budget);
		context.stroke();
		context.setLineDash([]);
	}

	private renderMemory(): void {
		if (!this.heapKnown) {
			this.heapLegend.replaceChildren(
				el("span", "mji-graph-note", "memory: not told by this browser"),
				el("span", "mji-graph-note", `${String(this.pooled)} pooled`),
			);
			this.prepare(this.heapCanvas);
			return;
		}
		const now = this.heap.at(this.heap.length - 1);
		const peak = this.heap.max();
		this.heapLegend.replaceChildren(
			this.key(HEAP, `heap ${formatNumber(Math.round(now * 10) / 10)} MB`),
			el(
				"span",
				"mji-graph-note",
				`peak ${formatNumber(Math.round(peak * 10) / 10)} MB`,
			),
			el("span", "mji-graph-note", `${String(this.pooled)} pooled`),
		);
		const surface = this.prepare(this.heapCanvas);
		if (surface === null || this.heap.length < 2) {
			return;
		}
		const { context, width, height } = surface;
		// from a little under the least to a little over the most: the saw
		// teeth of a collector show, where a scale from zero would flatten them
		let low = peak;
		for (let i = 0; i < this.heap.length; i++) {
			low = Math.min(low, this.heap.at(i));
		}
		const span = Math.max(peak - low, 1);
		const bottom = low - span * 0.1;
		const scale = height / (span * 1.2);
		const step = width / (READINGS - 1);
		const first = READINGS - this.heap.length;
		context.beginPath();
		for (let i = 0; i < this.heap.length; i++) {
			const x = (first + i) * step;
			const y = height - (this.heap.at(i) - bottom) * scale;
			if (i === 0) {
				context.moveTo(x, y);
			} else {
				context.lineTo(x, y);
			}
		}
		context.strokeStyle = HEAP;
		context.lineWidth = 1.5;
		context.stroke();
		context.lineTo(width, height);
		context.lineTo(first * step, height);
		context.closePath();
		context.fillStyle = "rgba(142, 239, 151, 0.12)";
		context.fill();
	}

	// a legend entry: a square of the graph's color, and what it is
	private key(color: string, text: string): HTMLElement {
		const key = el("span", "mji-graph-key");
		const swatch = el("i", "");
		swatch.style.background = color;
		key.append(swatch, text);
		return key;
	}
}
