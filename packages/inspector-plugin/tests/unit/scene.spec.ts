import { Container, Renderable } from "melonjs";
import { describe, expect, it } from "vitest";
import { Selection, WatchList } from "../../src/index.ts";
import { ClickCycle } from "../../src/scene/clickCycle.ts";
import { ConsoleHandle } from "../../src/scene/consoleHandle.ts";
import {
	classOf,
	detailOf,
	kindOf,
	labelOf,
	nameOf,
	parentOf,
} from "../../src/scene/nodeKind.ts";
import { Visibility } from "../../src/scene/visibility.ts";

const thing = (name = ""): Renderable => {
	const renderable = new Renderable(0, 0, 4, 4);
	renderable.name = name;
	return renderable;
};

describe("Selection", () => {
	it("tells its listeners when the selection changes, and only then", () => {
		const selection = new Selection();
		const told: (Renderable | null)[] = [];
		const stop = selection.onChange((target) => told.push(target));
		const a = thing("a");
		const b = thing("b");
		expect(selection.target).toBeNull();
		selection.set(a);
		selection.set(a);
		selection.set(b);
		selection.set(null);
		selection.set(null);
		expect(told).toEqual([a, b, null]);
		stop();
		selection.set(a);
		expect(told).toHaveLength(3);
		expect(selection.target).toBe(a);
	});

	it("drops the selection and its listeners when destroyed", () => {
		const selection = new Selection();
		let told = 0;
		selection.onChange(() => told++);
		selection.set(thing());
		selection.destroy();
		expect(selection.target).toBeNull();
		selection.set(thing());
		expect(told).toBe(1);
	});
});

describe("WatchList", () => {
	const health = { label: "health", get: () => 3 };
	const speed = { label: "speed", get: () => 7 };

	it("keeps each property of each renderable once, in the order added", () => {
		const watches = new WatchList();
		const a = thing("a");
		const b = thing("b");
		watches.add(a, "Fields", health);
		watches.add(a, "Fields", health);
		watches.add(b, "Fields", health);
		// the same label in another section is another value
		watches.add(a, "Game", health);
		watches.add(a, "Fields", speed);
		expect(
			watches.entries.map((watch) => [
				watch.target.name,
				watch.group,
				watch.property.label,
			]),
		).toEqual([
			["a", "Fields", "health"],
			["b", "Fields", "health"],
			["a", "Game", "health"],
			["a", "Fields", "speed"],
		]);
		expect(watches.has(a, "Fields", "health")).toBe(true);
		expect(watches.has(b, "Fields", "speed")).toBe(false);
	});

	it("removes, toggles and clears, telling its listeners of each change", () => {
		const watches = new WatchList();
		const a = thing("a");
		let changes = 0;
		const stop = watches.onChange(() => changes++);
		watches.toggle(a, "Fields", health);
		expect(watches.has(a, "Fields", "health")).toBe(true);
		watches.toggle(a, "Fields", health);
		expect(watches.entries).toEqual([]);
		expect(changes).toBe(2);
		// nothing changed: nothing is told
		watches.remove(a, "Fields", "health");
		watches.clear();
		expect(changes).toBe(2);
		watches.add(a, "Fields", health);
		watches.add(a, "Fields", speed);
		watches.clear();
		expect(watches.entries).toEqual([]);
		expect(changes).toBe(5);
		stop();
		watches.add(a, "Fields", health);
		expect(changes).toBe(5);
	});
});

describe("Visibility", () => {
	it("hides a renderable on no visibility layer, and shows it as it was", () => {
		let changes = 0;
		const visibility = new Visibility(() => changes++);
		const a = thing("a");
		a.visibilityLayer = 4;
		visibility.hide(a);
		visibility.hide(a);
		expect(a.visibilityLayer).toBe(0);
		expect(visibility.isHidden(a)).toBe(true);
		expect(visibility.count).toBe(1);
		expect(changes).toBe(1);
		visibility.show(a);
		expect(a.visibilityLayer).toBe(4);
		expect(visibility.isHidden(a)).toBe(false);
		// one it did not hide is not its to show
		const off = thing("off");
		off.visibilityLayer = 0;
		visibility.show(off);
		expect(off.visibilityLayer).toBe(0);
		expect(visibility.isHidden(off)).toBe(false);
		expect(changes).toBe(2);
	});

	it("toggles, and shows everything at once", () => {
		let changes = 0;
		const visibility = new Visibility(() => changes++);
		const a = thing("a");
		const b = thing("b");
		b.visibilityLayer = 2;
		visibility.toggle(a);
		visibility.toggle(b);
		expect(visibility.count).toBe(2);
		visibility.toggle(a);
		expect(visibility.isHidden(a)).toBe(false);
		visibility.hide(a);
		visibility.showAll();
		expect([a.visibilityLayer, b.visibilityLayer]).toEqual([1, 2]);
		expect(visibility.count).toBe(0);
		const before = changes;
		visibility.showAll();
		expect(changes).toBe(before);
	});
});

