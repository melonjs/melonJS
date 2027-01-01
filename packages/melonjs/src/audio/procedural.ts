/**
 * Procedural audio — envelope-shaped primitives that build on the shared `AudioContext` exposed by `backend.ts`. Designed
 * for "just play a beep / explosion / whoosh" use cases where loading
 * an audio file would be overkill.
 *
 * Two primitives:
 *   - `tone` for pitched sources (clicks, chimes, lasers, chord pings).
 *   - `noise` for non-pitched sources (explosions, hi-hats, swooshes,
 *     wind, footsteps).
 *
 * Both share the same envelope + output routing rails so future
 * primitives can be added with zero copy-paste.
 */

import { clamp } from "../math/math.ts";
import type { GeneratedVoice } from "./backend/engine.ts";
import {
	getAudioContext,
	getEffectsOutput,
	getGeneratedVoices,
	resumeAudioContext,
	sleepWhenIdle,
} from "./state.ts";
import type {
	GeneratedSound,
	NoiseFilter,
	NoiseOptions,
	ToneOptions,
} from "./types.ts";

// ---------------------------------------------------------------------
// Procedural-audio internals — shared between `tone` and `noise`.
// ---------------------------------------------------------------------

// what an exponential ramp ends at: it cannot reach 0
const SILENCE = 0.0001;

// the time a held sound takes to pause and to come back, short but no click
const PAUSE_FADE = 0.01;

/**
 * A value moved at random, up to `variation` of it either way.
 * @ignore
 * @internal
 */
export function vary(value: number, variation: number): number {
	// with none, no random number is drawn: a seeded game counts on them
	return variation === 0
		? value
		: value * (1 + (Math.random() * 2 - 1) * variation);
}

/**
 * Ramp a gain to a level, along the curve the ear hears as even. That curve
 * cannot start or end at 0, where a straight one is used.
 * @ignore
 * @internal
 */
function rampGain(
	param: AudioParam,
	from: number,
	to: number,
	time: number,
): void {
	if (from > SILENCE) {
		param.exponentialRampToValueAtTime(Math.max(SILENCE, to), time);
	} else {
		param.linearRampToValueAtTime(to, time);
	}
}

/** the shape of a sound that is held, in seconds and in gain */
interface HeldShape {
	gain: number;
	attack: number;
	decay: number;
	level: number;
}

/**
 * Write the attack and the decay of a held sound that started at `t0`, from
 * `now` on: from the start of it, or from where it was paused.
 * @ignore
 * @internal
 */
function scheduleHeld(
	param: AudioParam,
	{ gain, attack, decay, level }: HeldShape,
	t0: number,
	now: number,
): void {
	const position = now - t0;
	if (position >= attack + decay) {
		param.setValueAtTime(level, now);
		return;
	}
	if (position >= attack) {
		// in the decay, somewhere along its curve
		const k = (position - attack) / decay;
		const value =
			gain > SILENCE
				? gain * (Math.max(SILENCE, level) / gain) ** k
				: gain + (level - gain) * k;
		param.setValueAtTime(value, now);
		rampGain(param, value, level, t0 + attack + decay);
		return;
	}
	if (position > 0) {
		param.setValueAtTime((gain * position) / attack, now);
	} else {
		param.setValueAtTime(0, now);
		param.setValueAtTime(0, t0);
	}
	param.linearRampToValueAtTime(gain, t0 + attack);
	if (decay > 0) {
		rampGain(param, gain, level, t0 + attack + decay);
	}
}

/**
 * Build the gain envelope of a sound: how loud it is from its start to its
 * end.
 *
 * Without `sustain`, a linear attack and a decay over all the rest. With it,
 * or with no end, the attack, a decay to that level, the level held, and the
 * release.
 * @returns the gain, and the shape of a sound that is held
 * @ignore
 * @internal
 */
