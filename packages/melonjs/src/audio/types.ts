/**
 * Public type declarations for the audio module. Kept in a dedicated
 * file so the runtime entry point (`audio.ts`) stays focused on
 * implementation; consumers can import types from
 * `me.audio` exactly as before.
 */

import type Renderable from "../renderable/renderable.js";

/**
 * Sound asset descriptor passed to `audio.load`.
 * @category Audio
 */
export interface SoundAsset {
	/** Logical name used to play / stop / reference the sound later. */
	name: string;
	/**
	 * Base path / prefix for the audio resource. The loader builds the
	 * full URL as `${src}${name}.${ext}` for each format configured by
	 * `audio.init()`, so `src` is typically a directory ending in `/`.
	 * Data URLs (`data:audio/...`) are used as-is and skip the prefix
	 * + extension construction.
	 */
	src: string;
	/**
	 * Named regions within a single file, each `[start, duration]` in
	 * milliseconds, with an optional third element marking the region as
	 * looping. Lets one download carry many effects.
	 * @example
	 * ```js
	 * loader.preload([{
	 *   type: "audio", name: "sfx", src: "data/sfx/",
	 *   sprite: { jump: [0, 450], hit: [2000, 250], music: [4000, 12000, true] },
	 * }]);
	 * // then
	 * audio.play("sfx", { sprite: "jump" });
	 * ```
	 */
	sprite?: Record<string, [number, number] | [number, number, boolean]>;
	/**
	 * How many finished instances of this clip are kept around for reuse before
	 * being discarded. Defaults to `5`.
	 *
	 * This does not limit how many instances can play at once — it trades
	 * memory against the cost of recreating an instance for a clip that is
	 * triggered rapidly.
	 */
	pool?: number;
	/** Initial playback rate, `0.5..4.0`. Defaults to `1.0`. */
	rate?: number;
	/** Start muted. Defaults to `false`. */
	mute?: boolean;
	/**
	 * When the clip is downloaded. Defaults to `true`.
	 *
	 * - `true`: during the preload, so it plays the moment it is asked to.
	 * - `false`: when it is first played (`audio.play`, `audio.playTrack`, or
	 *   `autoplay`). That play fetches it and streams it, as `stream: true`
	 *   does, so the sound starts as soon as enough of the file has arrived
	 *   rather than once all of it has. A clip never played is never
	 *   downloaded: for music a player may not reach, such as a boss or an
	 *   ending theme, that keeps the wait before the game starts short. As a
	 *   streamed clip it plays through an `<audio>` element, so positional
	 *   sound (`follow`, `at`, `stereo`) does not apply to it.
	 * - `"metadata"`: on a streamed clip, only enough to know its duration
	 *   during the preload, the rest when it plays. A buffered clip is
	 *   downloaded whole either way.
	 */
	preload?: boolean | "metadata";
	/**
	 * Explicit format hint, for sources whose extension cannot be read from the
	 * URL (a blob, or a URL without one).
	 */
	format?: string | string[];
	/**
	 * Lifecycle callbacks for this clip. Each is optional and fires for every
	 * instance of the clip.
	 */
	on?: SoundEvents;
	/** Begin playback immediately on load. Defaults to `false`. */
	autoplay?: boolean;
	/** Loop playback when the clip ends. Defaults to `false`. */
	loop?: boolean;
	/**
	 * Stream the resource instead of fully decoding upfront — preferred
	 * for long music tracks. It is still fetched during the preload; add
	 * `preload: false` to fetch it only when it is first played. Plays
	 * through an `<audio>` element, so positional sound (`follow`, `at`,
	 * `stereo`) does not apply to it. Defaults to `false`.
	 */
	stream?: boolean;
	/**
	 * Force the HTML5 `<audio>` element backend instead of WebAudio
	 * decoding. Defaults to `false`.
	 */
	html5?: boolean;
}

/**
 * Optional settings applied to the audio resource load. The loader
 * uses an XHR under the hood, so the available knobs
 * mirror what an XHR can be told to do.
 * @category Audio
 */
