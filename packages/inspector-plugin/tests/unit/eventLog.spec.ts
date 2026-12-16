import { event, Renderable } from "melonjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EventLog } from "../../src/index.ts";

// published with whatever a test wants to see written
const emit = event.emit as (name: string, ...args: unknown[]) => void;

describe("the log of the engine's events", () => {
	let log: EventLog;

	beforeEach(() => {
		log = new EventLog();
		log.start();
	});
	afterEach(() => {
		log.stop();
	});

	// what the log kept, less the time
	const kept = (): string[] =>
		log.entries.map(
			(entry) =>
				`${entry.name}(${entry.detail})${entry.count > 1 ? `×${String(entry.count)}` : ""}`,
		);

	it("keeps each event under the name of its constant, with its values", () => {
		const before = performance.now();
		event.emit(event.LEVEL_LOADED, "cave");
		event.emit(event.STATE_PAUSE);
		expect(kept()).toEqual(['LEVEL_LOADED("cave")', "STATE_PAUSE()"]);
		expect(log.entries[0].time).toBeGreaterThanOrEqual(before);
		expect(log.entries[0].time).toBeLessThanOrEqual(performance.now());
		expect(log.isListening).toBe(true);
	});

	it("counts an event published again with the same values", () => {
		const version = log.version;
		event.emit(event.LEVEL_LOADED, "cave");
		event.emit(event.LEVEL_LOADED, "cave");
		event.emit(event.LEVEL_LOADED, "cave");
		event.emit(event.LEVEL_LOADED, "forest");
		event.emit(event.LEVEL_LOADED, "cave");
		expect(kept()).toEqual([
			'LEVEL_LOADED("cave")×3',
			'LEVEL_LOADED("forest")',
			'LEVEL_LOADED("cave")',
		]);
		// a view compares the version to know there is something to draw
		expect(log.version).toBe(version + 5);
	});

	it("writes each value on a line, short", () => {
		const hero = new Renderable(0, 0, 4, 4);
		hero.name = "hero";
		emit(event.LEVEL_LOADED, hero, 12.34567, true, null, [1, 2]);
		expect(kept()).toEqual([
			'LEVEL_LOADED(Renderable "hero", 12.346, true, none, 2 items)',
		]);
		log.clear();
		// what only has a name is told by it: a resource, a stage
		emit(event.LOADER_PROGRESS, 0.5, { name: "tiles", type: "image" });
		expect(kept()).toEqual(['LOADER_PROGRESS(0.5, Object "tiles")']);
		log.clear();
		// a pointer says where it is, a long text is cut
		emit(event.POINTERLOCKCHANGE, { gameX: 10.4, gameY: 20.6 });
		event.emit(event.LEVEL_LOADED, "x".repeat(100));
		expect(log.entries[0].detail).toBe("pointer at 10, 21");
		expect(log.entries[1].detail).toBe(`"${"x".repeat(39)}…`);
	});

	it("says so when a value cannot be read, and keeps the event", () => {
		const broken = {
			get gameX(): number {
				throw new Error("no");
			},
		};
		emit(event.LEVEL_LOADED, broken);
		expect(kept()).toEqual(["LEVEL_LOADED((could not be read))"]);
	});

	it("leaves out the events of every frame unless asked for them", () => {
		event.emit(event.GAME_UPDATE, 16);
		event.emit(event.GAME_BEFORE_DRAW, 16);
		expect(kept()).toEqual([]);
		expect(log.includesEveryFrame).toBe(false);
		log.includeEveryFrame(true);
		expect(log.includesEveryFrame).toBe(true);
		event.emit(event.GAME_UPDATE, 16);
		expect(kept()).toEqual(["GAME_UPDATE(16)"]);
		log.includeEveryFrame(false);
		event.emit(event.GAME_UPDATE, 32);
		expect(kept()).toEqual(["GAME_UPDATE(16)"]);
	});

	it("keeps nothing while paused, and goes on after", () => {
		log.pause(true);
		expect(log.isPaused).toBe(true);
		event.emit(event.LEVEL_LOADED, "missed");
		log.pause(false);
		event.emit(event.LEVEL_LOADED, "seen");
		expect(kept()).toEqual(['LEVEL_LOADED("seen")']);
	});

	it("drops the oldest past what it keeps", () => {
		for (let i = 0; i < 520; i++) {
			emit(event.LEVEL_LOADED, i);
		}
		expect(log.entries).toHaveLength(500);
		expect(log.entries[0].detail).toBe("20");
		expect(log.entries[499].detail).toBe("519");
	});

	it("listens once however often it is started, and not at all once stopped", () => {
		log.start();
		event.emit(event.LEVEL_LOADED, "once");
		expect(kept()).toEqual(['LEVEL_LOADED("once")']);
		log.stop();
		expect(log.isListening).toBe(false);
		event.emit(event.LEVEL_LOADED, "unheard");
		// what was kept stays
		expect(kept()).toEqual(['LEVEL_LOADED("once")']);
		log.clear();
		expect(log.entries).toEqual([]);
	});

	it("does not listen to a game's own events", () => {
		emit("my.game.event", 1);
		expect(kept()).toEqual([]);
	});
});
