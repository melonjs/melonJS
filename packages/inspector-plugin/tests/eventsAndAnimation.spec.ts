import {
	Application,
	Camera2d,
	event,
	input,
	loader,
	Renderable,
	Sprite,
	Stage,
	state,
	video,
} from "melonjs";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
} from "vitest";
import { page } from "vitest/browser";
import { EventLog, InspectorPlugin } from "../src/index.ts";

/**
 * The Events panel, which lists what the engine publishes, and the preview
 * of a sprite's animations in the Inspector dock.
 */

const COLORS = ["#ff0000", "#00ff00", "#0000ff", "#ffff00"];

// a sheet of four 16-pixel frames, each of one color
function sheet(): string {
	const canvas = document.createElement("canvas");
	canvas.width = 64;
	canvas.height = 16;
	const context = canvas.getContext("2d") as CanvasRenderingContext2D;
	COLORS.forEach((color, i) => {
		context.fillStyle = color;
		context.fillRect(i * 16, 0, 16, 16);
	});
	return canvas.toDataURL();
}

// the titles of the sections the Inspector dock shows
function sections(): string[] {
	return Array.from(
		document.querySelectorAll(".mji-inspector .mji-group-title"),
	).map((node) => node.textContent.replace(/[▾▸]/, "").trim());
}

const wait = (ms: number): Promise<void> =>
	new Promise((resolve) => {
		setTimeout(resolve, ms);
	});

