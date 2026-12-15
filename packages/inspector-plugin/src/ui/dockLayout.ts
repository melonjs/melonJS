import { el } from "./dom.ts";

/** a dock, by the side of the window it is on */
export type DockSide = "scene" | "inspector";

/** the narrowest and the widest a dock goes, in CSS pixels */
const MIN_WIDTH = 180;
const MAX_WIDTH = 640;
/** where the layout is kept from one visit to the next */
const STORAGE_KEY = "melonjs-inspector-layout";

interface DockState {
	width: number;
	collapsed: boolean;
}

type Layout = Record<DockSide, DockState>;

/**
 * How wide the two docks are, and whether each is showing: dragged from the
 * edge between a dock and the game, hidden and shown from the toolbar, and
 * remembered. It sets the widths the style sheet reads, and tells its owner
 * when the room left for the game has changed.
 */
export class DockLayout {
	private readonly root: HTMLElement;
	private readonly docks: Record<DockSide, HTMLElement>;
	private readonly handles: Record<DockSide, HTMLElement>;
	private readonly onChange: () => void;
	private readonly layout: Layout;
	private dragging: { side: DockSide; pointerId: number } | null = null;

	/**
	 * @param root - the inspector's root element, which carries the widths
	 * @param docks - the two docks
	 * @param defaults - their widths when nothing was remembered
	 * @param onChange - called when a dock was resized, hidden or shown
	 */
	constructor(
		root: HTMLElement,
		docks: Record<DockSide, HTMLElement>,
		defaults: Record<DockSide, number>,
		onChange: () => void,
	) {
		this.root = root;
		this.docks = docks;
		this.onChange = onChange;
		this.layout = {
			scene: { width: defaults.scene, collapsed: false },
			inspector: { width: defaults.inspector, collapsed: false },
		};
		this.restore();
		this.handles = {
			scene: this.handle("scene"),
			inspector: this.handle("inspector"),
		};
		root.append(this.handles.scene, this.handles.inspector);
		this.apply();
	}

	/** the room each dock takes now, in CSS pixels: none when it is hidden */
	widths(): Record<DockSide, number> {
		return {
			scene: this.layout.scene.collapsed ? 0 : this.layout.scene.width,
			inspector: this.layout.inspector.collapsed
				? 0
				: this.layout.inspector.width,
		};
	}

	/**
	 * Whether a dock is showing.
	 * @param side - the dock
	 */
	isShowing(side: DockSide): boolean {
		return !this.layout[side].collapsed;
	}

	/**
	 * Hide a dock that is showing, show one that is hidden.
	 * @param side - the dock
	 */
	toggle(side: DockSide): void {
		this.layout[side].collapsed = !this.layout[side].collapsed;
		this.changed();
	}

	private handle(side: DockSide): HTMLElement {
		const handle = el("div", `mji-resize mji-resize-${side}`);
		handle.title = "Drag to resize";
		handle.addEventListener("pointerdown", (event) => {
			this.dragging = { side, pointerId: event.pointerId };
			try {
				handle.setPointerCapture(event.pointerId);
			} catch {
				// not a pointer the browser can capture
			}
			event.preventDefault();
		});
		handle.addEventListener("pointermove", (event) => {
			if (this.dragging?.pointerId !== event.pointerId) {
				return;
			}
			// the scene dock is measured from the left, the other from the right
			const width =
				side === "scene"
					? event.clientX
					: globalThis.innerWidth - event.clientX;
			this.layout[side].width = Math.min(
				Math.max(width, MIN_WIDTH),
				Math.min(MAX_WIDTH, globalThis.innerWidth * 0.45),
			);
			this.changed();
		});
		const release = (event: PointerEvent): void => {
			if (this.dragging?.pointerId === event.pointerId) {
				this.dragging = null;
			}
		};
		handle.addEventListener("pointerup", release);
		handle.addEventListener("pointercancel", release);
		return handle;
	}

	private changed(): void {
		this.apply();
		this.save();
		this.onChange();
	}

	// the widths the style sheet lays the docks, the bars and the gizmo out by
	private apply(): void {
		const widths = this.widths();
		this.root.style.setProperty(
			"--mji-scene-width",
			`${String(widths.scene)}px`,
		);
		this.root.style.setProperty(
			"--mji-inspector-width",
			`${String(widths.inspector)}px`,
		);
		for (const side of ["scene", "inspector"] as const) {
			const collapsed = this.layout[side].collapsed;
			this.docks[side].hidden = collapsed;
			this.handles[side].hidden = collapsed;
		}
	}

	private save(): void {
		try {
			globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.layout));
		} catch {
			// no storage here: the layout lasts as long as the page
		}
	}

	private restore(): void {
		try {
			const saved: unknown = JSON.parse(
				globalThis.localStorage.getItem(STORAGE_KEY) ?? "null",
			);
			if (typeof saved !== "object" || saved === null) {
				return;
			}
			for (const side of ["scene", "inspector"] as const) {
				const state = (saved as Partial<Record<DockSide, Partial<DockState>>>)[
					side
				];
				if (typeof state?.width === "number") {
					this.layout[side].width = Math.min(
						Math.max(state.width, MIN_WIDTH),
						MAX_WIDTH,
					);
				}
				if (typeof state?.collapsed === "boolean") {
					this.layout[side].collapsed = state.collapsed;
				}
			}
		} catch {
			// nothing remembered, or nothing readable: the defaults stand
		}
	}
}