export interface LoadSettings {
	/** Cache-busting query string appended to the resource URL. */
	nocache?: string;
	/**
	 * Forwarded to `XMLHttpRequest.withCredentials`. Set `true` so
	 * cross-origin loads include cookies / auth headers (e.g. when
	 * the audio is served from an authenticated CDN).
	 */
	withCredentials?: boolean;
}

/**
 * Spatial-audio cone + distance attributes passed to `audio.panner`.
 * Mirrors the WebAudio `PannerNode` configuration so positional sound
 * effects can be set up declaratively (see
 * {@link https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Web_audio_spatialization_basics#creating_a_panner_node | MDN — creating a panner node}
 * for an end-to-end conceptual overview).
 * @category Audio
 */
export interface PannerAttributes {
	/**
	 * Inner cone angle in degrees within which there is no volume
	 * reduction. Defaults to `360` (omnidirectional).
	 */
	coneInnerAngle?: number | undefined;
	/**
	 * Outer cone angle in degrees outside which the volume is reduced
	 * to `coneOuterGain`. Defaults to `360`.
	 */
	coneOuterAngle?: number | undefined;
	/**
	 * Linear volume multiplier (`0..1`) applied outside
	 * `coneOuterAngle`. Defaults to `0` (silent outside the cone).
	 */
	coneOuterGain?: number | undefined;
	/**
	 * Distance-attenuation algorithm — `"inverse"` (default), `"linear"`,
	 * or `"exponential"`. Matches the WebAudio `PannerNode.distanceModel`
	 * union.
	 */
	distanceModel?: DistanceModelType;
	/**
	 * Distance at which volume reduction stops (used by the `"linear"`
	 * model; clamps the falloff curve for the other one). Defaults to
	 * `10000`.
	 */
	maxDistance?: number;
	/**
	 * Spatialization algorithm, `"equalpower"` (cheap, stereo-only) or
	 * `"HRTF"` (head-related, full 3D).
	 *
	 * A voice placed through `follow` / `at` starts from `"equalpower"`, which
	 * is what a 2D mix wants; a bare `audio.position()` keeps the WebAudio
	 * default of `"HRTF"`. See `audio.setSpatialDefaults`.
	 */
	panningModel?: "HRTF" | "equalpower";
	/**
	 * Reference distance for the falloff curve: volume is `1` at this distance
	 * from the listener.
	 *
	 * A voice placed through `follow` / `at` starts from `240`, which is a
	 * pixel distance a few tiles wide; a bare `audio.position()` keeps the
	 * WebAudio default of `1`, which is one METRE and leaves a sound given
	 * pixel coordinates near silent. See `audio.setSpatialDefaults`.
	 */
	refDistance?: number;
	/**
	 * Steepness of the falloff curve for the `"inverse"` model.
	 * Defaults to `1`.
	 */
	rolloffFactor?: number;
}

/**
 * The two volumes under the global one: the music, which is what
 * {@link audio.playTrack | `audio.playTrack`} plays, and the effects, which
 * are every other sound.
 * @category Audio
 */
export type AudioChannel = "music" | "effects";

/**
 * A sound made by `tone` or `noise`, to stop it before its end.
 * @category Audio
 */
export interface GeneratedSound {
	/** Whether it plays, or waits for its `delay`. */
	readonly playing: boolean;
	/**
	 * Stop the sound. It fades out over its `release`, and one still waiting
	 * for its `delay` is never heard. Does nothing once the sound has ended.
	 */
	stop(): void;
}

/**
 * Optional band-shaping filter applied to a sound made by `noise` or `tone`. Mirrors a subset of the WebAudio `BiquadFilterNode`
 * configuration so users can sculpt the spectral colour without dropping
 * to a custom WebAudio graph.
 * @category Audio
 */
export interface NoiseFilter {
	/**
	 * Filter shape — `"lowpass"`, `"highpass"`, `"bandpass"`,
	 * `"lowshelf"`, `"highshelf"`, `"peaking"`, `"notch"`, or
	 * `"allpass"`. See the WebAudio `BiquadFilterNode` docs.
	 */
	type: BiquadFilterType;
	/** Centre / cutoff frequency in Hz. */
	frequency: number;
	/** Filter resonance / quality factor. Defaults to the WebAudio default (`1`). */
	Q?: number;
}

