const SVG = "http://www.w3.org/2000/svg";

/** a light's icon at a scale of 1: its disc, its rays, the selection ring */
const DISC = 5;
const RAY_FROM = 7.5;
const RAY_TO = 11;
const RAYS = 8;
const RING = 15;

/**
 * An element of an SVG drawing, with its attributes.
 * @param tag - the element
 * @param attributes - its attributes
 * @returns the element
 */
export function svg<K extends keyof SVGElementTagNameMap>(
	tag: K,
	attributes: Record<string, string | number>,
): SVGElementTagNameMap[K] {
	const node = document.createElementNS(SVG, tag);
	for (const [name, value] of Object.entries(attributes)) {
		node.setAttribute(name, String(value));
	}
	return node;
}

/** how a light's icon is drawn */
export interface LightGlyphOptions {
	/** its colour, as CSS */
	color: string;
	/** its tooltip */
	title: string;
	/** whether it is the selection, which rings it */
	selected: boolean;
	/** how big it is drawn, 1 being its size on the screen */
	scale: number;
	/** what is drawn under it: a spot's tick, a sun's ray */
	under?: SVGElement[];
}

/**
 * A light's icon, as the scene and the orientation gizmo both draw it: a
 * disc in its colour with eight rays, and a ring around it when it is the
 * selection. Its strokes are the theme's (`.mji-light`).
 * @param x - its middle
 * @param y - its middle
 * @param options - how it is drawn
 * @returns the icon
 */
export function lightGlyph(
	x: number,
	y: number,
	options: LightGlyphOptions,
): SVGGElement {
	const { color, title, selected, scale, under = [] } = options;
	const group = svg("g", {});
	group.classList.add("mji-light");
	if (selected) {
		group.classList.add("mji-light-selected");
	}
	group.append(...under);
	for (let i = 0; i < RAYS; i++) {
		const angle = (i / RAYS) * Math.PI * 2;
		const cos = Math.cos(angle);
		const sin = Math.sin(angle);
		group.append(
			svg("line", {
				x1: x + cos * RAY_FROM * scale,
				y1: y + sin * RAY_FROM * scale,
				x2: x + cos * RAY_TO * scale,
				y2: y + sin * RAY_TO * scale,
				stroke: color,
			}),
		);
	}
	const disc = svg("circle", { cx: x, cy: y, r: DISC * scale, fill: color });
	disc.classList.add("mji-light-disc");
	group.append(disc);
	if (selected) {
		const ring = svg("circle", { cx: x, cy: y, r: RING * scale });
		ring.classList.add("mji-light-ring");
		group.append(ring);
	}
	const tooltip = svg("title", {});
	tooltip.textContent = title;
	group.append(tooltip);
	return group;
}
