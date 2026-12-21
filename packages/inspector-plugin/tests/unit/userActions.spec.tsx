import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	ActionList,
	type UserAction,
	type UserActionStorage,
	UserActions,
} from "../../src/index.ts";
import {
	userActionStorage,
	userActionsKey,
} from "../../src/reload/userActionStore.ts";
import { ActionRunner } from "../../src/ui/docks/actionRunner.ts";
import { ActionsPanel } from "../../src/ui/docks/actionsPanel.tsx";
import { installTheme } from "../../src/ui/theme.ts";
import { wait } from "../helpers/dom.ts";
import { type Mounted, mount } from "../helpers/mount.ts";

// a storage that keeps what it is given in a list, to read back
function memory(kept: UserAction[] = []): UserActionStorage & {
	kept: UserAction[];
} {
	const storage = {
		kept,
		load: () => storage.kept.map((action) => ({ ...action })),
		save: (actions: readonly UserAction[]) => {
			storage.kept = actions.map((action) => ({ ...action }));
		},
	};
	return storage;
}

describe("UserActions", () => {
	let actions: ActionList;
	let selected: { name: string; health: number } | null;
	/** what stands for the plugin: a snippet's `inspector` */
	let plugin: { said: string[] };
	let storage: ReturnType<typeof memory>;
	let user: UserActions;

	const make = (): UserActions =>
		new UserActions({
			actions,
			selected: () => selected,
			inspector: plugin,
			storage,
		});

	beforeEach(() => {
		actions = new ActionList();
		selected = null;
		plugin = { said: [] };
		storage = memory();
		user = make();
	});
	afterEach(() => {
		user.destroy();
	});

	it("keeps an action, lists it with the game's own, and tells them apart", () => {
		actions.add("Give 100 coins", () => undefined);
		expect(
			user.set({ label: " Heal ", group: " Cheats ", code: "" }),
		).toBeNull();
		expect(user.entries).toEqual([
			{ label: "Heal", group: "Cheats", code: "" },
		]);
		expect(
			actions.entries.map(({ label, group, origin }) => [label, group, origin]),
		).toEqual([
			["Give 100 coins", "", "code"],
			["Heal", "Cheats", "user"],
		]);
		expect(storage.kept).toEqual(user.entries);
	});

	it("runs a snippet as a function given the selection and the inspector", async () => {
		user.set({
			label: "Heal",
			group: "",
			code: "inspector.said.push(typeof $me); if ($me) { $me.health = 9; }",
		});
		expect(await actions.run("Heal")).toEqual({ ran: true, error: null });
		// nothing selected: `$me` is undefined, not null
		expect(plugin.said).toEqual(["undefined"]);
		selected = { name: "slime", health: 1 };
		await actions.run("Heal");
		expect(selected.health).toBe(9);
	});

	it("gives a snippet those two names and no other of its own", async () => {
		user.set({
			label: "Names",
			group: "",
			code: "inspector.said.push(arguments.length, typeof me, typeof game);",
		});
		await actions.run("Names");
		expect(plugin.said).toEqual([2, "undefined", "undefined"]);
	});

	it("waits for a snippet that returns a promise", async () => {
		user.set({
			label: "Later",
			group: "",
			code: "return new Promise((done) => setTimeout(() => { inspector.said.push('done'); done(); }, 20));",
		});
		expect(await actions.run("Later")).toEqual({ ran: true, error: null });
		expect(plugin.said).toEqual(["done"]);
	});

	it("reports a snippet that throws, or that cannot be read, as a failed action", async () => {
		user.set({
			label: "Boom",
			group: "",
			code: "throw new Error('no such level');",
		});
		user.set({ label: "Typo", group: "", code: "if (" });
		expect(await actions.run("Boom")).toEqual({
			ran: false,
			error: "no such level",
		});
		const typo = await actions.run("Typo");
		expect(typo.ran).toBe(false);
		expect(typo.error).toMatch(/unexpected|token/i);
		// the one beside it still runs
		user.set({ label: "Fine", group: "", code: "inspector.said.push('ok');" });
		expect((await actions.run("Fine")).ran).toBe(true);
	});

	it("says whether a snippet reads, without running it", () => {
		expect(user.check("inspector.said.push('ran');")).toBeNull();
		expect(user.check("return $me?.name;")).toBeNull();
		expect(user.check("if (")).toMatch(/unexpected|token/i);
		expect(plugin.said).toEqual([]);
	});

	it("refuses an action without a name, or with the name of another one here", () => {
		expect(user.set({ label: "  ", group: "", code: "" })).toBe(
			"An action needs a name.",
		);
		user.set({ label: "Heal", group: "", code: "" });
		user.set({ label: "Hurt", group: "", code: "" });
		expect(user.set({ label: "Heal", group: "", code: "1" })).toBe(
			'There is already an action "Heal" here.',
		);
		expect(user.set({ label: "Heal", group: "", code: "" }, "Hurt")).toBe(
			'There is already an action "Heal" here.',
		);
		expect(user.entries.map((action) => action.label)).toEqual([
			"Heal",
			"Hurt",
		]);
	});

	it("changes an action in its place: its code, its heading, its name", async () => {
		user.set({ label: "Heal", group: "", code: "inspector.said.push('a');" });
		user.set({ label: "Other", group: "", code: "" });
		expect(
			user.set(
				{ label: "Heal", group: "Cheats", code: "inspector.said.push('b');" },
				"Heal",
			),
		).toBeNull();
		await actions.run("Heal");
		expect(plugin.said).toEqual(["b"]);
		expect(actions.get("Heal")?.group).toBe("Cheats");
		// under another name: the first is no longer run
		user.set({ label: "Cure", group: "", code: "" }, "Heal");
		expect(user.entries.map((action) => action.label)).toEqual([
			"Cure",
			"Other",
		]);
		expect(actions.get("Heal")).toBeUndefined();
		expect(actions.get("Cure")?.origin).toBe("user");
		expect(storage.kept.map((action) => action.label)).toEqual([
			"Cure",
			"Other",
		]);
	});

	it("lets go of an action, and of nothing the game registered", () => {
		actions.add("Coins", () => undefined);
		user.set({ label: "Heal", group: "", code: "" });
		expect(user.remove("Heal")).toBe(true);
		expect(user.remove("Heal")).toBe(false);
		expect(user.remove("Coins")).toBe(false);
		expect(actions.entries.map((action) => action.label)).toEqual(["Coins"]);
		expect(storage.kept).toEqual([]);
	});

	it("puts back the action last let go of, where it was, once", () => {
		user.set({ label: "A", group: "", code: "" });
		user.set({ label: "Heal", group: "Cheats", code: "$me.health = 9;" });
		user.set({ label: "B", group: "", code: "" });
		expect(user.lastRemoved).toBeNull();
		user.remove("Heal");
		expect(user.lastRemoved).toBe("Heal");
		expect(user.undoRemove()).toBe(true);
		expect(user.entries.map((action) => action.label)).toEqual([
			"A",
			"Heal",
			"B",
		]);
		expect(user.get("Heal")).toEqual({
			label: "Heal",
			group: "Cheats",
			code: "$me.health = 9;",
		});
		expect(storage.kept.map((action) => action.label)).toEqual([
			"A",
			"Heal",
			"B",
		]);
		// once only, and not over one written since under its name
		expect(user.undoRemove()).toBe(false);
		user.remove("B");
		user.set({ label: "B", group: "", code: "1" });
		expect(user.undoRemove()).toBe(false);
		expect(user.get("B")?.code).toBe("1");
	});

	it("gives way to an action the game registered under the same label", async () => {
		let coins = 0;
		user.set({
			label: "Coins",
			group: "",
			code: "inspector.said.push('mine');",
		});
		expect(user.isShadowed("Coins")).toBe(false);
		// the game registers its own after: it wins
		actions.add("Coins", () => {
			coins += 100;
		});
		expect(user.isShadowed("Coins")).toBe(true);
		expect(actions.entries).toHaveLength(1);
		expect(actions.get("Coins")?.origin).toBe("code");
		await actions.run("Coins");
		expect(coins).toBe(100);
		expect(plugin.said).toEqual([]);
		// still kept, and changed without taking the game's place
		expect(user.entries).toHaveLength(1);
		user.set(
			{ label: "Coins", group: "", code: "inspector.said.push('new');" },
			"Coins",
		);
		expect(actions.get("Coins")?.origin).toBe("code");
		// the game's own removed: the one written here runs again
		actions.remove("Coins");
		expect(user.isShadowed("Coins")).toBe(false);
		expect(actions.get("Coins")?.origin).toBe("user");
		await actions.run("Coins");
		expect(plugin.said).toEqual(["new"]);
	});

	it("gives way to the game's own when it is written second, too", async () => {
		let coins = 0;
		actions.add("Coins", () => {
			coins += 100;
		});
		expect(
			user.set({ label: "Coins", group: "", code: "throw 1;" }),
		).toBeNull();
		expect(user.isShadowed("Coins")).toBe(true);
		expect(await actions.run("Coins")).toEqual({ ran: true, error: null });
		expect(coins).toBe(100);
		// deleting it leaves the game's own
		user.remove("Coins");
		expect(actions.get("Coins")?.origin).toBe("code");
	});

	it("tells whoever listens of what changes, the game's actions included", () => {
		let told = 0;
		user.subscribe(() => told++);
		user.set({ label: "Heal", group: "", code: "" });
		expect(told).toBeGreaterThan(0);
		told = 0;
		actions.add("Heal", () => undefined);
		expect(told).toBeGreaterThan(0);
	});

	it("comes back with what was kept, and leaves out what is not an action", () => {
		user.set({ label: "Heal", group: "Cheats", code: "$me.health = 9;" });
		user.destroy();
		actions = new ActionList();
		storage.kept.push(
			{ label: "Heal", group: "", code: "twice" },
			{ label: "", group: "", code: "no name" },
		);
		user = make();
		expect(user.entries).toEqual([
			{ label: "Heal", group: "Cheats", code: "$me.health = 9;" },
		]);
		expect(actions.get("Heal")?.origin).toBe("user");
	});

	it("keeps nothing without a storage, and stops following once destroyed", () => {
		user.destroy();
		user = new UserActions({
			actions,
			selected: () => null,
			inspector: plugin,
		});
		user.set({ label: "Heal", group: "", code: "" });
		expect(storage.kept).toEqual([]);
		user.destroy();
		actions.clear();
		expect(actions.entries).toEqual([]);
	});

	describe("in the browser's storage", () => {
		afterEach(() => {
			localStorage.removeItem(userActionsKey());
		});

		it("is kept for this page, and read back as it was written", () => {
			expect(userActionsKey()).toContain(location.pathname);
			const stored = userActionStorage();
			expect(stored.load()).toEqual([]);
			stored.save([{ label: "Heal", group: "Cheats", code: "1" }]);
			expect(stored.load()).toEqual([
				{ label: "Heal", group: "Cheats", code: "1" },
			]);
			stored.save([]);
			expect(localStorage.getItem(userActionsKey())).toBeNull();
		});

		it("reads only what is an action out of what anything may have written", () => {
			localStorage.setItem(
				userActionsKey(),
				JSON.stringify([
					{ label: "Heal", group: "", code: "1", extra: true },
					{ label: "No code", group: "" },
					"text",
					null,
					{ label: 3, group: "", code: "" },
				]),
			);
			expect(userActionStorage().load()).toEqual([
				{ label: "Heal", group: "", code: "1" },
			]);
			localStorage.setItem(userActionsKey(), "{not json");
			expect(userActionStorage().load()).toEqual([]);
			localStorage.setItem(userActionsKey(), '{"label":"x"}');
			expect(userActionStorage().load()).toEqual([]);
		});
	});
});