function buildEnvelope(
	ctx: AudioContext,
	t0: number,
	duration: number,
	opts: ToneOptions | NoiseOptions,
): { env: GainNode; shape?: HeldShape } {
	const { gain = 0.1, attack = 0.005, decay = 0.1, release = 0.02 } = opts;
	const env = ctx.createGain();
	const param = env.gain;

	if (opts.sustain === undefined && duration !== Infinity) {
		// Clamp attack to `[0.001, duration / 2]`. For very short durations
		// (< 2 ms) the range is degenerate — the upper bound wins so the
		// envelope still fits inside the playback window.
		const atk = Math.min(duration / 2, Math.max(0.001, attack));
		param.setValueAtTime(0, t0);
		param.linearRampToValueAtTime(gain, t0 + atk);
		rampGain(param, gain, 0, t0 + duration);
		return { env };
	}

	const sustain = clamp(opts.sustain ?? 1, 0, 1);
	let atk = Math.max(0.001, attack);
	let dec = sustain < 1 ? Math.max(0.001, decay) : 0;
	let rel = Math.max(0.001, release);
	const needed = atk + dec + rel;
	if (needed > duration) {
		atk *= duration / needed;
		dec *= duration / needed;
		rel *= duration / needed;
	}
	const shape = { gain, attack: atk, decay: dec, level: gain * sustain };
	scheduleHeld(param, shape, t0, t0);
	if (duration !== Infinity) {
		// never before the end of what comes first, by a rounding: that ramp
		// would then be skipped
		param.setValueAtTime(
			shape.level,
			Math.max(t0 + atk + dec, t0 + duration - rel),
		);
		rampGain(param, shape.level, 0, t0 + duration);
	}
	return { env, shape };
}

/**
 * Make the filter of a sound, its frequency moving over the sound's duration
 * with `sweep`.
 * @ignore
 * @internal
 */
function buildFilter(
	ctx: AudioContext,
	filter: NoiseFilter,
	frequency: number,
	sweep: number,
	t0: number,
	duration: number,
): BiquadFilterNode {
	const biquad = ctx.createBiquadFilter();
	biquad.type = filter.type;
	biquad.frequency.setValueAtTime(frequency, t0);
	if (filter.Q !== undefined) {
		biquad.Q.setValueAtTime(filter.Q, t0);
	}
	// An exponential ramp needs a start and a target above 0
	if (sweep !== 1 && frequency > 0 && duration !== Infinity) {
		biquad.frequency.exponentialRampToValueAtTime(
			Math.max(0.01, frequency * sweep),
			t0 + duration,
		);
	}
	return biquad;
}

/**
 * A sound that was started: its sources, and what they go through on their
 * way out, `sources -> envelope -> ... -> gate -> the effects volume`.
 * @ignore
 * @internal
 */
class PlayingSound implements GeneratedSound, GeneratedVoice {
	readonly held: boolean;
	playing = true;
	private readonly ctx: AudioContext;
	private readonly sources: AudioScheduledSourceNode[];
	private readonly nodes: AudioNode[];
	private readonly envelope: AudioParam;
	private readonly shape: HeldShape | undefined;
	// the last one, at 1 until the sound is stopped or paused
	private readonly gate: GainNode;
	// where the gate goes, from when, and for how long: what a gain is at a
	// given time cannot be read back in every browser
	private from = 1;
	private to = 1;
	private since = 0;
	private over = 0;
	private startTime: number;
	private readonly release: number;
	private sounding: number;
	private readonly pausedBy = new Set<string>();
	private pausedAt = 0;

