import type { FrameSample } from "./frameMeter.ts";

/** the least, the most and the mean of a figure over a monitoring */
export interface Spread {
	min: number;
	max: number;
	average: number;
}

/**
 * What a monitoring measured: {@link InspectorQuery.monitor}.
 * @category Inspector
 */
export interface MonitorReport {
	/** how long was monitored, in milliseconds */
	duration: number;
	/** how many frames the game drew in that time; 0 when it was paused or hidden */
	frames: number;
	/** frames a second over the whole time */
	fps: number;
	/** the time of a frame's update, in milliseconds */
	updateMs: Spread;
	/** the time of a frame's draw, in milliseconds */
	drawMs: Spread;
	/** update and draw together, in milliseconds: what has to fit in a frame */
	frameMs: Spread & { p95: number };
	/** frames whose update and draw took more than a sixtieth of a second */
	slowFrames: number;
	/** draw calls a frame, or `null` where they are not counted */
	drawCalls: Spread | null;
	/** triangles a frame, or `null` where they are not counted */
	triangles: Spread | null;
	/** renderables in the world */
	objects: Spread;
	/**
	 * The page's heap, in bytes, or `null` where the browser does not tell:
	 * where it started and ended, its least and most, and how fast it grew.
	 * A heap that grows over a long monitoring and never comes down is a leak;
	 * over a short one it may only be garbage not yet collected.
	 */
	heap: {
		start: number;
		end: number;
		min: number;
		max: number;
		growth: number;
		growthPerSecond: number;
	} | null;
	/** about what the loaded assets take, in bytes: at the start and at the end */
	assets: { start: number; end: number };
	/** objects waiting in the engine's pools: at the start and at the end */
	pooled: { start: number; end: number };
	/** what was read at each sampling, in order: for a graph, or to see when a figure moved */
	samples: MonitorSample[];
}

/** one reading of what does not change every frame */
export interface MonitorSample {
	/** milliseconds since the monitoring started */
	at: number;
	/** frames drawn since the reading before */
	frames: number;
	/** the mean time of a frame's update and draw since the reading before, in milliseconds */
	frameMs: number;
	heapBytes: number | null;
	assetBytes: number;
	objects: number;
	pooled: number;
}

/** what is read at each sampling: given by whoever knows the game */
export interface MonitorReadings {
	heapBytes: number | null;
	assetBytes: number;
	objects: number;
	pooled: number;
}

/** a sixtieth of a second, in milliseconds */
const FRAME_BUDGET = 1000 / 60;

/** how many readings a monitoring keeps: the first ones are kept, the rest thinned */
const MOST_SAMPLES = 240;

// a figure short enough to read and to send: a thousandth is plenty
const tidy = (value: number): number => Math.round(value * 1000) / 1000;

function spread(values: number[]): Spread {
	if (values.length === 0) {
		return { min: 0, max: 0, average: 0 };
	}
	let min = Number.POSITIVE_INFINITY;
	let max = Number.NEGATIVE_INFINITY;
	let sum = 0;
	for (const value of values) {
		min = Math.min(min, value);
		max = Math.max(max, value);
		sum += value;
	}
	return { min: tidy(min), max: tidy(max), average: tidy(sum / values.length) };
}

/**
 * Follows how a game runs over a stretch of time: every frame's update and
 * draw, and at intervals what moves more slowly, memory first. It is given
 * each frame as it is measured and reads the rest itself; it draws nothing.
 */
export class PerformanceMonitor {
	private readonly read: () => MonitorReadings;
	private readonly now: () => number;
	private running = false;
	private started = 0;
	private updates: number[] = [];
	private draws: number[] = [];
	private calls: number[] = [];
	private triangles: number[] = [];
	private samples: MonitorSample[] = [];
	private timer: ReturnType<typeof setInterval> | undefined;
	/** frames and their time since the last reading */
	private sinceFrames = 0;
	private sinceTime = 0;

	/**
	 * @param read - reads memory and the scene's size, at each sampling
	 * @param now - the clock, in milliseconds; the page's own unless given
	 */
	constructor(
		read: () => MonitorReadings,
		now: () => number = () => globalThis.performance.now(),
	) {
		this.read = read;
		this.now = now;
	}

