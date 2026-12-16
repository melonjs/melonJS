import { afterEach, describe, expect, it, vi } from "vitest";
import { popoutStorage, popoutsKey } from "../../src/reload/popoutStore.ts";
import {
	type PopoutPlace,
	type PopoutStorage,
	Popouts,
	popoutName,
} from "../../src/ui/popout/popouts.ts";
import { wait } from "../helpers/dom.ts";

/**
 * The windows panes are moved to, on their own: with no inspector and no
 * game, and nothing drawn in them.
 */
describe("Popouts", () => {
	let made: Popouts[] = [];
	const make = (options: ConstructorParameters<typeof Popouts>[0] = {}) => {
		const popouts = new Popouts(options);
		made.push(popouts);
		return popouts;
	};
	// a storage that keeps what it is given, to read back
	const memory = (
		kept: Partial<Record<string, PopoutPlace>> = {},
	): PopoutStorage & { kept: Partial<Record<string, PopoutPlace>> } => {
		const storage = {
			kept,
			load: () => ({ ...storage.kept }),
			save: (places: Partial<Record<string, PopoutPlace>>) => {
				storage.kept = { ...places };
			},
		};
		return storage;
	};

	afterEach(() => {
		for (const popouts of made) {
			popouts.destroy();
		}
		made = [];
		vi.restoreAllMocks();
		localStorage.removeItem(popoutsKey());
	});

	it("opens a window for a pane, ready to be drawn in, and closes it", () => {
		const popouts = make();
		popouts.show();
		let told = 0;
		popouts.subscribe(() => told++);
		expect(popouts.popOut("scene")).toBe(true);
		expect(told).toBe(1);
		expect(popouts.out).toEqual(["scene"]);
		expect(popouts.isOut("scene")).toBe(true);
		const view = popouts.windowOf("scene") as Window;
		expect(view.closed).toBe(false);
		expect(view.name).toBe(popoutName("scene"));
		// the style sheet, and the root class it applies under
		expect(view.document.title).toContain("Scene");
		expect(view.document.getElementById("mji-style")).not.toBeNull();
		expect(view.document.body.className).toBe("mji mji-popout");
		// asked again, it is the same window
		expect(popouts.popOut("scene")).toBe(true);
		expect(popouts.windowOf("scene")).toBe(view);
		popouts.dock("scene");
		expect(popouts.out).toEqual([]);
		expect(popouts.windowOf("scene")).toBeNull();
		expect(view.closed).toBe(true);
		// docking what is docked changes nothing
		told = 0;
		popouts.dock("scene");
		expect(told).toBe(0);
	});

	it("puts the pane back when its window is closed", async () => {
		const popouts = make();
		popouts.show();
		popouts.popOut("events");
		popouts.windowOf("events")?.close();
		await wait(100);
		expect(popouts.out).toEqual([]);
		expect(popouts.wanted).toEqual([]);
	});

	it("notices a window that closed without telling", () => {
		const popouts = make();
		popouts.show();
		popouts.popOut("assets");
		const view = popouts.windowOf("assets") as Window;
		// as a window whose `pagehide` was never heard
		Object.defineProperty(view, "closed", { value: true });
		popouts.sweep();
		expect(popouts.out).toEqual([]);
	});

	it("leaves the pane docked when the browser gives no window, and says why", () => {
		const popouts = make();
		popouts.show();
		const open = vi.spyOn(window, "open").mockReturnValue(null);
		expect(popouts.popOut("inspector")).toBe(false);
		expect(popouts.out).toEqual([]);
		expect(popouts.wanted).toEqual([]);
		expect(popouts.problem).toContain("Allow pop-ups");
		expect(popouts.problem).toContain("Inspector");
		// one that throws, as a sandboxed frame may
		open.mockImplementation(() => {
			throw new DOMException("no", "SecurityError");
		});
		expect(popouts.popOut("inspector")).toBe(false);
		open.mockRestore();
		// the next one that opens clears what was said
		expect(popouts.popOut("inspector")).toBe(true);
		expect(popouts.problem).toBeNull();
	});

	it("opens nothing while the inspector is hidden, or where it is told not to", () => {
		let refusal: string | null = null;
		const popouts = make({ refusal: () => refusal });
		expect(popouts.popOut("scene")).toBe(false);
		popouts.show();
		refusal = "No room here.";
		expect(popouts.popOut("scene")).toBe(false);
		expect(popouts.problem).toBe("No room here.");
		refusal = null;
		expect(popouts.popOut("scene")).toBe(true);
	});

	it("closes its windows while the inspector is hidden, and opens them again with it", () => {
		const popouts = make();
		popouts.show();
		popouts.popOut("scene");
		popouts.popOut("profiler");
		const first = popouts.windowOf("scene") as Window;
		popouts.hide();
		expect(first.closed).toBe(true);
		expect(popouts.out).toEqual([]);
		// still to be out
		expect(popouts.wanted).toEqual(["scene", "profiler"]);
		popouts.show();
		expect(popouts.out).toEqual(["scene", "profiler"]);
		// one the browser gives no window for goes back to its dock
		popouts.hide();
		vi.spyOn(window, "open").mockReturnValue(null);
		popouts.show();
		expect(popouts.out).toEqual([]);
		expect(popouts.wanted).toEqual([]);
	});

	it("moves out again what was out before the page was loaded, and nothing unknown", () => {
		const popouts = make({
			wanted: ["events", "nonsense" as "scene"],
		});
		expect(popouts.out).toEqual([]);
		expect(popouts.wanted).toEqual(["events"]);
		popouts.show();
		expect(popouts.out).toEqual(["events"]);
	});

	it("tells what has to listen to a window, and stops it when the window goes", () => {
		const heard: string[] = [];
		const popouts = make({
			onWindow: (view) => {
				heard.push(`on ${view.name}`);
				return () => heard.push("off");
			},
		});
		popouts.show();
		popouts.popOut("actions");
		expect(heard).toEqual([`on ${popoutName("actions")}`]);
		popouts.dock("actions");
		expect(heard).toHaveLength(2);
	});

	it("remembers where a window was, and opens it there again", () => {
		const storage = memory();
		const popouts = make({ storage });
		popouts.show();
		popouts.popOut("scene");
		const view = popouts.windowOf("scene") as Window;
		const size = { width: view.innerWidth, height: view.innerHeight };
		expect(size.width).toBeGreaterThan(0);
		popouts.dock("scene");
		expect(storage.kept.scene).toMatchObject(size);
		// asked for with the place that was kept
		const open = vi.spyOn(window, "open");
		storage.kept = { scene: { x: 40, y: 50, width: 420, height: 300 } };
		const again = make({ storage });
		again.show();
		again.popOut("scene");
		const features = String(open.mock.calls.at(-1)?.[2]);
		for (const part of ["width=420", "height=300", "left=40", "top=50"]) {
			expect(features).toContain(part);
		}
	});

	it("keeps the places for the page, and reads back only what is a place", () => {
		expect(popoutsKey()).toContain(location.pathname);
		const stored = popoutStorage();
		expect(stored.load()).toEqual({});
		stored.save({ events: { x: 1, y: 2, width: 300, height: 200 } });
		expect(stored.load()).toEqual({
			events: { x: 1, y: 2, width: 300, height: 200 },
		});
		localStorage.setItem(
			popoutsKey(),
			JSON.stringify({
				scene: { x: 1, y: 2, width: 0, height: 200 },
				assets: { x: "1", y: 2, width: 300, height: 200 },
				inspector: "text",
				nonsense: { x: 1, y: 2, width: 300, height: 200 },
				events: { x: 5, y: 6, width: 300, height: 200, more: true },
			}),
		);
		expect(stored.load()).toEqual({
			events: { x: 5, y: 6, width: 300, height: 200 },
		});
		localStorage.setItem(popoutsKey(), "{not json");
		expect(stored.load()).toEqual({});
	});

	describe("when the page goes away", () => {
		it("closes its windows at once unless they are to be found again", () => {
			const popouts = make();
			popouts.show();
			popouts.popOut("scene");
			const view = popouts.windowOf("scene") as Window;
			popouts.leave();
			expect(view.closed).toBe(true);
		});

		it("leaves a window for the next load of the page, which takes it over", async () => {
			const before = make({ linger: true, lingerFor: 300 });
			before.show();
			before.popOut("events");
			const view = before.windowOf("events") as Window;
			view.document.body.append("what the load before drew");
			before.leave();
			expect(view.closed).toBe(false);
			// the page, loaded again: the pane was out, and its window is there
			const after = make({ wanted: ["events"], linger: true });
			after.show();
			expect(after.windowOf("events")).toBe(view);
			expect(view.document.body.textContent).toBe("");
			// it is this load's now: the clock of the leaving does not close it
			await wait(500);
			expect(view.closed).toBe(false);
			expect(after.out).toEqual(["events"]);
			// and closing it docks the pane here
			view.close();
			await wait(100);
			expect(after.out).toEqual([]);
		});

		it("has a window nobody came back for close itself", async () => {
			const popouts = make({ linger: true, lingerFor: 150 });
			popouts.show();
			popouts.popOut("assets");
			const view = popouts.windowOf("assets") as Window;
			popouts.leave();
			expect(view.closed).toBe(false);
			await wait(500);
			expect(view.closed).toBe(true);
		});
	});
});
