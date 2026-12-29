import type { Renderable } from "melonjs";
import { memo, useLayoutEffect, useRef } from "react";
import { idOf } from "../../util/identity.ts";
import { Button } from "../widgets/button.tsx";
import { classes } from "../widgets/classes.ts";
import { FilterInput } from "../widgets/filterInput.tsx";
import { useStore } from "../widgets/hooks.ts";
import { twisty } from "../widgets/twisty.ts";
import { BookmarksPanel } from "./bookmarksPanel.tsx";
import { MAX_MATCHES, type SceneModel, type SceneRow } from "./sceneModel.ts";

/** the lines of a row's indent, one sign a level: how each is drawn */
const GUIDES: Record<string, string> = {
	"|": "mji-guide mji-guide-line",
	" ": "mji-guide",
	"+": "mji-guide mji-guide-tee",
	"`": "mji-guide mji-guide-end",
};

// the eye of a row, open and closed: drawn here, so nothing is downloaded
function Eye(props: { closed: boolean }) {
	const outline =
		"M1.5 8s2.4-4.2 6.5-4.2S14.5 8 14.5 8s-2.4 4.2-6.5 4.2S1.5 8 1.5 8z";
	return (
		<svg
			viewBox="0 0 16 16"
			width="14"
			height="14"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.4"
		>
			{props.closed ? (
				<>
					<path d={outline} opacity="0.45" />
					<path d="M3 13L13 3" strokeLinecap="round" />
				</>
			) : (
				<>
					<path d={outline} />
					<circle cx="8" cy="8" r="1.9" fill="currentColor" stroke="none" />
				</>
			)}
		</svg>
	);
}

// the indent of a row, a level at a time, each with the line that goes by it
function Guides(props: { guides: string }) {
	return Array.from(props.guides, (sign, level) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: a level of the indent has no name but its place
		<span key={level} className={GUIDES[sign] ?? "mji-guide"} />
	));
}

// One line of the tree. The tree is read again a few times a second; a
// line is drawn again only when what it shows changed, which its stamp
// tells, or when it becomes the selection or stops being it.
const TreeRow = memo(
	function TreeRow(props: {
		model: SceneModel;
		row: SceneRow;
		selected: boolean;
	}) {
		const { model, row } = props;
		const { kind } = row;
		if (kind === null) {
			return (
				<div className="mji-row mji-more">
					<Guides guides={row.guides} />
					<span className="mji-twisty" />
					<span className="mji-name">
						{row.more > 0
							? `and ${String(row.more)} more`
							: `the first ${String(MAX_MATCHES)} are listed: type more to narrow them down`}
					</span>
				</div>
			);
		}
		// a line does not hold its node: it is asked for when it is needed
		const withTarget = (act: (target: Renderable) => void): void => {
			const target = model.targetOf(row.key);
			if (target !== undefined) {
				act(target);
			}
		};
		const end =
			row.badges.length > 0 ||
			row.count > 0 ||
			row.starred !== null ||
			row.hasEye;
		return (
			<div
				className={classes(
					"mji-row",
					row.faded && "mji-faded",
					row.hasEye && row.hidden && "mji-hidden-node",
					props.selected && "mji-selected",
				)}
				// a name cut short by a narrow dock is still read
				title={row.beside === "" ? row.label : `${row.label} (${row.beside})`}
				onClick={() => {
					withTarget((target) => {
						model.select(target);
					});
				}}
				onDoubleClick={() => {
					withTarget((target) => {
						model.activate(target);
					});
				}}
			>
				<Guides guides={row.guides} />
				<span
					className="mji-twisty"
					onClick={(event) => {
						// on a node that holds nothing, the mark is part of the row
						if (row.expandable) {
							event.stopPropagation();
							withTarget((target) => {
								model.toggleExpanded(target);
							});
						}
					}}
				>
					{row.expandable ? twisty(row.expanded) : ""}
				</span>
				<span className={`mji-icon mji-tone-${kind.tone}`}>{kind.glyph}</span>
				<span className="mji-name">{row.label}</span>
				{row.beside !== "" && <span className="mji-class">{row.beside}</span>}
				{/* at the end of the row: what it has, how many it holds, its
				    star and its eye */}
				{end && (
					<span className="mji-row-end">
						{row.badges.map((badge) => (
							<span
								key={badge.kind}
								className={`mji-badge mji-badge-${badge.kind}`}
								title={badge.title}
								role="img"
								aria-label={badge.title}
							>
								{badge.mark}
							</span>
						))}
						{row.count > 0 && <span className="mji-count">{row.count}</span>}
						{row.starred !== null && (
							<span
								className={classes("mji-star", row.starred && "mji-starred")}
								title={row.starred ? "Remove the bookmark" : "Bookmark"}
								role="button"
								aria-pressed={row.starred}
								aria-label={`Bookmark ${row.label}`}
								onClick={(event) => {
									event.stopPropagation();
									withTarget((target) => {
										model.toggleBookmark(target);
									});
								}}
							>
								{row.starred ? "★" : "☆"}
							</span>
						)}
						{row.hasEye && (
							<span
								className="mji-eye"
								title={row.hidden ? "Show" : "Hide (H)"}
								onClick={(event) => {
									event.stopPropagation();
									withTarget((target) => {
										model.toggleHidden(target);
									});
								}}
							>
								<Eye closed={row.hidden} />
							</span>
						)}
					</span>
				)}
			</div>
		);
	},
	(before, after) =>
		before.row.stamp === after.row.stamp &&
		before.selected === after.selected &&
		before.model === after.model,
);

