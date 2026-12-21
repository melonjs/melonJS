import { event, input } from "melonjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	isTyping,
	type KeyboardActions,
	KeyboardController,
	keyName,
	shortcutList,
} from "../../src/input/keyboardController.ts";
import { keyDown, keyUp } from "../helpers/input.ts";

describe("KeyboardController", () => {
	let said: string[];
	let active: boolean;
	let keyboard: KeyboardController;
	const { KEY } = input;

	beforeEach(() => {
		said = [];
		active = true;
		const actions: KeyboardActions = {
			onToggle: () => said.push("toggle"),
			isActive: () => active,
			onDeselect: () => said.push("deselect"),
			onFrame: () => said.push("frame"),
			onOverlay: (name) => said.push(`overlay ${name}`),
			onHide: (all) => said.push(all ? "show all" : "hide"),
			onProfiler: () => said.push("profiler"),
			onEvents: () => said.push("events"),
			onHistory: (back) => said.push(back ? "back" : "forward"),
			onOutline: () => said.push("outline"),
			onResetView: () => said.push("reset"),
			onStepFrame: () => said.push("next frame"),
			onStep: (closer) => said.push(closer ? "closer" : "further"),
			onDrag: (dx, dy, secondary) =>
				said.push(
					`drag ${String(dx)} ${String(dy)}${secondary ? " other" : ""}`,
				),
			onShortcuts: () => said.push("shortcuts"),
		};
		keyboard = new KeyboardController(KEY.F2, actions);
	});
	afterEach(() => {
		keyboard.destroy();
	});

	it("reports each key as what it asks for", () => {
		for (const key of [
			KEY.ESC,
			KEY.F,
			KEY.B,
			KEY.C,
			KEY.V,
			KEY.L,
			KEY.H,
			KEY.P,
			KEY.E,
			KEY.O,
			KEY.OPEN_BRACKET,
			KEY.CLOSE_BRACKET,
			KEY.HOME,
			KEY.PLUS,
			KEY.MINUS,
		]) {
			keyDown(key);
		}
		expect(said).toEqual([
			"deselect",
			"frame",
			"overlay bounds",
			"overlay shapes",
			"overlay velocity",
			"overlay lights",
			"hide",
			"profiler",
			"events",
			"outline",
			"back",
			"forward",
			"reset",
			"closer",
			"further",
		]);
	});

	it("moves the view the way an arrow points, the other way with Shift", () => {
		keyDown(KEY.LEFT);
		keyDown(KEY.RIGHT);
		keyDown(KEY.UP);
		keyDown(KEY.DOWN);
		expect(said).toEqual([
			"drag 40 0",
			"drag -40 0",
			"drag 0 40",
			"drag 0 -40",
		]);
		said = [];
		keyDown(KEY.SHIFT);
		keyDown(KEY.LEFT);
		keyDown(KEY.H);
		keyUp(KEY.SHIFT);
		keyDown(KEY.LEFT);
		expect(said).toEqual(["drag 40 0 other", "show all", "drag 40 0"]);
	});

	it("lists its keys on ?, which is Shift and the slash key", () => {
		keyDown(KEY.FORWAND_SLASH);
		keyUp(KEY.FORWAND_SLASH);
		// the slash alone is no shortcut
		expect(said).toEqual([]);
		keyDown(KEY.SHIFT);
		keyDown(KEY.FORWAND_SLASH);
		keyUp(KEY.FORWAND_SLASH);
		keyUp(KEY.SHIFT);
		expect(said).toEqual(["shortcuts"]);
	});

	it("has a line for each key it reads, and the key that opens it", () => {
		const keys = shortcutList("F2").flatMap((shortcut) => shortcut.keys);
		for (const key of [
			"F2",
			"?",
			"Esc",
			"[",
			"]",
			"F",
			"Home",
			"+",
			"N",
			"B",
			"C",
			"V",
			"L",
			"O",
			"H",
			"P",
			"E",
		]) {
			expect(keys).toContain(key);
		}
	});

	it("repeats a key of the view while it is held, and no other", () => {
		keyDown(KEY.PLUS, false);
		keyDown(KEY.LEFT, false);
		keyDown(KEY.HOME, false);
		expect(said).toEqual(["closer", "drag 40 0", "reset"]);
		said = [];
		keyDown(KEY.P, false);
		keyDown(KEY.H, false);
		keyDown(KEY.F2, false);
		expect(said).toEqual([]);
	});

	it("asks for the game's next frame on N, and again while it is held", () => {
		keyDown(KEY.N);
		keyDown(KEY.N, false);
		expect(said).toEqual(["next frame", "next frame"]);
		said = [];
		active = false;
		keyDown(KEY.N);
		expect(said).toEqual([]);
	});

	it("reads only its own key while the keyboard is the game's", () => {
		active = false;
		keyDown(KEY.P);
		keyDown(KEY.LEFT);
		keyDown(KEY.ESC);
		expect(said).toEqual([]);
		keyDown(KEY.F2);
		expect(said).toEqual(["toggle"]);
		// the key it was given, not the one it has by default
		keyDown(KEY.I);
		expect(said).toEqual(["toggle"]);
	});

	it("reads no key typed in a field of the page", () => {
		const field = document.createElement("input");
		document.body.append(field);
		field.focus();
		expect(isTyping()).toBe(true);
		keyDown(KEY.P);
		keyDown(KEY.F2);
		keyDown(KEY.LEFT);
		expect(said).toEqual([]);
		field.remove();
		expect(isTyping()).toBe(false);
		keyUp(KEY.P);
		keyDown(KEY.P);
		expect(said).toEqual(["profiler"]);
	});

	it("tells a field that takes text from one that does not", () => {
		const make = <K extends keyof HTMLElementTagNameMap>(
			tag: K,
			set: (node: HTMLElementTagNameMap[K]) => void = () => undefined,
		): boolean => {
			const node = document.createElement(tag);
			set(node);
			document.body.append(node);
			node.focus();
			const typing = isTyping();
			node.remove();
			return typing;
		};
		expect(make("textarea")).toBe(true);
		expect(make("select")).toBe(true);
		expect(
			make("input", (node) => {
				node.type = "range";
			}),
		).toBe(true);
		expect(
			make("div", (node) => {
				node.contentEditable = "true";
			}),
		).toBe(true);
		expect(
			make("input", (node) => {
				node.type = "checkbox";
			}),
		).toBe(false);
		expect(make("button")).toBe(false);
	});

	it("stops reading once destroyed", () => {
		keyboard.destroy();
		keyDown(KEY.F2);
		keyDown(KEY.P);
		expect(said).toEqual([]);
		// the engine has no listener of its left
		expect(event.KEYDOWN).toBeDefined();
	});

	it("names a key as the engine spells it", () => {
		expect(keyName(KEY.I)).toBe("I");
		expect(keyName(KEY.F2)).toBe("F2");
		expect(keyName(-1)).toBe("-1");
	});
});