describe("events and animations", () => {
	let app: Application;
	let inspector: InspectorPlugin;

	beforeAll(async () => {
		await page.viewport(1280, 800);
		app = new Application(320, 200, {
			parent: document.body,
			renderer: video.CANVAS,
			antiAlias: false,
		});
		await app.init();
		const scene = state.USER + 41;
		state.set(scene, new Stage({ cameraClass: Camera2d }));
		state.change(scene, true);
		state.stop();
		await loader.preload(
			[
				{ name: "walker-sheet", type: "image", src: sheet() },
				// the same picture under another name: not cut into frames
				{ name: "still-picture", type: "image", src: sheet() },
			],
			undefined,
			false,
		);
	});
	afterAll(() => {
		app.destroy();
	});
	beforeEach(() => {
		inspector = new InspectorPlugin({}, app);
	});
	afterEach(() => {
		inspector.destroy();
		localStorage.removeItem("melonjs-inspector-layout");
		sessionStorage.removeItem("melonjs-inspector-session");
		if (state.isPaused()) {
			state.resume();
		}
	});

	describe("the Events panel", () => {
		const panel = (): HTMLElement =>
			document.querySelector(".mji-events") as HTMLElement;
		const rows = (): string[] =>
			Array.from(document.querySelectorAll(".mji-event")).map((row) =>
				Array.from(row.children)
					.slice(1)
					.map((cell) => cell.textContent)
					.join(" ")
					.trim(),
			);
		const button = (text: string): HTMLButtonElement =>
			Array.from(
				document.querySelectorAll<HTMLButtonElement>(".mji button"),
			).find((node) => node.textContent.startsWith(text)) as HTMLButtonElement;

		it("lists what the engine published, since before it was opened", () => {
			// published while the inspector is closed: kept all the same
			event.emit(event.LEVEL_LOADED, "cave");
			inspector.open();
			expect(panel().hidden).toBe(true);
			button("Events").click();
			expect(panel().hidden).toBe(false);
			expect(button("Events").getAttribute("aria-pressed")).toBe("true");
			expect(rows()).toContain('LEVEL_LOADED "cave"');
			// opening paused the game: that is an event too
			expect(rows()).toContain("STATE_PAUSE");
			// each with when it happened
			expect(document.querySelector(".mji-event-time")?.textContent).toMatch(
				/^\d+\.\d{3} s$/,
			);
		});

		it("counts an event published again with the same values", () => {
			inspector.open();
			inspector.toggleEvents(true);
			event.emit(event.LEVEL_LOADED, "forest");
			event.emit(event.LEVEL_LOADED, "forest");
			event.emit(event.LEVEL_LOADED, "forest");
			event.emit(event.LEVEL_LOADED, "lake");
			inspector.toggleEvents(true);
			const listed = rows();
			expect(listed).toContain('LEVEL_LOADED "forest" ×3');
			expect(listed[listed.length - 1]).toBe('LEVEL_LOADED "lake"');
			expect(inspector.events.entries.at(-2)?.count).toBe(3);
		});

		it("leaves out what is published every frame, unless asked", () => {
			inspector.open();
			inspector.toggleEvents(true);
			event.emit(event.GAME_UPDATE, 16);
			inspector.toggleEvents(true);
			expect(rows().some((row) => row.startsWith("GAME_UPDATE"))).toBe(false);
			const box = panel().querySelector<HTMLInputElement>(
				"input[type=checkbox]",
			) as HTMLInputElement;
			box.click();
			expect(inspector.events.includesEveryFrame).toBe(true);
			event.emit(event.GAME_UPDATE, 16);
			inspector.toggleEvents(true);
			expect(rows().some((row) => row.startsWith("GAME_UPDATE"))).toBe(true);
			box.click();
			expect(inspector.events.includesEveryFrame).toBe(false);
		});

		it("filters, pauses and clears", () => {
			inspector.open();
			inspector.toggleEvents(true);
			event.emit(event.LEVEL_LOADED, "tower");
			const filter = panel().querySelector(
				"input[type=search]",
			) as HTMLInputElement;
			filter.value = "tower";
			filter.dispatchEvent(new Event("input"));
			expect(rows()).toEqual(['LEVEL_LOADED "tower"']);
			expect(panel().textContent).toMatch(/1 of \d+ events/);
			filter.value = "";
			filter.dispatchEvent(new Event("input"));

			button("Pause").click();
			event.emit(event.LEVEL_LOADED, "missed");
			inspector.toggleEvents(true);
			expect(rows()).not.toContain('LEVEL_LOADED "missed"');
			expect(panel().textContent).toContain("paused");
			button("Resume").click();
			event.emit(event.LEVEL_LOADED, "seen");
			inspector.toggleEvents(true);
			expect(rows()).toContain('LEVEL_LOADED "seen"');

			button("Clear").click();
			expect(rows()).toEqual([]);
			expect(panel().textContent).toContain("No event yet");
		});

		it("takes the profiler's place, and opens on its key", () => {
			inspector.open();
			const profiler = document.querySelector(
				".mji-profiler:not(.mji-events)",
			) as HTMLElement;
			inspector.toggleProfiler(true);
			expect(profiler.hidden).toBe(false);
			event.emit(event.KEYDOWN, undefined, input.KEY.E, true);
			expect(panel().hidden).toBe(false);
			expect(profiler.hidden).toBe(true);
			inspector.toggleProfiler(true);
			expect(panel().hidden).toBe(true);
			expect(profiler.hidden).toBe(false);
		});

		it("stops listening when the plugin goes", () => {
			const log = new EventLog();
			log.start();
			event.emit(event.LEVEL_LOADED, "one");
			expect(log.entries).toHaveLength(1);
			expect(log.entries[0].name).toBe("LEVEL_LOADED");
			log.stop();
			event.emit(event.LEVEL_LOADED, "two");
			expect(log.entries).toHaveLength(1);
		});
	});

	describe("the animation preview", () => {
		let walker: Sprite;
		const readout = (): string =>
			document.querySelector(".mji-anim-readout")?.textContent ?? "";
		const chips = (): string[] =>
			Array.from(document.querySelectorAll(".mji-anim-chip")).map(
				(chip) => chip.textContent,
			);
		const control = (text: string): HTMLButtonElement =>
			Array.from(
				document.querySelectorAll<HTMLButtonElement>(
					".mji-anim-controls button",
				),
			).find((node) => node.textContent === text) as HTMLButtonElement;
		// the color in the middle of the frame the preview shows
		const shownColor = (): string => {
			const canvas = document.querySelector(
				".mji-anim-canvas",
			) as HTMLCanvasElement;
			const context = canvas.getContext("2d") as CanvasRenderingContext2D;
			const [r, g, b] = context.getImageData(
				Math.floor(canvas.width / 2),
				Math.floor(canvas.height / 2),
				1,
				1,
			).data;
			return `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
		};

		beforeEach(() => {
			walker = new Sprite(40, 40, {
				image: "walker-sheet",
				framewidth: 16,
				frameheight: 16,
			});
			walker.name = "walker";
			walker.addAnimation("walk", [0, 1, 2, 3], 100);
			walker.addAnimation("blink", [
				{ name: 3, delay: 40 },
				{ name: 0, delay: 250 },
			]);
			walker.setCurrentAnimation("walk");
			app.world.addChild(walker, 5);
			app.world.sortNow(true);
		});
		afterEach(() => {
			app.world.removeChildNow(walker);
		});

		it("lists a sprite's animations and shows the frame it is on", () => {
			inspector.open();
			inspector.select(walker);
			expect(sections()).toContain("Animation");
			expect(chips()).toEqual(
				expect.arrayContaining(["walk4", "blink2", "default4"]),
			);
			// the one the sprite plays is marked
			expect(
				document.querySelector(".mji-anim-chip.mji-playing")?.textContent,
			).toBe("walk4");
			expect(readout()).toBe("walk · frame 1 of 4 · 100 ms · 16 × 16");
			expect(shownColor()).toBe(COLORS[0]);
			// it follows the sprite as the game moves it on
			walker.setAnimationFrame(2);
			inspector.select(null);
			inspector.select(walker);
			expect(readout()).toBe("walk · frame 3 of 4 · 100 ms · 16 × 16");
			expect(shownColor()).toBe(COLORS[2]);
		});

		it("steps and scrubs through the frames without touching the sprite", () => {
			inspector.open();
			inspector.select(walker);
			control("▶|").click();
			expect(readout()).toContain("frame 2 of 4");
			expect(shownColor()).toBe(COLORS[1]);
			control("◀").click();
			control("◀").click();
			// round to the last frame
			expect(readout()).toContain("frame 4 of 4");
			expect(shownColor()).toBe(COLORS[3]);
			const scrub = document.querySelector(
				".mji-anim-scrub",
			) as HTMLInputElement;
			scrub.value = "2";
			scrub.dispatchEvent(new Event("input"));
			expect(readout()).toContain("frame 3 of 4");
			// the sprite itself is where it was
			expect(walker.getCurrentAnimationFrame()).toBe(0);
			expect(walker.isCurrentAnimation("walk")).toBe(true);
			// back to what the sprite shows
			control("Live").click();
			expect(readout()).toContain("frame 1 of 4");
			expect(control("Live").getAttribute("aria-pressed")).toBe("true");
		});

		it("plays another animation at its own speed, on its own clock", async () => {
			inspector.open();
			inspector.select(walker);
			const blink = Array.from(
				document.querySelectorAll<HTMLElement>(".mji-anim-chip"),
			).find((chip) => chip.textContent === "blink2") as HTMLElement;
			blink.click();
			// each frame with its own delay, and the game is paused all along
			expect(readout()).toBe("blink · frame 1 of 2 · 40 ms · 16 × 16");
			expect(shownColor()).toBe(COLORS[3]);
			expect(state.isPaused()).toBe(true);
			await wait(150);
			expect(readout()).toBe("blink · frame 2 of 2 · 250 ms · 16 × 16");
			expect(shownColor()).toBe(COLORS[0]);
			expect(walker.isCurrentAnimation("walk")).toBe(true);
			// paused, it stays on its frame
			control("⏸").click();
			await wait(350);
			expect(readout()).toContain("blink · frame 2 of 2");
		});

		it("is not shown for what has no animation", () => {
			inspector.open();
			const plain = new Renderable(0, 0, 10, 10);
			const still = new Sprite(80, 80, { image: "still-picture" });
			app.world.addChild(plain, 6);
			app.world.addChild(still, 7);
			inspector.select(plain);
			expect(sections()).not.toContain("Animation");
			// one picture that never changes
			inspector.select(still);
			expect(sections()).not.toContain("Animation");
			inspector.select(walker);
			expect(sections()).toContain("Animation");
			app.world.removeChildNow(plain);
			app.world.removeChildNow(still);
		});
	});
});
