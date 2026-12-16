import type { ReactNode } from "react";
import { classes } from "../widgets/classes.ts";
import { useStore } from "../widgets/hooks.ts";
import type { DockLayout, DockSide } from "./dockLayout.ts";
import type { DockTabs } from "./dockTabs.ts";

/**
 * A dock that holds several panels behind tabs, one showing at a time. It
 * draws the tabs and gives each panel its turn; it knows nothing of what is
 * in them.
 * @param props - the dock
 * @param props.className - the class of the dock, which places it
 * @param props.side - which of the two docks it is
 * @param props.layout - where the docks are: whether this one is put away
 * @param props.tabs - which panel is in front
 * @param props.children - draws the panels: given the name of the one in front
 */
export function TabbedDock<Label extends string>(props: {
	className: string;
	side: DockSide;
	layout: DockLayout;
	tabs: DockTabs<Label>;
	children: (active: Label) => ReactNode;
}) {
	const tabs = useStore(props.tabs);
	const layout = useStore(props.layout);
	return (
		<div
			className={classes("mji-dock", props.className)}
			hidden={layout.isHidden(props.side)}
		>
			<div className="mji-tabs">
				{tabs.labels.map((label, index) => (
					<button
						key={label}
						type="button"
						className="mji-tab"
						aria-pressed={label === tabs.active}
						onClick={(event) => {
							// the tab first: bringing a panel forward draws the dock again
							const node = event.currentTarget;
							tabs.show(index);
							node.blur();
						}}
					>
						{label}
					</button>
				))}
			</div>
			{props.children(tabs.active)}
		</div>
	);
}
