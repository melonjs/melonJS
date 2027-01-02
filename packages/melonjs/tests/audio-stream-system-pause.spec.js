import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { state } from "../src/audio/state.ts";
import { audio } from "../src/index.js";
import { clickPage } from "./helpers/click-page.js";

/**
 * A streamed clip (`stream: true`, `html5: true` or `preload: false`) plays
 * through an `<audio>` element, and the system can pause that element itself:
 * iOS does when a video starts, a media key does too. The clip did not hear
 * of it: it went on saying it played, could not be resumed, and sent `end`
 * when it would have been over.
 *
 * The element also sends `pause` for what is not an outside pause: at its
 * natural end, and a moment late for a `pause()` of ours, when the clip may
 * already play again. Real elements here, and real time: a stand-in that
 * sends its events at once hides both.
 */

// a valid silent WAV as a data URL (same helper as the other audio specs;
// spec files do not share code)
const makeSilentWavDataUrl = (durationSec = 0.05) => {
	const sampleRate = 8000;
	const numSamples = Math.max(1, Math.floor(sampleRate * durationSec));
	const dataSize = numSamples * 2;
	const buf = new ArrayBuffer(44 + dataSize);
	const view = new DataView(buf);
	let p = 0;
	const writeStr = (s) => {
		for (let i = 0; i < s.length; i++) {
			view.setUint8(p++, s.charCodeAt(i));
		}
	};
	const writeU32 = (v) => {
		view.setUint32(p, v, true);
		p += 4;
	};
	const writeU16 = (v) => {
		view.setUint16(p, v, true);
		p += 2;
	};
	writeStr("RIFF");
	writeU32(36 + dataSize);
	writeStr("WAVE");
	writeStr("fmt ");
	writeU32(16);
	writeU16(1);
	writeU16(1);
	writeU32(sampleRate);
	writeU32(sampleRate * 2);
	writeU16(2);
	writeU16(16);
	writeStr("data");
	writeU32(dataSize);
	const bytes = new Uint8Array(buf);
	let bin = "";
	for (let i = 0; i < bytes.length; i++) {
		bin += String.fromCharCode(bytes[i]);
	}
	return `data:audio/wav;base64,${btoa(bin)}`;
};

const sleep = (ms) => {
	return new Promise((resolve) => {
		setTimeout(resolve, ms);
	});
};

/** wait until `test()` holds, or give up after `ms` */
const until = async (test, ms = 4000) => {
	const end = performance.now() + ms;
	while (!test() && performance.now() < end) {
		await sleep(10);
	}
	return test();
};

let count = 0;
let name;
let events;

/** load a streamed clip that writes down its events */
const load = (seconds) => {
	name = `outside-${count++}`;
	// its own list: a clip sends its events a moment later, by when the next
	// test may have begun
	const sent = [];
	events = sent;
	const on = {};
	for (const event of ["play", "pause", "stop", "end"]) {
		on[event] = (id) => {
			sent.push(`${event} ${id}`);
		};
	}
	audio.init("wav");
	return new Promise((resolve, reject) => {
		audio.load(
			{ name, src: makeSilentWavDataUrl(seconds), stream: true, on },
			resolve,
			reject,
		);
	});
};

const clip = () => {
	return state.tracks[name];
};
const voice = (id) => {
	return clip()._soundById(id);
};
const element = (id) => {
	return voice(id)._node;
};

/** the element's own events, from here on */
const listen = (id) => {
	const heard = [];
	for (const type of ["play", "playing"]) {
		element(id).addEventListener(type, () => {
			heard.push(type);
		});
	}
	return heard;
};

/** play the clip, and wait until it is heard */
const start = async (loop = false) => {
	const id = audio.play(name, loop);
	expect(
		await until(() => {
			return events.includes(`play ${id}`);
		}),
	).toBe(true);
	return id;
};

beforeEach(async () => {
	// a real click: the browser lets an `<audio>` element play after one
	if (!navigator.userActivation.hasBeenActive) {
		await clickPage();
	}
});

afterEach(() => {
	audio.unload(name);
});

