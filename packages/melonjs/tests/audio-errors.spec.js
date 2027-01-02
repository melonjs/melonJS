import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { audioEngine, Sound } from "../src/audio/backend/core.ts";
import { failureOf } from "../src/audio/backend/errors.ts";
import { load as loadSound } from "../src/audio/playback.ts";
import { setStopOnAudioError, state } from "../src/audio/state.ts";
import { audio, loader } from "../src/index.js";

/**
 * How the audio backend reports a clip that cannot load or play, and what
 * the engine does about it.
 *
 * A streamed clip (`stream: true`, `html5: true` or `preload: false`) plays
 * through an `<audio>` element, which the autoplay policy can refuse before
 * the player's first gesture. It used to be marked ended and never tried
 * again: music started on a title screen stayed silent for good, while a
 * buffered clip played at the same moment started on the first click.
 *
 * The test page has had no gesture, so audio is locked. `userEvent.click`
 * is a real (trusted) click, the gesture a player would make.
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

/** wait until `test()` holds, or give up after `ms` */
const until = async (test, ms = 3000) => {
	const end = performance.now() + ms;
	while (!test() && performance.now() < end) {
		await new Promise((resolve) => {
			setTimeout(resolve, 20);
		});
	}
	return test();
};

const sleep = (ms) => {
	return new Promise((resolve) => {
		setTimeout(resolve, ms);
	});
};

/** declare a clip; resolves once the loader has reported it done */
const declare = (name, options = {}) => {
	audio.init("wav");
	return new Promise((resolve, reject) => {
		audio.load(
			{ name, src: makeSilentWavDataUrl(2), ...options },
			resolve,
			() => {
				reject(new Error(`load failed for ${name}`));
			},
		);
	});
};

/** the voices of a clip */
const voices = (name) => {
	return state.tracks[name]._sounds;
};

const declared = [];
let mediaPlay;
let warn;

afterEach(() => {
	mediaPlay?.mockRestore();
	mediaPlay = undefined;
	warn?.mockRestore();
	warn = undefined;
	audio.stopTrack();
	for (const name of declared.splice(0)) {
		audio.unload(name);
	}
});

/**
 * a streamed clip, declared for this test
 * @param name - its name
 * @returns the clip
 */
const streamed = async (name) => {
	declared.push(name);
	await declare(name, { stream: true });
	return state.tracks[name];
};

/**
 * Make every `<audio>` element's `play()` reject as the browser would, with
 * the element left paused, until `unblock()`; after that, play for real.
 * @param name - the `DOMException` name to reject with
 * @returns `calls()`, the plays that reached an element, and `unblock()`
 */
const refusePlays = (name = "NotAllowedError") => {
	const original = HTMLMediaElement.prototype.play;
	let refusing = true;
	let calls = 0;
	mediaPlay = vi
		.spyOn(HTMLMediaElement.prototype, "play")
		.mockImplementation(function () {
			calls++;
			if (refusing) {
				return Promise.reject(new DOMException("refused", name));
			}
			return original.call(this);
		});
	return {
		calls: () => {
			return calls;
		},
		unblock: () => {
			refusing = false;
		},
	};
};

/** collect what a clip's backend emits for an event, with its arguments */
const record = (clip, event) => {
	const seen = [];
	clip.on(event, (...args) => {
		seen.push(args);
	});
	return seen;
};

