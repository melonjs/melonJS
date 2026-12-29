import { type ReactNode, useLayoutEffect, useRef } from "react";
import {
	PROFILER_FRAMES,
	PROFILER_READINGS,
	type ProfilerData,
	type Ring,
} from "../../perf/profilerData.ts";
import { count, fixed, formatBytes, rounded } from "../../util/format.ts";
import type { Store } from "../../util/store.ts";
import { Button } from "../widgets/button.tsx";
import { Figure } from "../widgets/figure.tsx";
import { useRead, useStore } from "../widgets/hooks.ts";
import { prepareSurface } from "../widgets/surface.ts";

/** a frame at 60 per second, in milliseconds: the line a game stays under */
const BUDGET = 1000 / 60;
/** the colors of the graphs */
const UPDATE = "#5b9dee";
const DRAW = "#f0a03c";
const HEAP = "#8eef97";
const ASSETS = "#5b9dee";
const GUIDE = "rgba(255, 255, 255, 0.25)";
/** how many classes the cost table lists */
const COST_ROWS = 12;

/** what the profiler's controls ask for */
export interface ProfilerActions {
	/** start measuring what each class costs, or stop */
	onRecord: (record: boolean) => void;
	/** save what was recorded to a file */
	onDownload: () => void;
	/** let go of what was recorded */
	onDiscard: () => void;
	/** a class of the cost table was clicked: show its instances */
	onClass: (name: string) => void;
}

// the slowest of the frames kept, update and draw together
function peakOf(data: ProfilerData): number {
	let peak = 0;
	for (let i = 0; i < data.updates.length; i++) {
		peak = Math.max(peak, data.updates.at(i) + data.draws.at(i));
	}
	return peak;
}