describe("audio: a streamed clip the system pauses", () => {
	it("is paused, and says so once", async () => {
		await load(1);
		const id = await start();
		element(id).pause();
		await until(() => {
			return events.length > 1;
		});
		expect(audio.playing(name, id)).toBe(false);
		// past the end it would have had
		await sleep(1300);
		expect(events).toEqual([`play ${id}`, `pause ${id}`]);
	});

	it("goes on from there with resume(), to its end", async () => {
		await load(0.8);
		const id = await start();
		await sleep(200);
		element(id).pause();
		await until(() => {
			return !audio.playing(name, id);
		});
		const at = element(id).currentTime;
		expect(at).toBeGreaterThan(0.1);
		audio.resume(name, id);
		await until(() => {
			return !element(id).paused;
		});
		expect(element(id).currentTime).toBeGreaterThanOrEqual(at - 0.05);
		await until(() => {
			return events.includes(`end ${id}`);
		});
		await sleep(200);
		expect(events).toEqual([
			`play ${id}`,
			`pause ${id}`,
			`play ${id}`,
			`end ${id}`,
		]);
	});

	it("as music, goes on with resumeTrack()", async () => {
		await load(1);
		const id = audio.playTrack(name);
		await until(() => {
			return events.length > 0;
		});
		element(id).pause();
		await until(() => {
			return !audio.playing(name, id);
		});
		expect(audio.getCurrentTrack()).toBe(name);
		audio.resumeTrack();
		expect(
			await until(() => {
				return !element(id).paused && audio.playing(name, id);
			}),
		).toBe(true);
		audio.stopTrack();
	});

	it("stays paused through pauseAll() and resumeAll()", async () => {
		await load(1);
		const id = await start();
		element(id).pause();
		await until(() => {
			return !audio.playing(name, id);
		});
		audio.pauseAll();
		audio.resumeAll();
		await sleep(200);
		expect(element(id).paused).toBe(true);
		expect(audio.playing(name, id)).toBe(false);
	});

	it("while its start is pending is paused, not failed", async () => {
		await load(1);
		const errors = [];
		clip().on("playerror", () => {
			errors.push("playerror");
		});
		const id = audio.play(name);
		const node = element(id);
		// paused right in the call that starts it, before it is confirmed
		const play = node.play.bind(node);
		node.play = () => {
			delete node.play;
			const started = play();
			queueMicrotask(() => {
				node.pause();
			});
			return started;
		};
		await until(() => {
			return events.length > 0;
		});
		await sleep(100);
		expect(errors).toEqual([]);
		expect(events).toEqual([`pause ${id}`]);
		audio.resume(name, id);
		expect(
			await until(() => {
				return !node.paused && audio.playing(name, id);
			}),
		).toBe(true);
	});

	it("does not take another voice's pause off the queue", async () => {
		await load(1);
		const first = await start();
		const second = await start();
		// as while a third start is pending: calls wait in the queue
		clip()._playLock = true;
		audio.pause(name, second);
		element(first).pause();
		await until(() => {
			return !audio.playing(name, first);
		});
		expect(clip()._queue).toHaveLength(1);
		clip()._playLock = false;
		clip()._loadQueue();
		expect(audio.playing(name, second)).toBe(false);
		expect(element(second).paused).toBe(true);
	});

	it("and starts again at once plays on", async () => {
		await load(2);
		const id = await start();
		const node = element(id);
		// the `pause` event comes when the element already plays again
		node.pause();
		await node.play();
		await sleep(200);
		expect(events).toEqual([`play ${id}`]);
		expect(audio.playing(name, id)).toBe(true);
		audio.pause(name, id);
		expect(node.paused).toBe(true);
	});

	it("in a fade goes to the end of it, as with pause()", async () => {
		const volumes = [];
		for (const pause of [
			(id) => {
				audio.pause(name, id);
			},
			(id) => {
				element(id).pause();
			},
		]) {
			await load(2);
			const id = await start();
			audio.fade(name, 1, 0.25, 1000, id);
			await sleep(200);
			expect(element(id).volume).toBeGreaterThan(0.5);
			pause(id);
			await until(() => {
				return !audio.playing(name, id);
			});
			volumes.push(element(id).volume);
			audio.unload(name);
		}
		expect(volumes).toEqual([0.25, 0.25]);
		await load(0.1);
	});

	it("is not listened to once unloaded", async () => {
		await load(1);
		const id = await start();
		const node = element(id);
		audio.unload(name);
		await sleep(50);
		events.length = 0;
		node.dispatchEvent(new Event("pause"));
		await sleep(50);
		expect(events).toEqual([]);
		await load(0.1);
	});
});

