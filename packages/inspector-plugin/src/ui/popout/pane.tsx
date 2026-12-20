import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import type { InspectorPane } from "../../types.ts";
import { Button } from "../widgets/button.tsx";
import { useRead } from "../widgets/hooks.ts";
import { LogoMark } from "../widgets/logoMark.tsx";
import { PANE_TITLES } from "./panes.ts";
import type { Popouts } from "./popouts.ts";

/**
 * A pane of the inspector, drawn where it is: in its dock, or, once it was
 * moved out, in its own window. There it is still part of the one tree of
 * the inspector, drawn from the same stores, so what it shows is as live
 * as in the dock. The window has a bar over the pane, with the button that
 * puts it back.
 * @param props - the pane
 * @param props.name - which pane it is
 * @param props.popouts - the panes that are out, and their windows
 * @param props.children - draws the pane: given whether it is in a window
 * of its own, where it always shows
 */
export function Pane(props: {
	name: InspectorPane;
	popouts: Popouts;
	children: (out: boolean) => ReactNode;
}) {
	const { name, popouts } = props;
	const view = useRead(popouts, () => popouts.windowOf(name));
	if (view === null) {
		return props.children(false);
	}
	return createPortal(
		<>
			<div className="mji-popout-bar">
				<span className="mji-title">
					<LogoMark />
					<b>melonJS</b> {PANE_TITLES[name]}
				</span>
				<span className="mji-spacer" />
				<Button
					className="mji-popout-dock"
					title="Put it back in the inspector"
					onClick={() => {
						popouts.dock(name);
					}}
				>
					⇲ Dock
				</Button>
			</div>
			{props.children(true)}
		</>,
		view.document.body,
	);
}

/**
 * The button that moves a pane into a window of its own. When the browser
 * gave no window the last time, it says why.
 * @param props - the button
 * @param props.name - the pane it moves
 * @param props.popouts - the panes that are out
 * @param props.className - its classes
 */
export function PopOutButton(props: {
	name: InspectorPane;
	popouts: Popouts;
	className?: string;
}) {
	const { name, popouts } = props;
	const problem = useRead(popouts, () => popouts.problem);
	return (
		<Button
			className={`mji-popout-button mji-wide-only ${props.className ?? ""}`.trim()}
			title={
				problem ??
				`Move ${PANE_TITLES[name]} to a window of its own, to put on another screen`
			}
			label={`Move ${PANE_TITLES[name]} to its own window`}
			onClick={() => {
				popouts.popOut(name);
			}}
		>
			⧉
		</Button>
	);
}
