import type { CostRow } from "./costRecorder.ts";

/** how many readings a recording keeps, however long it is */
export const RECORDING_SAMPLES = 600;

/** what a recording was made of: told in its file */
export interface RecordingSource {
	/** the version of melonJS */
	engine: string;
	/** the version of the inspector */
	inspector: string;
	/** what drew the game */
	renderer: string;
}

/** what each class cost over one stretch of a recording */
export interface CostSample {
	/** milliseconds since the recording started, at the end of the stretch */
	at: number;
	/** how many frames it covers */
	frames: number;
	/** what each class cost a frame, the dearest first */
	costs: CostRow[];
}

/** a recording, as it is saved to a file */
export interface CostReport extends RecordingSource {
	/** when it started, as an ISO 8601 date */
	recorded: string;
	/** how long it is, in milliseconds */
	duration: number;
	/** how many frames the game ran in that time */
	frames: number;
	/** what each class cost a frame on average, the dearest first */
	costs: CostRow[];
	/** the same along the way, in order */
	samples: CostSample[];
}

const thousandths = (value: number): number => Math.round(value * 1000) / 1000;

const shortRows = (rows: readonly CostRow[]): CostRow[] =>
	rows.map((row) => ({
		...row,
		update: thousandths(row.update),
		draw: thousandths(row.draw),
	}));

// Several stretches as one: each class's cost a frame over all of them, and
// the most there were of it at once.
function together(samples: readonly CostSample[]): CostRow[] {
	const byClass = new Map<string, CostRow>();
	let frames = 0;
	for (const sample of samples) {
		frames += sample.frames;
		for (const { name, count, update, draw } of sample.costs) {
			const row = byClass.get(name) ?? { name, count: 0, update: 0, draw: 0 };
			row.count = Math.max(row.count, count);
			row.update += update * sample.frames;
			row.draw += draw * sample.frames;
			byClass.set(name, row);
		}
	}
	const rows = Array.from(byClass.values(), (row) => ({
		...row,
		update: row.update / frames,
		draw: row.draw / frames,
	}));
	return rows.sort((a, b) => b.update + b.draw - (a.update + a.draw));
}

/**
 * What each class cost from the press of Record to that of Stop: what the
 * profiler shows once stopped, and saves to a file. It holds names and
 * numbers, nothing of the game. A long one takes no more room than a short
 * one: past {@link RECORDING_SAMPLES} readings, each two become one.
 */
export class CostRecording {
	private readonly source: RecordingSource;
	private readonly started = performance.now();
	private readonly date = new Date();
	private samples: CostSample[] = [];
	private length = 0;
	/** how many readings one sample is made of, and those of the next one */
	private stride = 1;
	private pending: CostSample[] = [];

	/** @param source - what is recorded */
	constructor(source: RecordingSource) {
		this.source = source;
	}

	/** how long it is, in milliseconds */
	get duration(): number {
		return this.length;
	}

	/** how many frames the game ran in that time */
	get frames(): number {
		return this.all.reduce((sum, sample) => sum + sample.frames, 0);
	}

	/**
	 * Add a reading.
	 * @param costs - what each class cost a frame since the last one
	 * @param frames - how many frames went by since
	 */
	add(costs: CostRow[], frames: number): void {
		if (frames === 0) {
			return;
		}
		this.length = performance.now() - this.started;
		this.pending.push({ at: this.length, frames, costs });
		if (this.pending.length < this.stride) {
			return;
		}
		this.samples.push(merge(this.pending));
		this.pending = [];
		if (this.samples.length >= RECORDING_SAMPLES) {
			const halved: CostSample[] = [];
			for (let i = 0; i < this.samples.length; i += 2) {
				halved.push(merge(this.samples.slice(i, i + 2)));
			}
			this.samples = halved;
			this.stride *= 2;
		}
	}

	/** Stop was pressed: its length is known, frames or not since the last one */
	stop(): void {
		this.length = performance.now() - this.started;
	}

	/** what each class cost a frame on average, the dearest first */
	average(): CostRow[] {
		return together(this.all);
	}

	/** all of it, as plain data */
	report(): CostReport {
		return {
			...this.source,
			recorded: this.date.toISOString(),
			duration: Math.round(this.length),
			frames: this.frames,
			costs: shortRows(this.average()),
			samples: this.all.map(({ at, frames, costs }) => ({
				at: Math.round(at),
				frames,
				costs: shortRows(costs),
			})),
		};
	}

	/** what to call its file: `melonjs-costs-2026-12-29-08-15-30.json` */
	get fileName(): string {
		const stamp = this.date.toISOString().slice(0, 19).replace(/[T:]/g, "-");
		return `melonjs-costs-${stamp}.json`;
	}

	private get all(): CostSample[] {
		return [...this.samples, ...this.pending];
	}
}

function merge(samples: readonly CostSample[]): CostSample {
	if (samples.length === 1) {
		return samples[0];
	}
	return {
		at: samples[samples.length - 1].at,
		frames: samples.reduce((sum, sample) => sum + sample.frames, 0),
		costs: together(samples),
	};
}