describe("audio: a streamed clip the system leaves alone", () => {
	it("ends with `end`, and no `pause`", async () => {
		await load(0.3);
		const id = await start();
		await until(() => {
			return events.length > 1;
		});
		await sleep(200);
		expect(events).toEqual([`play ${id}`, `end ${id}`]);
		expect(audio.playing(name, id)).toBe(false);
	});

	it("loops with no `pause`", async () => {
		await load(0.3);
		const id = await start(true);
		expect(
			await until(() => {
				return events.length >= 5;
			}),
		).toBe(true);
		expect(events).not.toContain(`pause ${id}`);
		expect(events).not.toContain(`stop ${id}`);
		expect(audio.playing(name, id)).toBe(true);
	});

	it("paused and resumed at once plays, and can be paused again", async () => {
		await load(2);
		const id = await start();
		audio.pause(name, id);
		audio.resume(name, id);
		await sleep(300);
		expect(events).toEqual([`play ${id}`, `pause ${id}`, `play ${id}`]);
		expect(audio.playing(name, id)).toBe(true);
		expect(element(id).paused).toBe(false);
		audio.pause(name, id);
		await sleep(100);
		expect(audio.playing(name, id)).toBe(false);
		expect(element(id).paused).toBe(true);
	});

	it("sends no `pause` for a seek", async () => {
		await load(2);
		const id = await start();
		audio.seek(name, 1, id);
		await sleep(300);
		expect(events).toEqual([`play ${id}`]);
		expect(audio.playing(name, id)).toBe(true);
		expect(element(id).currentTime).toBeGreaterThan(1);
	});

	it("ends once, however often it was paused and resumed", async () => {
		await load(0.8);
		const id = await start();
		for (let i = 0; i < 3; i++) {
			audio.pause(name, id);
			await sleep(60);
			audio.resume(name, id);
			await sleep(60);
		}
		await until(() => {
			return events.includes(`end ${id}`);
		});
		await sleep(300);
		expect(
			events.filter((event) => {
				return event.startsWith("end");
			}),
		).toHaveLength(1);
	});

	it("paused just before its end does not end", async () => {
		await load(2);
		const id = await start();
		// its end timer runs a little early, as it does for a clip that took a
		// moment to start: it looks again a little later
		clip()._ended(voice(id));
		const at = element(id).currentTime;
		audio.pause(name, id);
		await sleep(300);
		expect(events).toEqual([`play ${id}`, `pause ${id}`]);
		expect(element(id).currentTime).toBeGreaterThanOrEqual(at);
	});

	it("ends once after its rate changed", async () => {
		await load(0.6);
		const id = await start();
		audio.rate(name, 1.5, id);
		await until(() => {
			return events.includes(`end ${id}`);
		});
		await sleep(300);
		expect(events).toEqual([`play ${id}`, `end ${id}`]);
	});

	it("unloaded while paused, does not end with the next clip", async () => {
		await load(1);
		const id = await start();
		const node = element(id);
		audio.pause(name, id);
		await sleep(50);
		audio.unload(name);
		const before = events;
		before.length = 0;
		// the element goes to another clip, and ends there
		node.dispatchEvent(new Event("ended"));
		await sleep(50);
		expect(before).toEqual([]);
		await load(0.1);
	});

	it("ends with its element, also after its rate changed", async () => {
		await load(3);
		const id = await start();
		audio.rate(name, 0.5, id);
		// moved near its end in the system's media controls
		element(id).currentTime = 2.9;
		expect(
			await until(() => {
				return events.includes(`end ${id}`);
			}, 1500),
		).toBe(true);
	});

	it("leaves nothing on its element when unloaded while it starts", async () => {
		const kept = new Set();
		const { addEventListener, removeEventListener } = EventTarget.prototype;
		const key = (type, fn) => {
			return [...kept].find((entry) => {
				return entry.type === type && entry.fn === fn;
			});
		};
		try {
			HTMLMediaElement.prototype.addEventListener = function (
				type,
				fn,
				...rest
			) {
				kept.add({ type, fn });
				return addEventListener.call(this, type, fn, ...rest);
			};
			HTMLMediaElement.prototype.removeEventListener = function (
				type,
				fn,
				...rest
			) {
				kept.delete(key(type, fn));
				return removeEventListener.call(this, type, fn, ...rest);
			};
			await load(1);
			const node = element(audio.play(name));
			const play = node.play.bind(node);
			let unloaded = false;
			node.play = () => {
				delete node.play;
				const started = play();
				queueMicrotask(() => {
					audio.unload(name);
					unloaded = true;
				});
				return started;
			};
			await until(() => {
				return unloaded;
			});
			expect(
				[...kept].map(({ type }) => {
					return type;
				}),
			).toEqual([]);
		} finally {
			delete HTMLMediaElement.prototype.addEventListener;
			delete HTMLMediaElement.prototype.removeEventListener;
		}
		await load(0.1);
	});

	it("whose start throws can be played again", async () => {
		await load(1);
		const errors = [];
		clip().on("playerror", () => {
			errors.push("playerror");
		});
		const first = audio.play(name);
		const node = element(first);
		node.play = () => {
			throw new DOMException("no", "InvalidStateError");
		};
		await until(() => {
			return errors.length > 0;
		});
		delete node.play;
		expect(errors).toEqual(["playerror"]);
		// what is asked of the clip next is done, not held for that start
		audio.volume(name, 0.25);
		expect(audio.volume(name)).toBe(0.25);
		const second = audio.play(name);
		expect(
			await until(() => {
				return events.includes(`play ${second}`);
			}, 1000),
		).toBe(true);
	});

	it("played twice at once is heard twice", async () => {
		await load(1);
		const first = audio.play(name);
		const second = audio.play(name);
		expect(second).not.toBe(first);
		expect(
			await until(() => {
				return !element(first).paused && !element(second).paused;
			}),
		).toBe(true);
	});

	it("stopped right after play() never starts", async () => {
		await load(1);
		const id = audio.play(name);
		const heard = listen(id);
		audio.stop(name, id);
		await sleep(300);
		expect(audio.playing(name, id)).toBe(false);
		expect(heard).toEqual([]);
		expect(events).toEqual([`stop ${id}`]);
	});

	it("unloaded right after play() stays silent", async () => {
		await load(1);
		const node = element(audio.play(name));
		audio.unload(name);
		await sleep(200);
		expect(node.paused).toBe(true);
		expect(events).toEqual([]);
		await load(0.1);
	});

	it("paused right after play() never starts, and resume() starts it", async () => {
		await load(1);
		const id = audio.play(name);
		const heard = listen(id);
		audio.pause(name, id);
		await sleep(300);
		expect(audio.playing(name, id)).toBe(false);
		expect(heard).toEqual([]);
		expect(events).toEqual([`pause ${id}`]);
		audio.resume(name, id);
		expect(
			await until(() => {
				return audio.playing(name, id) && !element(id).paused;
			}),
		).toBe(true);
	});

	it("held by pauseAll() right after play() starts with resumeAll()", async () => {
		await load(1);
		const id = audio.play(name);
		const heard = listen(id);
		audio.pauseAll();
		await sleep(200);
		expect(heard).toEqual([]);
		audio.resumeAll();
		expect(
			await until(() => {
				return audio.playing(name, id);
			}),
		).toBe(true);
	});

	it("moved right after play() starts there", async () => {
		await load(3);
		const id = audio.play(name);
		audio.seek(name, 2, id);
		await until(() => {
			return events.length > 0;
		});
		expect(element(id).currentTime).toBeGreaterThanOrEqual(2);
		await until(() => {
			return events.includes(`end ${id}`);
		}, 2500);
		expect(events).toEqual([`play ${id}`, `end ${id}`]);
	});

	it("played before it has loaded, and called off as it loads, leaves no play waiting", async () => {
		for (const call of ["pause", "stop"]) {
			name = `outside-${count++}`;
			audio.init("wav");
			await new Promise((resolve, reject) => {
				audio.load(
					{ name, src: makeSilentWavDataUrl(1), stream: true },
					() => {
						audio[call](name);
						resolve();
					},
					reject,
				);
				audio.play(name);
			});
			await sleep(200);
			expect(audio.playing(name)).toBe(false);
			expect(clip()._queue).toEqual([]);
			audio.unload(name);
		}
		await load(0.1);
	});

	it("unloaded while another voice's element loads stays silent", async () => {
		await load(1);
		await start();
		// a second voice has an element of its own, which has to load
		const second = audio.play(name);
		const node = element(second);
		const heard = listen(second);
		audio.unload(name);
		await sleep(300);
		expect(heard).toEqual([]);
		expect(node.paused).toBe(true);
		await load(0.1);
	});

	it("whose second voice cannot start is not held for it", async () => {
		await load(2);
		const first = await start();
		const errors = [];
		clip().on("playerror", () => {
			errors.push("playerror");
		});
		const node = element(audio.play(name));
		node.play = () => {
			throw new DOMException("no", "InvalidStateError");
		};
		await until(() => {
			return errors.length > 0;
		});
		delete node.play;
		audio.pause(name, first);
		expect(element(first).paused).toBe(true);
	});

	it("resumed right after play() starts once", async () => {
		await load(1);
		const id = audio.play(name);
		audio.resume(name, id);
		await sleep(300);
		expect(events).toEqual([`play ${id}`]);
	});
});