/**
 * The Actions panel with the actions written in it: the form, and what
 * changes and deletes one.
 */
describe("ActionsPanel, with actions written in it", () => {
	let actions: ActionList;
	let runner: ActionRunner;
	let user: UserActions;
	let panel: Mounted;
	let selected: { health: number } | null;
	/** the keys that got past the panel, to the window the engine listens on */
	let heard: string[];

	const find = (selector: string): HTMLElement =>
		panel.element.querySelector(selector) as HTMLElement;
	const findButton = (selector: string): HTMLButtonElement =>
		find(selector) as HTMLButtonElement;
	const button = (text: string): HTMLButtonElement | undefined =>
		Array.from(panel.element.querySelectorAll("button")).find(
			(node) => node.textContent === text,
		);
	const fields = (): [
		HTMLInputElement,
		HTMLInputElement,
		HTMLTextAreaElement,
	] => {
		const [name, group] = Array.from(
			panel.element.querySelectorAll<HTMLInputElement>(
				".mji-action-form input",
			),
		);
		return [
			name,
			group,
			find(".mji-action-form textarea") as HTMLTextAreaElement,
		];
	};
	const type = (
		field: HTMLInputElement | HTMLTextAreaElement,
		text: string,
	): void => {
		field.value = text;
		field.dispatchEvent(new Event("input", { bubbles: true }));
	};
	const write = (label: string, group: string, code: string): void => {
		const [name, heading, snippet] = fields();
		type(name, label);
		type(heading, group);
		type(snippet, code);
		button("Save")?.click();
	};
	const onKey = (event: KeyboardEvent): void => {
		heard.push(event.key);
	};

	beforeEach(() => {
		installTheme();
		actions = new ActionList();
		selected = null;
		runner = new ActionRunner({ actions, onRan: () => undefined });
		user = new UserActions({
			actions,
			selected: () => selected,
			inspector: {},
		});
		panel = mount(<ActionsPanel runner={runner} user={user} />, "mji");
		heard = [];
		window.addEventListener("keydown", onKey);
	});
	afterEach(() => {
		window.removeEventListener("keydown", onKey);
		runner.destroy();
		user.destroy();
		panel.unmount();
	});

	it("has a form behind its New button, put away again on Cancel", () => {
		expect(find(".mji-action-form")).toBeNull();
		// with nothing yet, it still says how a game adds its own
		expect(find(".mji-empty").textContent).toContain("inspector.addAction(");
		button("+ New action")?.click();
		expect(find(".mji-action-form")).not.toBeNull();
		expect(button("+ New action")?.disabled).toBe(true);
		button("Cancel")?.click();
		expect(find(".mji-action-form")).toBeNull();
		expect(user.entries).toEqual([]);
	});

	it("writes an action, lists it apart from the game's own, and runs it", async () => {
		actions.add("Give 100 coins", () => undefined);
		button("+ New action")?.click();
		write("Heal", "Cheats", "$me.health = 9;");
		expect(find(".mji-action-form")).toBeNull();
		expect(user.entries).toEqual([
			{ label: "Heal", group: "Cheats", code: "$me.health = 9;" },
		]);
		// the game's own first, then what was written here, under its part
		const own = find(".mji-actions-user");
		expect(own.querySelector(".mji-actions-title")?.textContent).toBe(
			"Written here",
		);
		expect(own.querySelector(".mji-actions-group")?.textContent).toBe("Cheats");
		expect(own.contains(button("Heal") as Node)).toBe(true);
		expect(own.contains(button("Give 100 coins") as Node)).toBe(false);
		// only the one written here can be changed or deleted
		expect(panel.element.querySelectorAll(".mji-action-edit")).toHaveLength(1);
		expect(panel.element.querySelectorAll(".mji-action-delete")).toHaveLength(
			1,
		);
		selected = { health: 1 };
		button("Heal")?.click();
		await wait(0);
		expect(selected.health).toBe(9);
		expect(own.querySelector(".mji-action-mark")?.textContent).toBe("✓");
	});

	it("shows a snippet that throws as any failed action, and carries on", async () => {
		button("+ New action")?.click();
		write("Boom", "", "$me.health = 9;");
		// nothing is selected: `$me` is undefined
		button("Boom")?.click();
		await wait(0);
		expect(find(".mji-action-mark").textContent).toBe("✕");
		expect(find(".mji-action-error").textContent).toMatch(/undefined/);
		selected = { health: 1 };
		button("Boom")?.click();
		await wait(0);
		expect(find(".mji-action-error")).toBeNull();
	});

	it("does not keep a snippet that cannot be read, or an action without a name", () => {
		button("+ New action")?.click();
		write("Typo", "", "if (");
		expect(find(".mji-action-form .mji-action-error").textContent).toMatch(
			/cannot be read/,
		);
		expect(user.entries).toEqual([]);
		write("", "", "1;");
		expect(find(".mji-action-form .mji-action-error").textContent).toBe(
			"An action needs a name.",
		);
		write("Fixed", "", "1;");
		expect(find(".mji-action-form")).toBeNull();
		expect(user.entries.map((action) => action.label)).toEqual(["Fixed"]);
	});

	it("opens an action in the form to change it, and deletes one", async () => {
		user.set({ label: "Heal", group: "Cheats", code: "$me.health = 9;" });
		user.set({ label: "Other", group: "", code: "" });
		findButton('[aria-label="Change Heal"]').click();
		const [name, group, code] = fields();
		expect([name.value, group.value, code.value]).toEqual([
			"Heal",
			"Cheats",
			"$me.health = 9;",
		]);
		write("Cure", "", "$me.health = 5;");
		expect(user.entries.map((action) => action.label)).toEqual([
			"Cure",
			"Other",
		]);
		selected = { health: 1 };
		button("Cure")?.click();
		await wait(0);
		expect(selected.health).toBe(5);
		expect(button("Heal")).toBeUndefined();
		findButton('[aria-label="Delete Cure"]').click();
		expect(button("Cure")).toBeUndefined();
		expect(user.entries.map((action) => action.label)).toEqual(["Other"]);
	});

	it("puts a deleted action back on Undo", () => {
		user.set({ label: "Heal", group: "", code: "" });
		user.set({ label: "Other", group: "", code: "" });
		findButton('[aria-label="Delete Heal"]').click();
		expect(button("Heal")).toBeUndefined();
		expect(find(".mji-action-undo").textContent).toContain('Deleted "Heal".');
		button("Undo")?.click();
		expect(user.entries.map((action) => action.label)).toEqual([
			"Heal",
			"Other",
		]);
		expect(find(".mji-action-undo")).toBeNull();
	});

	it("says in the form that the game's own action of that name wins", () => {
		actions.add("Give 100 coins", () => undefined);
		button("+ New action")?.click();
		expect(find(".mji-action-note")).toBeNull();
		const [name] = fields();
		type(name, "Give 100 coins");
		expect(find(".mji-action-note").textContent).toContain(
			"The game has an action of this name",
		);
		type(name, "Give 200 coins");
		expect(find(".mji-action-note")).toBeNull();
		type(name, "Give 100 coins");
		button("Save")?.click();
		// kept, listed as waiting, and the game's own still the one to run
		expect(user.entries).toHaveLength(1);
		const mine = findButton(".mji-actions-user .mji-action-button");
		expect(mine.disabled).toBe(true);
		expect(mine.title).toContain("The game has an action of this name");
		expect(actions.get("Give 100 coins")?.origin).toBe("code");
		// the game takes its own away: the one written here is run
		actions.remove("Give 100 coins");
		expect(findButton(".mji-actions-user .mji-action-button").disabled).toBe(
			false,
		);
	});

	it("keeps what is typed in its fields from the game and from the shortcuts", () => {
		button("+ New action")?.click();
		const [name, , code] = fields();
		for (const field of [name, code]) {
			field.focus();
			field.dispatchEvent(
				new KeyboardEvent("keydown", { key: "n", bubbles: true }),
			);
		}
		expect(heard).toEqual([]);
		// Enter leaves a field of one line, and is a new line in the code
		code.focus();
		code.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
		);
		expect(document.activeElement).toBe(code);
		code.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);
		expect(document.activeElement).not.toBe(code);
		name.focus();
		name.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
		);
		expect(document.activeElement).not.toBe(name);
	});
});
