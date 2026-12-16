import { describe, expect, it } from "vitest";
import { BottomPanels } from "../../src/ui/panels/bottomPanels.ts";

describe("BottomPanels", () => {
	function strip() {
		let changes = 0;
		const panels = new BottomPanels<"profiler" | "events">();
		panels.subscribe(() => changes++);
		return { panels, changes: () => changes };
	}

	it("shows one panel at a time", () => {
		const { panels } = strip();
		expect(panels.current).toBeNull();
		panels.show("profiler");
		expect(panels.current).toBe("profiler");
		panels.show("events");
		expect(panels.isShowing("events")).toBe(true);
		expect(panels.isShowing("profiler")).toBe(false);
		panels.show(null);
		expect(panels.current).toBeNull();
	});

	it("toggles a panel, and hides only the one asked to hide", () => {
		const { panels, changes } = strip();
		panels.toggle("profiler");
		expect(panels.current).toBe("profiler");
		panels.toggle("profiler");
		expect(panels.current).toBeNull();
		panels.toggle("events", true);
		// the profiler is not showing: there is nothing of its to hide
		panels.toggle("profiler", false);
		expect(panels.current).toBe("events");
		expect(changes()).toBe(3);
		panels.toggle("events", false);
		expect(panels.current).toBeNull();
	});

	it("tells each time a panel is shown, the one showing too: it is drawn again", () => {
		const { panels, changes } = strip();
		panels.show("events");
		expect(changes()).toBe(1);
		panels.show("events");
		expect(changes()).toBe(2);
		panels.show("profiler");
		expect(changes()).toBe(3);
	});

	it("takes room only while a panel shows, more on a narrow screen", () => {
		const { panels } = strip();
		expect(panels.height(false)).toBe(0);
		expect(panels.height(true)).toBe(0);
		panels.show("events");
		expect(panels.height(false)).toBeGreaterThan(0);
		expect(panels.height(true)).toBeGreaterThan(panels.height(false));
	});
});