describe("audio: a streamed clip starts as it was asked to", () => {
	/** what the element is set to when it is told to play */
	const atStart = async (id) => {
		const node = element(id);
		const play = node.play.bind(node);
		let seen;
		node.play = () => {
			delete node.play;
			seen = {
				volume: Math.round(node.volume * 100) / 100,
				rate: node.playbackRate,
				muted: node.muted,
			};
			return play();
		};
		await until(() => {
			return seen !== undefined;
		});
		return seen;
	};

	it("at its volume", async () => {
		await load(1);
		const id = audio.play(name, { volume: 0.2 });
		expect((await atStart(id)).volume).toBe(0.2);
	});

	it("at its volume, as music", async () => {
		await load(1);
		const id = audio.playTrack(name, 0.3);
		expect((await atStart(id)).volume).toBe(0.3);
		audio.stopTrack();
	});

	it("silent, when it fades in", async () => {
		await load(1);
		const id = audio.playTrack(name);
		audio.fade(name, 0, 1, 500, id);
		expect((await atStart(id)).volume).toBeLessThan(0.1);
		audio.stopTrack();
	});

	it("at its rate", async () => {
		await load(1);
		const id = audio.play(name, { rate: 2 });
		expect((await atStart(id)).rate).toBe(2);
	});

	it("muted", async () => {
		await load(1);
		const id = audio.play(name);
		audio.mute(name, id);
		expect((await atStart(id)).muted).toBe(true);
		audio.unmute(name, id);
	});
});