describe("audio: a streamed clip refused before the first gesture", () => {
	// First in the file, and under the browser's own policy: once the page
	// has had a click, it stays activated
	it("starts on the first gesture, as a buffered clip played with it does", async (ctx) => {
		const music = await streamed("policy-music");
		declared.push("policy-fx");
		await declare("policy-fx");
		const refusals = [];
		const original = HTMLMediaElement.prototype.play;
		mediaPlay = vi
			.spyOn(HTMLMediaElement.prototype, "play")
			.mockImplementation(function () {
				const started = original.call(this);
				started.catch((e) => {
					refusals.push(e.name);
				});
				return started;
			});
		const errors = record(music, "playerror");

		const id = audio.playTrack("policy-music");
		const fx = audio.play("policy-fx", true);
		await sleep(200);
		if (!refusals.includes("NotAllowedError")) {
			// the page was already activated: nothing was refused to test
			ctx.skip();
		}
		expect(audio.playing("policy-music", id)).toBe(false);
		// waiting, not failed
		expect(errors.length).toBe(0);

		await userEvent.click(document.body);

		expect(
			await until(() => {
				return audio.playing("policy-music", id);
			}),
		).toBe(true);
		expect(voices("policy-music")[0]._node.paused).toBe(false);
		// the buffered clip, through its context's resume
		expect(
			await until(() => {
				return audio.playing("policy-fx", fx);
			}),
		).toBe(true);
		audio.stop("policy-fx");
	});

	it("waits for the next gesture, and starts in it", async () => {
		const music = await streamed("wait-music");
		const plays = refusePlays();
		const errors = record(music, "playerror");

		const id = audio.playTrack("wait-music");
		await until(() => {
			return plays.calls() > 0;
		});
		await sleep(50);
		const voice = voices("wait-music")[0];
		expect(audio.playing("wait-music", id)).toBe(false);
		// still to play, not ended: nothing may reuse it
		expect(voice._ended).toBe(false);
		expect(voice._gestureWait).toBeTypeOf("function");
		expect(errors.length).toBe(0);

		plays.unblock();
		await userEvent.click(document.body);

		expect(
			await until(() => {
				return audio.playing("wait-music", id);
			}),
		).toBe(true);
		expect(plays.calls()).toBe(2);
		expect(voice._gestureWait).toBeUndefined();
		expect(audioEngine._gestureWaiters.length).toBe(0);
	});

	it("is held by pauseAll while it waits, and starts with resumeAll", async () => {
		await streamed("held-music");
		const plays = refusePlays();
		const id = audio.playTrack("held-music");
		await until(() => {
			return plays.calls() > 0;
		});
		await sleep(50);
		audio.pauseAll();

		// the gesture it waited for
		plays.unblock();
		await userEvent.click(document.body);
		await sleep(100);
		expect(audio.playing("held-music", id)).toBe(false);

		audio.resumeAll();
		expect(
			await until(() => {
				return audio.playing("held-music", id);
			}),
		).toBe(true);
	});

	it("is refused again by a gesture that does not count, and waits for one that does", async () => {
		await streamed("again-music");
		const plays = refusePlays();
		const id = audio.playTrack("again-music");
		await until(() => {
			return plays.calls() > 0;
		});
		await sleep(50);

		// still refused at the first gesture (a touchstart, in some browsers)
		await userEvent.click(document.body);
		await sleep(50);
		expect(plays.calls()).toBe(2);
		expect(audio.playing("again-music", id)).toBe(false);
		expect(voices("again-music")[0]._gestureWait).toBeTypeOf("function");

		plays.unblock();
		await userEvent.click(document.body);
		expect(
			await until(() => {
				return audio.playing("again-music", id);
			}),
		).toBe(true);
		expect(plays.calls()).toBe(3);
	});

	it("does not start on the gesture once stopped before it", async () => {
		await streamed("stopped-music");
		const plays = refusePlays();
		const id = audio.playTrack("stopped-music");
		await until(() => {
			return plays.calls() > 0;
		});
		await sleep(50);

		audio.stopTrack();
		expect(audioEngine._gestureWaiters.length).toBe(0);
		plays.unblock();
		await userEvent.click(document.body);
		await sleep(200);

		expect(plays.calls()).toBe(1);
		expect(audio.playing("stopped-music", id)).toBe(false);
		expect(voices("stopped-music")[0]._node.paused).toBe(true);
	});

	it("stays paused on the gesture once paused before it, and resume() starts it", async () => {
		await streamed("paused-music");
		const plays = refusePlays();
		const id = audio.play("paused-music");
		await until(() => {
			return plays.calls() > 0;
		});
		await sleep(50);

		audio.pause("paused-music", id);
		plays.unblock();
		await userEvent.click(document.body);
		await sleep(200);
		expect(plays.calls()).toBe(1);
		expect(audio.playing("paused-music", id)).toBe(false);

		audio.resume("paused-music", id);
		expect(
			await until(() => {
				return audio.playing("paused-music", id);
			}),
		).toBe(true);
	});

	it("waits once when played again before the gesture", async () => {
		await streamed("twice-music");
		const plays = refusePlays();
		const id = audio.play("twice-music");
		await until(() => {
			return plays.calls() > 0;
		});
		await sleep(50);
		audio.resume("twice-music", id);
		await until(() => {
			return plays.calls() > 1;
		});
		await sleep(50);
		expect(audioEngine._gestureWaiters.length).toBe(1);

		plays.unblock();
		await userEvent.click(document.body);
		expect(
			await until(() => {
				return audio.playing("twice-music", id);
			}),
		).toBe(true);
		expect(plays.calls()).toBe(3);
	});

	it("stops waiting when the clip is unloaded", async () => {
		await streamed("unloaded-music");
		const plays = refusePlays();
		audio.playTrack("unloaded-music");
		await until(() => {
			return plays.calls() > 0;
		});
		await sleep(50);
		audio.stopTrack();
		audio.play("unloaded-music");
		await until(() => {
			return plays.calls() > 1;
		});
		await sleep(50);
		expect(audioEngine._gestureWaiters.length).toBe(1);

		audio.unload("unloaded-music");
		declared.splice(declared.indexOf("unloaded-music"), 1);
		expect(audioEngine._gestureWaiters.length).toBe(0);
		plays.unblock();
		await userEvent.click(document.body);
		await sleep(100);
		expect(plays.calls()).toBe(2);
	});
});

