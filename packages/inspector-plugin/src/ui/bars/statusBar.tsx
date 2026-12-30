import {
	AUDIO_LABELS,
	type AudioBackend,
	type RendererChoice,
	type RendererName,
} from "../../perf/backends.ts";
import { count, fixed } from "../../util/format.ts";
import type { Cell } from "../../util/store.ts";
import type { InspectorCommands } from "../commands.ts";
import { Button } from "../widgets/button.tsx";
import { classes } from "../widgets/classes.ts";
import { Figure } from "../widgets/figure.tsx";
import { useCell, useLocal, useMenu } from "../widgets/hooks.ts";

/** what the status bar shows */
export interface StatusBarState {
	/** the frames drawn in the last second */
	fps: number;
	/** how long an update takes, averaged over the last frames, in milliseconds */
	updateTime: number;
	/** how long a draw takes, averaged over the last frames, in milliseconds */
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
	/** the renderer that draws the game, as it is written: "WebGL 2" */
	renderer: string;
	/** the renderer the page's address asks for, or `null` */
	forced: RendererName | null;
	/** what the game's sounds are played through */
	audio: AudioBackend;
	/** the state of the audio context, where there is one to read */
	audioState: string | null;
}

// a figure and what it counts, the figure in a room of its own so that the
// words after it stay still; `wide` for what a narrow screen has no room for
function Reading(props: {
	label: string;
	title: string;
	text: string;
	chars: number;
	wide?: boolean;
	hidden?: boolean;
	className?: string;
}) {
	return (
		<span
			className={classes(
				"mji-status-item",
				props.wide && "mji-wide-only",
				props.className,
			)}
			title={props.title}
			hidden={props.hidden}
		>
			<b>
				<Figure text={props.text} chars={props.chars} />
			</b>
			{` ${props.label}`}
		</span>
	);
}

// The renderer, and a menu of the others to load the page again on. What
// this browser can give is asked each time the menu opens.
function RendererMenu(props: {
	label: string;
	forced: RendererName | null;
	renderers: () => Promise<RendererChoice[]>;
	commands: InspectorCommands;
}) {
	const { forced, commands } = props;
	const [open, setOpen, anchor] = useMenu();
	const [choices, setChoices] = useLocal<RendererChoice[] | null>(null);
	const reload = (renderer: RendererName | null): void => {
		setOpen(false);
		commands.reloadOn(renderer);
	};
	return (
		<div className="mji-status-item mji-menu-anchor mji-wide-only" ref={anchor}>
			<Button
				className="mji-status-button"
				title={`Drawn with ${props.label}${
					forced === null ? "" : `, as the page's address asks (#${forced})`
				}: load the page again on another renderer`}
				menu={open}
				onClick={() => {
					if (!open) {
						setChoices(null);
						void props.renderers().then(setChoices);
					}
					setOpen(!open);
				}}
			>
				{`${props.label} ${open ? "▾" : "▴"}`}
			</Button>
			<div className="mji-menu mji-menu-up" role="menu" hidden={!open}>
				<div className="mji-menu-title">Load the page again on</div>
				{choices === null && <div className="mji-menu-note">…</div>}
				{choices?.map((choice) => (
					<button
						key={choice.name}
						type="button"
						role="menuitemradio"
						aria-checked={choice.current}
						className="mji-menu-item"
						disabled={choice.current || choice.unavailable !== null}
						title={
							choice.unavailable?.reason ??
							(choice.current
								? "It draws the game now"
								: `Load the page again with #${choice.name} in its address`)
						}
						onClick={() => {
							reload(choice.name);
						}}
					>
						<span className="mji-menu-check">{choice.current ? "✓" : ""}</span>
						<span className="mji-menu-label">{choice.label}</span>
						<span className="mji-menu-hint">
							{choice.unavailable?.short ?? `#${choice.name}`}
						</span>
					</button>
				))}
				{forced !== null && (
					<>
						<div className="mji-menu-line" />
						<button
							type="button"
							role="menuitem"
							className="mji-menu-item"
							title={`Take #${forced} out of the address: the game chooses its renderer again`}
							onClick={() => {
								reload(null);
							}}
						>
							<span className="mji-menu-check" />
							<span className="mji-menu-label">The game's own choice</span>
						</button>
					</>
				)}
				<div className="mji-menu-note">
					The game starts over, paused, the inspector open as it was.
				</div>
			</div>
		</div>
	);
}

// what the sounds play through, and the context's state when it holds them back
function AudioReading(props: { audio: AudioBackend; state: string | null }) {
	const held = props.state !== null && props.state !== "running";
	let title = "This browser plays no audio";
	if (props.audio === "html5") {
		title =
			"The game's sounds play through <audio> elements: the browser gave no Web Audio context";
	} else if (props.audio === "webaudio") {
		title = held
			? `The game's sounds play through Web Audio, ${String(props.state)}: the browser holds it until the page is clicked or a key is pressed`
			: "The game's sounds play through Web Audio";
	}
	return (
		<span
			className="mji-status-item mji-status-audio mji-wide-only"
			title={title}
		>
			{AUDIO_LABELS[props.audio]}
			{held && (
				<span className="mji-status-held">{` ${String(props.state)}`}</span>
			)}
		</span>
	);
}

/**
 * The strip under the viewport: how fast the game runs, how much it holds,
 * what draws it and plays its sounds, and the way into the profiler and
 * the events. It measures nothing itself: it prints the numbers it is given.
 * @param props - the bar
 * @param props.state - the numbers to show
 * @param props.commands - what its buttons ask of the inspector
 * @param props.renderers - the renderers the page can be loaded again on
 */
export function StatusBar(props: {
	state: Cell<StatusBarState>;
	commands: InspectorCommands;
	renderers: () => Promise<RendererChoice[]>;
}) {
	const state = useCell(props.state);
	return (
		<div className="mji-status">
			<Reading
				label="fps"
				title="Frames drawn in the last second"
				text={count(state.fps)}
				chars={3}
			/>
			<Reading
				label="ms update"
				title="How long an update takes, averaged over the last frames"
				text={fixed(state.updateTime, 2)}
				chars={4}
				className="mji-status-update"
			/>
			<Reading
				label="ms draw"
				title="How long a draw takes, averaged over the last frames"
				text={fixed(state.drawTime, 2)}
				chars={4}
			/>
			<Reading
				label="objects"
				title="Renderables in the world"
				text={count(state.objects)}
				chars={5}
				wide
			/>
			<Reading
				label="drawn"
				title="Renderables a camera shows"
				text={count(state.drawn)}
				chars={5}
				wide
				className="mji-status-drawn"
			/>
			<Reading
				label="draw calls"
				title="How many times the last frame asked the graphics card to draw: fewer is better, and batching is what keeps it low"
				text={state.drawCalls === null ? "" : count(state.drawCalls)}
				chars={4}
				wide
				hidden={state.drawCalls === null}
			/>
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
			<RendererMenu
				label={state.renderer}
				forced={state.forced}
				renderers={props.renderers}
				commands={props.commands}
			/>
			<AudioReading audio={state.audio} state={state.audioState} />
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
