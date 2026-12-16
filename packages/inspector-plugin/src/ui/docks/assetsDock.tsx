import { memo, useLayoutEffect, useRef } from "react";
import {
	ASSET_KINDS,
	type AssetEntry,
	type AssetPicture,
	assetKey,
} from "../../assets/assetCatalog.ts";
import { formatBytes } from "../../util/format.ts";
import { classes } from "../widgets/classes.ts";
import { FilterInput } from "../widgets/filterInput.tsx";
import { useStore } from "../widgets/hooks.ts";
import { SectionTitle } from "../widgets/sectionTitle.tsx";
import { prepareSurface } from "../widgets/surface.ts";
import { PropertyRow, TextCell } from "../widgets/valueCell.tsx";
import { ASSET_READINGS, type AssetsModel } from "./assetsModel.ts";

/** the size of a row's thumbnail, and the height of the preview, in CSS pixels */
const THUMB = 18;
const PREVIEW_HEIGHT = 132;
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
const HEADINGS = new Map(ASSET_KINDS);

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

// the memory taken over time: drawn by hand, each time the panel is read
function drawMemory(canvas: HTMLCanvasElement, readings: number[]): void {
	const surface = prepareSurface(canvas);
	if (surface === null || readings.length < 2) {
		return;
	}
	const { context, width, height } = surface;
	// from nothing to a little over the most: a level loaded is a step up
	const most = Math.max(...readings, 1);
	const step = width / (ASSET_READINGS - 1);
	const first = ASSET_READINGS - readings.length;
	let last = 0;
	context.beginPath();
	readings.forEach((bytes, index) => {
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

// what the assets take in memory: the figure, a bar by kind, a graph over time
function Memory(props: { model: AssetsModel }) {
	const { model } = props;
	const graph = useRef<HTMLCanvasElement>(null);
	const memory = model.catalog.memory();
	useLayoutEffect(() => {
		const draw = (): void => {
			if (graph.current !== null) {
				drawMemory(graph.current, model.readings);
			}
		};
		draw();
		return model.read.subscribe(draw);
	}, [model]);
	return (
		<div
			className="mji-asset-memory"
			title="About what the loaded assets take in memory: pictures as the textures they become, the rest by what it holds. An estimate, that works in every browser."
		>
			<div className="mji-asset-memory-head">
				<span>In memory </span>
				<b>{`about ${formatBytes(memory.total)}`}</b>
			</div>
			<div className="mji-asset-memory-bar">
				{memory.kinds.map(({ type, bytes }) => (
					<i
						key={type}
						style={{
							flexGrow: bytes,
							background: KIND_COLORS[type] ?? OTHER_COLOR,
						}}
						title={`${HEADINGS.get(type) ?? type}: about ${formatBytes(bytes)}`}
					/>
				))}
			</div>
			<canvas className="mji-asset-memory-graph" ref={graph} />
		</div>
	);
}

// a picture in a canvas, drawn by hand once the canvas is on the page
function Picture(props: {
	picture: AssetPicture | undefined;
	className: string;
	height: number;
	/** the width to draw it in; the room its parent has, when left out */
	width?: number;
}) {
	const { picture, width, height } = props;
	const canvas = useRef<HTMLCanvasElement>(null);
	useLayoutEffect(() => {
		const node = canvas.current;
		if (node === null) {
			return;
		}
		if (picture === undefined) {
			node.style.width = node.style.height = `${String(height)}px`;
			return;
		}
		// as wide as the panel, less its padding
		const room =
			width ?? Math.max((node.parentElement?.clientWidth ?? 0) - 16, 60);
		drawInto(node, picture, room, height);
	}, [picture, width, height]);
	return (
		<canvas
			ref={canvas}
			className={classes(
				props.className,
				picture === undefined && "mji-asset-nothumb",
			)}
		/>
	);
}

// One asset of the list. Drawn again when it is clicked, or loaded again.
const AssetRow = memo(function AssetRow(props: {
	model: AssetsModel;
	entry: AssetEntry;
	selected: boolean;
	/** the catalog's count of what was loaded: another one draws the row again */
	version: number;
}) {
	const { model, entry } = props;
	const info = model.catalog.info(entry);
	return (
		<div
			className={classes("mji-asset", props.selected && "mji-selected")}
			title={entry.name}
			onClick={() => {
				model.pick(entry);
			}}
		>
			<Picture
				picture={info.picture}
				className="mji-asset-thumb"
				width={THUMB}
				height={THUMB}
			/>
			<span className="mji-asset-name">{entry.name}</span>
			{info.detail !== "" && <span className="mji-class">{info.detail}</span>}
		</div>
	);
});

// the asset that was clicked, larger, with what is known of it
function Preview(props: { model: AssetsModel; entry: AssetEntry | undefined }) {
	const { entry } = props;
	const info = entry === undefined ? null : props.model.catalog.info(entry);
	return (
		<div className="mji-asset-preview" hidden={info === null}>
			{info?.picture !== undefined && (
				<Picture
					picture={info.picture}
					className="mji-asset-picture"
					height={PREVIEW_HEIGHT}
				/>
			)}
			{info?.lines.map(([label, value]) => (
				<PropertyRow key={label} label={label}>
					<TextCell text={value} />
				</PropertyRow>
			))}
		</div>
	);
}

/**
 * The Assets panel: what the game has loaded, by kind, with a filter. A
 * click on an asset shows it below: an image as a picture, and for any
 * asset what is known of it (its size, what it holds, where it came from).
 * It draws what its model read; it knows nothing of the scene.
 * @param props - what it draws
 * @param props.model - what is loaded, as it was last read
 * @param props.hidden - true while another tab of its dock is in front
 */
export const AssetsDock = memo(function AssetsDock(props: {
	model: AssetsModel;
	hidden?: boolean;
}) {
	const model = useStore(props.model);
	const entries = model.entries;
	const sizes = new Map<string, number>();
	for (const { type, bytes } of model.catalog.memory().kinds) {
		sizes.set(type, bytes);
	}
	const counts = new Map<string, number>();
	for (const entry of entries) {
		counts.set(entry.type, (counts.get(entry.type) ?? 0) + 1);
	}
	const selected = entries.find((entry) => assetKey(entry) === model.selected);
	let kind = "";
	return (
		<div className="mji-body mji-assets" hidden={props.hidden}>
			<Memory model={model} />
			<FilterInput
				placeholder="Filter assets"
				value={model.filter}
				onInput={(text) => {
					model.setFilter(text);
				}}
			/>
			<div className="mji-scroll">
				{entries.length === 0 && (
					<div className="mji-empty">
						{model.total === 0
							? "Nothing is loaded yet."
							: "Nothing matches the filter."}
					</div>
				)}
				{entries.map((entry) => {
					const key = assetKey(entry);
					const type = entry.type;
					const first = type !== kind;
					kind = type;
					const count = counts.get(type) ?? 0;
					return [
						first && (
							<SectionTitle
								key={`kind ${type}`}
								title={HEADINGS.get(type) ?? type}
								name={type}
								collapsed={model.isCollapsed(type)}
								onToggle={() => {
									model.toggleKind(type);
								}}
							>
								<span className="mji-count">
									{sizes.has(type)
										? `${String(count)} · ${formatBytes(sizes.get(type) ?? 0)}`
										: String(count)}
								</span>
							</SectionTitle>
						),
						!model.isCollapsed(type) && (
							<AssetRow
								key={key}
								model={model}
								entry={entry}
								selected={entry === selected}
								version={model.catalog.version}
							/>
						),
					];
				})}
			</div>
			<Preview model={model} entry={selected} />
		</div>
	);
});