describe("audio: a streamed start still pending", () => {
	/**
	 * Make `play()` start at once but confirm only when told, as a browser
	 * does while it fetches enough to play.
	 * @returns `confirm()`, once a play has reached an element
	 */
	const pendingStarts = () => {
		let confirm;
		mediaPlay = vi
			.spyOn(HTMLMediaElement.prototype, "play")
			.mockImplementation(function () {
				Object.defineProperty(this, "paused", {
					value: false,
					configurable: true,
				});
				return new Promise((resolve) => {
					confirm = resolve;
				});
			});
		return {
			reached: () => {
				return confirm !== undefined;
			},
			confirm: () => {
				confirm();
			},
			// the pooled element must not keep the paused value given above
			release: () => {
				for (const element of mediaPlay.mock.contexts) {
					delete element.paused;
				}
			},
		};
	};

	it("keeps a pause made before the start was confirmed", async () => {
		await streamed("pending-pause");
		const start = pendingStarts();
		const id = audio.play("pending-pause");
		await until(start.reached);

		// queued behind the pending start
		audio.pause("pending-pause", id);
		start.confirm();
		await sleep(100);
		start.release();

		expect(audio.playing("pending-pause", id)).toBe(false);
	});

	it("keeps a stop made before the start was confirmed", async () => {
		await streamed("pending-stop");
		const start = pendingStarts();
		const id = audio.playTrack("pending-stop");
		await until(start.reached);

		audio.stopTrack();
		start.confirm();
		await sleep(100);
		start.release();

		expect(audio.playing("pending-stop", id)).toBe(false);
		expect(voices("pending-stop")[0]._ended).toBe(true);
	});
});

