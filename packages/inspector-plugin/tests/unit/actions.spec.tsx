import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ActionList } from "../../src/index.ts";
import { ActionRunner } from "../../src/ui/docks/actionRunner.ts";
import { ActionsPanel } from "../../src/ui/docks/actionsPanel.tsx";
import { wait } from "../helpers/dom.ts";
import { type Mounted, mount } from "../helpers/mount.ts";

describe("ActionList", () => {
	let actions: ActionList;
	let changes: number;

	beforeEach(() => {
		actions = new ActionList();
		changes = 0;
		actions.onChange(() => changes++);
	});

	it("keeps the actions in the order they were added, each under its heading", () => {
		actions.add("Give 100 coins", () => undefined);
		actions.add("Skip to level 3", () => undefined, "Levels");
		expect(
			actions.entries.map((action) => [action.label, action.group]),
		).toEqual([
			["Give 100 coins", ""],
			["Skip to level 3", "Levels"],
		]);
		expect(changes).toBe(2);
	});

	it("replaces an action of the same label, in its place", async () => {
		let coins = 0;
		actions.add("Coins", () => {
			coins += 1;
		});
		actions.add("Other", () => undefined);
		actions.add("Coins", () => {
			coins += 100;
		});
		expect(actions.entries.map((action) => action.label)).toEqual([
			"Coins",
			"Other",
		]);
		await actions.run("Coins");
		expect(coins).toBe(100);
	});

	it("removes one by its label, and says whether there was one", () => {
		actions.add("Coins", () => undefined);
		expect(actions.remove("Coins")).toBe(true);
		expect(actions.remove("Coins")).toBe(false);
		expect(actions.entries).toEqual([]);
		expect(changes).toBe(2);
	});

	it("runs an action at once, and says it ran", async () => {
		let coins = 0;
		actions.add("Coins", () => {
			coins += 100;
		});
		const running = actions.run("Coins");
		// done by the time the call returns: a click sees its effect
		expect(coins).toBe(100);
		expect(await running).toEqual({ ran: true, error: null });
	});

	it("reports an action that throws, and does not throw itself", async () => {
		actions.add("Boom", () => {
			throw new Error("no such level");
		});
		actions.add("Text", () => {
			// eslint-disable-next-line @typescript-eslint/only-throw-error
			throw "just text";
		});
		expect(await actions.run("Boom")).toEqual({
			ran: false,
			error: "no such level",
		});
		expect(await actions.run("Text")).toEqual({
			ran: false,
			error: "just text",
		});
	});

	it("waits for an action that returns a promise, and reports its rejection", async () => {
		let done = false;
		actions.add("Load", async () => {
			await wait(20);
			done = true;
		});
		actions.add("Fail", () => Promise.reject(new TypeError("offline")));
		expect(await actions.run("Load")).toEqual({ ran: true, error: null });
		expect(done).toBe(true);
		expect(await actions.run("Fail")).toEqual({
			ran: false,
			error: "offline",
		});
	});

	it("says so when asked for an action there is none of", async () => {
		expect(await actions.run("Nothing")).toEqual({
			ran: false,
			error: 'There is no action "Nothing".',
		});
	});
});

/**
 * The Actions panel on its own: given a list of actions, with no plugin and
 * no game around it.
 */
describe("ActionsPanel", () => {
	let actions: ActionList;
	let runner: ActionRunner;
	let panel: Mounted;
	let ran: number;

	const buttons = (): HTMLButtonElement[] =>
		Array.from(panel.element.querySelectorAll("button"));
	const press = async (label: string): Promise<void> => {
		buttons()
			.find((button) => button.textContent === label)
			?.click();
		// what became of it is known a turn later
		await wait(0);
	};

	beforeEach(() => {
		actions = new ActionList();
		ran = 0;
		runner = new ActionRunner({ actions, onRan: () => ran++ });
		panel = mount(<ActionsPanel runner={runner} />);
	});
	afterEach(() => {
		runner.destroy();
		panel.unmount();
	});

	it("says how to add one while there is none", () => {
		expect(panel.element.querySelector(".mji-empty")?.textContent).toContain(
			"inspector.addAction(",
		);
		actions.add("Coins", () => undefined);
		expect(panel.element.querySelector(".mji-empty")).toBeNull();
		actions.remove("Coins");
		expect(panel.element.querySelector(".mji-empty")).not.toBeNull();
	});

	it("lists a button for each, those without a heading first", () => {
		actions.add("Skip to level 3", () => undefined, "Levels");
		actions.add("Give 100 coins", () => undefined);
		actions.add("Back to level 1", () => undefined, "Levels");
		expect(buttons().map((button) => button.textContent)).toEqual([
			"Give 100 coins",
			"Skip to level 3",
			"Back to level 1",
		]);
		expect(
			Array.from(panel.element.querySelectorAll(".mji-actions-group")).map(
				(node) => node.textContent,
			),
		).toEqual(["Levels"]);
	});

	it("runs an action on a click, and says it ran", async () => {
		let coins = 0;
		actions.add("Give 100 coins", () => {
			coins += 100;
		});
		await press("Give 100 coins");
		expect(coins).toBe(100);
		expect(ran).toBe(1);
		expect(panel.element.querySelector(".mji-action-mark")?.textContent).toBe(
			"✓",
		);
		expect(panel.element.querySelector(".mji-action-error")).toBeNull();
	});

	it("shows that an action failed, with why, until it runs again", async () => {
		let broken = true;
		actions.add("Skip", () => {
			if (broken) {
				throw new Error("no such level");
			}
		});
		actions.add("Other", () => undefined);
		await press("Skip");
		expect(panel.element.querySelector(".mji-action-mark")?.textContent).toBe(
			"✕",
		);
		expect(panel.element.querySelector(".mji-action-error")?.textContent).toBe(
			"no such level",
		);
		// the panel still works: another action runs
		await press("Other");
		expect(ran).toBe(2);
		expect(panel.element.querySelector(".mji-action-error")).not.toBeNull();
		broken = false;
		await press("Skip");
		expect(panel.element.querySelector(".mji-action-error")).toBeNull();
	});

	it("shows an action that takes time as running, and cannot start it twice", async () => {
		let starts = 0;
		actions.add("Load", async () => {
			starts++;
			await wait(40);
		});
		await press("Load");
		expect(buttons()[0].disabled).toBe(true);
		expect(panel.element.querySelector(".mji-action-mark")?.textContent).toBe(
			"…",
		);
		buttons()[0].click();
		await wait(80);
		expect(starts).toBe(1);
		expect(buttons()[0].disabled).toBe(false);
		expect(panel.element.querySelector(".mji-action-mark")?.textContent).toBe(
			"✓",
		);
	});
});
