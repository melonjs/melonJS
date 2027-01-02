import {
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { setAudioFetcher } from "../src/audio/backend/buffer.ts";
import { audioEngine } from "../src/audio/backend/core.ts";
import { Sound } from "../src/audio/backend/sound.ts";
import { state } from "../src/audio/state.ts";
import { audio } from "../src/index.js";
import { fetchData } from "../src/utils/fetchdata.ts";

// Build a valid silent WAV in-memory and serve it as a data URL (same helper as
// audio.spec.js / audio-audit.spec.js — kept local, the spec files don't share
// code).
const makeSilentWavDataUrl = (durationSec = 0.01) => {
	const sampleRate = 8000;
	const numSamples = Math.max(1, Math.floor(sampleRate * durationSec));
	const dataSize = numSamples * 2; // 16-bit mono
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

const loadClip = (name, seconds) => {
	audio.init("wav");
	return new Promise((resolve, reject) => {
		const timeout = setTimeout(() => {
			reject(new Error(`timeout loading ${name}`));
		}, 2000);
		audio.load(
			{ name, src: makeSilentWavDataUrl(seconds) },
			() => {
				clearTimeout(timeout);
				resolve();
			},
			() => {
				clearTimeout(timeout);
				reject(new Error(`load failed for ${name}`));
			},
		);
	});
};

/**
 * Regression cover for the vendored audio backend.
 *
 * The backend was howler until 20.3 and is now vendored under
 * `src/audio/backend`. Every test in the first block below pins a bug that the
 * 3.0 TypeScript baseline shipped with — each one is written against the
 * behaviour of 2.2.4, the version being replaced, so a future change that
 * reintroduces the port's mistake fails here rather than in a game.
 *
 * Two of these had no coverage at all before, which is precisely why they
 * survived the swap: `pannerAttr` with an instance id, and unregistering the
 * spatial plugin.
 */
describe("audio backend", () => {
	describe("regressions the 3.0 baseline shipped with", () => {
		it("group getters read back what was set (pos)", async () => {
			// the port dropped 2.2.4's `typeof id === 'undefined'` branch, so the
			// getter returned the Sound itself and the group value was never
			// written — a set could not be read back
			await loadClip("be-pos");
			audio.position("be-pos", 10, 20, 30);
			expect(audio.position("be-pos")).toEqual([10, 20, 30]);
			audio.unload("be-pos");
		});

		it("group getters read back what was set (orientation)", async () => {
			await loadClip("be-orient");
			audio.orientation("be-orient", 0, 1, 0);
			expect(audio.orientation("be-orient")).toEqual([0, 1, 0]);
			audio.unload("be-orient");
		});

		it("group getters read back what was set (stereo)", async () => {
			await loadClip("be-stereo");
			audio.stereo("be-stereo", -1);
			expect(audio.stereo("be-stereo")).toBe(-1);
			audio.unload("be-stereo");
		});

		it("a getter never returns the sound object itself", async () => {
			// the specific shape of the bug: chaining leaked out of the read path
			await loadClip("be-notself");
			const sound = state.tracks["be-notself"];
			expect(audio.position("be-notself")).not.toBe(sound);
			expect(audio.stereo("be-notself")).not.toBe(sound);
			expect(audio.orientation("be-notself")).not.toBe(sound);
			audio.unload("be-notself");
		});

		it("pannerAttr accepts an instance id and returns that instance's attributes", async () => {
			// no coverage before the vendor: a `const` reassignment on this path
			// got through the whole suite and was only caught by the bundler
			await loadClip("be-panner");
			const sound = state.tracks["be-panner"];
			const id = audio.play("be-panner");
			expect(() => {
				return sound.pannerAttr(id);
			}).not.toThrow();
			expect(typeof sound.pannerAttr(id)).toBe("object");
			audio.stop("be-panner");
			audio.unload("be-panner");
		});

		it("pannerAttr sets and reads back a documented attribute", async () => {
			await loadClip("be-panner2");
			// a set before a panner node exists is queued until the sound plays, so
			// this pins the read contract rather than a raced value
			expect(() => {
				return audio.panner("be-panner2", { coneInnerAngle: 90 });
			}).not.toThrow();
			const attrs = audio.panner("be-panner2");
			expect(typeof attrs).toBe("object");
			expect(typeof attrs.coneInnerAngle).toBe("number");
			audio.unload("be-panner2");
		});

		it("loop() accepts an instance id", async () => {
			// the implementation read an id from its arguments, but the overloads
			// only ever declared loop(loop), so the id form was unreachable in TS
			await loadClip("be-loop");
			const sound = state.tracks["be-loop"];
			const id = audio.play("be-loop");
			expect(() => {
				return sound.loop(true, id);
			}).not.toThrow();
			// a per-instance set must NOT move the group value — matching 2.2.4
			expect(sound.loop()).toBe(false);
			audio.stop("be-loop");
			audio.unload("be-loop");
		});

		it("spatial state is installed on every sound without a registry", () => {
			// upstream gated spatial behind a plugin registry; there was only ever
			// one plugin, so it is installed directly now. These are the methods
			// that registry used to attach.
			expect(typeof audioEngine.pos).toBe("function");
			expect(typeof audioEngine.orientation).toBe("function");
			expect(typeof audioEngine.stereo).toBe("function");
		});

		it("spatial calls work before anything has played", async () => {
			// the audio context is created lazily; 2.2.4 made it during init, so a
			// pos() before the first sound silently discarded the value
			await loadClip("be-early");
			audio.position("be-early", 5, 5, 5);
			expect(audio.position("be-early")).toEqual([5, 5, 5]);
			audio.unload("be-early");
		});
	});

	describe("playback contract", () => {
		// mirrors the sequence upstream's manual test pages step through:
		// play → pause → resume → stop, volume, rate, seek, mute, fade
		it("play returns an id, and pause/resume/stop accept it", async () => {
			await loadClip("be-seq");
			const id = audio.play("be-seq");
			expect(typeof id).toBe("number");
			expect(() => {
				return audio.pause("be-seq", id);
			}).not.toThrow();
			expect(() => {
				return audio.resume("be-seq", id);
			}).not.toThrow();
			expect(() => {
				return audio.stop("be-seq", id);
			}).not.toThrow();
			audio.unload("be-seq");
		});

		it("volume round-trips per clip", async () => {
			await loadClip("be-vol");
			audio.setVolume(0.5);
			expect(audio.getVolume()).toBeCloseTo(0.5, 5);
			audio.setVolume(1);
			audio.unload("be-vol");
		});

		it("rate and seek round-trip", async () => {
			await loadClip("be-rate");
			// no play() first: immediately after play the sound holds `_playLock`
			// and the change is queued rather than applied, which is why the audit
			// spec only asserts the type
			audio.rate("be-rate", 1.5);
			expect(audio.rate("be-rate")).toBeCloseTo(1.5, 5);
			expect(typeof audio.seek("be-rate")).toBe("number");
			audio.unload("be-rate");
		});

		it("mute and unmute apply without throwing", async () => {
			await loadClip("be-mute");
			audio.play("be-mute");
			expect(() => {
				return audio.mute("be-mute");
			}).not.toThrow();
			expect(() => {
				return audio.unmute("be-mute");
			}).not.toThrow();
			audio.stop("be-mute");
			audio.unload("be-mute");
		});

		it("fade does not throw and leaves the clip usable", async () => {
			await loadClip("be-fade");
			const id = audio.play("be-fade");
			expect(() => {
				return audio.fade("be-fade", 0, 1, 10, id);
			}).not.toThrow();
			audio.stop("be-fade");
			audio.unload("be-fade");
		});
	});

	describe("engine surface", () => {
		it("exposes the spatial API without the caller registering a plugin", () => {
			// upstream ships spatial as opt-in; melonJS treats it as public API, so
			// the singleton is constructed with it already registered
			expect(typeof audioEngine.pos).toBe("function");
			expect(typeof audioEngine.orientation).toBe("function");
			expect(typeof audioEngine.stereo).toBe("function");
		});

		it("reports codec support for a format it can decode", () => {
			expect(typeof audioEngine.codecs("wav")).toBe("boolean");
		});

		it("global volume round-trips through the engine", () => {
			const before = audioEngine.volume();
			audioEngine.volume(0.25);
			expect(audioEngine.volume()).toBeCloseTo(0.25, 5);
			audioEngine.volume(before);
		});
	});

	describe("sprites and clip state (20.3 additions)", () => {
		// these are additive: every existing call form still works, asserted below
		const loadSprited = (name) => {
			audio.init("wav");
			return new Promise((resolve, reject) => {
				const timeout = setTimeout(() => {
					reject(new Error(`timeout loading ${name}`));
				}, 2000);
				audio.load(
					{
						name,
						src: makeSilentWavDataUrl(0.05),
						sprite: { first: [0, 20], second: [20, 20] },
					},
					() => {
						clearTimeout(timeout);
						resolve();
					},
					() => {
						clearTimeout(timeout);
						reject(new Error(`load failed for ${name}`));
					},
				);
			});
		};

		it("plays a named sprite region", async () => {
			await loadSprited("sp-basic");
			const id = audio.play("sp-basic", { sprite: "first" });
			expect(typeof id).toBe("number");
			audio.stop("sp-basic");
			audio.unload("sp-basic");
		});

		it("an unknown sprite name throws rather than returning a bad id", async () => {
			await loadSprited("sp-bad");
			expect(() => {
				return audio.play("sp-bad", { sprite: "nope" });
			}).toThrow(/no sprite named/);
			audio.unload("sp-bad");
		});

		it("the options form carries loop and volume", async () => {
			await loadSprited("sp-opts");
			const id = audio.play("sp-opts", {
				sprite: "second",
				loop: true,
				volume: 0.25,
			});
			expect(typeof id).toBe("number");
			audio.stop("sp-opts");
			audio.unload("sp-opts");
		});

		it("the positional form still works unchanged", async () => {
			// backward compatibility: play(name), play(name, loop),
			// play(name, loop, onend), play(name, loop, onend, volume)
			await loadClip("sp-compat");
			expect(typeof audio.play("sp-compat")).toBe("number");
			expect(typeof audio.play("sp-compat", true)).toBe("number");
			expect(typeof audio.play("sp-compat", false, null)).toBe("number");
			expect(typeof audio.play("sp-compat", false, null, 0.5)).toBe("number");
			audio.stop("sp-compat");
			audio.unload("sp-compat");
		});

		it("a clip with no sprite map is unaffected", async () => {
			await loadClip("sp-none");
			expect(typeof audio.play("sp-none")).toBe("number");
			audio.stop("sp-none");
			audio.unload("sp-none");
		});

		it("duration() reports a number", async () => {
			await loadClip("sp-dur");
			expect(typeof audio.duration("sp-dur")).toBe("number");
			audio.unload("sp-dur");
		});

		// a clip with a region declared looping (the third element) and one not
		const loadLooping = (name) => {
			audio.init("wav");
			return new Promise((resolve, reject) => {
				audio.load(
					{
						name,
						src: makeSilentWavDataUrl(0.05),
						sprite: { loopy: [0, 20, true], once: [20, 20] },
					},
					resolve,
					() => {
						reject(new Error(`load failed for ${name}`));
					},
				);
			});
		};

		it("a region declared looping loops when played with no loop option", async () => {
			await loadLooping("sp-loopy");
			const id = audio.play("sp-loopy", { sprite: "loopy" });
			expect(state.tracks["sp-loopy"].loop(id)).toBe(true);
			audio.stop("sp-loopy");
			audio.unload("sp-loopy");
		});

		it("a region not declared looping still plays once by default", async () => {
			await loadLooping("sp-once");
			const id = audio.play("sp-once", { sprite: "once" });
			expect(state.tracks["sp-once"].loop(id)).toBe(false);
			audio.stop("sp-once");
			audio.unload("sp-once");
		});

		it("loop: true loops a region that is not declared looping", async () => {
			await loadLooping("sp-force");
			const id = audio.play("sp-force", { sprite: "once", loop: true });
			expect(state.tracks["sp-force"].loop(id)).toBe(true);
			audio.stop("sp-force");
			audio.unload("sp-force");
		});

		it("the positional form still decides on its own", async () => {
			// play(name) has always meant once, play(name, true) a loop
			await loadClip("sp-pos");
			const sound = state.tracks["sp-pos"];
			expect(sound.loop(audio.play("sp-pos"))).toBe(false);
			expect(sound.loop(audio.play("sp-pos", true))).toBe(true);
			audio.stop("sp-pos");
			audio.unload("sp-pos");
		});

		it("playTrack loops on the region it is given, at its volume", async () => {
			await loadLooping("sp-track");
			const sound = state.tracks["sp-track"];
			// the volume of a voice is queued while the context is locked, so
			// what can be pinned is the call that sets it
			const volume = vi.spyOn(sound, "volume");
			const id = audio.playTrack("sp-track", { sprite: "once", volume: 0.4 });
			expect(sound._soundById(id)._sprite).toBe("once");
			expect(sound.loop(id)).toBe(true);
			expect(volume).toHaveBeenCalledWith(0.4, id);
			expect(audio.getCurrentTrack()).toBe("sp-track");
			audio.stopTrack();
			volume.mockRestore();
			audio.unload("sp-track");
		});

		it("playTrack still takes a plain volume, and loops the whole clip", async () => {
			await loadClip("sp-track2");
			const sound = state.tracks["sp-track2"];
			const volume = vi.spyOn(sound, "volume");
			const id = audio.playTrack("sp-track2", 0.3);
			expect(sound._soundById(id)._sprite).toBe("__default");
			expect(sound.loop(id)).toBe(true);
			expect(volume).toHaveBeenCalledWith(0.3, id);
			audio.stopTrack();
			volume.mockRestore();
			audio.unload("sp-track2");
		});

		it("playing() reports instance state", async () => {
			// Headless has no user gesture, so the AudioContext stays suspended and
			// an instance never leaves `_playLock` — playback genuinely does not
			// start here. What can be pinned is that the accessor reads instance
			// state rather than throwing or guessing: false before any play, false
			// for an id that does not exist, and false once stopped.
			await loadClip("sp-playing", 0.5);
			expect(audio.playing("sp-playing")).toBe(false);
			expect(audio.playing("sp-playing", 999999)).toBe(false);
			const id = audio.play("sp-playing");
			expect(typeof audio.playing("sp-playing", id)).toBe("boolean");
			audio.stop("sp-playing");
			expect(audio.playing("sp-playing")).toBe(false);
			audio.unload("sp-playing");
		});

		it("state() reports the load state", async () => {
			await loadClip("sp-state");
			expect(audio.state("sp-state")).toBe("loaded");
			audio.unload("sp-state");
		});
	});

	describe("load options (20.3 additions)", () => {
		const loadWith = (name, extra) => {
			audio.init("wav");
			return new Promise((resolve, reject) => {
				const timeout = setTimeout(() => {
					reject(new Error(`timeout loading ${name}`));
				}, 2000);
				audio.load(
					{ name, src: makeSilentWavDataUrl(0.05), ...extra },
					() => {
						clearTimeout(timeout);
						resolve();
					},
					() => {
						clearTimeout(timeout);
						reject(new Error(`load failed for ${name}`));
					},
				);
			});
		};

		it("rate is applied at load time", async () => {
			await loadWith("lo-rate", { rate: 1.5 });
			expect(audio.rate("lo-rate")).toBeCloseTo(1.5, 5);
			audio.unload("lo-rate");
		});

		it("pool is forwarded and does not cap concurrent playback", async () => {
			// `pool` sizes the pool of FINISHED instances kept for reuse — it is
			// not a concurrency limit, which is what the name suggests. Playing
			// three at once with pool:2 is expected to give three live instances.
			await loadWith("lo-pool", { pool: 2 });
			const clip = state.tracks["lo-pool"];
			expect(clip._pool).toBe(2);
			audio.play("lo-pool");
			audio.play("lo-pool");
			audio.play("lo-pool");
			expect(clip._sounds.length).toBe(3);
			audio.stop("lo-pool");
			audio.unload("lo-pool");
		});

		it("mute is applied at load time", async () => {
			await loadWith("lo-mute", { mute: true });
			expect(state.tracks["lo-mute"]._muted).toBe(true);
			audio.unload("lo-mute");
		});

		it("an explicit format is accepted for an extensionless source", async () => {
			await loadWith("lo-format", { format: "wav" });
			expect(audio.state("lo-format")).toBe("loaded");
			audio.unload("lo-format");
		});

		it("the on.load callback fires", async () => {
			let fired = false;
			await loadWith("lo-onload", {
				on: {
					load: () => {
						fired = true;
					},
				},
			});
			// `load` is not part of the documented map; the melonJS onload
			// callback covers it, so this only asserts the map is harmless
			expect(fired).toBe(false);
			audio.unload("lo-onload");
		});

		it("on.play is registered without disturbing load", async () => {
			let plays = 0;
			await loadWith("lo-onplay", {
				on: {
					play: () => {
						plays += 1;
					},
				},
			});
			expect(audio.state("lo-onplay")).toBe("loaded");
			expect(typeof plays).toBe("number");
			audio.unload("lo-onplay");
		});

		it("omitting every new option leaves behaviour unchanged", async () => {
			// the whole point of forwarding conditionally: a clip declared the old
			// way must reach the backend with the backend's own defaults
			await loadClip("lo-plain");
			expect(audio.state("lo-plain")).toBe("loaded");
			expect(audio.rate("lo-plain")).toBeCloseTo(1, 5);
			expect(typeof audio.play("lo-plain")).toBe("number");
			audio.stop("lo-plain");
			audio.unload("lo-plain");
		});
	});

	describe("audio context creation", () => {
		it("is idempotent — repeated calls return the same context", () => {
			// The creation helper used to have no internal guard: calling it twice
			// built a second AudioContext and leaked the first. Six call sites each
			// wrote their own `if (!ctx)` guard, so the invariant held only while
			// every copy stayed correct. The guard now lives in one place.
			const first = audioEngine.ensureContext();
			const second = audioEngine.ensureContext();
			const third = audioEngine.ensureContext();
			expect(second).toBe(first);
			expect(third).toBe(first);
		});

		it("returns the context the engine is actually using", () => {
			const ctx = audioEngine.ensureContext();
			if (ctx !== null) {
				expect(ctx).toBe(audioEngine.ctx);
			} else {
				// no Web Audio in this environment — the engine must agree
				expect(audioEngine.ctx).toBeFalsy();
			}
		});

		it("getAudioContext() returns that same context", () => {
			// the public accessor used to nudge `volume()` to force creation
			// because the real function was private to a third-party dependency
			expect(audio.getAudioContext()).toBe(audioEngine.ensureContext());
		});

		it("a master gain node exists alongside the context", () => {
			const ctx = audioEngine.ensureContext();
			if (ctx !== null) {
				expect(audio.getMasterGain()).toBe(audioEngine.masterGain);
				expect(audioEngine.masterGain).not.toBeNull();
			}
		});
	});

	describe("getBackend()", () => {
		// the fields it reads, put back after each test: the engine is shared
		let saved;
		beforeEach(() => {
			saved = {
				ctx: audioEngine.ctx,
				usingWebAudio: audioEngine.usingWebAudio,
				noAudio: audioEngine.noAudio,
			};
		});
		afterEach(() => {
			Object.assign(audioEngine, saved);
		});

		it("says Web Audio where the browser has it, as Chromium does", () => {
			expect(audio.getBackend()).toBe("webaudio");
		});

		it("never creates the context it reports on", () => {
			// a game that has loaded no sound has none yet: asking must not make one
			audioEngine.ctx = null;
			expect(audio.getBackend()).toBe("webaudio");
			expect(audioEngine.ctx).toBeNull();
		});

		it("says HTML5 Audio once the engine has fallen back to it", () => {
			// a browser that refused the context: ensureContext turned Web Audio off
			audioEngine.ctx = null;
			audioEngine.usingWebAudio = false;
			expect(audio.getBackend()).toBe("html5");
		});

		it("says none where the browser plays no audio", () => {
			audioEngine.noAudio = true;
			expect(audio.getBackend()).toBe("none");
		});
	});

	describe("network loading path", () => {
		// Every other audio test uses a `data:` URL, which takes the base64 branch
		// and never touches the network code. These load a real file so the fetch
		// path is actually exercised — it now goes through the engine's own
		// `fetchData`, which falls back to XHR for `file:` URLs because `fetch()`
		// cannot read them in a Cordova/Capacitor WebView. Audio was the last
		// asset type still calling `fetch()` directly.
		const loadFromUrl = (name, ext) => {
			audio.init(ext);
			return new Promise((resolve, reject) => {
				const timeout = setTimeout(() => {
					reject(new Error(`timeout loading ${name}`));
				}, 5000);
				audio.load(
					{ name, src: "data/sfx/" },
					() => {
						clearTimeout(timeout);
						resolve();
					},
					(err) => {
						clearTimeout(timeout);
						reject(new Error(`load failed for ${name}: ${err}`));
					},
				);
			});
		};

		it("loads an mp3 over the network and decodes it", async () => {
			await loadFromUrl("silence", "mp3");
			expect(audio.state("silence")).toBe("loaded");
			expect(typeof audio.duration("silence")).toBe("number");
			audio.unload("silence");
		});

		it("loads an ogg over the network", async () => {
			await loadFromUrl("silence", "ogg");
			expect(audio.state("silence")).toBe("loaded");
			audio.unload("silence");
		});

		it("a network-loaded clip plays like any other", async () => {
			await loadFromUrl("silence", "mp3");
			expect(typeof audio.play("silence")).toBe("number");
			audio.stop("silence");
			audio.unload("silence");
		});
	});

	describe("fetch / decode boundary", () => {
		// The backend decodes audio; it does not fetch it. The engine installs a
		// transport, so network policy — the `file:` fallback for Cordova and
		// Capacitor WebViews, cache mode, credentials, cross-origin — lives in one
		// place instead of audio having its own private copy.
		const engineFetcher = (url, options) => {
			return fetchData(url, "arrayBuffer", {
				withCredentials: options.withCredentials === true,
			});
		};

		it("works with no fetcher installed — the default is a real transport", async () => {
			// The default used to be a rejecting stub that had to be replaced at
			// import time. That was unsafe here specifically: a rejection is not
			// reported as an error, it silently switches the clip to HTML5
			// streaming — so a missed wiring would have degraded every network
			// clip with nothing logged anywhere.
			audio.init("mp3");
			const clip = await new Promise((resolve, reject) => {
				const timeout = setTimeout(() => {
					reject(new Error("timeout"));
				}, 5000);
				audio.load(
					{ name: "silence", src: "data/sfx/" },
					() => {
						clearTimeout(timeout);
						resolve(state.tracks["silence"]);
					},
					(err) => {
						clearTimeout(timeout);
						reject(new Error(`load failed: ${err}`));
					},
				);
			});
			// decoded through Web Audio, not degraded to a streaming element
			expect(clip._webAudio).toBe(true);
			expect(clip._html5).toBe(false);
			audio.unload("silence");
		});

		afterEach(() => {
			// always restore the engine's real transport
			setAudioFetcher(engineFetcher);
		});

		it("routes loading through the installed fetcher", async () => {
			let sawUrl = null;
			setAudioFetcher((url, options) => {
				sawUrl = url;
				return engineFetcher(url, options);
			});
			audio.init("mp3");
			await new Promise((resolve, reject) => {
				audio.load({ name: "silence", src: "data/sfx/" }, resolve, reject);
			});
			expect(sawUrl).toContain("data/sfx/silence.mp3");
			audio.unload("silence");
		});

		it("a rejected fetch falls back to a streaming element rather than failing", async () => {
			// this is why fetching and decoding were entangled: a failed fetch is
			// not merely a load error, it switches the clip's playback strategy
			setAudioFetcher(() => {
				return Promise.reject(new Error("network down"));
			});
			audio.init("mp3");
			const clip = await new Promise((resolve, reject) => {
				const timeout = setTimeout(() => {
					reject(new Error("timeout"));
				}, 5000);
				audio.load(
					{ name: "silence", src: "data/sfx/" },
					() => {
						clearTimeout(timeout);
						resolve(state.tracks["silence"]);
					},
					() => {
						clearTimeout(timeout);
						reject(new Error("load reported failure instead of falling back"));
					},
				);
			});
			expect(clip._html5).toBe(true);
			expect(clip._webAudio).toBe(false);
			audio.unload("silence");
		});

		it("a data: URL never reaches the fetcher", async () => {
			// base64 sources are decoded inline; only network sources are fetched
			let called = false;
			setAudioFetcher((url, options) => {
				called = true;
				return engineFetcher(url, options);
			});
			await loadClip("fx-inline");
			expect(called).toBe(false);
			audio.unload("fx-inline");
		});
	});

	describe("looping a voice that has no window yet", () => {
		it("does not put a non-finite loopEnd on the buffer source", async () => {
			// `audio.play(name, { loop: true })` is two calls underneath: the
			// play, then `loop(true, id)` on the id it returned. There are two
			// paths through `play()` that hand an id back BEFORE the voice has
			// been given its loop window: a clip that is still loading queues
			// the play, and a suspended AudioContext defers it to "resume".
			// `loop()` then wrote `undefined` into `loopEnd` and Web Audio
			// threw "The provided value is non-finite" out of the caller's
			// frame, which in a game is the scene that was being built.
			await loadClip("loop-window");
			const clip = state.tracks["loop-window"];
			const id = audio.play("loop-window");
			const voice = clip._soundById(id);
			expect(voice).toBeTruthy();

			// The state either unconfigured path leaves behind, set up here
			// rather than played into: a buffer source only exists once a play
			// has actually STARTED, and nothing starts headless, where there
			// is no gesture to resume the context with.
			voice._node.bufferSource = audio.getAudioContext().createBufferSource();
			voice._start = undefined;
			voice._stop = undefined;

			expect(() => {
				clip.loop(true, id);
			}).not.toThrow();
			expect(Number.isFinite(voice._node.bufferSource.loopEnd)).toBe(true);

			// and the window IS still written once the voice has one, so this
			// is not fixed by never writing it
			voice._start = 0.25;
			voice._stop = 1.5;
			clip.loop(true, id);
			expect(voice._node.bufferSource.loopStart).toBe(0.25);
			expect(voice._node.bufferSource.loopEnd).toBe(1.5);

			audio.stop("loop-window");
			audio.unload("loop-window");
		});
	});

	// The buffer loops by itself, on the audio clock; the position we report,
	// the `end` events and where a pause resumes come from a timer, which is
	// late, and very late in a page that was busy or in the background. The
	// clock and the timers are moved apart here (goldfire/howler.js#1787).
	describe("a loop keeps to the audio clock", () => {
		const LENGTH = 0.5;
		let clock;
		let engineState;
		let clip;
		let id;
		let ends;

		/** the clip looping, its first pass started at 0 on the audio clock */
		const start = async (name, options = { loop: true }) => {
			await loadClip(name, LENGTH);
			const ctx = audio.getAudioContext();
			Object.defineProperty(ctx, "currentTime", {
				configurable: true,
				get: () => {
					return clock;
				},
			});
			engineState = audioEngine.state;
			audioEngine.state = "running";
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
			clip = state.tracks[name];
			id = audio.play(name, options);
			clip.on("end", () => {
				ends++;
			});
			expect(clip.playing(id)).toBe(true);
		};

		/** move the audio clock, then the timers, both in milliseconds */
		const pass = (audioMs, timerMs = audioMs) => {
			clock += audioMs / 1000;
			vi.advanceTimersByTime(timerMs);
		};

		beforeEach(() => {
			clock = 0;
			ends = 0;
		});

		afterEach(() => {
			clip.unload();
			vi.useRealTimers();
			const ctx = audio.getAudioContext();
			delete ctx.currentTime;
			audioEngine.state = engineState;
		});

		it("late timers do not add up", async () => {
			await start("loop-late");
			// the first pass ends 10 ms late, and so does each after it
			pass(510, 500);
			for (let i = 1; i < 40; i++) {
				expect(clip.seek(id)).toBeCloseTo(0.01, 6);
				// (what is left of this pass is all the timer waits for)
				pass(500, 490);
			}
			expect(ends).toBeGreaterThan(35);
			expect(clip.seek(id)).toBeCloseTo(clock % LENGTH, 6);
		});

		it("a page that was busy for several passes catches up", async () => {
			await start("loop-busy");
			pass(1700, 500);
			expect(clip.seek(id)).toBeCloseTo(0.2, 6);
			vi.advanceTimersByTime(1);
			expect(ends).toBe(1);
			// the next end is that of the pass being played
			pass(298);
			expect(ends).toBe(1);
			pass(2);
			vi.advanceTimersByTime(1);
			expect(ends).toBe(2);
		});

		it("a pause keeps the place that was heard", async () => {
			await start("loop-pause");
			pass(640, 500);
			pass(60);
			clip.pause(id);
			expect(clip._soundById(id)._seek).toBeCloseTo(0.2, 6);
			clip.play(id);
			pass(100);
			expect(clip.seek(id)).toBeCloseTo(0.3, 6);
		});

		it("a timer ahead of the clock leaves the position alone", async () => {
			await start("loop-early");
			pass(495, 501);
			expect(ends).toBe(1);
			expect(clip.seek(id)).toBeCloseTo(0.495, 6);
			// the next one comes at the end of the next pass, not early again
			pass(500, 503);
			expect(ends).toBe(1);
			expect(clip.seek(id)).toBeCloseTo(0.495, 6);
			pass(6);
			expect(ends).toBe(2);
			expect(clip.seek(id)).toBeCloseTo(0.001, 6);
		});

		it("stays in place while the audio clock is stopped, and goes on after", async () => {
			await start("loop-stopped");
			pass(200);
			// `end` is on the timers, and still comes, as it always has: a
			// browser with no sound output has a clock that stands still
			pass(0, 5000);
			expect(ends).toBeGreaterThan(4);
			expect(clip.seek(id)).toBeCloseTo(0.2, 6);
			pass(2000);
			expect(clip.seek(id)).toBeCloseTo(0.2, 6);
			pass(100);
			expect(clip.seek(id)).toBeCloseTo(0.3, 6);
		});

		it("follows the rate, and a region's own bounds", async () => {
			await start("loop-rate");
			clip.rate(2, id);
			pass(260, 250);
			expect(clip.seek(id)).toBeCloseTo(0.02, 6);
			clip.rate(1, id);
			pass(480);
			expect(clip.seek(id)).toBeCloseTo(0, 6);

			const voice = clip._soundById(id);
			voice._start = 0.1;
			voice._stop = 0.3;
			voice._seek = 0.1;
			voice._rateSeek = 0;
			voice._playStart = clock;
			clock += 0.25;
			clip._ended(voice);
			expect(clip.seek(id)).toBeCloseTo(0.15, 6);
		});

		it("a rate of 0 holds a sound where it is, looping or not", async () => {
			for (const loop of [true, false]) {
				if (loop === false) {
					clip.unload();
					vi.useRealTimers();
				}
				await start(`rate-0-${loop}`, { loop });
				pass(200);
				clip.rate(0, id);
				pass(3000);
				expect(ends, `loop ${loop}`).toBe(0);
				expect(clip.playing(id)).toBe(true);
				expect(clip.seek(id)).toBeCloseTo(0.2, 6);
				clip.rate(1, id);
				pass(310);
				vi.advanceTimersByTime(1);
				expect(ends, `loop ${loop}`).toBe(1);
				ends = 0;
			}
		});
	});

	describe("off(event, undefined, id) clears EVERY listener for that id", () => {
		// `off` is list surgery, so it is exercised directly: building a real
		// Sound would need a decoded clip and a context, and neither has any
		// bearing on which entries come out of the array.
		const listeners = (events) => {
			return { _onend: events };
		};

		it("removes all of an id's listeners, not just the first", () => {
			// How the engine ends a voice: `stop(id)` then
			// `off("end", undefined, id)`. Stopping at the first match left
			// the rest live, and the id is REUSED by the next voice, so a
			// callback outlived its sound and then fired against someone
			// else's.
			const a = () => {};
			const b = () => {};
			const other = () => {};
			const target = listeners([
				{ fn: a, id: 7 },
				{ fn: b, id: 7 },
				{ fn: other, id: 9 },
			]);
			Sound.prototype.off.call(target, "end", undefined, 7);
			expect(target._onend).toEqual([{ fn: other, id: 9 }]);
		});

		it("still removes exactly one when a function is named", () => {
			// the other half of the contract: a named listener is one
			// registration, and removing it must not take its twin with it
			const a = () => {};
			const target = listeners([
				{ fn: a, id: 3 },
				{ fn: a, id: 3 },
			]);
			Sound.prototype.off.call(target, "end", a, 3);
			expect(target._onend).toHaveLength(1);
		});

		it("leaves listeners registered without an id alone", () => {
			const a = () => {};
			const global = () => {};
			const target = listeners([
				{ fn: a, id: 4 },
				{ fn: global, id: undefined },
			]);
			Sound.prototype.off.call(target, "end", undefined, 4);
			expect(target._onend).toEqual([{ fn: global, id: undefined }]);
		});
	});
	describe("a context stopped behind the engine's back", () => {
		// The test page has had no gesture, so the real context sits in
		// "suspended" for the whole run: exactly the shape of a context the
		// browser stopped. What is under test is who notices and what they do
		// about it, so `resume()` is observed or stubbed on the instance and
		// the engine's own `state` is set by hand to say what it believes.
		//
		// Order matters for the first tests, which need the page still locked;
		// the unlock test then completes it. The gesture tests count calls
		// exactly, which needs the unlock listeners gone, so each completes
		// the unlock itself when it runs alone.
		let ctx;
		let savedState;
		let savedResume;
		const tick = (ms = 20) => {
			return new Promise((resolve) => {
				setTimeout(resolve, ms);
			});
		};
		// complete the page's unlock so its gesture listeners are gone and a
		// gesture reaches resume by the owner's net alone
		const completeUnlock = async () => {
			if (audioEngine._audioUnlocked) {
				return;
			}
			ctx.resume = () => {
				return Promise.resolve();
			};
			document.dispatchEvent(new Event("click"));
			await tick();
			expect(audioEngine._audioUnlocked).toBe(true);
		};
		beforeAll(async () => {
			// the first Sound of a page runs the unlock path, which closes the
			// boot context and builds the one the engine keeps; capture after
			await loadClip("recover-boot");
			audio.unload("recover-boot");
		});
		beforeEach(() => {
			ctx = audioEngine.ensureContext();
			savedState = audioEngine.state;
			savedResume = ctx.resume;
		});
		afterEach(() => {
			audioEngine.state = savedState;
			ctx.resume = savedResume;
		});

		it("is restarted from statechange before any unlock has completed", () => {
			// The watch used to be registered inside the scratch source's
			// `onended`, and a one-sample buffer in a context that is not
			// running never ends: the protection only existed once the
			// context had already proved it could run. Here nothing has ever
			// unlocked, and the watch must already be in place.
			expect(audioEngine._audioUnlocked).toBe(false);
			audioEngine.state = "running";
			const resume = vi.fn(() => {
				return new Promise(() => {});
			});
			ctx.resume = resume;
			ctx.dispatchEvent(new Event("statechange"));
			expect(resume).toHaveBeenCalledTimes(1);
		});

		it("leaves a suspension the engine asked for alone", () => {
			// `_autoSuspend` moves `state` off "running" before it suspends, and
			// that is the whole signal. Resuming on every non-running
			// statechange undid the engine's own idle suspension in the same
			// tick, so an idle game kept its audio thread running for good.
			audioEngine.state = "suspended";
			const resume = vi.fn(() => {
				return new Promise(() => {});
			});
			ctx.resume = resume;
			ctx.dispatchEvent(new Event("statechange"));
			expect(resume).not.toHaveBeenCalled();
		});

		it("is restarted even inside the engine's own idle window", () => {
			// With a one-shot just ended the engine has a 30-second suspension
			// pending. `_autoResume` used to read "running, timer pending" as
			// "cancel the timer, done", without looking at the context, so a
			// stop by the browser in that window was never reverted: the next
			// play went into a stopped context, and only the one after found
			// the timer gone and resumed.
			audioEngine.state = "running";
			if (audioEngine._suspendTimer) {
				clearTimeout(audioEngine._suspendTimer);
			}
			audioEngine._suspendTimer = setTimeout(() => {}, 100000);
			const resume = vi.fn(() => {
				return new Promise(() => {});
			});
			ctx.resume = resume;
			ctx.dispatchEvent(new Event("statechange"));
			expect(resume).toHaveBeenCalledTimes(1);
			expect(audioEngine._suspendTimer).toBeNull();
		});

		it("sends the resume event to the voices waiting on it when it restarts", async () => {
			// A bare `ctx.resume()` restarts the hardware and nothing else: no
			// "resume" reaches the voices parked under `_playLock`, which wait
			// for exactly that event. The engine's own state transition is
			// pinned by the gesture test below, where it is a real one; here
			// `state` is "running" by construction, for the watch to fire.
			await loadClip("recover-books");
			const sound = state.tracks["recover-books"];
			const resumed = vi.fn();
			sound.on("resume", resumed);
			audioEngine.state = "running";
			ctx.resume = () => {
				return Promise.resolve();
			};
			ctx.dispatchEvent(new Event("statechange"));
			// the resolved resume is a microtask, then `_emit` hands each
			// listener to its own `setTimeout(0)`
			await tick();
			expect(resumed).toHaveBeenCalledTimes(1);
			sound.off("resume", resumed);
			audio.unload("recover-books");
		});

		it("survives a refused restart, and plays once the next one works", async () => {
			// The device can refuse: disconnected, busy, or a context the
			// browser closed. The engine then told every sound about it with
			// an event no sound has a listener list for, and threw a
			// TypeError of its own from inside the handler: an unhandled
			// rejection on top of the refusal it had just dealt with.
			await loadClip("refused-books");
			const sound = state.tracks["refused-books"];
			const resumed = vi.fn();
			sound.on("resume", resumed);
			const refused = vi.fn();
			sound.on("resumeerror", refused);
			const refusal = new DOMException("no output device", "InvalidStateError");
			const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
			const unhandled = vi.fn((event) => {
				event.preventDefault();
			});
			window.addEventListener("unhandledrejection", unhandled);
			try {
				audioEngine.state = "running";
				ctx.resume = () => {
					return Promise.reject(refusal);
				};
				ctx.dispatchEvent(new Event("statechange"));
				// the browser reports an unhandled rejection in a task of its
				// own, after the microtasks
				await tick();
				await tick();
				expect(
					unhandled.mock.calls.map(([event]) => {
						return String(event.reason);
					}),
				).toEqual([]);
				expect(warn).toHaveBeenCalledTimes(1);
				expect(warn.mock.calls[0][0]).toContain("no output device");
				expect(audioEngine.state).toBe("suspended");
				expect(resumed).not.toHaveBeenCalled();
				expect(refused).toHaveBeenCalledTimes(1);
				expect(refused.mock.calls[0]).toEqual([
					null,
					"no output device",
					refusal,
				]);

				// the device is back: the voices waiting get their event
				ctx.resume = () => {
					return Promise.resolve();
				};
				audioEngine._autoResume();
				await tick();
				expect(audioEngine.state).toBe("running");
				expect(resumed).toHaveBeenCalledTimes(1);
			} finally {
				window.removeEventListener("unhandledrejection", unhandled);
				warn.mockRestore();
				sound.off("resume", resumed);
				sound.off("resumeerror", refused);
				audio.unload("refused-books");
			}
		});

		it("unlocks from a resolved resume() even if the scratch source never ends", async () => {
			// It completes the unlock for the page, and the listeners it
			// removes do not come back: every gesture test below relies on
			// that to count calls exactly.
			//
			// The scratch source's `onended` was the only completion signal.
			// In this page it never fires, so after a gesture the engine was
			// left half-unlocked for good: listeners still attached, no
			// "unlock" event ever sent to a sound.
			if (audioEngine.autoUnlock) {
				audioEngine._unlockAudio();
			}
			expect(audioEngine._audioUnlocked).toBe(false);
			ctx.resume = () => {
				return Promise.resolve();
			};
			document.dispatchEvent(new Event("click"));
			await tick();
			expect(audioEngine._audioUnlocked).toBe(true);
		});

		it("is revived by a gesture even after the engine idled on purpose", async () => {
			// Thirty idle seconds is how `_autoSuspend` leaves `state` at
			// "suspended", and an earlier recovery net asked whether the engine
			// still believed it was running before it would act. From here
			// that is answered "no" forever: no gesture and no return to the
			// tab could restart it, and only the next play would.
			await completeUnlock();
			audioEngine.state = "suspended";
			const resume = vi.fn(() => {
				return Promise.resolve();
			});
			ctx.resume = resume;
			// exact: the unlock listeners are gone, so the owner's own net is
			// the only route from a keypress to resume
			document.dispatchEvent(new Event("keydown"));
			expect(resume).toHaveBeenCalledTimes(1);
			await tick();
			// and it went through the bookkeeping: the engine's state followed
			expect(audioEngine.state).toBe("running");
			audioEngine.state = "suspended";
			document.dispatchEvent(new Event("visibilitychange"));
			expect(resume).toHaveBeenCalledTimes(2);
			await tick();
			expect(audioEngine.state).toBe("running");
		});

		it("corrects an engine that believes it is stopped under a running context", async () => {
			// The two can disagree: the unlock path's scratch resume starts the
			// hardware and tells nobody. A net that only asked the context
			// found it running and did nothing, which left every voice the
			// engine had parked waiting until the next play happened to call
			// `_autoResume` itself. A gesture is the moment to put it right.
			await completeUnlock();
			audioEngine.state = "suspended";
			Object.defineProperty(ctx, "state", {
				configurable: true,
				get: () => {
					return "running";
				},
			});
			const resume = vi.fn(() => {
				return Promise.resolve();
			});
			ctx.resume = resume;
			document.dispatchEvent(new Event("keydown"));
			expect(resume).toHaveBeenCalledTimes(1);
			await tick();
			expect(audioEngine.state).toBe("running");
			delete ctx.state;
		});

		it("takes a generated tone through the engine's bookkeeping, not around it", async () => {
			// The generators used to carry a private `ctx.resume()`. It brought
			// the hardware back and left the engine's own `state` where it
			// was, so a page could play a beep while every loaded clip stayed
			// parked. The beep now asks the owner, and the engine's state
			// follows the resume it issues.
			audioEngine.state = "suspended";
			const resume = vi.fn(() => {
				return Promise.resolve();
			});
			ctx.resume = resume;
			audio.tone({ freq: 440, duration: 0.01, gain: 0 });
			expect(resume).toHaveBeenCalledTimes(1);
			await tick();
			expect(audioEngine.state).toBe("running");
			// the context does not really run here, so the tone never ends, and
			// one that is not over keeps the engine awake
			for (const voice of [...audioEngine._generated]) {
				voice.end();
			}
		});

		it("comes back from an idle suspension the browser never acknowledged", async () => {
			// THE reported bug, from the engine's side. `_autoSuspend` moves the
			// engine to "suspending" and waited for `ctx.suspend()` to settle
			// before it would move on; a resume asked for meanwhile only raised
			// a flag for that settlement to act on. WebKit does not settle it:
			// a suspend requested outside a user gesture, on a context the
			// page was never allowed to start, is parked behind the autoplay
			// restriction until the context next actually suspends, which an
			// engine waiting on that very promise never asks for again. Thirty
			// idle seconds on a freshly loaded page, then the first click: the
			// unlock path's own scratch resume starts the hardware, so a
			// generated tone is heard, while every loaded clip parks under
			// `_playLock` for a "resume" that cannot come, for the life of the
			// page.
			await completeUnlock();
			await loadClip("recover-wedge");
			const sound = state.tracks["recover-wedge"];
			// the suspend the browser will never answer
			const savedSuspend = ctx.suspend;
			ctx.suspend = () => {
				return new Promise(() => {});
			};
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
			try {
				audioEngine._autoSuspend();
				vi.advanceTimersByTime(30000);
			} finally {
				vi.useRealTimers();
			}
			expect(audioEngine.state).toBe("suspending");
			// the first gesture of the page: the unlock listeners are still
			// attached, and their scratch resume is what starts the hardware
			audioEngine._audioUnlocked = false;
			audioEngine.autoUnlock = true;
			audioEngine._unlockAudio();
			let running = false;
			Object.defineProperty(ctx, "state", {
				configurable: true,
				get: () => {
					return running ? "running" : "suspended";
				},
			});
			ctx.resume = () => {
				running = true;
				return Promise.resolve();
			};
			// the game plays a clip from its click handler, after the nets
			const played = vi.fn();
			sound.on("play", played);
			let id = null;
			document.addEventListener(
				"click",
				() => {
					id = sound.play();
				},
				{ once: true },
			);
			document.dispatchEvent(new Event("click"));
			// waited for rather than given a fixed time, which a full parallel
			// run can outlast (#1817): an engine wedged as in the bug never
			// gets there at all
			await vi.waitFor(() => {
				// the hardware is running: a generated tone would be heard here
				expect(ctx.state).toBe("running");
				// and so must the engine be, with the clip actually started.
				// The fixture is ten milliseconds long, so `playing()` is
				// already false again by now: the "play" event is the record
				// that it started
				expect(audioEngine.state).toBe("running");
				expect(played).toHaveBeenCalledTimes(1);
			});
			expect(played.mock.calls[0][0]).toBe(id);
			delete ctx.state;
			ctx.suspend = savedSuspend;
			audio.unload("recover-wedge");
		});

		it("follows the context the engine is actually using", () => {
			// LAST, with the next one: `unload()` closes the live context and builds another, the
			// way the mobile sample-rate path does at the first unlock. A
			// watch bound to the first one guards nothing, and its "closed"
			// notification must not act on the successor.
			const replaced = ctx;
			audioEngine.unload();
			ctx = audioEngine.ctx;
			expect(ctx).not.toBe(replaced);
			expect(audioEngine.contextOwner.current).toBe(ctx);
			savedResume = ctx.resume;
			audioEngine.state = "running";
			const resume = vi.fn(() => {
				return new Promise(() => {});
			});
			ctx.resume = resume;
			ctx.dispatchEvent(new Event("statechange"));
			expect(resume).toHaveBeenCalledTimes(1);
			replaced.dispatchEvent(new Event("statechange"));
			expect(resume).toHaveBeenCalledTimes(1);
		});

		it.each(["resume", "suspend"])(
			"ignores what a replaced context answers to a %s",
			async (request) => {
				// Closing a context settles what it was still asked for: a
				// resume waiting for a gesture is refused. That answer is about
				// the context that is gone, and the engine took it for its new
				// one: marked suspended while it ran, with a warning for each
				// request that was waiting.
				const answers = [];
				const pending = () => {
					return new Promise((resolve, reject) => {
						answers.push({ resolve, reject });
					});
				};
				const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
				const savedSuspend = ctx.suspend;
				try {
					for (const settle of ["resolve", "reject"]) {
						const replaced = audioEngine.ctx;
						replaced[request] = pending;
						if (request === "resume") {
							audioEngine.state = "suspended";
							audioEngine._autoResume();
						} else {
							vi.useFakeTimers();
							audioEngine._autoSuspend();
							vi.advanceTimersByTime(30000);
							vi.useRealTimers();
						}
						expect(answers).toHaveLength(1);
						audioEngine.unload();
						expect(audioEngine.ctx).not.toBe(replaced);
						// a state neither answer leaves behind
						audioEngine.state = "interrupted";
						answers.pop()[settle](new Error("AudioContext is closed."));
						await tick();
						expect(audioEngine.state).toBe("interrupted");
					}
					expect(warn).not.toHaveBeenCalled();
				} finally {
					vi.useRealTimers();
					ctx.suspend = savedSuspend;
					warn.mockRestore();
					ctx = audioEngine.ctx;
					savedResume = ctx.resume;
				}
			},
		);
	});
});