describe("audio: a start that fails", () => {
	it("is reported once, with the browser's error, and named in the console", async () => {
		const music = await streamed("broken-music");
		refusePlays("NotSupportedError");
		warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const errors = record(music, "playerror");

		const id = audio.play("broken-music");
		await until(() => {
			return errors.length > 0;
		});
		await sleep(100);

		// the refusal was reported twice, by the rejection and by the paused
		// element right after the call
		expect(errors.length).toBe(1);
		const [voiceId, message, error] = errors[0];
		expect(voiceId).toBe(id);
		expect(error).toBeInstanceOf(DOMException);
		expect(failureOf(error)).toBe("unsupported");
		expect(message).toContain("NotSupportedError");
		expect(voices("broken-music")[0]._ended).toBe(true);
		expect(audioEngine._gestureWaiters.length).toBe(0);
		const said = warn.mock.calls.map((args) => {
			return args.join(" ");
		});
		expect(
			said.filter((m) => {
				return m.includes('audio clip "broken-music" could not play');
			}).length,
		).toBe(1);
	});

	it("after the element said it started leaves no end timer counting down", async () => {
		// a source that fails once loading: `play()` sets `paused` false at
		// once, then rejects, so the end timer was already set
		const music = await streamed("late-failure");
		mediaPlay = vi
			.spyOn(HTMLMediaElement.prototype, "play")
			.mockImplementation(function () {
				Object.defineProperty(this, "paused", {
					value: false,
					configurable: true,
				});
				return Promise.reject(new DOMException("refused", "NotSupportedError"));
			});
		warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const errors = record(music, "playerror");
		const ends = record(music, "end");

		const id = audio.play("late-failure");
		await until(() => {
			return errors.length > 0;
		});
		expect(errors.length).toBe(1);
		expect(music._endTimers[id]).toBeUndefined();
		delete voices("late-failure")[0]._node.paused;
		// past the clip's two seconds: no end for a start that never came
		await sleep(2300);
		expect(ends.length).toBe(0);
	}, 10000);

	it("cut short is reported to the backend, not in the console", async () => {
		const music = await streamed("aborted-music");
		refusePlays("AbortError");
		warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const errors = record(music, "playerror");

		audio.play("aborted-music");
		await until(() => {
			return errors.length > 0;
		});
		await sleep(100);
		expect(errors.length).toBe(1);
		expect(failureOf(errors[0][2])).toBe("interrupted");
		expect(
			warn.mock.calls.some((args) => {
				return args.join(" ").includes("aborted-music");
			}),
		).toBe(false);
	});
});

describe("audio: a clip that cannot load", () => {
	afterEach(() => {
		setStopOnAudioError(true);
		for (const name of Object.keys(state.retryCounters)) {
			delete state.retryCounters[name];
		}
	});

	/**
	 * load a clip that fails, counting its load attempts
	 * @returns how it ended, the attempts, and what the console said
	 */
	const failing = async (name, src) => {
		audio.init("wav");
		const attempts = vi.spyOn(Sound.prototype, "load");
		const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
		const loadErrors = [];
		try {
			const outcome = await new Promise((resolve) => {
				const timer = setTimeout(() => {
					resolve("hung");
				}, 15000);
				loadSound(
					{ name, src },
					() => {
						clearTimeout(timer);
						resolve("loaded");
					},
					() => {
						clearTimeout(timer);
						resolve("failed");
					},
				);
				state.tracks[name]?.on("loaderror", (...args) => {
					loadErrors.push(args);
				});
			});
			return {
				outcome,
				attempts: attempts.mock.calls.length,
				loadErrors,
				said: errorLog.mock.calls.map((args) => {
					return args.join(" ");
				}),
			};
		} finally {
			attempts.mockRestore();
			errorLog.mockRestore();
			delete state.tracks[name];
		}
	};

	it("fails at once when no codec can play its source", async () => {
		const { outcome, attempts, said } = await failing(
			"no-codec-clip",
			"data:audio/x-nonsense;base64,AAAA",
		);
		expect(outcome).toBe("failed");
		// tried once: three more could not find a codec either
		expect(attempts).toBe(1);
		expect(
			said.some((m) => {
				return m.includes("failed loading no-codec-clip: No codec support");
			}),
		).toBe(true);
	});

	it("fails at once when its bytes are not audio", async () => {
		const { outcome, attempts, said } = await failing(
			"not-audio-clip",
			"data:audio/wav;base64,bm90LWEtd2F2",
		);
		expect(outcome).toBe("failed");
		expect(attempts).toBe(1);
		expect(
			said.some((m) => {
				return m.includes(
					"failed loading not-audio-clip: Decoding audio data failed",
				);
			}),
		).toBe(true);
	});

	it("is tried again when its file could not be fetched, and says why it gave up", async () => {
		const { outcome, attempts, said, loadErrors } = await failing(
			"missing-clip",
			"tests/does-not-exist/",
		);
		// each failure with the element's own error, which says what failed
		expect(loadErrors.length).toBeGreaterThan(0);
		for (const [, , error] of loadErrors) {
			expect(error).toBeInstanceOf(MediaError);
			expect(failureOf(error)).toBe("network");
		}
		expect(outcome).toBe("failed");
		// the first attempt, its switch to streaming once the fetch failed,
		// and three more
		expect(attempts).toBe(5);
		expect(
			said.some((m) => {
				return m.includes("failed loading missing-clip: MediaError");
			}),
		).toBe(true);
	}, 30000);
});