// each frame as a bar, its update under its draw, and the 60 a second line
function drawFrames(canvas: HTMLCanvasElement, data: ProfilerData): void {
	const surface = prepareSurface(canvas);
	if (surface === null) {
		return;
	}
	const { context, width, height } = surface;
	const { updates, draws } = data;
	// room for the slowest frame, and for the budget line at least
	const scale = height / Math.max(peakOf(data), BUDGET * 1.25);
	const step = width / PROFILER_FRAMES;
	const first = PROFILER_FRAMES - updates.length;
	for (let i = 0; i < updates.length; i++) {
		const x = (first + i) * step;
		const updateHeight = updates.at(i) * scale;
		const drawHeight = draws.at(i) * scale;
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

// a line of readings over time, filled under
function plot(
	canvas: HTMLCanvasElement,
	readings: Ring,
	stroke: string,
	fill: string,
): void {
	const surface = prepareSurface(canvas);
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
	const step = width / (PROFILER_READINGS - 1);
	const first = PROFILER_READINGS - readings.length;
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
function Key(props: { color: string; children: ReactNode }) {
	return (
		<span className="mji-graph-key">
			<i style={{ background: props.color }} />
			{props.children}
		</span>
	);
}

// a figure of a legend and what it is: the figure in a room of its own, so
// that the words after it stay still while it changes
function Note(props: {
	before?: string;
	text: string;
	chars: number;
	after?: string;
}) {
	return (
		<>
			{props.before === undefined ? "" : `${props.before} `}
			<Figure text={props.text} chars={props.chars} />
			{props.after === undefined ? "" : ` ${props.after}`}
		</>
	);
}

// A canvas drawn by hand: when it comes into sight, each time `when` tells
// that there is something new to draw, and when `resized` tells that the
// room it has may have changed.
function Graph(props: {
	draw: (canvas: HTMLCanvasElement) => void;
	when: Store;
	resized: Store;
	showing: boolean;
}) {
	const { when, resized, showing } = props;
	const canvas = useRef<HTMLCanvasElement>(null);
	const draw = useRef(props.draw);
	draw.current = props.draw;
	useLayoutEffect(() => {
		if (!showing) {
			return undefined;
		}
		const redraw = (): void => {
			if (canvas.current !== null) {
				draw.current(canvas.current);
			}
		};
		redraw();
		// its own window too: the one of a panel that was moved out, which
		// the fitting of the game says nothing of
		const view = canvas.current?.ownerDocument.defaultView ?? null;
		view?.addEventListener("resize", redraw);
		const stops = [when.subscribe(redraw), resized.subscribe(redraw)];
		return () => {
			view?.removeEventListener("resize", redraw);
			for (const stop of stops) {
				stop();
			}
		};
	}, [when, resized, showing]);
	return <canvas className="mji-graph-canvas" ref={canvas} />;
}

// What the frames took, in words. Read at each frame, while it shows.
function FrameLegend(props: { data: ProfilerData }) {
	const { data } = props;
	// the figures written, in one string: drawn again when one changes
	const text = useRead(data.frames, () => {
		// the frames that took longer than a sixtieth of a second
		let slow = 0;
		for (let i = 0; i < data.updates.length; i++) {
			slow += data.updates.at(i) + data.draws.at(i) > BUDGET ? 1 : 0;
		}
		return [
			fixed(data.updates.mean(), 2),
			fixed(data.draws.mean(), 2),
			fixed(peakOf(data), 1),
			count(slow),
			data.drawn === null ? "" : count(data.drawn.calls),
			data.drawn === null ? "" : count(data.drawn.triangles),
		].join("\n");
	});
	const [update, draw, peak, slow, calls, triangles] = text.split("\n");
	return (
		<>
			<Key color={UPDATE}>
				<Note before="update" text={update} chars={4} after="ms" />
			</Key>
			<Key color={DRAW}>
				<Note before="draw" text={draw} chars={4} after="ms" />
			</Key>
			<span className="mji-graph-note">
				<Note before="peak" text={peak} chars={4} after="ms" />
			</span>
			<span className="mji-graph-note">
				<Note text={slow} chars={2} after="slow" />
			</span>
			{calls !== "" && (
				<>
					<span className="mji-graph-note">
						<Note text={calls} chars={3} after="draw calls" />
					</span>
					<span className="mji-graph-note">
						<Note text={triangles} chars={6} after="triangles" />
					</span>
				</>
			)}
		</>
	);
}

// what the page holds, in words: the heap where the browser tells it
function MemoryLegend(props: { data: ProfilerData }) {
	const { data } = props;
	useStore(data);
	const assets = (
		<Note before="assets about" text={formatBytes(data.assetBytes)} chars={8} />
	);
	const pooled = (
		<span className="mji-graph-note">
			<Note text={count(data.pooled)} chars={3} after="pooled" />
		</span>
	);
	if (!data.heapKnown) {
		return (
			<>
				<Key color={ASSETS}>{assets}</Key>
				<span
					className="mji-graph-warning"
					title="Only Chromium browsers (Chrome, Edge) report what a page holds in memory. This graph shows an estimate of what the loaded assets take instead: it leaves out the game's own objects, and cannot show a leak."
				>
					{"⚠ estimate: this browser does not report memory"}
				</span>
				{pooled}
			</>
		);
	}
	const now = data.heap.at(data.heap.length - 1);
	return (
		<>
			<Key color={HEAP}>
				<Note before="heap" text={fixed(now, 1)} chars={5} after="MB" />
			</Key>
			<span className="mji-graph-note">
				<Note
					before="peak"
					text={fixed(data.heap.max(), 1)}
					chars={5}
					after="MB"
				/>
			</span>
			{pooled}
			<span className="mji-graph-note">{assets}</span>
		</>
	);
}

// what each class costs: measured only while asked for, and kept once
// stopped until it is discarded
function Costs(props: {
	data: ProfilerData;
	actions: ProfilerActions;
	corner?: ReactNode;
}) {
	const { data, actions } = props;
	useStore(data);
	const recording = data.isRecording;
	const { recorded } = data;
	const rows = data.costs.slice(0, COST_ROWS);
	const dearest = Math.max(
		(rows.at(0)?.update ?? 0) + (rows.at(0)?.draw ?? 0),
		0.001,
	);
	const ms = (value: number): string => rounded(value, 3);
	return (
		<div className="mji-graph mji-costs">
			<div className="mji-graph-legend">
				<b>Cost by class</b>
				<span className="mji-spacer" />
				{recorded !== null && (
					<>
						<Button
							className="mji-cost-button"
							title="Download this recording, as a JSON file"
							label="Download the recording"
							onClick={actions.onDownload}
						>
							⤓
						</Button>
						<Button
							className="mji-cost-button"
							title="Discard this recording"
							label="Discard the recording"
							onClick={actions.onDiscard}
						>
							✕
						</Button>
					</>
				)}
				<Button
					className="mji-record"
					title={
						recorded === null
							? "Measure the update and the draw of every object, by class (it slows the game a little while it does)"
							: "Record again, in place of this recording"
					}
					pressed={recording}
					onClick={() => {
						actions.onRecord(!recording);
					}}
				>
					{recording ? "■ Stop" : "● Record"}
				</Button>
				{props.corner}
			</div>
			<div className="mji-cost-rows">
				{recorded !== null && (
					<div className="mji-graph-note mji-cost-length">
						{`average of ${count(recorded.frames)} frames, ${fixed(recorded.duration / 1000, 1)} s`}
					</div>
				)}
				{rows.length === 0 && (
					<div className="mji-graph-note mji-cost-hint">
						Record to see which classes take the time.
					</div>
				)}
				{rows.map((row) => (
					<div
						key={row.name}
						className="mji-cost-row"
						data-name={row.name}
						title={`${row.name}: ${String(row.count)} of them; update ${ms(row.update)} ms, draw ${ms(row.draw)} ms a frame. Click to list them.`}
						onClick={() => {
							actions.onClass(row.name);
						}}
					>
						<span className="mji-cost-name">{row.name}</span>
						<span className="mji-cost-count">{`×${String(row.count)}`}</span>
						<span className="mji-cost-bar">
							<i
								style={{
									width: `${String((row.update / dearest) * 100)}%`,
									background: UPDATE,
								}}
							/>
							<i
								style={{
									width: `${String((row.draw / dearest) * 100)}%`,
									background: DRAW,
								}}
							/>
						</span>
						<span className="mji-cost-ms">{`${ms(row.update + row.draw)} ms`}</span>
					</div>
				))}
			</div>
		</div>
	);
}

/**
 * The profiler, in a panel along the bottom of the viewport as editors have
 * theirs. Three things, side by side: how long each frame's update and draw
 * took, with what it asked of the graphics card; how much memory the page
 * and its textures hold; and, once recording is asked for, what each class
 * of renderable costs a frame. It measures nothing: it draws the figures
 * it is given, the graphs by hand on their canvases.
 * @param props - the panel
 * @param props.data - the figures
 * @param props.showing - whether the panel is the one under the viewport
 * @param props.resized - what tells that the panel may have another size
 * @param props.actions - what its controls do
 * @param props.corner - what is put at the end of its last heading: the
 * button that moves it to a window of its own
 */
export function ProfilerPanel(props: {
	data: ProfilerData;
	showing: boolean;
	resized: Store;
	actions: ProfilerActions;
	corner?: ReactNode;
}) {
	const { data, showing, resized } = props;
	return (
		<div className="mji-profiler" hidden={!showing}>
			<div className="mji-graph">
				<div className="mji-graph-legend">
					{showing && <FrameLegend data={data} />}
				</div>
				<Graph
					showing={showing}
					when={data.frames}
					resized={resized}
					draw={(canvas) => {
						drawFrames(canvas, data);
					}}
				/>
			</div>
			<div className="mji-graph">
				<div className="mji-graph-legend">
					{showing && <MemoryLegend data={data} />}
				</div>
				<Graph
					showing={showing}
					when={data}
					resized={resized}
					draw={(canvas) => {
						// what can be measured everywhere is what the assets take
						if (data.heapKnown) {
							plot(canvas, data.heap, HEAP, "rgba(142, 239, 151, 0.12)");
						} else {
							plot(canvas, data.assets, ASSETS, "rgba(91, 157, 238, 0.14)");
						}
					}}
				/>
			</div>
			<Costs data={data} actions={props.actions} corner={props.corner} />
		</div>
	);
}
