import { afterEach, describe, expect, it, vi } from "vitest";
import { audioEngine } from "../src/audio/backend/core.ts";
import { audio } from "../src/index.js";
import { render } from "./helpers/audio-render.js";

/**
 * `tone` and `noise`, measured on the samples they render: the shape of a
 * sound, stopping it, its filter, its pitch from one call to the next, and
 * the volume it plays under.
 */
describe("generated sounds", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		for (const voice of [...audioEngine._generated]) {
			voice.end();
		}
		audio.setVolume(1);
		audio.setVolume(1, "effects");
		audio.setVolume(1, "music");
	});

	const near = (actual, expected, margin = 0.01) => {
		expect(
			Math.abs(actual - expected),
			`${actual.toFixed(4)}, expected ${expected}`,
		).toBeLessThan(margin);
	};

	describe("shape", () => {
		it("without sustain, fades from its attack to its end", async () => {
			const { peak } = await render(1, () => {
				audio.tone({ freq: 440, duration: 0.8, gain: 0.5 });
			});
			near(peak(0, 0.02), 0.5, 0.02);
			expect(peak(0.4, 0.42)).toBeLessThan(0.02);
			expect(peak(0.85, 1)).toBe(0);
		});

		it("with sustain, decays to that level, holds it, then is released", async () => {
			const { peak } = await render(1.2, () => {
				audio.tone({
					freq: 440,
					duration: 1,
					gain: 0.5,
					attack: 0.05,
					decay: 0.1,
					sustain: 0.6,
					release: 0.2,
				});
			});
			expect(peak(0, 0.01)).toBeLessThan(0.12);
			near(peak(0.045, 0.055), 0.5, 0.03);
			near(peak(0.2, 0.25), 0.3);
			near(peak(0.7, 0.79), 0.3);
			expect(peak(0.9, 0.92)).toBeLessThan(0.1);
			expect(peak(1.03, 1.2)).toBe(0);
		});

		it("fits an attack, a decay and a release longer than the sound", async () => {
			const { peak } = await render(0.5, () => {
				audio.tone({
					freq: 2000,
					duration: 0.1,
					gain: 0.5,
					attack: 1,
					decay: 1,
					sustain: 0.5,
					release: 1,
				});
			});
			near(peak(0, 0.1), 0.5, 0.03);
			expect(peak(0.13, 0.5)).toBe(0);
		});

		it("fades a held note in, however its length rounds", async () => {
			const count = 300;
			const length = (i) => {
				return 0.01 + i * 0.00001;
			};
			const { peak } = await render(count * 0.02, () => {
				for (let i = 0; i < count; i++) {
					// the first half of a square this low: its level is the envelope
					audio.tone({
						freq: 20,
						wave: "square",
						duration: length(i),
						delay: i * 0.02,
						gain: 0.5,
						attack: 1,
						sustain: 1,
						release: 1,
					});
				}
			});
			// the attack is the first half of each, and not skipped
			for (let i = 0; i < count; i++) {
				const start = i * 0.02;
				expect(
					peak(start + length(i) * 0.3, start + length(i) * 0.4),
				).toBeGreaterThan(0.25);
			}
		});

		it("holds a noise too, and one held at 0 is silent", async () => {
			const held = await render(1, () => {
				audio.noise({ duration: 1, gain: 0.5, sustain: 1 });
			});
			near(held.peak(0.8, 0.95), 0.5, 0.02);
			const silent = await render(1, () => {
				audio.noise({ duration: 1, gain: 0.5, sustain: 0, decay: 0.1 });
			});
			expect(silent.peak(0.2, 1)).toBeLessThan(0.001);
		});
	});

	describe("stop", () => {
		it("holds a sound with no end until stopped, then releases it", async () => {
			let sound;
			const { peak } = await render(2, () => {
				sound = audio.tone({
					freq: 440,
					duration: Infinity,
					gain: 0.5,
					release: 0.2,
				});
				expect(sound.playing).toBe(true);
			}, [
				[
					1,
					() => {
						sound.stop();
						expect(sound.playing).toBe(false);
					},
				],
			]);
			near(peak(0.9, 1), 0.5);
			near(peak(1.09, 1.11), 0.25, 0.04);
			expect(peak(1.25, 2)).toBe(0);
		});

		it("cuts a sound short, in its fade, without a click", async () => {
			let sound;
			const { left, peak } = await render(1, () => {
				sound = audio.tone({
					freq: 100,
					duration: 1,
					gain: 0.5,
					sustain: 1,
				});
			}, [
				[
					0.5,
					() => {
						sound.stop();
						// again, and it changes nothing
						sound.stop();
					},
				],
			]);
			expect(peak(0.53, 1)).toBe(0);
			// a click is a jump between two samples: this tone moves by 0.0071
			// at most
			let jump = 0;
			for (let i = 1; i < left.length; i++) {
				jump = Math.max(jump, Math.abs(left[i] - left[i - 1]));
			}
			expect(jump).toBeLessThan(0.01);
		});

		it("never plays a sound stopped while it waits for its delay", async () => {
			const { peak } = await render(1, () => {
				// a release that would last into the sound
				const sound = audio.tone({
					freq: 440,
					duration: 0.3,
					delay: 0.1,
					release: 0.5,
				});
				expect(sound.playing).toBe(true);
				sound.stop();
				expect(sound.playing).toBe(false);
			});
			expect(peak(0, 1)).toBe(0);
		});

		it("says when it has ended, and can be stopped after that", async () => {
			let chord;
			let hiss;
			await render(1, () => {
				chord = audio.tone({ freq: [440, 660], duration: 0.1 });
				hiss = audio.noise({ duration: 0.1 });
			});
			expect(chord.playing).toBe(false);
			expect(hiss.playing).toBe(false);
			expect(() => {
				chord.stop();
				hiss.stop();
			}).not.toThrow();
		});

		it("gives a sound to stop where there is nothing to hear", () => {
			const sound = audio.tone({ freq: [], duration: 1 });
			expect(sound.playing).toBe(false);
			expect(() => {
				sound.stop();
			}).not.toThrow();
		});

		it("audio.stop() stops those with no end, and the others play to theirs", async () => {
			const { peak, pitch } = await render(1, () => {
				audio.tone({ freq: 200, duration: Infinity, gain: 0.2 });
				audio.tone({ freq: 1000, duration: 1, gain: 0.2, sustain: 1 });
			}, [
				[
					0.5,
					() => {
						audio.stop();
					},
				],
			]);
			near(peak(0.3, 0.5), 0.4, 0.02);
			near(peak(0.6, 0.9), 0.2);
			near(pitch(0.6, 0.9), 1000, 1);
		});
	});

	describe("pauseAll", () => {
		it("pauses a sound with no end, and resumeAll goes on with it", async () => {
			const { peak } = await render(1.5, () => {
				audio.tone({ freq: 440, duration: Infinity, gain: 0.5 });
			}, [
				[
					0.5,
					() => {
						audio.pauseAll();
					},
				],
				[
					1,
					() => {
						audio.resumeAll();
					},
				],
			]);
			near(peak(0.3, 0.5), 0.5);
			expect(peak(0.52, 1)).toBe(0);
			near(peak(1.02, 1.5), 0.5);
		});

		// what a pause of 1 s, `after` it was started, does to a sound
		const paused = async (after, options) => {
			const { peak } = await render(4, () => {
				audio.tone({
					freq: 1000,
					duration: Infinity,
					gain: 0.5,
					...options,
				});
			}, [
				[
					after,
					() => {
						audio.pauseAll();
					},
				],
				[
					after + 1,
					() => {
						audio.resumeAll();
					},
				],
			]);
			return peak;
		};

		it("holds its delay too", async () => {
			const peak = await paused(0.5, { delay: 1 });
			expect(peak(0, 1.98)).toBe(0);
			near(peak(2.02, 2.2), 0.5);
		});

		it("goes on with its attack from where it was", async () => {
			const peak = await paused(0.5, { attack: 1 });
			near(peak(0.48, 0.5), 0.25, 0.02);
			expect(peak(0.52, 1.49)).toBe(0);
			near(peak(1.52, 1.54), 0.27, 0.02);
			near(peak(1.98, 2.02), 0.5, 0.02);
		});

		it("goes on with its decay from where it was", async () => {
			const peak = await paused(0.5, { attack: 0.001, decay: 1, sustain: 0.1 });
			near(peak(0.48, 0.5), 0.161, 0.01);
			near(peak(1.52, 1.54), 0.151, 0.01);
			near(peak(2.1, 2.5), 0.05);
		});

		it("fades one stopped while it is being paused", async () => {
			let sound;
			const { left, peak } = await render(1, () => {
				sound = audio.tone({ freq: 100, duration: Infinity, gain: 0.5 });
			}, [
				[
					// near the top of the wave, once rounded up to 128 samples
					0.5015,
					() => {
						audio.pauseAll();
						sound.stop();
						audio.resumeAll();
					},
				],
			]);
			expect(sound.playing).toBe(false);
			expect(peak(0.52, 1)).toBe(0);
			let jump = 0;
			for (let i = 1; i < left.length; i++) {
				jump = Math.max(jump, Math.abs(left[i] - left[i - 1]));
			}
			expect(jump).toBeLessThan(0.01);
		});

		it("does not bring back one stopped meanwhile", async () => {
			let sound;
			const { peak } = await render(1.5, () => {
				sound = audio.noise({ duration: Infinity, gain: 0.5 });
			}, [
				[
					0.5,
					() => {
						audio.pauseAll();
					},
				],
				[
					0.7,
					() => {
						sound.stop();
					},
				],
				[
					1,
					() => {
						audio.resumeAll();
					},
				],
			]);
			expect(peak(0.52, 1.5)).toBe(0);
		});
	});

	describe("the context", () => {
		const sleeps = (start) => {
			const { ctx, state } = audioEngine;
			const suspend = vi.spyOn(ctx, "suspend").mockResolvedValue();
			suspend.mockClear();
			vi.spyOn(ctx, "resume").mockResolvedValue();
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
			try {
				start();
				audioEngine._autoSuspend();
				vi.advanceTimersByTime(31000);
				return suspend.mock.calls.length > 0;
			} finally {
				vi.useRealTimers();
				audioEngine.state = state;
			}
		};

		it("is kept awake by a sound that plays, and no more once it is paused or stopped", () => {
			audio.getAudioContext();
			let sound;
			expect(
				sleeps(() => {
					sound = audio.tone({ freq: 440, duration: Infinity, gain: 0 });
				}),
			).toBe(false);
			expect(
				sleeps(() => {
					audio.pauseAll();
				}),
			).toBe(true);
			expect(
				sleeps(() => {
					audio.resumeAll();
				}),
			).toBe(false);
			expect(
				sleeps(() => {
					audio.pauseAll();
					sound.stop();
					audio.resumeAll();
				}),
			).toBe(true);
		});

		it("takes its sounds with it when it is replaced", () => {
			const sound = audio.noise({ duration: Infinity, gain: 0 });
			expect(sound.playing).toBe(true);
			audioEngine.unload();
			expect(sound.playing).toBe(false);
			expect(audioEngine._generated.size).toBe(0);
		});
	});

	describe("noise with no end", () => {
		it("loops without a click", async () => {
			// every sample pushed the same way: a brown noise climbs to its
			// highest and stays there, so its end is as far from its start as it
			// can be
			vi.spyOn(Math, "random").mockReturnValue(0.6);
			let sound;
			const { left, peak } = await render(5, () => {
				sound = audio.noise({
					duration: Infinity,
					type: "brown",
					gain: 0.5,
				});
			}, [
				[
					4.9,
					() => {
						sound.stop();
					},
				],
			]);
			expect(peak(3.5, 3.9)).toBeGreaterThan(0.3);
			expect(peak(4.2, 4.8)).toBeGreaterThan(0.3);
			// across the loop's end, at 4 s
			let jump = 0;
			for (let i = 44100 * 3.9; i < 44100 * 4.2; i++) {
				jump = Math.max(jump, Math.abs(left[i] - left[i - 1]));
			}
			expect(jump).toBeLessThan(0.02);
		});
	});

	describe("filter on a tone", () => {
		it("takes the top off a square wave", async () => {
			const tone = (filter) => {
				return render(0.5, () => {
					audio.tone({
						freq: 220,
						duration: 0.5,
						wave: "square",
						gain: 0.5,
						sustain: 1,
						...(filter ? { filter } : {}),
					});
				});
			};
			// how far the signal moves from one sample to the next
			const edge = ({ left }) => {
				let max = 0;
				for (let i = 9000; i < 18000; i++) {
					max = Math.max(max, Math.abs(left[i] - left[i - 1]));
				}
				return max;
			};
			const plain = edge(await tone());
			const soft = edge(await tone({ type: "lowpass", frequency: 400 }));
			expect(soft).toBeLessThan(plain / 10);
		});

		it("sweeps it over the sound", async () => {
			const { peak } = await render(1, () => {
				audio.tone({
					freq: 2000,
					duration: 1,
					gain: 0.5,
					sustain: 1,
					filter: { type: "lowpass", frequency: 8000 },
					filterSweep: 0.05,
				});
			});
			expect(peak(0.1, 0.2)).toBeGreaterThan(0.4);
			expect(peak(0.85, 0.95)).toBeLessThan(0.1);
		});
	});

	describe("pitchVariation", () => {
		const pitchAt = async (random, options = {}) => {
			vi.spyOn(Math, "random").mockReturnValue(random);
			const { pitch } = await render(0.5, () => {
				audio.tone({
					freq: 440,
					duration: 0.5,
					sustain: 1,
					...options,
				});
			});
			return pitch(0.1, 0.4);
		};

		it("moves a tone by that much at most, either way", async () => {
			near(await pitchAt(0, { pitchVariation: 0.1 }), 396, 0.5);
			near(await pitchAt(0.5, { pitchVariation: 0.1 }), 440, 0.5);
			near(await pitchAt(1, { pitchVariation: 0.1 }), 484, 0.5);
		});

		it("leaves a tone without it alone, and the game's random numbers", async () => {
			near(await pitchAt(1), 440, 0.5);
			expect(Math.random).not.toHaveBeenCalled();
		});
	});

	describe("volume", () => {
		const level = async () => {
			const { peak } = await render(0.5, () => {
				audio.tone({ freq: 440, duration: 0.5, gain: 0.5, sustain: 1 });
			});
			return peak(0.1, 0.4);
		};

		it("plays under the effects volume and the global one, not the music's", async () => {
			near(await level(), 0.5);
			audio.setVolume(0.5, "effects");
			near(await level(), 0.25);
			audio.setVolume(0.5);
			near(await level(), 0.125);
			audio.setVolume(0, "music");
			near(await level(), 0.125);
			audio.setVolume(0, "effects");
			near(await level(), 0);
		});

		it("pans", async () => {
			const { left, right } = await render(0.5, () => {
				audio.tone({ freq: 440, duration: 0.5, sustain: 1, pan: 1 });
			});
			expect(Math.max(...left.subarray(4410, 8820))).toBeLessThan(0.001);
			near(Math.max(...right.subarray(4410, 8820)), 0.1);
		});
	});
});
