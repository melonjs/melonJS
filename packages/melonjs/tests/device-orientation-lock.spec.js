import { afterEach, describe, expect, it, vi } from "vitest";
import { device } from "../src/index.js";

/**
 * `device.lockOrientation()` locks the screen through
 * `ScreenOrientation.lock()`, the browsers' current API, and falls back to
 * the prefixed `screen.lockOrientation` of Firefox before 144. It resolves
 * whether the screen is locked and never rejects: a page that is not
 * fullscreen, a desktop browser and iOS all resolve `false`.
 *
 * Only the prefixed call was made before, unbound: Chrome has never had it,
 * so the lock did nothing there, and a native method called on its own throws.
 */
describe("device.lockOrientation / unlockOrientation", () => {
	/** replace `screen.orientation` on the instance, over the prototype's */
	const setOrientation = (get) => {
		Object.defineProperty(screen, "orientation", { configurable: true, get });
	};

	afterEach(() => {
		vi.restoreAllMocks();
		// back to the prototype's getter, and no prefixed methods
		delete screen.orientation;
		delete screen.mozLockOrientation;
		delete screen.mozUnlockOrientation;
		// the test browser may grant a real lock: release it
		screen.orientation.unlock();
	});

	it("resolves false, and does not reject, where the browser refuses the lock", async () => {
		// as a browser does outside fullscreen, or on a desktop
		vi.spyOn(screen.orientation, "lock").mockRejectedValue(
			new DOMException("not fullscreen", "NotSupportedError"),
		);
		await expect(device.lockOrientation("landscape")).resolves.toBe(false);
	});

	it("resolves a boolean in a real browser, whatever it decides", async () => {
		const result = await device.lockOrientation("landscape");
		expect(typeof result).toBe("boolean");
	});

	it("locks through ScreenOrientation.lock, given one value or an array", async () => {
		const lock = vi
			.spyOn(screen.orientation, "lock")
			.mockResolvedValue(undefined);
		await expect(device.lockOrientation("landscape")).resolves.toBe(true);
		await expect(
			device.lockOrientation(["portrait-primary", "portrait-secondary"]),
		).resolves.toBe(true);
		expect(lock.mock.calls).toEqual([["landscape"], ["portrait-primary"]]);
	});

	it("falls back to the prefixed lock of older Firefox, called on screen", async () => {
		setOrientation(() => {
			return undefined;
		});
		const calls = [];
		screen.mozLockOrientation = function (orientation) {
			calls.push([this, orientation]);
			return true;
		};
		const both = ["landscape-primary", "landscape-secondary"];
		await expect(device.lockOrientation(both)).resolves.toBe(true);
		expect(calls).toEqual([[screen, both]]);
	});

	it("resolves false where the browser has neither API, or the prefixed one throws", async () => {
		setOrientation(() => {
			return undefined;
		});
		await expect(device.lockOrientation("landscape")).resolves.toBe(false);
		screen.mozLockOrientation = () => {
			throw new TypeError("Illegal invocation");
		};
		await expect(device.lockOrientation("landscape")).resolves.toBe(false);
	});

	it("survives a runtime whose screen.orientation throws (nx.js)", async () => {
		setOrientation(() => {
			throw new Error("not implemented");
		});
		await expect(device.lockOrientation("landscape")).resolves.toBe(false);
		expect(device.unlockOrientation()).toBe(false);
	});

	it("unlocks through ScreenOrientation.unlock", () => {
		const unlock = vi
			.spyOn(screen.orientation, "unlock")
			.mockImplementation(() => {});
		expect(device.unlockOrientation()).toBe(true);
		expect(unlock).toHaveBeenCalledTimes(1);
	});

	it("falls back to the prefixed unlock, called on screen", () => {
		setOrientation(() => {
			return undefined;
		});
		expect(device.unlockOrientation()).toBe(false);
		const calls = [];
		screen.mozUnlockOrientation = function () {
			calls.push(this);
			return true;
		};
		expect(device.unlockOrientation()).toBe(true);
		expect(calls).toEqual([screen]);
	});
});
