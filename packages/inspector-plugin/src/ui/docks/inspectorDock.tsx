import { memo } from "react";
import { classOf, kindOf, labelOf, nameOf } from "../../scene/nodeKind.ts";
import { classes } from "../widgets/classes.ts";
import { FilterInput } from "../widgets/filterInput.tsx";
import { useRead } from "../widgets/hooks.ts";
import { SectionTitle } from "../widgets/sectionTitle.tsx";
import {
	InnerRows,
	PinIcon,
	PropertyRow,
	ValueCell,
} from "../widgets/valueCell.tsx";
import type { InspectorModel, ShownSection } from "./inspectorModel.ts";
import { WatchPanel } from "./watchPanel.tsx";

// One value of the selection. Every row listens to the model, and is asked
// at each reading what it shows: it is drawn again only when that changed,
// which is what keeps a dock of a hundred rows cheap while the game runs.
const Row = memo(function Row(props: { model: InspectorModel; id: string }) {
	const { model, id } = props;
	useRead(model, () => model.row(id)?.stamp);
	const row = model.row(id);
	if (row === undefined) {
		return null;
	}
	return (
		<>
			<PropertyRow label={row.label} hidden={!row.showing}>
				<ValueCell
					value={row.value}
					canJump={row.canJump}
					expanded={row.open}
					onJump={() => {
						model.follow(id);
					}}
					onCrumb={(index) => {
						model.follow(id, index);
					}}
					onExpand={() => {
						model.toggleOpen(id);
					}}
				/>
				<span
					className={classes("mji-pin", row.pinned && "mji-pinned")}
					title={
						row.pinned
							? "Stop watching"
							: "Watch: keep this value in view, whatever is selected"
					}
					onClick={() => {
						model.togglePin(id);
					}}
				>
					<PinIcon />
				</span>
			</PropertyRow>
			{row.open && <InnerRows values={row.inner} hidden={!row.showing} />}
		</>
	);
});

// A section: its title, and under it its rows, or the widget that draws it.
// The filter keeps it in sight or not; that alone does not lay it out again.
const Section = memo(function Section(props: {
	model: InspectorModel;
	section: ShownSection;
}) {
	const { model, section } = props;
	const hidden = !useRead(model, () => model.isShowing(section.title));
	const Body = section.widget?.Body;
	return (
		<>
			<SectionTitle
				title={section.title}
				collapsed={section.collapsed}
				hidden={hidden}
				onToggle={() => {
					model.toggleSection(section.title);
				}}
			/>
			{Body !== undefined && !section.collapsed && <Body hidden={hidden} />}
			{Body === undefined && !section.collapsed && (
				<div className="mji-group" hidden={hidden}>
					{section.rows.map((id) => (
						<Row key={id} model={model} id={id} />
					))}
				</div>
			)}
		</>
	);
});

// the name of the selection, its class, and how the console reaches it
function Head(props: { model: InspectorModel }) {
	const target = props.model.target;
	if (target === null) {
		return null;
	}
	const kind = kindOf(target);
	const handle = props.model.consoleHandle;
	return (
		<div className="mji-head">
			<span className={`mji-icon mji-tone-${kind.tone}`}>{kind.glyph}</span>
			<span className="mji-name">{labelOf(target)}</span>
			{nameOf(target) !== "" && (
				<span className="mji-class">{classOf(target)}</span>
			)}
			{handle !== null && (
				<>
					<span className="mji-spacer" />
					<span
						className="mji-handle"
						title={`In the browser's console, ${handle} is this object`}
					>
						{handle}
					</span>
				</>
			)}
		</div>
	);
}

// said when the filter leaves nothing
function Nothing(props: { model: InspectorModel }) {
	const nothing = useRead(props.model, () => props.model.nothing);
	return (
		<div className="mji-nothing" hidden={!nothing}>
			No property matches the filter.
		</div>
	);
}

/**
 * The Inspector panel: the selected renderable's properties, in collapsible
 * sections, with a filter over them and the watched values on top. It
 * draws what its model read, and tells it what was clicked.
 * @param props - what it draws
 * @param props.model - the selection's values, as they were last read
 * @param props.hidden - true while another tab of its dock is in front
 */
export const InspectorDock = memo(function InspectorDock(props: {
	model: InspectorModel;
	hidden?: boolean;
}) {
	const { model } = props;
	// laid out again when the sections or their rows changed: a value that
	// changed is its row's own business
	useRead(model, () => model.layout);
	return (
		<div className="mji-body mji-inspector-body" hidden={props.hidden}>
			<FilterInput
				placeholder="Filter properties"
				title="Keep the rows whose name or value holds this; a|b keeps either"
				value={model.filter}
				onInput={(text) => {
					model.setFilter(text);
				}}
			/>
			<WatchPanel model={model.watch} />
			<div className="mji-scroll">
				{model.target === null ? (
					<div className="mji-empty">
						Click something in the game, or in the Scene dock, to inspect it.
					</div>
				) : (
					<>
						<Head model={model} />
						{model.sections.map((section) => (
							<Section key={section.title} model={model} section={section} />
						))}
						<Nothing model={model} />
					</>
				)}
			</div>
		</div>
	);
});
