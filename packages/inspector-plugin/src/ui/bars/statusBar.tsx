import type { ReactNode } from "react";
import { rounded } from "../../util/format.ts";
import type { Cell } from "../../util/store.ts";
import type { InspectorCommands } from "../commands.ts";
import { Button } from "../widgets/button.tsx";
import { classes } from "../widgets/classes.ts";
import { useCell } from "../widgets/hooks.ts";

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
	/**
	 * how many draw calls the last frame made, or `null` where they cannot
	 * be counted
	 */
	drawCalls: number | null;
	/** whether the profiler is showing */
	profilerShowing: boolean;
	/** whether the Events panel is showing */
	eventsShowing: boolean;
	/** what is said of the watching of files, or an empty string for nothing */
	watching: string;
	/** what went wrong and is worth saying, or an empty string for nothing */
	notice: string;
}

// a figure and what it counts; `wide` for what a narrow screen has no room for
function Figure(props: {
	label: string;
	title: string;
	wide?: boolean;
	hidden?: boolean;
	children: ReactNode;
}) {
	return (
		<span
			className={classes("mji-status-item", props.wide && "mji-wide-only")}
			title={props.title}
			hidden={props.hidden}
		>
			<b>{props.children}</b>
			{` ${props.label}`}
		</span>
	);
}

/**
 * The strip under the viewport: how fast the game runs, how much it holds,
 * and the way into the profiler and the events. It measures nothing
 * itself: it prints the numbers it is given.
 * @param props - the bar
 * @param props.state - the numbers to show
 * @param props.commands - what its buttons ask of the inspector
 */
export function StatusBar(props: {
	state: Cell<StatusBarState>;
	commands: InspectorCommands;
}) {
	const state = useCell(props.state);
	return (
		<div className="mji-status">
			<Figure label="fps" title="Frames drawn in the last second">
				{String(Math.round(state.fps))}
			</Figure>
			<Figure label="ms update" title="How long the last update took">
				{rounded(state.updateTime, 1)}
			</Figure>
			<Figure label="ms draw" title="How long the last draw took">
				{rounded(state.drawTime, 1)}
			</Figure>
			<Figure label="objects" title="Renderables in the world" wide>
				{String(state.objects)}
			</Figure>
			<Figure label="drawn" title="Renderables a camera shows" wide>
				{String(state.drawn)}
			</Figure>
			<Figure
				label="draw calls"
				title="How many times the last frame asked the graphics card to draw: fewer is better, and batching is what keeps it low"
				wide
				hidden={state.drawCalls === null}
			>
				{state.drawCalls === null ? "" : String(state.drawCalls)}
			</Figure>
			<span className="mji-spacer" />
			<span
				className="mji-status-item mji-status-notice"
				role="status"
				hidden={state.notice === ""}
				title={state.notice}
			>
				{state.notice}
			</span>
			<span
				className="mji-status-item mji-status-watch"
				title="The page is loaded again when one of its files changes"
			>
				{state.watching}
			</span>
			<Button
				className="mji-status-button"
				title="The engine's events, as they are published (E)"
				pressed={state.eventsShowing}
				onClick={() => {
					props.commands.toggleEvents();
				}}
			>
				{state.eventsShowing ? "Events ▾" : "Events ▴"}
			</Button>
			<Button
				className="mji-status-button"
				title="Frame times and memory, over time (P)"
				pressed={state.profilerShowing}
				onClick={() => {
					props.commands.toggleProfiler();
				}}
			>
				{state.profilerShowing ? "Profiler ▾" : "Profiler ▴"}
			</Button>
		</div>
	);
}