/**
 * Options for `noise`.
 * @category Audio
 */
export interface NoiseOptions {
	/**
	 * Total length in seconds, its fade-out included. `Infinity` holds the
	 * sound until {@link GeneratedSound.stop}: a motor, an alarm, the wind.
	 */
	duration: number;
	/**
	 * Spectral colour of the noise source:
	 *   - `"white"` — flat, all frequencies equal (default).
	 *   - `"pink"` — −3 dB / octave roll-off, perceptually balanced —
	 *     classic for breath, wind, and acoustic-sounding ambient texture.
	 *   - `"brown"` (red) — −6 dB / octave roll-off, low and rumbly —
	 *     classic for distant thunder, ocean, low-fi rumble.
	 */
	type?: "white" | "pink" | "brown";
	/** Peak gain at attack end, `0..1`. Defaults to `0.1`. */
	gain?: number;
	/**
	 * Attack time in seconds — linear ramp from 0 up to `gain`. Clamped
	 * to `[0.001, duration / 2]`. For very short durations (< 2 ms) the
	 * upper bound wins so the envelope still fits inside the playback
	 * window. Defaults to `0.005`.
	 */
	attack?: number;
	/**
	 * How loud the sound is held after its attack, from `0` to `1`, as a part
	 * of `gain`. Left out, the sound fades from its attack to its end, as a
	 * bell does. Given, it is held, as an organ note is: it goes down to this
	 * level over `decay`, stays there, and fades out over the `release` its
	 * `duration` ends with.
	 */
	sustain?: number;
	/**
	 * Seconds to go from `gain` down to the `sustain` level. Only with
	 * `sustain`. Defaults to `0.1`.
	 */
	decay?: number;
	/**
	 * Seconds to fade out, at the end of a sound with `sustain`, and when
	 * {@link GeneratedSound.stop} is called. Defaults to `0.02`.
	 *
	 * An attack, a decay and a release longer together than `duration` are
	 * shortened to fit in it.
	 */
	release?: number;
	/**
	 * Stereo pan, `-1` (full left) to `1` (full right). Defaults to `0`.
	 */
	pan?: number;
	/**
	 * Optional {@link NoiseFilter} applied to the noise source before
	 * the master gain. Use this to colour the noise — a lowpass on
	 * brown noise gives "explosion thump", a highpass on white gives
	 * "hi-hat tick", a bandpass gives "swoosh".
	 */
	filter?: NoiseFilter;
	/**
	 * Frequency multiplier applied to {@link NoiseFilter.frequency}
	 * over `duration` as an exponential ramp. `1` = no sweep (default);
	 * `>1` = filter opens upward (rising swoosh, laser pew);
	 * `<1` = filter closes downward (descending thunk, explosion settle).
	 * Has no effect when `filter` is unset, nor on a sound with no end.
	 */
	filterSweep?: number;
	/**
	 * How much the `filter` frequency changes from one call to the next: at
	 * `0.1`, up to 10% higher or lower, at random. Has no effect when `filter`
	 * is unset. Defaults to `0`.
	 */
	pitchVariation?: number;
	/**
	 * Seconds to wait before the sound starts, scheduled on the audio
	 * clock rather than a timer. `0` (the default) plays immediately.
	 *
	 * This is what sequences a multi-part sound — a stinger's second
	 * note, an explosion's double-tap — and it is sample-accurate, which
	 * `setTimeout` is not: a timer fires on the main thread, so a busy
	 * frame slips the note audibly. Nothing is allocated until the sound
	 * actually starts.
	 */
	delay?: number;
}

/**
 * Options for `tone`.
 * @category Audio
 */
