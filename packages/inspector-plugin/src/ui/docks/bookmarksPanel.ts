import type { Renderable } from "melonjs";
import type { Bookmarks } from "../../scene/bookmarks.ts";
import { classOf, kindOf, labelOf, nameOf } from "../../scene/nodeKind.ts";
import { el } from "../widgets/dom.ts";
import { sectionTitle, twisty } from "../widgets/sectionTitle.ts";

/** what the Bookmarks panel needs from outside */
export interface BookmarksPanelOptions {
	/** the bookmarked nodes */
	bookmarks: Bookmarks;
	/** a click on a bookmark: go to its node */
	onOpen: (target: Renderable) => void;
}

/**
 * The Bookmarks panel, under the Scene tree: the nodes that were starred,
 * each a click away however deep it is in the tree, with a cross to let it
 * go. Hidden while nothing is bookmarked. It lists what it is given and
 * reports the clicks; where a click leads is its owner's business.
 */
export class BookmarksPanel {
	readonly element: HTMLElement;
	private readonly options: BookmarksPanelOptions;
	private readonly rows: HTMLElement;
	private readonly title: HTMLElement;
	private readonly mark: Element | null;
	private readonly count: HTMLElement;
	private collapsed = false;
	private built = "";
	private readonly stopListening: () => void;

	/** @param options - the bookmarks, and where a click leads */
	constructor(options: BookmarksPanelOptions) {
		this.options = options;
		this.element = el("div", "mji-bookmarks");
		this.element.hidden = true;
		this.title = sectionTitle("Bookmarks", false);
		this.mark = this.title.querySelector(".mji-twisty");
		this.count = el("span", "mji-count");
		this.title.append(el("span", "mji-spacer"), this.count);
		this.title.addEventListener("click", () => {
			this.collapsed = !this.collapsed;
			this.refresh();
		});
		this.rows = el("div", "mji-bookmark-rows");
		this.rows.addEventListener("click", this.onClick);
		this.element.append(this.title, this.rows);
		this.stopListening = options.bookmarks.onChange(() => {
			this.refresh();
		});
	}

	/** list the bookmarks again, if they or their names changed */
	refresh(): void {
		const entries = this.options.bookmarks.entries;
		this.element.hidden = entries.length === 0;
		this.title.setAttribute("aria-expanded", String(!this.collapsed));
		if (this.mark !== null) {
			this.mark.textContent = twisty(!this.collapsed);
		}
		this.count.textContent = String(entries.length);
		const built = this.collapsed
			? "-"
			: entries
					.map((target) => `${labelOf(target)}|${classOf(target)}`)
					.join("\n");
		if (built === this.built) {
			return;
		}
		this.built = built;
		this.rows.replaceChildren(
			...(this.collapsed
				? []
				: entries.map((target, index) => {
						const kind = kindOf(target);
						const row = el("div", "mji-bookmark");
						row.dataset.index = String(index);
						const label = labelOf(target);
						row.title = `Select ${label}, and bring it into view`;
						row.append(
							el("span", `mji-icon mji-tone-${kind.tone}`, kind.glyph),
							el("span", "mji-bookmark-name", label),
						);
						if (nameOf(target) !== "") {
							row.append(el("span", "mji-class", classOf(target)));
						}
						const remove = el("span", "mji-bookmark-remove", "✕");
						remove.title = "Remove the bookmark";
						remove.setAttribute("role", "button");
						remove.setAttribute(
							"aria-label",
							`Remove the bookmark on ${label}`,
						);
						row.append(el("span", "mji-spacer"), remove);
						return row;
					})),
		);
	}

	/** stop listening */
	destroy(): void {
		this.stopListening();
		this.element.remove();
	}

	private readonly onClick = (event: MouseEvent): void => {
		const row =
			event.target instanceof Element
				? event.target.closest<HTMLElement>(".mji-bookmark")
				: null;
		const target =
			row?.dataset.index === undefined
				? undefined
				: this.options.bookmarks.entries.at(Number(row.dataset.index));
		if (target === undefined) {
			return;
		}
		if (
			event.target instanceof Element &&
			event.target.closest(".mji-bookmark-remove") !== null
		) {
			this.options.bookmarks.remove(target);
		} else {
			this.options.onOpen(target);
		}
	};
}