	constructor(
		ctx: AudioContext,
		sources: AudioScheduledSourceNode[],
		filter: AudioNode | undefined,
		t0: number,
		duration: number,
		opts: ToneOptions | NoiseOptions,
	) {
		this.ctx = ctx;
		this.held = duration === Infinity;
		this.sources = sources;
		this.sounding = sources.length;
		this.startTime = t0;
		this.release = Math.max(0.001, opts.release ?? 0.02);

		const { env, shape } = buildEnvelope(ctx, t0, duration, opts);
		this.envelope = env.gain;
		this.shape = shape;
		const chain: AudioNode[] = [env];
		if (filter !== undefined) {
			chain.push(filter);
		}
		const pan = clamp(opts.pan ?? 0, -1, 1);
		if (pan !== 0) {
			const panner = ctx.createStereoPanner();
			panner.pan.setValueAtTime(pan, t0);
			chain.push(panner);
		}
		this.gate = ctx.createGain();
		chain.push(this.gate);
		for (let i = 1; i < chain.length; i++) {
			chain[i - 1].connect(chain[i]);
		}
		// the effects volume, and the master one after it, so that `setVolume`
		// and `muteAll` apply
		this.gate.connect(getEffectsOutput() ?? ctx.destination);
		this.nodes = [...sources, ...chain];

		for (const source of sources) {
			source.connect(env);
			source.onended = () => {
				// the last of them takes the rest down
				if (--this.sounding === 0) {
					this.end();
				}
			};
			source.start(t0);
			if (!this.held) {
				// Small tail so the exponential ramp has room to settle
				// before the node is torn down.
				source.stop(t0 + duration + 0.02);
			}
		}
		getGeneratedVoices().add(this);
	}

	get paused(): boolean {
		return this.pausedBy.size > 0;
	}

	stop(): void {
		if (!this.playing) {
			return;
		}
		const now = this.ctx.currentTime;
		if (now < this.startTime || (this.paused && this.gateAt(now) === 0)) {
			// not heard yet, or not any more: there is nothing to fade
			this.end();
			return;
		}
		this.playing = false;
		// one being paused is fading out already
		const end = this.paused ? this.since + this.over : now + this.release;
		if (!this.paused) {
			this.fade(0, this.release);
		}
		for (const source of this.sources) {
			source.stop(end);
		}
	}

	pause(by: string): void {
		if (!this.playing) {
			return;
		}
		if (!this.paused) {
			this.pausedAt = this.ctx.currentTime;
			this.fade(0, PAUSE_FADE);
		}
		this.pausedBy.add(by);
		sleepWhenIdle();
	}

	resume(by: string): void {
		if (!this.playing || !this.pausedBy.delete(by) || this.paused) {
			return;
		}
		// the context may have gone to sleep meanwhile
		resumeAudioContext();
		const now = this.ctx.currentTime;
		if (this.shape !== undefined && this.gateAt(now) === 0) {
			// its delay, its attack and its decay waited too
			this.startTime += now - this.pausedAt;
			this.envelope.cancelScheduledValues(0);
			scheduleHeld(this.envelope, this.shape, this.startTime, now);
		}
		this.fade(1, PAUSE_FADE);
	}

	end(): void {
		if (!getGeneratedVoices().delete(this)) {
			return;
		}
		this.playing = false;
		for (const source of this.sources) {
			source.onended = null;
			source.stop();
		}
		for (const node of this.nodes) {
			node.disconnect();
		}
		sleepWhenIdle();
	}

	private gateAt(time: number): number {
		const k = this.over > 0 ? clamp((time - this.since) / this.over, 0, 1) : 1;
		// exactly `to` at the end
		return k === 1 ? this.to : this.from + (this.to - this.from) * k;
	}

	private fade(to: number, seconds: number): void {
		const now = this.ctx.currentTime;
		const { gain } = this.gate;
		this.from = this.gateAt(now);
		this.to = to;
		this.since = now;
		this.over = seconds;
		gain.cancelScheduledValues(0);
		gain.setValueAtTime(this.from, now);
		gain.linearRampToValueAtTime(to, now + seconds);
	}
}

/** what `tone` and `noise` return when there is nothing to hear */
const SILENT: GeneratedSound = {
	playing: false,
	stop() {},
};

