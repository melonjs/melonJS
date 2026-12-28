import { beforeEach, describe, expect, it } from "vitest";
import { input } from "../src/index.js";

describe("Keyboard Input", () => {
	beforeEach(() => {
		// clean up any previous bindings
		input.unbindKey(input.KEY.LEFT);
		input.unbindKey(input.KEY.RIGHT);
		input.unbindKey(input.KEY.UP);
		input.unbindKey(input.KEY.SPACE);
		input.unbindKey(input.KEY.X);
	});

	describe("bindKey() / unbindKey()", () => {
		it("should bind a key to an action", () => {
			input.bindKey(input.KEY.LEFT, "left");
			expect(input.getBindingKey(input.KEY.LEFT)).toEqual("left");
		});

		it("should bind multiple keys to different actions", () => {
			input.bindKey(input.KEY.LEFT, "left");
			input.bindKey(input.KEY.RIGHT, "right");
			expect(input.getBindingKey(input.KEY.LEFT)).toEqual("left");
			expect(input.getBindingKey(input.KEY.RIGHT)).toEqual("right");
		});

		it("should unbind a key", () => {
			input.bindKey(input.KEY.LEFT, "left");
			input.unbindKey(input.KEY.LEFT);
			expect(input.getBindingKey(input.KEY.LEFT)).toBeUndefined();
		});

		it("unbinding one key of a locked action keeps the lock of the other", () => {
			input.bindKey(input.KEY.UP, "jump", true);
			input.bindKey(input.KEY.SPACE, "jump", true);
			input.unbindKey(input.KEY.SPACE);
			input.triggerKeyEvent(input.KEY.UP, true);
			expect(input.isKeyPressed("jump")).toEqual(true);
			// it repeated on every frame
			expect(input.isKeyPressed("jump")).toEqual(false);
			input.triggerKeyEvent(input.KEY.UP, false);
		});

		it("unbinding a key held on a locked action does not swallow the next press", () => {
			input.bindKey(input.KEY.UP, "jump", true);
			input.bindKey(input.KEY.SPACE, "jump", true);
			input.triggerKeyEvent(input.KEY.SPACE, true);
			expect(input.isKeyPressed("jump")).toEqual(true);
			// unbound while down and read, as an options screen does
			input.unbindKey(input.KEY.SPACE);
			input.triggerKeyEvent(input.KEY.UP, true);
			expect(input.isKeyPressed("jump")).toEqual(true);
			input.triggerKeyEvent(input.KEY.UP, false);
		});

		it("releases the action of a key that is rebound while held", () => {
			input.bindKey(input.KEY.SPACE, "jump");
			input.triggerKeyEvent(input.KEY.SPACE, true);
			// as a new screen does, without unbinding first
			input.bindKey(input.KEY.SPACE, "shoot");
			input.triggerKeyEvent(input.KEY.SPACE, false);
			expect(input.keyStatus("jump")).toEqual(false);
		});

		it("keeps an action held by another key when one is rebound", () => {
			input.bindKey(input.KEY.UP, "jump");
			input.bindKey(input.KEY.SPACE, "jump");
			input.triggerKeyEvent(input.KEY.UP, true);
			input.triggerKeyEvent(input.KEY.SPACE, true);
			input.bindKey(input.KEY.SPACE, "shoot");
			expect(input.keyStatus("jump")).toEqual(true);
			input.triggerKeyEvent(input.KEY.UP, false);
			expect(input.keyStatus("jump")).toEqual(false);
		});

		it("releases the action of a rebound key that a mouse or gamepad button holds", () => {
			// the button's own code: 1 for a mouse button, 256 and up for a gamepad
			for (const source of [1, 256]) {
				input.bindKey(input.KEY.SPACE, "jump");
				input.bindKey(input.KEY.UP, "jump");
				input.triggerKeyEvent(input.KEY.SPACE, true, source);
				input.triggerKeyEvent(input.KEY.UP, true);
				input.bindKey(input.KEY.SPACE, "shoot");
				// still held by the other key
				expect(input.keyStatus("jump")).toEqual(true);
				input.triggerKeyEvent(input.KEY.UP, false);
				input.triggerKeyEvent(input.KEY.SPACE, false, source);
				expect(input.keyStatus("jump")).toEqual(false);
				expect(input.keyStatus("shoot")).toEqual(false);
			}
		});

		it("unlocks a locked action when its held key is rebound", () => {
			input.bindKey(input.KEY.UP, "jump", true);
			input.bindKey(input.KEY.SPACE, "jump", true);
			input.triggerKeyEvent(input.KEY.SPACE, true);
			expect(input.isKeyPressed("jump")).toEqual(true);
			input.bindKey(input.KEY.SPACE, "shoot");
			input.triggerKeyEvent(input.KEY.SPACE, false);
			// a new press of the other key is seen
			input.triggerKeyEvent(input.KEY.UP, true);
			expect(input.isKeyPressed("jump")).toEqual(true);
			input.triggerKeyEvent(input.KEY.UP, false);
		});

		it("should allow rebinding a key to a different action", () => {
			input.bindKey(input.KEY.SPACE, "jump");
			expect(input.getBindingKey(input.KEY.SPACE)).toEqual("jump");
			input.bindKey(input.KEY.SPACE, "shoot");
			expect(input.getBindingKey(input.KEY.SPACE)).toEqual("shoot");
		});
	});

	describe("getBindingKey()", () => {
		it("should return the action for a bound key", () => {
			input.bindKey(input.KEY.UP, "up");
			expect(input.getBindingKey(input.KEY.UP)).toEqual("up");
		});

		it("should return undefined for an unbound key", () => {
			expect(input.getBindingKey(input.KEY.DOWN)).toBeUndefined();
		});
	});

	describe("triggerKeyEvent()", () => {
		it("should simulate a key down event", () => {
			input.bindKey(input.KEY.LEFT, "left");
			input.triggerKeyEvent(input.KEY.LEFT, true);
			expect(input.keyStatus("left")).toEqual(true);
			// release the key
			input.triggerKeyEvent(input.KEY.LEFT, false);
		});

		it("should simulate a key up event", () => {
			input.bindKey(input.KEY.LEFT, "left");
			input.triggerKeyEvent(input.KEY.LEFT, true);
			input.triggerKeyEvent(input.KEY.LEFT, false);
			expect(input.keyStatus("left")).toEqual(false);
		});
	});

	describe("isKeyPressed() / keyStatus()", () => {
		it("keyStatus() should return false when key is not pressed", () => {
			input.bindKey(input.KEY.RIGHT, "right");
			expect(input.keyStatus("right")).toEqual(false);
		});

		it("keyStatus() should return true when key is pressed", () => {
			input.bindKey(input.KEY.RIGHT, "right");
			input.triggerKeyEvent(input.KEY.RIGHT, true);
			expect(input.keyStatus("right")).toEqual(true);
			input.triggerKeyEvent(input.KEY.RIGHT, false);
		});

		it("isKeyPressed() should return true when key is pressed", () => {
			input.bindKey(input.KEY.RIGHT, "right");
			input.triggerKeyEvent(input.KEY.RIGHT, true);
			expect(input.isKeyPressed("right")).toEqual(true);
			input.triggerKeyEvent(input.KEY.RIGHT, false);
		});

		it("isKeyPressed() with lock should only return true once", () => {
			input.bindKey(input.KEY.X, "jump", true);
			input.triggerKeyEvent(input.KEY.X, true);
			// first call should return true and lock the key
			expect(input.isKeyPressed("jump")).toEqual(true);
			// second call should return false because the key is locked
			expect(input.isKeyPressed("jump")).toEqual(false);
			input.triggerKeyEvent(input.KEY.X, false);
		});
	});

	describe("unlockKey()", () => {
		it("should unlock a previously locked key", () => {
			input.bindKey(input.KEY.X, "jump", true);
			input.triggerKeyEvent(input.KEY.X, true);
			// consume the press (locks the key)
			expect(input.isKeyPressed("jump")).toEqual(true);
			// key is now locked
			expect(input.isKeyPressed("jump")).toEqual(false);
			// unlock it
			input.unlockKey("jump");
			// should be readable again
			expect(input.isKeyPressed("jump")).toEqual(true);
			input.triggerKeyEvent(input.KEY.X, false);
		});
	});
});