	/** whether a monitoring is under way */
	get isRunning(): boolean {
		return this.running;
	}

	/**
	 * Start monitoring; one under way is started again from now.
	 * @param interval - the time between two readings of memory, in milliseconds
	 */
	start(interval = 250): void {
		this.clear();
		this.running = true;
		this.started = this.now();
		this.sample();
		this.timer = setInterval(
			() => {
				this.sample();
			},
			Math.max(interval, 16),
		);
	}

	/**
	 * A frame the game drew, as it was measured. Ignored unless monitoring.
	 * @param frame - its times, and what it asked of the graphics card
	 */
	frame(frame: FrameSample): void {
		if (!this.running) {
			return;
		}
		this.updates.push(frame.updateTime);
		this.draws.push(frame.drawTime);
		if (frame.drawn !== null) {
			this.calls.push(frame.drawn.calls);
			this.triangles.push(frame.drawn.triangles);
		}
		this.sinceFrames++;
		this.sinceTime += frame.updateTime + frame.drawTime;
	}

	/**
	 * Stop monitoring.
	 * @returns what was measured since it started
	 */
	stop(): MonitorReport {
		if (this.running) {
			this.sample();
		}
		clearInterval(this.timer);
		this.timer = undefined;
		this.running = false;
		const duration = Math.round(Math.max(this.now() - this.started, 0));
		const totals = this.updates.map((update, i) => update + this.draws[i]);
		const sorted = [...totals].sort((a, b) => a - b);
		const first = this.samples[0] as MonitorSample | undefined;
		const last = this.samples[this.samples.length - 1] as
			| MonitorSample
			| undefined;
		const heaps = this.samples
			.map((sample) => sample.heapBytes)
			.filter((bytes) => bytes !== null);
		const heapStart = first?.heapBytes ?? null;
		const heapEnd = last?.heapBytes ?? null;
		const report: MonitorReport = {
			duration,
			frames: totals.length,
			fps: duration > 0 ? tidy((totals.length * 1000) / duration) : 0,
			updateMs: spread(this.updates),
			drawMs: spread(this.draws),
			frameMs: {
				...spread(totals),
				p95:
					sorted.length === 0
						? 0
						: tidy(
								sorted[
									Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))
								],
							),
			},
			slowFrames: totals.filter((total) => total > FRAME_BUDGET).length,
			drawCalls: this.calls.length === 0 ? null : spread(this.calls),
			triangles: this.triangles.length === 0 ? null : spread(this.triangles),
			objects: spread(this.samples.map((sample) => sample.objects)),
			heap:
				heapStart === null || heapEnd === null
					? null
					: {
							start: heapStart,
							end: heapEnd,
							min: Math.min(...heaps),
							max: Math.max(...heaps),
							growth: heapEnd - heapStart,
							growthPerSecond:
								duration > 0
									? Math.round(((heapEnd - heapStart) * 1000) / duration)
									: 0,
						},
			assets: { start: first?.assetBytes ?? 0, end: last?.assetBytes ?? 0 },
			pooled: { start: first?.pooled ?? 0, end: last?.pooled ?? 0 },
			samples: this.samples,
		};
		this.clear();
		return report;
	}

	/** stop without a report, and forget what was measured */
	cancel(): void {
		clearInterval(this.timer);
		this.timer = undefined;
		this.running = false;
		this.clear();
	}

	private clear(): void {
		clearInterval(this.timer);
		this.updates = [];
		this.draws = [];
		this.calls = [];
		this.triangles = [];
		this.samples = [];
		this.sinceFrames = 0;
		this.sinceTime = 0;
	}

	private sample(): void {
		const readings = this.read();
		this.samples.push({
			at: Math.round(this.now() - this.started),
			frames: this.sinceFrames,
			frameMs:
				this.sinceFrames === 0 ? 0 : tidy(this.sinceTime / this.sinceFrames),
			...readings,
		});
		this.sinceFrames = 0;
		this.sinceTime = 0;
		// a long monitoring: every other reading goes, and the rest stand for more
		if (this.samples.length > MOST_SAMPLES) {
			this.samples = this.samples.filter(
				(_, index) => index % 2 === 0 || index === this.samples.length - 1,
			);
		}
	}
}
