import { formatBytes } from "../assets.ts";
import { formatNumber } from "../format.ts";
import type { CostRow } from "../perf/costRecorder.ts";
import type { DrawStats } from "../perf/drawCounter.ts";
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
const ASSETS = "#5b9dee";
const GUIDE = "rgba(255, 255, 255, 0.25)";

/** what the profiler's controls ask for */
export interface ProfilerActions {
	/** start measuring what each class costs, or stop */
	onRecord: (record: boolean) => void;
	/** a class of the cost table was clicked: show its instances */
	onClass: (name: string) => void;
}

/** how many classes the cost table lists */
const COST_ROWS = 12;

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
 * theirs. Three things, side by side: how long each frame's update and draw
 * took, with what it asked of the graphics card; how much memory the page
 * and its textures hold; and, once recording is asked for, what each class
 * of renderable costs a frame. It measures nothing: it is handed the
 * figures, and draws them.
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
	private assetBytes = 0;
	private readonly assets = new Ring(READINGS);
	private drawn: DrawStats | null = null;
	private readonly costRows: HTMLElement;
	private readonly record: HTMLButtonElement;
	private recording = false;
	/** whether the browser tells how much memory the page uses */
	private heapKnown = false;

	/** @param actions - what its controls do */
	constructor(actions: ProfilerActions) {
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

		// what each class costs: measured only while asked for
		const costs = el("div", "mji-graph mji-costs");
		const head = el("div", "mji-graph-legend");
		this.record = el("button", "mji-button mji-record", "● Record");
		this.record.type = "button";
		this.record.title =
			"Measure the update and the draw of every object, by class (it slows the game a little while it does)";
		this.record.addEventListener("click", () => {
			actions.onRecord(!this.recording);
			this.record.blur();
		});
		head.append(
			el("b", "", "Cost by class"),
			el("span", "mji-spacer"),
			this.record,
		);
		this.costRows = el("div", "mji-cost-rows");
		this.costRows.addEventListener("click", (event) => {
			const row =
				event.target instanceof Element
					? event.target.closest<HTMLElement>(".mji-cost-row")
					: null;
			if (row?.dataset.name !== undefined) {
				actions.onClass(row.dataset.name);
			}
		});
		costs.append(head, this.costRows);
		this.setCosts(false, []);

		this.element.append(frames, memory, costs);
	}

	/**
	 * What the last frame asked of the graphics card.
	 * @param stats - the draw calls and triangles, or `null` where they
	 * cannot be counted (a Canvas or a WebGPU renderer)
	 */
	setDrawn(stats: DrawStats | null): void {
		this.drawn = stats;
	}

	// the warning shown while the graph is the assets' estimate, not the heap
	private estimateWarning(): HTMLElement {
		const warning = el(
			"span",
			"mji-graph-warning",
			"\u26A0 estimate: this browser does not report memory",
		);
		warning.title =
			"Only Chromium browsers (Chrome, Edge) report what a page holds in memory. This graph shows an estimate of what the loaded assets take instead: it leaves out the game's own objects, and cannot show a leak.";
		return warning;
	}

	/**
	 * About how much memory the loaded assets take: a figure every browser
	 * can be given, graphed where the browser does not tell the heap.
	 * @param bytes - the estimate, in bytes
	 */
	setAssetBytes(bytes: number): void {
		this.assetBytes = bytes;
		this.assets.push(bytes / 1048576);
	}

	/**
	 * What each class costs a frame, and whether that is being measured.
	 * @param recording - whether recording is on
	 * @param rows - the classes, the dearest first
	 */
	setCosts(recording: boolean, rows: CostRow[]): void {
		this.recording = recording;
		this.record.textContent = recording ? "■ Stop" : "● Record";
		this.record.setAttribute("aria-pressed", String(recording));
		if (!recording) {
			this.costRows.replaceChildren(
				el(
					"div",
					"mji-graph-note mji-cost-hint",
					"Record to see which classes take the time.",
				),
			);
			return;
		}
		if (rows.length === 0) {
			return;
		}
		const dearest = Math.max(rows[0].update + rows[0].draw, 0.001);
		const ms = (value: number): string =>
			formatNumber(Math.round(value * 1000) / 1000);
		this.costRows.replaceChildren(
			...rows.slice(0, COST_ROWS).map((row) => {
				const line = el("div", "mji-cost-row");
				line.dataset.name = row.name;
				line.title = `${row.name}: ${String(row.count)} of them; update ${ms(row.update)} ms, draw ${ms(row.draw)} ms a frame. Click to list them.`;
				const bar = el("span", "mji-cost-bar");
				const update = el("i", "");
				update.style.width = `${String((row.update / dearest) * 100)}%`;
				update.style.background = UPDATE;
				const draw = el("i", "");
				draw.style.width = `${String((row.draw / dearest) * 100)}%`;
				draw.style.background = DRAW;
				bar.append(update, draw);
				line.append(
					el("span", "mji-cost-name", row.name),
					el("span", "mji-cost-count", `×${String(row.count)}`),
					bar,
					el("span", "mji-cost-ms", `${ms(row.update + row.draw)} ms`),
				);
				return line;
			}),
		);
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
		// the frames that took longer than a sixtieth of a second
		let slow = 0;
		for (let i = 0; i < this.updates.length; i++) {
			slow += this.updates.at(i) + this.draws.at(i) > BUDGET ? 1 : 0;
		}
		const notes = [
			`peak ${formatNumber(Math.round(peak * 10) / 10)} ms`,
			`${String(slow)} slow`,
		];
		if (this.drawn !== null) {
			notes.push(
				`${String(this.drawn.calls)} draw calls`,
				`${String(this.drawn.triangles)} triangles`,
			);
		}
		this.frameLegend.replaceChildren(
			this.key(
				UPDATE,
				`update ${formatNumber(Math.round(update * 100) / 100)} ms`,
			),
			this.key(DRAW, `draw ${formatNumber(Math.round(draw * 100) / 100)} ms`),
			...notes.map((note) => el("span", "mji-graph-note", note)),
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
				this.key(ASSETS, `assets about ${formatBytes(this.assetBytes)}`),
				this.estimateWarning(),
				el("span", "mji-graph-note", `${String(this.pooled)} pooled`),
			);
			// what can be measured everywhere: what the assets take
			this.plot(
				this.heapCanvas,
				this.assets,
				ASSETS,
				"rgba(91, 157, 238, 0.14)",
			);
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
			el(
				"span",
				"mji-graph-note",
				`assets about ${formatBytes(this.assetBytes)}`,
			),
		);
		this.plot(this.heapCanvas, this.heap, HEAP, "rgba(142, 239, 151, 0.12)");
	}

	// a line of readings over time, filled under
	private plot(
		canvas: HTMLCanvasElement,
		readings: Ring,
		stroke: string,
		fill: string,
	): void {
		const surface = this.prepare(canvas);
		if (surface === null || readings.length < 2) {
			return;
		}
		const { context, width, height } = surface;
		// from a little under the least to a little over the most: the saw
		// teeth of a collector show, where a scale from zero would flatten them
		const peak = readings.max();
		let low = peak;
		for (let i = 0; i < readings.length; i++) {
			low = Math.min(low, readings.at(i));
		}
		const span = Math.max(peak - low, 1);
		const bottom = low - span * 0.1;
		const scale = height / (span * 1.2);
		const step = width / (READINGS - 1);
		const first = READINGS - readings.length;
		context.beginPath();
		for (let i = 0; i < readings.length; i++) {
			const x = (first + i) * step;
			const y = height - (readings.at(i) - bottom) * scale;
			if (i === 0) {
				context.moveTo(x, y);
			} else {
				context.lineTo(x, y);
			}
		}
		context.strokeStyle = stroke;
		context.lineWidth = 1.5;
		context.stroke();
		context.lineTo(width, height);
		context.lineTo(first * step, height);
		context.closePath();
		context.fillStyle = fill;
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
