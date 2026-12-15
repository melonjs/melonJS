import { setPressed } from "../widgets/button.ts";
import { el } from "../widgets/dom.ts";

/** one tab of a dock: its name, and what it shows */
export interface DockTab {
	label: string;
	body: HTMLElement;
}

/**
 * A dock that holds several panels behind tabs, one showing at a time, as
 * editors stack theirs (a scene tree and a file browser on one side). It
 * shows and hides what it is given; it knows nothing of what is in them.
 */
export class TabbedDock {
	readonly element: HTMLElement;
	private readonly tabs: DockTab[];
	private readonly buttons: HTMLButtonElement[];
	private readonly onShow: (label: string) => void;
	private current = 0;

	/**
	 * @param className - the class of the dock, which places it
	 * @param tabs - the panels, the first showing
	 * @param onShow - called with the name of a panel when it is brought forward
	 */
	constructor(
		className: string,
		tabs: DockTab[],
		onShow: (label: string) => void = () => undefined,
	) {
		this.tabs = tabs;
		this.onShow = onShow;
		this.element = el("div", `mji-dock ${className}`);
		const strip = el("div", "mji-tabs");
		this.buttons = tabs.map((tab, index) => {
			const button = el("button", "mji-tab", tab.label);
			button.type = "button";
			button.addEventListener("click", () => {
				this.show(index);
				button.blur();
			});
			strip.append(button);
			return button;
		});
		this.element.append(strip, ...tabs.map((tab) => tab.body));
		this.apply();
	}

	/** the name of the panel that shows */
	get active(): string {
		return this.tabs[this.current].label;
	}

	/**
	 * Bring a panel forward.
	 * @param tab - its place among the tabs, or its name
	 */
	show(tab: number | string): void {
		const index =
			typeof tab === "number"
				? tab
				: this.tabs.findIndex((candidate) => candidate.label === tab);
		if (index < 0 || index >= this.tabs.length || index === this.current) {
			return;
		}
		this.current = index;
		this.apply();
		this.onShow(this.active);
	}

	private apply(): void {
		this.tabs.forEach((tab, index) => {
			tab.body.hidden = index !== this.current;
			setPressed(this.buttons[index], index === this.current);
		});
	}
}
