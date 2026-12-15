import {
	ASSET_KINDS,
	type AssetCatalog,
	type AssetEntry,
	type AssetPicture,
	assetKey,
} from "../../assets/assetCatalog.ts";
import { formatBytes } from "../../util/format.ts";
import { el } from "../widgets/dom.ts";
import { filterInput } from "../widgets/filterInput.ts";
import { sectionOf, sectionTitle } from "../widgets/sectionTitle.ts";
import { prepareSurface } from "../widgets/surface.ts";
import { propertyRow } from "../widgets/valueCell.ts";

/** what the Assets panel needs from outside */
export interface AssetsDockOptions {
	/** what the game has loaded */
	catalog: AssetCatalog;
}

/** the size of a row's thumbnail, and the height of the preview, in CSS pixels */
const THUMB = 18;
const PREVIEW_HEIGHT = 132;
/** how many readings of the memory the graph keeps, and how often one is taken */
const READINGS = 180;
const REFRESHES_A_READING = 4;
/** the color each kind of asset is drawn in, in the memory bar */
const KIND_COLORS: Record<string, string> = {
	image: "#5b9dee",
	gltf: "#fc7f7f",
	obj: "#f0a03c",
	tmx: "#8eef97",
	json: "#f6d267",
	binary: "#b58cf2",
};
const OTHER_COLOR = "#8b92a0";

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
	const surface = prepareSurface(canvas, {
		width: boxWidth,
		height: boxHeight,
	});
	if (surface === null || width <= 0 || height <= 0) {
		return;
	}
	const { context, ratio } = surface;
	const scale = Math.min(boxWidth / width, boxHeight / height);
	// pixel art stays crisp when it is shown larger than it is
	context.imageSmoothingEnabled = scale * ratio < 1;
	const w = width * scale;
	const h = height * scale;
	context.drawImage(picture, (boxWidth - w) / 2, (boxHeight - h) / 2, w, h);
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
	private readonly memoryTotal: HTMLElement;
	private readonly memoryBar: HTMLElement;
	private readonly memoryGraph: HTMLCanvasElement;
	/** the memory taken over time, the oldest first */
	private readonly readings: number[] = [];
	private sinceReading = REFRESHES_A_READING;
	private lastTotal = -1;
	private entries: AssetEntry[] = [];
	private readonly collapsed = new Set<string>();
	private selected: string | null = null;
	private signature = "";

	/** @param options - the catalog to list */
	constructor(options: AssetsDockOptions) {
		this.options = options;
		this.element = el("div", "mji-body mji-assets");

		this.filter = filterInput("Filter assets", () => {
			this.refresh(true);
		});

		// what it all takes in memory: the total, by kind, and over time
		const memory = el("div", "mji-asset-memory");
		memory.title =
			"About what the loaded assets take in memory: pictures as the textures they become, the rest by what it holds. An estimate, that works in every browser.";
		const head = el("div", "mji-asset-memory-head");
		this.memoryTotal = el("b", "");
		this.memoryGraph = el("canvas", "mji-asset-memory-graph");
		head.append(el("span", "", "In memory "), this.memoryTotal);
		this.memoryBar = el("div", "mji-asset-memory-bar");
		memory.append(head, this.memoryBar, this.memoryGraph);

		this.list = el("div", "mji-scroll");
		this.list.addEventListener("click", this.onClick);
		this.preview = el("div", "mji-asset-preview");
		this.preview.hidden = true;
		this.element.append(memory, this.filter, this.list, this.preview);
	}

	/**
	 * Read what is loaded again, and draw the list if it changed.
	 * @param force - draw it even if it did not
	 */
	refresh(force = false): void {
		// the memory is read whether or not the panel shows, so that its
		// graph has a past when it does
		if (++this.sinceReading >= REFRESHES_A_READING) {
			this.sinceReading = 0;
			this.readings.push(this.options.catalog.memory().total);
			if (this.readings.length > READINGS) {
				this.readings.shift();
			}
		}
		// a panel behind another tab waits until it is brought forward
		if (this.element.hidden && !force) {
			return;
		}
		this.renderMemory();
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
			// the loader said something changed: the same names may be other files
			String(this.options.catalog.version),
			...this.entries.map(assetKey),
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
		// an asset that was unloaded is no longer the one shown
		if (
			this.selected !== null &&
			!this.entries.some((entry) => assetKey(entry) === this.selected)
		) {
			this.selected = null;
		}
		const sizes = new Map<string, number>();
		for (const { type, bytes } of this.options.catalog.memory().kinds) {
			sizes.set(type, bytes);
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
				const title = sectionTitle(
					headings.get(kind) ?? kind,
					this.collapsed.has(kind),
					kind,
				);
				title.append(
					el(
						"span",
						"mji-count",
						sizes.has(kind)
							? `${String(count)} · ${formatBytes(sizes.get(kind) ?? 0)}`
							: String(count),
					),
				);
				nodes.push(title);
			}
			if (this.collapsed.has(entry.type)) {
				return;
			}
			const info = this.options.catalog.info(entry);
			const row = el("div", "mji-asset");
			row.dataset.index = String(index);
			if (assetKey(entry) === this.selected) {
				row.classList.add("mji-selected");
			}
			const thumb = el("canvas", "mji-asset-thumb");
			if (info.picture !== undefined) {
				drawInto(thumb, info.picture, THUMB, THUMB);
			} else {
				thumb.style.width = thumb.style.height = `${String(THUMB)}px`;
				thumb.classList.add("mji-asset-nothumb");
			}
			row.title = entry.name;
			row.append(thumb, el("span", "mji-asset-name", entry.name));
			if (info.detail !== "") {
				row.append(el("span", "mji-class", info.detail));
			}
			nodes.push(row);
		});
		this.list.replaceChildren(...nodes);
		this.showPreview(
			this.entries.find((entry) => assetKey(entry) === this.selected) ?? null,
		);
	}

	// the memory the assets take: the figure, a bar by kind, a graph over time
	private renderMemory(): void {
		const memory = this.options.catalog.memory();
		if (memory.total !== this.lastTotal) {
			this.lastTotal = memory.total;
			this.memoryTotal.textContent = `about ${formatBytes(memory.total)}`;
			const headings = new Map(ASSET_KINDS);
			this.memoryBar.replaceChildren(
				...memory.kinds.map(({ type, bytes }) => {
					const part = el("i", "");
					part.style.flexGrow = String(bytes);
					part.style.background = KIND_COLORS[type] ?? OTHER_COLOR;
					part.title = `${headings.get(type) ?? type}: about ${formatBytes(bytes)}`;
					return part;
				}),
			);
		}
		const surface = prepareSurface(this.memoryGraph);
		if (surface === null || this.readings.length < 2) {
			return;
		}
		const { context, width, height } = surface;
		// from nothing to a little over the most: a level loaded is a step up
		const most = Math.max(...this.readings, 1);
		const step = width / (READINGS - 1);
		const first = READINGS - this.readings.length;
		let last = 0;
		context.beginPath();
		this.readings.forEach((bytes, index) => {
			const x = (first + index) * step;
			const y = height - (bytes / (most * 1.15)) * height;
			// in steps: assets are loaded and unloaded at once, not gradually
			if (index === 0) {
				context.moveTo(x, y);
			} else {
				context.lineTo(x, last);
				context.lineTo(x, y);
			}
			last = y;
		});
		context.strokeStyle = "#5b9dee";
		context.lineWidth = 1.5;
		context.stroke();
		context.lineTo(width, height);
		context.lineTo(first * step, height);
		context.closePath();
		context.fillStyle = "rgba(91, 157, 238, 0.14)";
		context.fill();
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
			const { row, cell } = propertyRow(label);
			cell.append(el("span", "mji-prop-text", value));
			cell.title = value;
			nodes.push(row);
		}
		this.preview.replaceChildren(...nodes);
	}

	private readonly onClick = (event: MouseEvent): void => {
		if (!(event.target instanceof Element)) {
			return;
		}
		const kind = sectionOf(event);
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
			const key = assetKey(entry);
			this.selected = this.selected === key ? null : key;
			this.refresh(true);
		}
	};
}