/**
 * Stop every sound with no end.
 * @ignore
 * @internal
 */
export function stopHeld(): void {
	for (const sound of [...getGeneratedVoices()]) {
		if (sound.held) {
			sound.stop();
		}
	}
}

/**
 * Pause every sound with no end, for `pauseAll()`.
 * @ignore
 * @internal
 */
export function pauseHeld(by: string): void {
	for (const sound of getGeneratedVoices()) {
		if (sound.held) {
			sound.pause(by);
		}
	}
}

/**
 * Go on with the sounds {@link pauseHeld} paused.
 * @ignore
 * @internal
 */
export function resumeHeld(by: string): void {
	for (const sound of getGeneratedVoices()) {
		sound.resume(by);
	}
}

/**
 * Play an envelope-shaped oscillator on the shared
 * {@link getAudioContext} context. Designed for the "just play a beep"
 * niche where loading an audio file is overkill — UI clicks, hit
 * confirms, retro arcade-style cues, placeholder feedback during
 * prototyping.
 *
 * Multi-partial `freq` makes chimes, bells, and simple chords a single
 * call; `pitchSlide` covers percussive pitch-drops and rising stings.
 * The context is shared with file-based playback, so the usual browser
 * autoplay gating applies: the first call after a user gesture lets
 * every subsequent call play.
 *
 * **Requires WebAudio.** When WebAudio is not supported (or audio is
 * explicitly disabled) this is a silent no-op: {@link getAudioContext}
 * returns `null` and nothing is scheduled. Use the return value of
 * {@link getAudioContext} to detect that case up front if your game
 * wants to show a "no audio" badge or fall back to a different
 * feedback channel.
 *
 * A tone fades from its attack to its end, as a bell does. `sustain` holds it
 * instead, and `duration: Infinity` holds it until it is stopped.
 * @param opts - the {@link ToneOptions} (frequency, duration,
 *   envelope, pan, slide, filter, delay). See the interface for per-field
 *   defaults.
 * @returns The {@link GeneratedSound}, to stop it before its end.
 * @example
 * // simple UI click
 * me.audio.tone({ freq: 1200, duration: 0.08, pitchSlide: 0.5 });
 * // chime, panned right, two partials a fifth apart
 * me.audio.tone({ freq: [880, 1320], duration: 0.4, gain: 0.18, pan: 0.5 });
 * // descending "thud" — square wave with a wide pitch drop
 * me.audio.tone({ freq: 200, duration: 0.15, wave: "square", pitchSlide: 0.25 });
 * // a three-part fanfare, sequenced on the AUDIO clock — `delay` keeps the
 * // notes in time whatever the frame rate is doing, which `setTimeout` cannot
 * me.audio.tone({ freq: 392, duration: 0.12 });
 * me.audio.tone({ freq: 587, duration: 0.18, delay: 0.11 });
 * me.audio.tone({ freq: [784, 1176], duration: 0.75, delay: 0.23 });
 * // a note held at 60%, a soft one: the filter takes the edge off the square
 * me.audio.tone({
 *     freq: 440,
 *     duration: 0.5,
 *     wave: "square",
 *     sustain: 0.6,
 *     release: 0.15,
 *     filter: { type: "lowpass", frequency: 1200 },
 * });
 * // an alarm, until it is turned off
 * const alarm = me.audio.tone({ freq: 660, duration: Infinity, wave: "square" });
 * alarm.stop();
 * @category Audio
 */
