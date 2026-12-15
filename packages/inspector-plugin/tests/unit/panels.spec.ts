import { describe, expect, it } from "vitest";
import {
	type BottomPanel,
	BottomPanels,
} from "../../src/ui/panels/bottomPanels.ts";

// a panel that only says what was asked of it
function panel(): BottomPanel & { renders: number } {
	const state = {
		showing: false,
		renders: 0,
		setShowing(show: boolean) {
			state.showing = show;
		},
		render() {
			state.renders++;
		},
	};
	return state;
}

describe("BottomPanels", () => {
	function strip() {
		const profiler = panel();
		const events = panel();
		let changes = 0;
		const panels = new BottomPanels({ profiler, events }, () => changes++);
		return { profiler, events, panels, changes: () => changes };
	}

	it("shows one panel at a time", () => {
		const { profiler, events, panels } = strip();
		expect(panels.current).toBeNull();
		panels.show("profiler");
		expect(panels.current).toBe("profiler");
		panels.show("events");
		expect([profiler.showing, events.showing]).toEqual([false, true]);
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

	it("tells of a change, unless asked not to", () => {
		const { panels, changes } = strip();
		panels.show("events", true);
		expect(panels.current).toBe("events");
		expect(changes()).toBe(0);
		panels.show("profiler");
		expect(changes()).toBe(1);
	});

	it("takes room only while a panel shows, more on a narrow screen", () => {
		const { panels } = strip();
		expect(panels.height(false)).toBe(0);
		expect(panels.height(true)).toBe(0);
		panels.show("events");
		expect(panels.height(false)).toBeGreaterThan(0);
		expect(panels.height(true)).toBeGreaterThan(panels.height(false));
	});

	it("draws its panels again when asked", () => {
		const { profiler, events, panels } = strip();
		panels.render();
		expect([profiler.renders, events.renders]).toEqual([1, 1]);
	});
});