describe("ClickCycle", () => {
	const top = thing("top");
	const middle = thing("middle");
	const bottom = thing("bottom");
	const hits = [top, middle, bottom];

	it("selects the one on top, then goes one deeper at each click on the spot", () => {
		const clicks = new ClickCycle();
		expect(clicks.next(hits, null, 10, 10)).toBe(top);
		expect(clicks.next(hits, top, 10, 10)).toBe(middle);
		// a pixel or two away is the same spot
		expect(clicks.next(hits, middle, 12, 11)).toBe(bottom);
		// after the last, nothing, then round to the top again
		expect(clicks.next(hits, bottom, 12, 11)).toBeNull();
		expect(clicks.next(hits, null, 12, 11)).toBe(top);
	});

	it("lets go of the only thing there at a second click", () => {
		const clicks = new ClickCycle();
		expect(clicks.next([top], null, 10, 10)).toBe(top);
		expect(clicks.next([top], top, 10, 10)).toBeNull();
		expect(clicks.next([top], null, 10, 10)).toBe(top);
	});

	it("starts from the top again at another spot, or from another selection", () => {
		const clicks = new ClickCycle();
		clicks.next(hits, null, 10, 10);
		expect(clicks.next(hits, top, 50, 10)).toBe(top);
		// what is selected is not under the click: the one on top
		expect(clicks.next(hits, thing("elsewhere"), 50, 10)).toBe(top);
		expect(clicks.next(hits, null, 50, 10)).toBe(top);
	});

	it("selects nothing where there is nothing", () => {
		const clicks = new ClickCycle();
		expect(clicks.next([], top, 10, 10)).toBeNull();
		// the spot is remembered all the same
		expect(clicks.next(hits, top, 10, 10)).toBe(middle);
	});
});

describe("ConsoleHandle", () => {
	const globals = globalThis as Record<string, unknown>;

	it("keeps the selection in a global, and removes it", () => {
		const handle = new ConsoleHandle("$picked");
		expect(handle.name).toBe("$picked");
		expect(globals.$picked).toBeNull();
		const a = thing("a");
		handle.set(a);
		expect(globals.$picked).toBe(a);
		handle.set(null);
		expect(globals.$picked).toBeNull();
		handle.release();
		expect("$picked" in globalThis).toBe(false);
	});

	it("leaves alone a name the page already uses, and makes none when told", () => {
		globals.$taken = "the page's";
		const handle = new ConsoleHandle("$taken");
		expect(handle.name).toBeNull();
		handle.set(thing());
		handle.release();
		expect(globals.$taken).toBe("the page's");
		delete globals.$taken;
		const none = new ConsoleHandle(false);
		expect(none.name).toBeNull();
		none.set(thing());
		none.release();
	});
});

describe("what a node is called", () => {
	it("goes by its name, else by its class", () => {
		expect(labelOf(thing("hero"))).toBe("hero");
		expect(labelOf(thing())).toBe("Renderable");
		expect(classOf(thing("hero"))).toBe("Renderable");
		// a name is not always a string
		const odd = thing();
		(odd as { name: unknown }).name = undefined;
		expect(nameOf(odd)).toBe("");
		expect(labelOf(odd)).toBe("Renderable");
	});

	it("pictures a container and a renderable differently", () => {
		const container = new Container(0, 0, 10, 10);
		expect(kindOf(container)).not.toEqual(kindOf(thing()));
		expect(kindOf(container).tone).toBe("node");
	});

	it("finds the container a renderable is in", () => {
		const container = new Container(0, 0, 10, 10);
		const child = thing("child");
		container.addChild(child);
		expect(parentOf(child)).toBe(container);
		expect(parentOf(container)).toBeUndefined();
	});

	it("tells unnamed nodes apart by what a level gave them", () => {
		expect(detailOf(thing())).toBe("");
		const placed = Object.assign(thing(), { class: "Spike", id: 12 });
		expect(detailOf(placed)).toBe("Spike #12");
		// an LDtk iid is no number: left out
		expect(detailOf(Object.assign(thing(), { id: "f80e" }))).toBe("");
	});
});
