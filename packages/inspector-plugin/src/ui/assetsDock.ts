import {
	ASSET_KINDS,
	type AssetCatalog,
	type AssetEntry,
	type AssetPicture,
} from "../assets.ts";
import { el } from "./dom.ts";

/** what the Assets panel needs from outside */
export interface AssetsDockOptions {
	/** what the game has loaded */
	catalog: AssetCatalog;
}

/** the size of a row's thumbnail, and the height of the preview, in CSS pixels */
const THUMB = 18;
const PREVIEW_HEIGHT = 132;

const keyOf = (entry: AssetEntry): string => `${entry.type}\n${entry.name}`;

function sizeOf(picture: AssetPicture): { width: number; height: number } {
	return picture instanceof HTMLImageElement
		? { width: picture.naturalWidth, height: picture.naturalHeight }
		: { width: picture.width, height: picture.height };
}

// a picture drawn into a canvas of a given box, whole and not stretched
function drawInto(
	canvas: HTMLCanvasElement,
	picture: AssetPicture,
	boxWidth: number,
	boxHeight: number,
): void {
	const { width, height } = sizeOf(picture);
	const ratio = globalThis.devicePixelRatio || 1;
	canvas.width = Math.round(boxWidth * ratio);
	canvas.height = Math.round(boxHeight * ratio);
	canvas.style.width = `${String(boxWidth)}px`;
	canvas.style.height = `${String(boxHeight)}px`;
	const context = canvas.getContext("2d");
	if (context === null || width <= 0 || height <= 0) {
		return;
	}
	// pixel art stays crisp when it is shown larger than it is
	const scale = Math.min(canvas.width / width, canvas.height / height);
	context.imageSmoothingEnabled = scale < 1;
	const w = width * scale;
	const h = height * scale;
	context.drawImage(
		picture,
		(canvas.width - w) / 2,
		(canvas.height - h) / 2,
		w,
		h,
	);
}

/**
 * The Assets panel: what the game has loaded, by kind, with a filter. A
 * click on an asset shows it below: an image as a picture, and for any
 * asset what is known of it (its size, what it holds, where it came from).
 * It reads the catalog it is given; it knows nothing of the scene.
 */
export class AssetsDock {
	/** the panel, to put in a dock */
	readonly element: HTMLElement;
	private readonly options: AssetsDockOptions;
	private readonly filter: HTMLInputElement;
	private readonly list: HTMLElement;
	private readonly preview: HTMLElement;
	private entries: AssetEntry[] = [];
	private readonly collapsed = new Set<string>();
	private selected: string | null = null;
	private signature = "";

	/** @param options - the catalog to list */
	constructor(options: AssetsDockOptions) {
		this.options = options;
		this.element = el("div", "mji-body mji-assets");

		this.filter = el("input", "mji-filter");
		this.filter.type = "search";
		this.filter.placeholder = "Filter assets";
		this.filter.addEventListener("input", () => {
			this.refresh(true);
		});
		// typing a name is not playing the game
		this.filter.addEventListener("keydown", (event) => {
			event.stopPropagation();
		});
		this.filter.addEventListener("keyup", (event) => {
			event.stopPropagation();
		});

		this.list = el("div", "mji-scroll");
		this.list.addEventListener("click", this.onClick);
		this.preview = el("div", "mji-asset-preview");
		this.preview.hidden = true;
		this.element.append(this.filter, this.list, this.preview);
	}

	/**
	 * Read what is loaded again, and draw the list if it changed.
	 * @param force - draw it even if it did not
	 */
	refresh(force = false): void {
		// a panel behind another tab waits until it is brought forward
		if (this.element.hidden && !force) {
			return;
		}
		const all = this.options.catalog.list();
		const query = this.filter.value.trim().toLowerCase();
		this.entries =
			query === ""
				? all
				: all.filter(
						(entry) =>
							entry.name.toLowerCase().includes(query) ||
							entry.type.toLowerCase().includes(query),
					);
		const signature = [
			...this.entries.map(keyOf),
			Array.from(this.collapsed).join(","),
			this.selected ?? "",
		].join("\n");
		if (!force && signature === this.signature) {
			return;
		}
		this.signature = signature;
		this.render(all.length);
	}

