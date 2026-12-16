import { type ReactNode, useLayoutEffect, useRef } from "react";
import type { EventLog, LoggedEvent } from "../../events/eventLog.ts";
import type { Store } from "../../util/store.ts";
import { Button } from "../widgets/button.tsx";
import { FilterInput } from "../widgets/filterInput.tsx";
import { useLocal, useRead, useStore } from "../widgets/hooks.ts";

/** how many rows the list shows: the latest */
const ROWS = 200;

// "12.345 s": when an event happened, since the page loaded
function clock(time: number): string {
	return `${(time / 1000).toFixed(3)} s`;
}

function EventRow(props: { entry: LoggedEvent }) {
	const { entry } = props;
	return (
		<div
			className="mji-event"
			title={`event.${entry.name}${entry.detail === "" ? "" : `  (${entry.detail})`}`}
		>
			<span className="mji-event-time">{clock(entry.time)}</span>
			<span className="mji-event-name">{entry.name}</span>
			<span className="mji-event-detail">{entry.detail}</span>
			{entry.count > 1 && (
				<span
					className="mji-event-count"
					title={`Published ${String(entry.count)} times in a row with the same values`}
				>
					{`×${String(entry.count)}`}
				</span>
			)}
		</div>
	);
}

/**
 * The Events panel, under the viewport: the engine's events as they are
 * published, the latest at the bottom, with a filter. It shows the log it is
 * given, and changes nothing but what that log keeps.
 * @param props - the panel
 * @param props.log - the events to show
 * @param props.showing - whether the panel is the one under the viewport
 * @param props.tick - what tells when to read the log again: an event that
 * comes in tells nobody
 * @param props.corner - what is put at the end of its bar: the button that
 * moves it to a window of its own
 */
export function EventsPanel(props: {
	log: EventLog;
	showing: boolean;
	tick: Store;
	corner?: ReactNode;
}) {
	const { showing } = props;
	// told at once of what is asked of the log (paused, cleared)
	const log = useStore(props.log);
	// and looks now and then for what came in; not while it is put away
	useRead(props.tick, () => (showing ? log.version : -1));
	const [filter, setFilter] = useLocal("");
	const list = useRef<HTMLDivElement>(null);
	// at the bottom: stay there as events come in
	const follow = useRef(true);

	const wanted = filter.trim().toLowerCase();
	const entries = showing ? log.entries : [];
	const matching =
		wanted === ""
			? entries
			: entries.filter((entry) =>
					`${entry.name} ${entry.detail}`.toLowerCase().includes(wanted),
				);
	const rows = matching.slice(-ROWS);

	const drawn = `${String(log.version)}\n${wanted}\n${String(showing)}`;
	useLayoutEffect(() => {
		void drawn;
		if (follow.current && list.current !== null) {
			list.current.scrollTop = list.current.scrollHeight;
		}
	}, [drawn]);

	const paused = log.isPaused ? "paused · " : "";
	return (
		<div className="mji-profiler mji-events" hidden={!showing}>
			<div className="mji-events-bar">
				<b className="mji-events-title">Events</b>
				<FilterInput
					placeholder="Filter events"
					className="mji-events-filter"
					onInput={setFilter}
				/>
				<label
					className="mji-events-option"
					title="Also keep the events published every frame: GAME_UPDATE, POINTERMOVE, WORLD_STEP..."
				>
					<input
						type="checkbox"
						checked={log.includesEveryFrame}
						onChange={(event) => {
							const box = event.currentTarget;
							log.includeEveryFrame(box.checked);
							box.blur();
						}}
					/>
					{" every frame"}
				</label>
				<Button
					title="Stop the list to read it: what is published meanwhile is not kept"
					pressed={log.isPaused}
					onClick={() => {
						log.pause(!log.isPaused);
					}}
				>
					{log.isPaused ? "Resume" : "Pause"}
				</Button>
				<Button
					title="Empty the list"
					onClick={() => {
						log.clear();
					}}
				>
					Clear
				</Button>
				<span className="mji-spacer" />
				<span className="mji-graph-note">
					{matching.length === entries.length
						? `${paused}${String(matching.length)} events`
						: `${paused}${String(matching.length)} of ${String(entries.length)} events`}
				</span>
				{props.corner}
			</div>
			<div
				className="mji-events-list"
				ref={list}
				onScroll={(event) => {
					const node = event.currentTarget;
					follow.current =
						node.scrollHeight - node.scrollTop - node.clientHeight < 8;
				}}
			>
				{rows.length === 0 && (
					<div className="mji-empty">
						{entries.length === 0
							? "No event yet. The engine's events are listed here as they are published."
							: "No event matches the filter."}
					</div>
				)}
				{rows.map((entry, index) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: an event of the log has no name: the same one comes again and again
					<EventRow key={index} entry={entry} />
				))}
			</div>
		</div>
	);
}