export interface ToneOptions {
	/**
	 * Carrier frequency in Hz. Pass an array to layer multiple
	 * partials (chord, bell ring, fundamental + harmonic) — they
	 * share the gain envelope, pan, and pitch slide.
	 */
	freq: number | number[];
	/**
	 * Total length in seconds, its fade-out included. `Infinity` holds the
	 * sound until {@link GeneratedSound.stop}: a motor, an alarm, the wind.
	 */
	duration: number;
	/** Oscillator waveform. Defaults to `"sine"`. */
	wave?: OscillatorType;
	/** Peak gain at attack end, `0..1`. Defaults to `0.1`. */
	gain?: number;
	/**
	 * Attack time in seconds — linear ramp from 0 up to `gain`. Clamped
	 * to `[0.001, duration / 2]`. For very short durations (< 2 ms) the
	 * upper bound wins so the envelope still fits inside the playback
	 * window. Defaults to `0.005`.
	 */
	attack?: number;
	/**
	 * How loud the sound is held after its attack, from `0` to `1`, as a part
	 * of `gain`. Left out, the sound fades from its attack to its end, as a
	 * bell does. Given, it is held, as an organ note is: it goes down to this
	 * level over `decay`, stays there, and fades out over the `release` its
	 * `duration` ends with.
	 */
	sustain?: number;
	/**
	 * Seconds to go from `gain` down to the `sustain` level. Only with
	 * `sustain`. Defaults to `0.1`.
	 */
	decay?: number;
	/**
	 * Seconds to fade out, at the end of a sound with `sustain`, and when
	 * {@link GeneratedSound.stop} is called. Defaults to `0.02`.
	 *
	 * An attack, a decay and a release longer together than `duration` are
	 * shortened to fit in it.
	 */
	release?: number;
	/**
	 * Stereo pan, `-1` (full left) to `1` (full right). Defaults to `0`.
	 */
	pan?: number;
	/**
	 * Frequency multiplier applied over `duration` as an exponential
	 * ramp. `1` = no slide (default); `0.5` = slide an octave down;
	 * `2` = slide an octave up. Useful for percussive impacts (small
	 * value < 1) or rising stings (value > 1). Has no effect on a sound with
	 * no end.
	 */
	pitchSlide?: number;
	/**
	 * How much the pitch changes from one call to the next: at `0.1`, up to
	 * 10% higher or lower, at random, so a sound played often does not repeat
	 * exactly. The partials of `freq` move together. Defaults to `0`.
	 */
	pitchVariation?: number;
	/**
	 * Optional {@link NoiseFilter} applied to the tone. A `"lowpass"` makes a
	 * `"square"` or a `"sawtooth"` softer.
	 */
	filter?: NoiseFilter;
	/**
	 * Frequency multiplier applied to {@link NoiseFilter.frequency} over
	 * `duration`, as `filterSweep` of `noise`. `1` = no sweep (default).
	 */
	filterSweep?: number;
	/**
	 * Seconds to wait before the sound starts, scheduled on the audio
	 * clock rather than a timer. `0` (the default) plays immediately.
	 *
	 * This is what sequences a multi-part sound — a stinger's second
	 * note, an explosion's double-tap — and it is sample-accurate, which
	 * `setTimeout` is not: a timer fires on the main thread, so a busy
	 * frame slips the note audibly. Nothing is allocated until the sound
	 * actually starts.
	 */
	delay?: number;
}

/**
 * Options accepted by {@link audio.play | `audio.play`} in place of the positional `loop` argument.
 *
 * Every field is optional, and the positional form
 * `play(name, loop, onend, volume)` continues to work unchanged.
 * @category Audio
 */
