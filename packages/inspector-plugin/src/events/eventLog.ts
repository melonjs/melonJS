import { event } from "melonjs";
import { className, formatNumber, formatValue } from "../util/format.ts";
import { asNumber, asText, read } from "../util/read.ts";
import { Store } from "../util/store.ts";

/** one event the engine published, as the log keeps it */
export interface LoggedEvent {
	/** the event's name in code, as `event.STATE_PAUSE` spells it */
	name: string;
	/** when it was published, in milliseconds since the page loaded */
	time: number;
	/** what it was published with, on one line */
	detail: string;
	/** how many times in a row it was published with the same values */
	count: number;
}

/** how many events the log keeps: the oldest are dropped */
const CAPACITY = 500;

/** how long one value of an event is written before it is cut */
const VALUE_LENGTH = 40;

/**
 * Events the engine publishes many times a second: a log that kept them
 * would hold nothing else. They are left out unless asked for.
 */
const EVERY_FRAME = new Set([
	"TICK",
	"GAME_BEFORE_UPDATE",
	"GAME_UPDATE",
	"GAME_AFTER_UPDATE",
	"GAME_BEFORE_DRAW",
	"GAME_AFTER_DRAW",
	"WORLD_STEP",
	"GAMEPAD_UPDATE",
	"POINTERMOVE",
	"VIEWPORT_ONCHANGE",
	"RENDER_TARGET_CHANGED",
]);

type Listen = (channel: string, listener: (...args: unknown[]) => void) => void;

// the engine's events by the name of their constant: `STATE_PAUSE`, ...
function engineEvents(): [name: string, channel: string][] {
	const events: [string, string][] = [];
	for (const [name, channel] of Object.entries(event)) {
		if (typeof channel === "string" && /^[A-Z][A-Z0-9_]*$/.test(name)) {
			events.push([name, channel]);
		}
	}
	return events;
}

// one value an event was published with, short enough for a line
function describe(value: unknown): string {
	let text: string;
	if (typeof value === "object" && value !== null) {
		const gameX = asNumber(read(value, "gameX"));
		const gameY = asNumber(read(value, "gameY"));
		if (gameX !== undefined && gameY !== undefined) {
			// a pointer: where it is on the game's screen
			return `pointer at ${formatNumber(Math.round(gameX))}, ${formatNumber(Math.round(gameY))}`;
		}
		const name = asText(read(value, "name"));
		text = formatValue(value);
		if (name !== undefined && text === className(value)) {
			// a renderable, a stage, a resource: which one
			text = `${text} "${name}"`;
		}
	} else if (typeof value === "string") {
		text = `"${value}"`;
	} else {
		text = formatValue(value);
	}
	return text.length > VALUE_LENGTH ? `${text.slice(0, VALUE_LENGTH)}…` : text;
}

/**
 * A record of the events the engine publishes, in the order they happen: a
 * state change, a level loaded, a key going down, a resize. What a game
 * reacts to, and when.
 *
 * It listens from the moment it starts, and keeps the last few hundred.
 * An event published again with the same values is counted, not repeated.
 * @category Inspector
 */
export class EventLog extends Store {
	/** the events kept, the oldest first */
	readonly entries: LoggedEvent[] = [];
	/**
	 * Goes up each time the log changes: what a view compares to redraw.
	 * An event that comes in tells nobody, as there are too many of them:
	 * whoever shows the log reads this now and then. Listeners are told of
	 * what is asked of the log: paused, cleared, or what it keeps.
	 */
	version = 0;
	private listening: [string, (...args: unknown[]) => void][] = [];
	private everyFrame = false;
	private paused = false;

	/** whether the events of every frame are kept too */
	get includesEveryFrame(): boolean {
		return this.everyFrame;
	}

	/** whether the log is paused: it listens, and keeps nothing */
	get isPaused(): boolean {
		return this.paused;
	}

	/** whether the log is listening */
	get isListening(): boolean {
		return this.listening.length > 0;
	}

	/** start listening to the engine's events */
	start(): void {
		if (this.isListening) {
			return;
		}
		const on = event.on as unknown as Listen;
		for (const [name, channel] of engineEvents()) {
			if (EVERY_FRAME.has(name) && !this.everyFrame) {
				continue;
			}
			const listener = (...args: unknown[]): void => {
				this.add(name, args);
			};
			on(channel, listener);
			this.listening.push([channel, listener]);
		}
	}

	/** stop listening; what was kept stays */
	stop(): void {
		const off = event.off as unknown as Listen;
		for (const [channel, listener] of this.listening) {
			off(channel, listener);
		}
		this.listening = [];
	}

	/**
	 * Keep the events the engine publishes every frame too (`GAME_UPDATE`,
	 * `POINTERMOVE`...), or leave them out again.
	 * @param include - true to keep them
	 */
	includeEveryFrame(include: boolean): void {
		if (include === this.everyFrame) {
			return;
		}
		this.everyFrame = include;
		if (this.isListening) {
			this.stop();
			this.start();
		}
		this.version++;
		this.changed();
	}

	/**
	 * Stop keeping events for a while, to read what is there, or go on.
	 * @param pause - true to pause
	 */
	pause(pause: boolean): void {
		this.paused = pause;
		this.version++;
		this.changed();
	}

	/** forget what was kept */
	clear(): void {
		this.entries.length = 0;
		this.version++;
		this.changed();
	}

	private add(name: string, args: unknown[]): void {
		if (this.paused) {
			return;
		}
		let detail: string;
		try {
			detail = args.map(describe).join(", ");
		} catch {
			detail = "(could not be read)";
		}
		const last = this.entries[this.entries.length - 1] as
			| LoggedEvent
			| undefined;
		if (last !== undefined && last.name === name && last.detail === detail) {
			last.count++;
			last.time = performance.now();
		} else {
			this.entries.push({ name, time: performance.now(), detail, count: 1 });
			if (this.entries.length > CAPACITY) {
				this.entries.shift();
			}
		}
		this.version++;
	}
}