	private render(total: number): void {
		if (this.entries.length === 0) {
			this.list.replaceChildren(
				el(
					"div",
					"mji-empty",
					total === 0
						? "Nothing is loaded yet."
						: "Nothing matches the filter.",
				),
			);
			this.showPreview(null);
			return;
		}
		const headings = new Map(ASSET_KINDS);
		const nodes: HTMLElement[] = [];
		let kind = "";
		this.entries.forEach((entry, index) => {
			if (entry.type !== kind) {
				kind = entry.type;
				const count = this.entries.filter(
					(other) => other.type === kind,
				).length;
				const closed = this.collapsed.has(kind);
				const title = el("div", "mji-group-title");
				title.dataset.kind = kind;
				title.append(
					el("span", "mji-twisty", closed ? "▸" : "▾"),
					el("span", "", headings.get(kind) ?? kind),
					el("span", "mji-count", String(count)),
				);
				nodes.push(title);
			}
			if (this.collapsed.has(entry.type)) {
				return;
			}
			const info = this.options.catalog.info(entry);
			const row = el("div", "mji-asset");
			row.dataset.index = String(index);
			if (keyOf(entry) === this.selected) {
				row.classList.add("mji-selected");
			}
			const thumb = el("canvas", "mji-asset-thumb");
			if (info.picture !== undefined) {
				drawInto(thumb, info.picture, THUMB, THUMB);
			} else {
				thumb.style.width = thumb.style.height = `${String(THUMB)}px`;
				thumb.classList.add("mji-asset-nothumb");
			}
			row.append(thumb, el("span", "mji-asset-name", entry.name));
			if (info.detail !== "") {
				row.append(el("span", "mji-class", info.detail));
			}
			nodes.push(row);
		});
		this.list.replaceChildren(...nodes);
		this.showPreview(
			this.entries.find((entry) => keyOf(entry) === this.selected) ?? null,
		);
	}

	// the asset that was clicked, larger, with what is known of it
	private showPreview(entry: AssetEntry | null): void {
		this.preview.hidden = entry === null;
		if (entry === null) {
			return;
		}
		const info = this.options.catalog.info(entry);
		const nodes: HTMLElement[] = [];
		if (info.picture !== undefined) {
			const canvas = el("canvas", "mji-asset-picture");
			// as wide as the panel, less its padding
			drawInto(
				canvas,
				info.picture,
				Math.max(this.preview.clientWidth - 16, 60),
				PREVIEW_HEIGHT,
			);
			nodes.push(canvas);
		}
		for (const [label, value] of info.lines) {
			const row = el("div", "mji-prop");
			const text = el("span", "mji-prop-value");
			text.append(el("span", "mji-prop-text", value));
			text.title = value;
			row.append(el("span", "mji-prop-label", label), text);
			nodes.push(row);
		}
		this.preview.replaceChildren(...nodes);
	}

	private readonly onClick = (event: MouseEvent): void => {
		if (!(event.target instanceof Element)) {
			return;
		}
		const title = event.target.closest<HTMLElement>(".mji-group-title");
		const kind = title?.dataset.kind;
		if (kind !== undefined) {
			if (this.collapsed.has(kind)) {
				this.collapsed.delete(kind);
			} else {
				this.collapsed.add(kind);
			}
			this.refresh(true);
			return;
		}
		const row = event.target.closest<HTMLElement>(".mji-asset");
		const entry =
			row?.dataset.index === undefined
				? undefined
				: this.entries.at(Number(row.dataset.index));
		if (entry !== undefined) {
			// a second click lets it go
			this.selected = this.selected === keyOf(entry) ? null : keyOf(entry);
			this.refresh(true);
		}
	};
}
