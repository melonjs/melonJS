import { Signal, Store } from "../util/store.ts";
import type { CostRow } from "./costRecorder.ts";
import type { CostRecording } from "./costRecording.ts";
import type { DrawStats } from "./drawCounter.ts";

/** how many frames the frame-time graph keeps */
export const PROFILER_FRAMES = 240;
/** how many readings the memory graph keeps */
export const PROFILER_READINGS = 240;

/** a ring of numbers: the last few, oldest first when read */
export class Ring {
	private readonly values: Float32Array;
	private next = 0;
	private count = 0;

	/** @param size - how many it keeps */
	constructor(size: number) {
		this.values = new Float32Array(size);
	}

	/**
	 * Keep a number, letting the oldest go once the ring is full.
	 * @param value - the number
	 */
	push(value: number): void {
		this.values[this.next] = value;
		this.next = (this.next + 1) % this.values.length;
		this.count = Math.min(this.count + 1, this.values.length);
	}

	/** how many it holds */
	get length(): number {
		return this.count;
	}

	/**
	 * One of its numbers.
	 * @param index - which, the oldest first
	 */
	at(index: number): number {
		const size = this.values.length;
		return this.values[(this.next - this.count + index + size * 2) % size];
	}

	/** the largest it holds */
	max(): number {
		let max = 0;
		for (let i = 0; i < this.count; i++) {
			max = Math.max(max, this.at(i));
		}
		return max;
	}

	/** the mean of what it holds */
	mean(): number {
		let sum = 0;
		for (let i = 0; i < this.count; i++) {
			sum += this.at(i);
		}
		return this.count === 0 ? 0 : sum / this.count;
	}
}

/**
 * What the profiler shows: how long each of the last frames took, what
 * memory the page and its assets hold, and what each class costs while
 * that is recorded. It measures nothing: it is handed the figures and
 * keeps them, whether or not the profiler shows, so that it opens on what
 * just happened.
 *
 * It tells of a memory reading and of the costs as any store does, and of
 * a frame through {@link ProfilerData#frames}: sixty times a second, heard
 * only by what draws the frames.
 */
export class ProfilerData extends Store {
	/** emitted after each frame's times are added */
	readonly frames = new Signal();
	/** how long the update of each frame took, in milliseconds */
	readonly updates = new Ring(PROFILER_FRAMES);
	/** how long the draw of each frame took, in milliseconds */
	readonly draws = new Ring(PROFILER_FRAMES);
	/** the memory the page uses over time, in megabytes */
	readonly heap = new Ring(PROFILER_READINGS);
	/** about what the assets take over time, in megabytes */
	readonly assets = new Ring(PROFILER_READINGS);
	private pooledCount = 0;
	private assetSize = 0;
	private lastDrawn: DrawStats | null = null;
	private recordingCosts = false;
	private costRows: CostRow[] = [];
	private lastRecording: CostRecording | null = null;
	private tellsHeap = false;

	/** how many objects wait in the engine's pools */
	get pooled(): number {
		return this.pooledCount;
	}

	/** about how much memory the loaded assets take, in bytes */
	get assetBytes(): number {
		return this.assetSize;
	}

	/** what the last frame asked of the graphics card, where that is counted */
	get drawn(): DrawStats | null {
		return this.lastDrawn;
	}

	/** whether what each class costs is being measured */
	get isRecording(): boolean {
		return this.recordingCosts;
	}

	/** the recording that was stopped, until it is discarded or another starts */
	get recorded(): CostRecording | null {
		return this.lastRecording;
	}

	/**
	 * what each class costs a frame, the dearest first: as last read while
	 * recording, on average over the recording once stopped
	 */
	get costs(): readonly CostRow[] {
		return this.costRows;
	}

	/** whether the browser tells how much memory the page uses */
	get heapKnown(): boolean {
		return this.tellsHeap;
	}

	/**
	 * What the last frame asked of the graphics card.
	 * @param stats - the draw calls and triangles, or `null` where they
	 * cannot be counted (a Canvas or a WebGPU renderer)
	 */
	setDrawn(stats: DrawStats | null): void {
		this.lastDrawn = stats;
	}

	/**
	 * One frame's times.
	 * @param updateTime - how long its update took, in milliseconds
	 * @param drawTime - how long its draw took, in milliseconds
	 */
	addFrame(updateTime: number, drawTime: number): void {
		this.updates.push(Math.max(updateTime, 0));
		this.draws.push(Math.max(drawTime, 0));
		this.frames.emit();
	}

	/**
	 * About how much memory the loaded assets take: a figure every browser
	 * can be given, graphed where the browser does not tell the heap.
	 * @param bytes - the estimate, in bytes
	 */
	setAssetBytes(bytes: number): void {
		this.assetSize = bytes;
		this.assets.push(bytes / 1048576);
	}

	/**
	 * A memory reading.
	 * @param heapBytes - the memory the page uses, or `undefined` where the
	 * browser does not tell (it is only told in Chromium browsers)
	 * @param pooled - how many objects wait in the engine's pools
	 */
	addMemory(heapBytes: number | undefined, pooled: number): void {
		this.pooledCount = pooled;
		if (heapBytes !== undefined) {
			this.tellsHeap = true;
			this.heap.push(heapBytes / 1048576);
		}
		this.changed();
	}

	/**
	 * What each class costs a frame, while that is being measured.
	 * @param rows - the classes, the dearest first; none keeps the last
	 * reading in view until there is another
	 */
	setCosts(rows: CostRow[]): void {
		if (!this.recordingCosts) {
			// another recording: the one before it goes
			this.recordingCosts = true;
			this.lastRecording = null;
			this.costRows = [];
		}
		if (rows.length > 0) {
			this.costRows = rows;
		}
		this.changed();
	}

	/**
	 * The recording was stopped: it stays in view until it is discarded.
	 * @param recording - what was recorded
	 */
	keepRecording(recording: CostRecording): void {
		this.recordingCosts = false;
		// nothing to keep when no frame went by, as in a paused game
		this.lastRecording = recording.frames > 0 ? recording : null;
		this.costRows = this.lastRecording?.average() ?? [];
		this.changed();
	}

	/** let go of the recording that was stopped */
	discardRecording(): void {
		if (!this.recordingCosts) {
			this.lastRecording = null;
			this.costRows = [];
			this.changed();
		}
	}
}