export interface PlayOptions {
	/**
	 * Name of a region declared in the clip's `sprite` map. Omit to play the
	 * whole clip.
	 */
	sprite?: string | undefined;
	/**
	 * Loop playback when the region ends. Defaults to the region's own loop
	 * flag (the third element of its `sprite` entry), else `false`.
	 */
	loop?: boolean | undefined;
	/** Called when this instance finishes playing. */
	onend?: (() => void) | undefined;
	/**
	 * This sound's own volume, `0.0..1.0`. Defaults to `1`. The global
	 * volume ({@link audio.setVolume | `audio.setVolume`}) scales it on top.
	 */
	volume?: number | undefined;
	/**
	 * This sound's own playback rate, `0.5..4.0`, where `1.0` is normal speed.
	 * It changes speed and pitch together. Defaults to the clip's own rate.
	 */
	rate?: number | undefined;
	/**
	 * How much the pitch, and the speed with it, changes from one play to the
	 * next: at `0.1`, up to 10% higher or lower than `rate`, at random, so that
	 * footsteps or coins do not sound all the same. Defaults to `0`.
	 */
	pitchVariation?: number | undefined;
	/**
	 * Place this sound at a renderable and keep it there, re-reading its world
	 * position every frame. Tracking stops when the renderable is destroyed,
	 * or when it leaves the world back to the pool that built it (see
	 * `createPool`). A renderable moved to another container, or removed
	 * with `keepalive`, is still followed.
	 *
	 * Positions are WORLD pixels, with `+y` down like everything else in
	 * melonJS; the Y flip Web Audio wants is applied for you. Sounds placed
	 * this way are given the pixel-shaped panner defaults, which
	 * `audio.setSpatialDefaults()` can change and `audio.panner()` overrides.
	 *
	 * The sound sits at the renderable's `getAbsolutePosition()`, which is
	 * where its `anchorPoint` sits: its center under the `(0.5, 0.5)` default
	 * of a `Renderable` or a `Sprite`, but its TOP-LEFT corner under the
	 * `(0, 0)` of an `Entity` or of any object loaded from Tiled. For a large
	 * entity, such as a boss, that puts the sound half its size up and to the
	 * left of where it looks to be.
	 */
	follow?: Renderable | undefined;
	/**
	 * Place this sound at a fixed world point. Same coordinates and same
	 * defaults as `follow`, for something that does not move.
	 *
	 * Mutually exclusive with `follow`: passing both throws, rather than
	 * quietly picking one and leaving the other looking broken.
	 */
	at?: { x: number; y: number; z?: number } | undefined;
	/**
	 * Stop the sound when the renderable it follows is destroyed, or leaves
	 * the world back to its pool, rather than leaving it playing where the
	 * renderable was. Defaults to `false`.
	 *
	 * Note that stopping discards the playback id, so keep this `false` for a
	 * looping sound you intend to reposition and resume later.
	 */
	stopWithTarget?: boolean | undefined;
}

/**
 * Lifecycle callbacks accepted by a {@link SoundAsset} under `on`.
 *
 * These fire for the clip as a whole. To react to a single instance, keep the
 * id returned by {@link audio.play | `audio.play`}.
 * @category Audio
 */
export interface SoundEvents {
	/** The clip started playing. */
	play?: (() => void) | undefined;
	/** The clip was paused. */
	pause?: (() => void) | undefined;
	/** The clip was stopped. */
	stop?: (() => void) | undefined;
	/** An instance reached its end. */
	end?: (() => void) | undefined;
	/** A fade finished. */
	fade?: (() => void) | undefined;
	/** The playback position was changed. */
	seek?: (() => void) | undefined;
	/** The playback rate was changed. */
	rate?: (() => void) | undefined;
	/** The volume was changed. */
	volume?: (() => void) | undefined;
	/** The mute state was changed. */
	mute?: (() => void) | undefined;
	/** Audio was unlocked by a user gesture. */
	unlock?: (() => void) | undefined;
}

/**
 * Options accepted by {@link audio.playTrack | `audio.playTrack`} in place of its `volume` argument.
 * @category Audio
 */
export interface TrackOptions {
	/**
	 * This sound's own volume, `0.0..1.0`. Defaults to `1`. The global
	 * volume ({@link audio.setVolume | `audio.setVolume`}) scales it on top.
	 */
	volume?: number | undefined;
	/**
	 * Name of a region declared in the clip's `sprite` map: the track loops on
	 * that region instead of the whole clip. A region of a loop's exact length
	 * keeps it gapless where a decoder pads the end of the clip (Safari, on
	 * MP3).
	 */
	sprite?: string | undefined;
}
