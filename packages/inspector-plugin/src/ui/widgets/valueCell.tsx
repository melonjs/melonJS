import { Renderable } from "melonjs";
import { Fragment, type ReactNode } from "react";
import { type InnerValue, isExpandable } from "../../properties/references.ts";
import { formatValue, isColor } from "../../util/format.ts";
import { NodePath } from "../../util/nodePath.ts";
import { classes } from "./classes.ts";
import { twisty } from "./twisty.ts";

/** what a cell shows, and what it may offer beyond the value's text */
export interface ValueCellProps {
	/** the value to show */
	value: unknown;
	/**
	 * Whether a renderable can be gone to: one that is in the scene. A value
	 * that is one then has a button to select it.
	 */
	canJump?: boolean;
	/**
	 * Whether the values inside a plain object or a list are showing under
	 * the row; left out for a cell that does not open (a watch).
	 */
	expanded?: boolean;
	/** the arrow beside a renderable was clicked */
	onJump?: () => void;
	/** a part of a path was clicked: which, counted from the root */
	onCrumb?: (index: number) => void;
	/** the mark before an object was clicked */
	onExpand?: () => void;
}

// the parts of a path, each but the last something to click
function Crumbs(props: {
	path: NodePath;
	onCrumb: ((index: number) => void) | undefined;
}) {
	const { path, onCrumb } = props;
	const last = path.nodes.length - 1;
	return (
		<span className="mji-prop-text mji-crumbs">
			{path.nodes.map((_node, index) => {
				const label = path.labels[index] ?? "";
				return index === last ? (
					<span key={index} className="mji-crumb-here">
						{label}
					</span>
				) : (
					<Fragment key={index}>
						<span
							className="mji-crumb"
							data-crumb={index}
							role="link"
							title={`Select ${label}`}
							onClick={(event) => {
								event.stopPropagation();
								onCrumb?.(index);
							}}
						>
							{label}
						</span>
						<span className="mji-crumb-sep">/</span>
					</Fragment>
				);
			})}
		</span>
	);
}

/**
 * The cell that shows a value: a number, a boolean in its color, a color
 * with its swatch, a path with each part to click, a renderable with a
 * button to go to it, a plain object or a list with a mark to open it.
 * @param props - the value, and what the cell offers beyond its text
 */
export function ValueCell(props: ValueCellProps) {
	const { value } = props;
	const text = formatValue(value);
	if (value instanceof NodePath) {
		return (
			<span className="mji-prop-value" title={text}>
				<Crumbs path={value} onCrumb={props.onCrumb} />
			</span>
		);
	}
	const jump = value instanceof Renderable && props.canJump === true;
	const opens = props.expanded !== undefined && isExpandable(value);
	return (
		<span className="mji-prop-value" title={text}>
			{opens && (
				<span
					className="mji-expand"
					role="button"
					aria-expanded={props.expanded === true}
					aria-label="Show what is in it"
					title="Show what is in it"
					onClick={(event) => {
						event.stopPropagation();
						props.onExpand?.();
					}}
				>
					{twisty(props.expanded === true)}
				</span>
			)}
			{isColor(value) && (
				<span className="mji-swatch" style={{ background: value.toHex8() }} />
			)}
			<span
				className={classes(
					"mji-prop-text",
					typeof value === "boolean" && (value ? "mji-true" : "mji-false"),
				)}
			>
				{text}
			</span>
			{jump && (
				<span
					className="mji-jump"
					role="button"
					aria-label={`Select ${text}`}
					title={`Select ${text}`}
					onClick={(event) => {
						event.stopPropagation();
						props.onJump?.();
					}}
				>
					→
				</span>
			)}
		</span>
	);
}

/** how a row that names a value is made */
export interface PropertyRowProps {
	/** the name of the value, also said when the pointer rests on it */
	label: string;
	/** what is shown as the name, when it is more than its text */
	name?: ReactNode;
	/** the row's classes, after `mji-prop` */
	className?: string | undefined;
	hidden?: boolean;
	title?: string;
	onClick?: () => void;
	/** the cell, and what comes after it: a pin */
	children?: ReactNode;
}

/**
 * A row that names a value and shows it: the label, then the cell.
 * @param props - the name, and the cell as its children
 */
export function PropertyRow(props: PropertyRowProps) {
	return (
		<div
			className={classes("mji-prop", props.className)}
			hidden={props.hidden}
			onClick={props.onClick}
		>
			<span className="mji-prop-label" title={props.label}>
				{props.name ?? props.label}
			</span>
			{props.children}
		</div>
	);
}

/**
 * A cell that shows a text as it is: a line of what is known of an asset,
 * a value inside an object.
 * @param props - the text
 * @param props.text - the text
 */
export function TextCell(props: { text: string }) {
	return (
		<span className="mji-prop-value" title={props.text}>
			<span className="mji-prop-text">{props.text}</span>
		</span>
	);
}

/**
 * The values inside an object, under the row that names it: one line each,
 * a name and a value.
 * @param props - the values
 * @param props.values - the values, as `innerValues` gives them
 * @param props.hidden - true to keep them out of sight with their row
 */
export function InnerRows(props: { values: InnerValue[]; hidden?: boolean }) {
	return (
		<div className="mji-inner" hidden={props.hidden}>
			{props.values.map(([name, text]) => (
				<PropertyRow key={name} label={name} className="mji-inner-row">
					<TextCell text={text} />
				</PropertyRow>
			))}
		</div>
	);
}

/**
 * The pin of a property row: drawn here, so nothing is downloaded.
 */
export function PinIcon() {
	return (
		<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor">
			<path d="M10.2 1.6l4.2 4.2-1.3 1.3-.9-.3-2.6 2.6.3 2.6-1.4 1.4-2.7-2.7-3.6 3.6-.7-.7 3.6-3.6L2.4 7.3l1.4-1.4 2.6.3L9 3.6l-.3-.9z" />
		</svg>
	);
}
