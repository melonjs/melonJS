import type { Renderable } from "melonjs";
import type { Bookmarks } from "../../scene/bookmarks.ts";
import { classOf, kindOf, labelOf, nameOf } from "../../scene/nodeKind.ts";
import { idOf } from "../../util/identity.ts";
import type { Store } from "../../util/store.ts";
import { useLocal, useRead, useStore } from "../widgets/hooks.ts";
import { SectionTitle } from "../widgets/sectionTitle.tsx";

/**
 * The Bookmarks panel, under the Scene tree: the nodes that were starred,
 * each a click away however deep it is in the tree, with a cross to let it
 * go. Hidden while nothing is bookmarked. It lists what it is given and
 * reports the clicks; where a click leads is its owner's business.
 * @param props - what it draws
 * @param props.bookmarks - the bookmarked nodes
 * @param props.tree - what tells that the scene was read again: a name may have changed
 * @param props.onOpen - a click on a bookmark: go to its node
 */
export function BookmarksPanel(props: {
	bookmarks: Bookmarks;
	tree: Store;
	onOpen: (target: Renderable) => void;
}) {
	const bookmarks = useStore(props.bookmarks);
	const entries = bookmarks.entries;
	// listed again when a name or a class is another, not at each reading
	useRead(props.tree, () =>
		entries.map((target) => `${labelOf(target)}|${classOf(target)}`).join("\n"),
	);
	const [collapsed, setCollapsed] = useLocal(false);
	return (
		<div className="mji-bookmarks" hidden={entries.length === 0}>
			<SectionTitle
				title="Bookmarks"
				collapsed={collapsed}
				onToggle={() => {
					setCollapsed(!collapsed);
				}}
			>
				<span className="mji-spacer" />
				<span className="mji-count">{entries.length}</span>
			</SectionTitle>
			<div className="mji-bookmark-rows">
				{!collapsed &&
					entries.map((target) => {
						const kind = kindOf(target);
						const label = labelOf(target);
						return (
							<div
								key={idOf(target)}
								className="mji-bookmark"
								title={`Select ${label}, and bring it into view`}
								onClick={() => {
									props.onOpen(target);
								}}
							>
								<span className={`mji-icon mji-tone-${kind.tone}`}>
									{kind.glyph}
								</span>
								<span className="mji-bookmark-name">{label}</span>
								{nameOf(target) !== "" && (
									<span className="mji-class">{classOf(target)}</span>
								)}
								<span className="mji-spacer" />
								<span
									className="mji-bookmark-remove"
									title="Remove the bookmark"
									role="button"
									aria-label={`Remove the bookmark on ${label}`}
									onClick={(event) => {
										event.stopPropagation();
										bookmarks.remove(target);
									}}
								>
									✕
								</span>
							</div>
						);
					})}
			</div>
		</div>
	);
}