/**
 * The Scene panel: the tree of everything in the world, as containers hold
 * it, and the cameras looking at it, with a filter, and under it the nodes
 * that were bookmarked. A click selects, a double click asks for the view
 * to go there. It draws what its model read, and tells it what was
 * clicked.
 * @param props - what it draws
 * @param props.model - the tree, as it was last read
 * @param props.hidden - true while another tab of its dock is in front
 */
export const SceneDock = memo(function SceneDock(props: {
	model: SceneModel;
	hidden?: boolean;
}) {
	const model = useStore(props.model);
	const list = useRef<HTMLDivElement>(null);
	const selected = model.selected;
	const selectedKey = selected === null ? null : String(idOf(selected));
	const drawn = model.getSnapshot();

	// What is selected is brought into sight once: when it becomes the
	// selection, or when its row is first drawn (a filter was hiding it).
	// Not each time the tree is read again, which would take the list back
	// from whoever scrolls it while the game runs.
	const shown = useRef<object | null>(null);
	useLayoutEffect(() => {
		if (selected === null) {
			shown.current = null;
			return;
		}
		if (shown.current === selected) {
			return;
		}
		const row = list.current?.querySelector(".mji-row.mji-selected");
		if (row !== null && row !== undefined) {
			row.scrollIntoView({ block: "nearest" });
			shown.current = selected;
		}
	}, [drawn, selected]);

	return (
		<div className="mji-body" hidden={props.hidden}>
			<div className="mji-dock-head">
				<FilterInput
					placeholder="Filter nodes"
					value={model.filter}
					onInput={(text) => {
						model.setFilter(text);
					}}
				/>
				<Button
					className="mji-icon-button"
					title="Expand all"
					label="Expand all"
					onClick={() => {
						model.expandAll();
					}}
				>
					⊞
				</Button>
				<Button
					className="mji-icon-button"
					title="Collapse all"
					label="Collapse all"
					onClick={() => {
						model.collapseAll();
					}}
				>
					⊟
				</Button>
			</div>
			<div className="mji-scroll" ref={list}>
				{model.rows.length === 0 && (
					<div className="mji-empty">Nothing matches the filter.</div>
				)}
				{model.rows.map((row) => (
					<TreeRow
						key={row.key}
						model={model}
						row={row}
						selected={row.key === selectedKey}
					/>
				))}
			</div>
			{model.bookmarks !== undefined && (
				<BookmarksPanel
					bookmarks={model.bookmarks}
					tree={model.read}
					onOpen={(target) => {
						model.activate(target);
					}}
				/>
			)}
		</div>
	);
});