export function tone(opts: ToneOptions): GeneratedSound {
	const { freq, wave = "sine", pitchSlide = 1, filter } = opts;
	const freqs = Array.isArray(freq) ? freq : [freq];
	const ctx = getAudioContext();
	// Empty partial list = nothing to play. Bail before building any
	// nodes so we don't leave an envelope connected forever (no
	// oscillator would ever fire `onended` to clean it up).
	if (!ctx || freqs.length === 0) {
		return SILENT;
	}

	resumeAudioContext();

	const duration = Math.max(0.001, opts.duration);
	// Everything below hangs off `t0`, so a delay is one addition here
	// rather than a timer around the whole call.
	const t0 = ctx.currentTime + Math.max(0, opts.delay ?? 0);
	// one change for all the partials, or a chord would be out of tune
	const shift = vary(1, opts.pitchVariation ?? 0);

	const oscillators = freqs.map((partial) => {
		const f = partial * shift;
		const osc = ctx.createOscillator();
		osc.type = wave;
		osc.frequency.setValueAtTime(f, t0);
		// Pitch slide also goes through `exponentialRampToValueAtTime`,
		// which needs the starting frequency to be > 0. Skip the ramp
		// when `f <= 0` (silent / DC) so it can't throw.
		if (pitchSlide !== 1 && f > 0 && duration !== Infinity) {
			osc.frequency.exponentialRampToValueAtTime(
				Math.max(0.01, f * pitchSlide),
				t0 + duration,
			);
		}
		return osc;
	});

	const biquad =
		filter &&
		buildFilter(
			ctx,
			filter,
			filter.frequency,
			opts.filterSweep ?? 1,
			t0,
			duration,
		);
	return new PlayingSound(ctx, oscillators, biquad, t0, duration, opts);
}

/**
 * Fill a buffer in-place with single-channel noise samples of the
 * requested spectral colour. Pink uses Paul Kellet's refined coefficients;
 * brown is a leaky integrator over white. Output is roughly normalised
 * to `[-1, 1]` for both coloured variants.
 * @ignore
 * @internal
 */
function fillNoiseBuffer(
	data: Float32Array,
	type: "white" | "pink" | "brown",
): void {
	const n = data.length;
	if (type === "white") {
		for (let i = 0; i < n; i++) {
			data[i] = Math.random() * 2 - 1;
		}
		return;
	}
	if (type === "pink") {
		let b0 = 0;
		let b1 = 0;
		let b2 = 0;
		let b3 = 0;
		let b4 = 0;
		let b5 = 0;
		let b6 = 0;
		for (let i = 0; i < n; i++) {
			const w = Math.random() * 2 - 1;
			b0 = 0.99886 * b0 + w * 0.0555179;
			b1 = 0.99332 * b1 + w * 0.0750759;
			b2 = 0.969 * b2 + w * 0.153852;
			b3 = 0.8665 * b3 + w * 0.3104856;
			b4 = 0.55 * b4 + w * 0.5329522;
			b5 = -0.7616 * b5 - w * 0.016898;
			data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
			b6 = w * 0.115926;
		}
		return;
	}
	// brown: leaky integrator over white, rescaled into audible range.
	let last = 0;
	for (let i = 0; i < n; i++) {
		const w = Math.random() * 2 - 1;
		last = (last + 0.02 * w) / 1.02;
		data[i] = last * 3.5;
	}
}

// what a noise with no end repeats, in seconds: long enough not to be heard as
// a loop, and the time its end takes to blend into its start
const NOISE_LOOP = 4;
const NOISE_BLEND = 0.1;

/**
 * The samples of a noise, or of a loop of it when it has no end. A loop's end
 * is blended into its start: the jump between the two is a click, the louder
 * the lower the noise.
 * @ignore
 * @internal
 */
function buildNoise(
	ctx: AudioContext,
	type: "white" | "pink" | "brown",
	duration: number,
): AudioBuffer {
	const looping = duration === Infinity;
	const length = Math.max(
		1,
		Math.ceil((looping ? NOISE_LOOP : duration) * ctx.sampleRate),
	);
	const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
	const data = buffer.getChannelData(0);
	if (!looping) {
		fillNoiseBuffer(data, type);
		return buffer;
	}
	const blend = Math.ceil(NOISE_BLEND * ctx.sampleRate);
	const samples = new Float32Array(length + blend);
	fillNoiseBuffer(samples, type);
	data.set(samples.subarray(0, length));
	for (let i = 0; i < blend; i++) {
		const k = i / blend;
		// square roots: two noises of the same power keep it when mixed so
		data[i] = data[i] * Math.sqrt(k) + samples[length + i] * Math.sqrt(1 - k);
	}
	return buffer;
}

