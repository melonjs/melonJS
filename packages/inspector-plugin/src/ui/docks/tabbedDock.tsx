import type { ReactNode } from "react";
import type { InspectorPane } from "../../types.ts";
import { Signal } from "../../util/store.ts";
import { PopOutButton } from "../popout/pane.tsx";
import type { Popouts } from "../popout/popouts.ts";
import { classes } from "../widgets/classes.ts";
import { useStore } from "../widgets/hooks.ts";
import type { DockLayout, DockSide } from "./dockLayout.ts";
import type { DockTabs } from "./dockTabs.ts";

/** what a dock drawn on its own listens to in place of the windows: nothing */
const NO_WINDOWS = new Signal();

/**
 * A dock that holds several panels behind tabs, one showing at a time. It
 * draws the tabs and gives each panel its turn; it knows nothing of what is
 * in them.
 *
 * A panel that was moved to a window of its own has no tab here, and the
 * next one takes its turn; the button at the end of the tabs moves the one
 * in front out. When the browser refuses the window, the dock says so
 * under its tabs, until that is dismissed or a window opens.
 * @param props - the dock
 * @param props.className - the class of the dock, which places it
 * @param props.side - which of the two docks it is
 * @param props.layout - where the docks are: whether this one is put away
 * @param props.tabs - which panel is in front
 * @param props.panes - the pane each tab is, for moving it out; left out,
 * none can be
 * @param props.popouts - the panes that are out
 * @param props.children - draws the panels: given the name of the one in
 * front, `null` when every one is out
 */
export function TabbedDock<Label extends string>(props: {
	className: string;
	side: DockSide;
	layout: DockLayout;
	tabs: DockTabs<Label>;
	panes?: Record<Label, InspectorPane>;
	popouts?: Popouts;
	children: (active: Label | null) => ReactNode;
}) {
	const tabs = useStore(props.tabs);
	const layout = useStore(props.layout);
	const { panes } = props;
	const { popouts } = props;
	// drawn again when a pane is moved out or put back
	useStore(popouts ?? NO_WINDOWS);
	const paneOf = (label: Label): InspectorPane | undefined => panes?.[label];
	const isOut = (label: Label): boolean => {
		const pane = paneOf(label);
		return pane !== undefined && popouts?.isOut(pane) === true;
	};
	// the panels still here, and the one in front of them
	const docked = tabs.labels.filter((label) => !isOut(label));
	const front = docked.includes(tabs.active)
		? tabs.active
		: (docked.at(0) ?? null);
	const frontPane = front === null ? undefined : paneOf(front);
	return (
		<div
			className={classes("mji-dock", props.className)}
			hidden={layout.isHidden(props.side) || front === null}
		>
			<div className="mji-tabs">
				{docked.map((label) => (
					<button
						key={label}
						type="button"
						className="mji-tab"
						aria-pressed={label === front}
						onClick={(event) => {
							// the tab first: bringing a panel forward draws the dock again
							const node = event.currentTarget;
							tabs.show(label);
							node.blur();
						}}
					>
						{label}
					</button>
				))}
				{popouts !== undefined && frontPane !== undefined && (
					<PopOutButton name={frontPane} popouts={popouts} />
				)}
			</div>
			{popouts !== undefined && popouts.problem !== null && (
				<div className="mji-dock-notice" role="alert">
					<span>{popouts.problem}</span>
					<button
						type="button"
						className="mji-dock-notice-close"
						aria-label="Dismiss"
						onClick={() => {
							popouts.dismissProblem();
						}}
					>
						✕
					</button>
				</div>
			)}
			{props.children(front)}
		</div>
	);
}
