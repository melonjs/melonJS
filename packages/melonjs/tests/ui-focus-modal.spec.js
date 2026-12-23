import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	event,
	input,
	UIBaseElement,
	UIPanel,
	UITextButton,
	video,
} from "../src/index.js";

// A popup over a menu: the arrows used to walk the focus from the popup's
// button to the menu's, which is hidden behind it.

let app;
const added = [];

const add = (parent, child) => {
	parent.addChild(child);
	if (parent === app.world) {
		added.push(child);
	}
	return child;
};

const button = (parent, x, y) => {
	return add(
		parent,
		new UITextButton(x, y, { text: "ok", width: 100, height: 40 }),
	);
};

const press = (code) => {
	event.emit(event.KEYDOWN, undefined, code);
	event.emit(event.KEYUP, undefined, code);
};

describe("UI: a modal panel keeps the focus", () => {
	beforeAll(async () => {
		boot();
		app = new Application(800, 600, {
			parent: "screen",
			renderer: video.CANVAS,
		});
		await app.init();
	});

	afterEach(() => {
		UIBaseElement.focusOwner?.blur();
		for (const child of added.splice(0)) {
			app.world.removeChildNow(child);
		}
	});

	const setup = (modal) => {
		const behind = button(app.world, 350, 500);
		const veil = add(
			app.world,
			new UIPanel(0, 0, { width: 800, height: 600, modal }),
		);
		const card = add(veil, new UIPanel(200, 100, { width: 400, height: 300 }));
		const top = button(card, 150, 40);
		const bottom = button(card, 150, 200);
		return { behind, veil, top, bottom };
	};

	it("the arrows move among its own widgets, at any depth", () => {
		const { top, bottom } = setup(true);
		top.focus();
		press(input.KEY.DOWN);
		expect(UIBaseElement.focusOwner).toBe(bottom);
		press(input.KEY.UP);
		expect(UIBaseElement.focusOwner).toBe(top);
	});

	it("and never reach a widget behind it", () => {
		const { bottom } = setup(true);
		bottom.focus();
		press(input.KEY.DOWN);
		expect(UIBaseElement.focusOwner).toBe(bottom);
	});

	it("nor when the widget that has the focus is disabled", () => {
		const { behind, top, bottom } = setup(true);
		top.focus();
		// the only one left is the other way: the first of the panel, not
		// the first of the screen
		bottom.enabled = true;
		top.enabled = false;
		press(input.KEY.UP);
		expect(UIBaseElement.focusOwner).toBe(bottom);
		// none is left: the focus waits
		bottom.enabled = false;
		press(input.KEY.DOWN);
		expect(UIBaseElement.focusOwner).toBe(bottom);
		top.enabled = true;
		press(input.KEY.UP);
		expect(UIBaseElement.focusOwner).toBe(top);
		expect(behind.enabled).toBe(true);
	});

	it("a panel that is not modal lets them out", () => {
		const { behind, bottom } = setup(false);
		bottom.focus();
		press(input.KEY.DOWN);
		expect(UIBaseElement.focusOwner).toBe(behind);
	});

	it("the setting can be changed on the panel", () => {
		const { behind, veil, bottom } = setup(true);
		expect(veil.modal).toBe(true);
		veil.modal = false;
		bottom.focus();
		press(input.KEY.DOWN);
		expect(UIBaseElement.focusOwner).toBe(behind);
	});
});