describe("audio: a clip that failed to load", () => {
	// not audio at all: refused at once, with no retry to wait for
	const BROKEN = "data:audio/wav;base64,bm90LWEtd2F2";
	const WORKING = makeSilentWavDataUrl();

	beforeEach(() => {
		audio.init("wav");
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(console, "warn").mockImplementation(() => {});
	});

	afterEach(() => {
		vi.restoreAllMocks();
		setStopOnAudioError(true);
		audio.unloadAll();
		audio.enable();
	});

	const isListed = (name) => {
		return loader.getAssetList().some((asset) => {
			return asset.type === "audio" && asset.name === name;
		});
	};

	// a sound is refused with no reason: the console has it
	const outcomeOf = (asset) => {
		return loader.load(asset).then(
			() => {
				return "loaded";
			},
			() => {
				return "failed";
			},
		);
	};

	it("is fetched again by the next load", async () => {
		const asset = { name: "af-clip", type: "audio", src: BROKEN };
		for (let attempt = 0; attempt < 2; attempt++) {
			expect(await outcomeOf(asset)).toBe("failed");
			expect(isListed("af-clip")).toBe(false);
		}
		// the file is there this time
		expect(await outcomeOf({ ...asset, src: WORKING })).toBe("loaded");
		expect(audio.state("af-clip")).toBe("loaded");
		expect(isListed("af-clip")).toBe(true);
	});

	it("calls back for a second audio.load() too", async () => {
		const load = (src) => {
			return new Promise((resolve) => {
				const count = audio.load(
					{ name: "af-direct", src },
					() => {
						resolve("loaded");
					},
					() => {
						resolve("failed");
					},
				);
				if (count === 0) {
					resolve("already loaded");
				}
			});
		};
		expect(await load(BROKEN)).toBe("failed");
		expect(await load(WORKING)).toBe("loaded");
		// loaded for good: not fetched again
		expect(await load(WORKING)).toBe("already loaded");
	});

	it("leaves its bundle not loaded, and loading the bundle again tries again", async () => {
		loader.setBundle("af-bundle", [
			{ name: "af-music", type: "audio", src: BROKEN },
		]);
		for (let attempt = 0; attempt < 2; attempt++) {
			await expect(loader.load("af-bundle")).rejects.toThrow(
				"Failed loading resource",
			);
			expect(loader.isLoaded("af-bundle")).toBe(false);
		}
	});

	it("does not pass its failure on to the clip loaded after it", async () => {
		const asset = { name: "af-again", type: "audio", src: WORKING };
		// unloaded while it decodes, which it reports as a failure, and only
		// once the next one, longer to decode, has taken its name
		const first = outcomeOf(asset);
		audio.unload("af-again");
		const second = outcomeOf({ ...asset, src: makeSilentWavDataUrl(300) });
		expect(await first).toBe("failed");
		expect(await second).toBe("loaded");
		expect(isListed("af-again")).toBe(true);
		const clip = state.tracks["af-again"];
		await loader.load(asset);
		expect(state.tracks["af-again"]).toBe(clip);
	}, 30000);

	it("can still be played, silently, by a game that goes on without it", async () => {
		const asset = { name: "af-silent", type: "audio", src: BROKEN };
		expect(await outcomeOf(asset)).toBe("failed");
		expect(() => {
			audio.play("af-silent");
			audio.stop("af-silent");
		}).not.toThrow();
	});

	it("counts as loaded when audio errors are ignored", async () => {
		setStopOnAudioError(false);
		loader.setBundle("af-ignored", [
			{ name: "af-ignored-clip", type: "audio", src: BROKEN },
		]);
		await loader.load("af-ignored");
		expect(loader.isLoaded("af-ignored")).toBe(true);
	});
});
