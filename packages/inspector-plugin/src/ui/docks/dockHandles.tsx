import { useRef } from "react";
import { Button } from "../widgets/button.tsx";
import { useStore } from "../widgets/hooks.ts";
import type { DockLayout, DockSide } from "./dockLayout.ts";

/**
 * The edge between a dock and the game, dragged to resize the dock.
 * @param props - the handle
 * @param props.layout - where the docks are
 * @param props.side - the dock it resizes
 */
export function ResizeHandle(props: { layout: DockLayout; side: DockSide }) {
	const { side } = props;
	const layout = useStore(props.layout);
	// the pointer that is dragging it, if one is
	const dragging = useRef<number | null>(null);
	return (
		<div
			className={`mji-resize mji-resize-${side}`}
			title="Drag to resize"
			hidden={layout.isHidden(side) || layout.isCompact}
			onPointerDown={(event) => {
				dragging.current = event.pointerId;
				try {
					event.currentTarget.setPointerCapture(event.pointerId);
				} catch {
					// not a pointer the browser can capture
				}
				event.preventDefault();
			}}
			onPointerMove={(event) => {
				if (dragging.current === event.pointerId) {
					layout.resize(side, event.clientX);
				}
			}}
			onPointerUp={(event) => {
				if (dragging.current === event.pointerId) {
					dragging.current = null;
				}
			}}
			onPointerCancel={(event) => {
				if (dragging.current === event.pointerId) {
					dragging.current = null;
				}
			}}
		/>
	);
}

/**
 * The row of tabs over the sheet of a narrow screen: one for each dock,
 * and a button that lowers the sheet and raises it.
 * @param props - the tabs
 * @param props.layout - where the docks are
 */
export function SheetTabs(props: { layout: DockLayout }) {
	const layout = useStore(props.layout);
	const tab = (side: DockSide, label: string) => (
		<Button
			className="mji-sheet-tab"
			pressed={layout.isFront(side)}
			onClick={() => {
				layout.tapTab(side);
			}}
		>
			{label}
		</Button>
	);
	return (
		<div className="mji-sheet-tabs" hidden={!layout.isCompact}>
			{tab("scene", "Scene")}
			{tab("inspector", "Inspector")}
			<span className="mji-spacer" />
			<Button
				className="mji-sheet-toggle"
				title="Lower or raise the panel"
				label="Lower or raise the panel"
				onClick={() => {
					layout.toggleSheet();
				}}
			>
				{layout.isSheetUp ? "▾" : "▴"}
			</Button>
		</div>
	);
}