/**
 * The system gives back what it took: after a call, when a media key is
 * pressed again. It starts the element, and the engine did not ask for it.
 */
describe("audio: a streamed clip the system starts again", () => {
	/** paused by the system for a moment, then started by it */
	const interrupted = async (id) => {
		element(id).pause();
		expect(
			await until(() => {
				return !audio.playing(name, id);
			}),
		).toBe(true);
		await element(id).play();
		expect(
			await until(() => {
				return audio.playing(name, id);
			}, 1000),
		).toBe(true);
	};

	it("plays, says so once, and ends once", async () => {
		await load(0.8);
		const id = await start();
		await interrupted(id);
		await until(() => {
			return events.includes(`end ${id}`);
		});
		await sleep(300);
		expect(events).toEqual([
			`play ${id}`,
			`pause ${id}`,
			`play ${id}`,
			`end ${id}`,
		]);
	});

	it("can be paused by the game", async () => {
		await load(2);
		const id = await start();
		await interrupted(id);
		audio.pause(name, id);
		expect(element(id).paused).toBe(true);
	});

	it("is held by pauseAll(), and goes on with resumeAll()", async () => {
		await load(2);
		const id = await start();
		await interrupted(id);
		audio.pauseAll();
		expect(element(id).paused).toBe(true);
		audio.resumeAll();
		expect(
			await until(() => {
				return !element(id).paused;
			}),
		).toBe(true);
	});

	it("as music, loops on", async () => {
		await load(0.5);
		const id = audio.playTrack(name);
		await until(() => {
			return events.length > 0;
		});
		await interrupted(id);
		expect(
			await until(() => {
				return (
					events.filter((event) => {
						return event.startsWith("end");
					}).length >= 2
				);
			}),
		).toBe(true);
		expect(audio.playing(name, id)).toBe(true);
		audio.stopTrack();
	});

	it("is not moved back by resumeTrack()", async () => {
		await load(3);
		const id = audio.playTrack(name);
		await until(() => {
			return events.length > 0;
		});
		await interrupted(id);
		await sleep(400);
		const at = element(id).currentTime;
		audio.resumeTrack();
		await sleep(100);
		expect(element(id).currentTime).toBeGreaterThanOrEqual(at);
		audio.stopTrack();
	});

	it("stays silent once the game has stopped it", async () => {
		await load(2);
		const id = await start();
		audio.stop(name, id);
		await sleep(50);
		const node = element(id);
		await node.play().catch(() => {});
		expect(
			await until(() => {
				return node.paused;
			}, 1000),
		).toBe(true);
		expect(audio.playing(name, id)).toBe(false);
		expect(events).toEqual([`play ${id}`, `stop ${id}`]);
	});
});