/**
 * Play an envelope-shaped noise burst on the shared
 * {@link getAudioContext} context. Sits alongside {@link tone} as the
 * non-pitched half of the procedural-audio surface — `tone` is the right
 * tool for anything with a clear pitch (clicks, chimes, lasers), `noise`
 * is the right tool for anything percussive without one (explosions,
 * hi-hats, swooshes, footsteps, wind).
 *
 * The output runs through the master gain shared with file-based
 * playback, so {@link muteAll} / {@link setVolume} apply uniformly.
 * Browser autoplay gating applies — the first call after a user
 * gesture lets every subsequent call play.
 *
 * **Requires WebAudio.** When WebAudio is not supported (or audio is
 * explicitly disabled) this is a silent no-op: {@link getAudioContext}
 * returns `null` and nothing is scheduled.
 * @param opts - the {@link NoiseOptions} (duration, spectral colour,
 *   envelope, pan, delay, optional filter + sweep). See the interface for
 *   per-field defaults.
 * @returns The {@link GeneratedSound}, to stop it before its end.
 * @example
 * // Explosion: brown rumble closing into a thud
 * me.audio.noise({
 *     duration: 0.8,
 *     type: "brown",
 *     gain: 0.4,
 *     filter: { type: "lowpass", frequency: 800 },
 *     filterSweep: 0.3,
 * });
 * // Hi-hat: short, bright, top-end only
 * me.audio.noise({
 *     duration: 0.05,
 *     filter: { type: "highpass", frequency: 7000 },
 *     gain: 0.2,
 * });
 * // Swoosh: bandpass white with rising sweep — UI transition, melee whoosh
 * me.audio.noise({
 *     duration: 0.3,
 *     filter: { type: "bandpass", frequency: 400, Q: 1.5 },
 *     filterSweep: 4,
 *     gain: 0.3,
 * });
 * // Wind / breath: long, low-pink, no sweep
 * me.audio.noise({
 *     duration: 2,
 *     type: "pink",
 *     filter: { type: "bandpass", frequency: 600 },
 *     gain: 0.08,
 * });
 * // Rain, until it stops
 * const rain = me.audio.noise({
 *     duration: Infinity,
 *     attack: 2,
 *     release: 3,
 *     filter: { type: "highpass", frequency: 2500 },
 * });
 * rain.stop();
 * // Footstep on dirt — short brown thump, never quite the same
 * me.audio.noise({
 *     duration: 0.08,
 *     type: "brown",
 *     filter: { type: "lowpass", frequency: 200 },
 *     pitchVariation: 0.2,
 *     gain: 0.25,
 * });
 * @category Audio
 */
export function noise(opts: NoiseOptions): GeneratedSound {
	const ctx = getAudioContext();
	if (!ctx) {
		return SILENT;
	}
	const { type = "white", filter } = opts;

	resumeAudioContext();

	const duration = Math.max(0.001, opts.duration);
	// Everything below hangs off `t0`, so a delay is one addition here
	// rather than a timer around the whole call.
	const t0 = ctx.currentTime + Math.max(0, opts.delay ?? 0);

	const source = ctx.createBufferSource();
	source.buffer = buildNoise(ctx, type, duration);
	source.loop = duration === Infinity;

	const biquad =
		filter &&
		buildFilter(
			ctx,
			filter,
			vary(filter.frequency, opts.pitchVariation ?? 0),
			opts.filterSweep ?? 1,
			t0,
			duration,
		);
	return new PlayingSound(ctx, [source], biquad, t0, duration, opts);
}
