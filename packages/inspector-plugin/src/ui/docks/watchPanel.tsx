import { memo } from "react";
import { classes } from "../widgets/classes.ts";
import { useRead } from "../widgets/hooks.ts";
import { SectionTitle } from "../widgets/sectionTitle.tsx";
import { PropertyRow, ValueCell } from "../widgets/valueCell.tsx";
import type { WatchModel } from "./watchModel.ts";

// One watched value. It is drawn again only when what it reads as changed.
const WatchRow = memo(function WatchRow(props: {
	model: WatchModel;
	index: number;
}) {
	const { model, index } = props;
	useRead(model, () => model.entries.at(index)?.stamp);
	const shown = model.entries.at(index);
	if (shown === undefined) {
		return null;
	}
	const label = shown.watch.property.label;
	return (
		<PropertyRow
			label={`${shown.owner}: ${shown.watch.group}, ${label}`}
			name={
				<>
					<b>{shown.owner}</b>
					{` ${label}`}
				</>
			}
			className={classes("mji-watch-row", shown.gone && "mji-watch-gone")}
			onClick={() => {
				model.select(shown);
			}}
		>
			<ValueCell value={shown.value} />
			<span
				className="mji-pin mji-pinned"
				title="Stop watching"
				onClick={(event) => {
					event.stopPropagation();
					model.remove(shown);
				}}
			>
				✕
			</span>
		</PropertyRow>
	);
});

/**
 * The Watch panel, at the top of the Inspector dock: the values that were
 * pinned, each with the name of what it belongs to, read again as often as
 * the dock is. A click on one selects its owner, and its cross lets it go.
 * Hidden while nothing is watched.
 * @param props - what it draws
 * @param props.model - the watched values, as they were last read
 */
export function WatchPanel(props: { model: WatchModel }) {
	const { model } = props;
	// laid out again when what is watched changed: a value is its row's own
	useRead(model, () => model.layout);
	const entries = model.entries;
	return (
		<div className="mji-watch" hidden={entries.length === 0}>
			<SectionTitle
				title="Watch"
				className="mji-watch-title"
				collapsed={model.collapsed}
				onToggle={() => {
					model.toggle();
				}}
			>
				<span className="mji-spacer" />
				<span
					className="mji-watch-clear"
					title="Stop watching everything"
					onClick={(event) => {
						event.stopPropagation();
						model.clear();
					}}
				>
					Clear
				</span>
			</SectionTitle>
			<div className="mji-group">
				{!model.collapsed &&
					entries.map((shown, index) => (
						<WatchRow key={shown.key} model={model} index={index} />
					))}
			</div>
		</div>
	);
}
