/**
 * Shared audio state — the internal surface every other audio module
 * (procedural, playback) builds on. Holds the cross-module mutable state
 * and the thin wrappers over the backend's global surface, so the public
 * modules stay backend-agnostic.
 *
 * The backend implementation itself lives in `./backend/`.
 *
 * Not part of the public `me.audio.*` API — the getters `getAudioContext`,
 * `getMasterGain` and `getBackend` are re-exported from `audio.ts`
 * for end users; everything else (the `state` object, `soundLoadError`)
 * is internal.
 */

import { audioEngine } from "./backend/core.ts";
import type { GeneratedVoice } from "./backend/engine.ts";
import { failureOf } from "./backend/errors.ts";
import type { SpatialSound } from "./backend/spatial.ts";
import type { AudioChannel, TrackOptions } from "./types.ts";

/**
 * Whether to stop on an audio loading error.
 *
 * When `true`, melonJS throws an exception and aborts loading.
 * When `false`, melonJS disables sound and logs a warning to the console.
 *
 * Read-only through the `me.audio` namespace (module namespace properties
 * can't be assigned) — change it with {@link setStopOnAudioError}.
 * @default true
 * @see setStopOnAudioError
 */
export let stopOnAudioError: boolean = true;

/**
 * Set the {@link stopOnAudioError} flag — whether an audio clip that still
 * fails after its retries aborts loading (reporting the error to the loader,
 * which rejects the preload) or just disables sound with a console warning.
 * This setter is the supported way to change the flag: assigning
 * `me.audio.stopOnAudioError = false` directly throws a TypeError, because
 * module namespace properties are read-only.
 * @param value - `true` to fail the load on error, `false` to disable sound instead
 * @example
 * // don't abort the whole game when audio fails to load
 * me.audio.setStopOnAudioError(false);
 * @category Audio
 */
export function setStopOnAudioError(value: boolean): void {
	stopOnAudioError = value;
}

/**
 * Cross-module mutable state. A single object so multiple consumers
 * can read and mutate the same fields without the "ESM `let` exports
 * don't share writes across modules" footgun.
 *
 * Fields:
 * - `tracks` — loaded Sound instances keyed by logical sound name.
 *   `Sound | undefined` because missing keys return undefined at runtime
 *   even though the type signature wouldn't normally admit it.
 * - `currentTrackId` — the name of the currently-playing track managed
 *   by the `playTrack` / `stopTrack` helpers.
 * - `currentTrackVoiceId` — the playback id `playTrack` started, so the
 *   track it replaces can be stopped by id. A group stop by name would do
 *   for a different clip, but not for the same one: `Sound#stop` QUEUES
 *   while the clip is loading or the context is still locked, and a queued
 *   group stop resolves its ids when it finally runs, by which point the
 *   replacement voice is among them and gets stopped too.
 * - `currentTrackOptions` — what `playTrack` was given, to start the track
 *   again when its voice is gone.
 * - `retryCounters` — per-sound retry counters for `soundLoadError`'s
 *   back-off, keyed by sound name (a single shared counter let parallel
 *   loads steal each other's retry budget).
 * - `audioExts` — the active list of audio formats set by `init`.
 * @ignore
 * @internal
 */
export const state = {
	tracks: {} as Record<string, SpatialSound | undefined>,
	currentTrackId: null as string | null,
	currentTrackVoiceId: undefined as number | undefined,
	currentTrackOptions: {} as TrackOptions,
	retryCounters: {} as Record<string, number>,
	audioExts: [] as string[],
};

/**
 * The clips whose load was reported as failed. They stay in `tracks`, so that
 * a game that goes on without one can still name it, but they do not count as
 * loaded: the next load replaces them.
 * @ignore
 * @internal
 */
export const failedClips = new WeakSet<SpatialSound>();

/**
 * Whether a clip is loaded, or loading, under this name.
 * @ignore
 * @internal
 */
export function hasClip(sound_name: string): boolean {
	const sound = state.tracks[sound_name];
	return sound !== undefined && !failedClips.has(sound);
}

/**
 * Look up a loaded `Sound` instance by logical name, or throw a
 * uniform "audio clip X does not exist" error if it isn't loaded.
 * Used by every per-clip helper across `playback.ts` / `audio.ts` so
 * the error contract stays identical across the whole surface.
 * @ignore
 * @internal
 */
export function getSoundOrThrow(sound_name: string): SpatialSound {
	const sound = state.tracks[sound_name];
	if (!sound) {
		throw new Error(`audio clip ${sound_name} does not exist`);
	}
	return sound;
}

/**
 * Event listener callback on load error. Retries the load up to 3
 * times (not at all when the bytes are not audio or no codec can play them,
 * which a retry cannot change: `reason` carries the backend's error), then
 * either fails the load or disables audio (depending on the
 * `stopOnAudioError` flag re-exported from `audio.ts`). Either way the outcome
 * is reported through a callback — nothing is thrown, because this runs from a
 * timer callback where a throw could not be caught by anyone.
 * @ignore
 * @internal
 */
export const soundLoadError = function (
	sound_name: string,
	onerror_cb?: () => void,
	stopOnError: boolean = true,
	oncontinue_cb?: () => void,
	reason: { message?: string; error?: unknown } = {},
): void {
	// per-sound retry budget — a single shared counter let parallel loads
	// steal each other's retries: three failures of one flaky file pushed
	// ANOTHER sound's first failure straight over the give-up threshold
	const retries = state.retryCounters[sound_name] ?? 0;
	// A file that is not audio, or a format nothing here can play, fails the
	// same way however often it is fetched: it was tried three more times
	// before giving up. A file that could not be fetched may come next time.
	const failure = failureOf(reason.error);
	const hopeless = failure === "unsupported" || failure === "decode";
	if (retries >= 3 || hopeless) {
		delete state.retryCounters[sound_name];
		// and why, which the message never said
		const errmsg = `melonJS: failed loading ${sound_name}${
			reason.message ? `: ${reason.message}` : ""
		}`;
		if (!stopOnError) {
			// disable audio
			audioEngine.mute(true);
			console.warn(`${errmsg}, disabling audio`);
			// Carry on rather than fail the load. The error callback a parser
			// is handed IS the preload promise's `reject`, so calling it here
			// aborted the whole preload — `Promise.all` rejected,
			// `completeLoading()` never ran, and the game sat on a blank
			// screen. "Ignore audio errors" has to mean the loader proceeds.
			oncontinue_cb?.();
		} else {
			// Reported, not thrown. The listener this runs from is invoked out
			// of a `setTimeout`, so a throw here lands on an empty stack and
			// becomes an uncaught global error — no caller's `try/catch` could
			// ever see it, and the documented "throws" was unreachable in
			// practice. The load-bearing signal is the error callback below,
			// which for a promise-based preload is the reject: that is what a
			// caller actually catches, and it is unchanged.
			console.error(errmsg);
			onerror_cb?.();
		}
	} else {
		state.retryCounters[sound_name] = retries + 1;
		state.tracks[sound_name]?.load();
	}
};

/**
 * Returns the underlying WebAudio `AudioContext` used by the audio
 * module (the same one shared with file-based playback), or `null` if
 * audio is disabled or no compatible WebAudio implementation is
 * available.
 *
 * Use this when you need to build a custom WebAudio graph — procedural
 * SFX, custom filters / spatial nodes, audio analysis — without
 * spawning a second context. Browsers throttle or refuse multiple
 * `AudioContext` instances on the same page and each has its own
 * suspend-until-gesture state, so sharing matters.
 *
 * The context is lazily created on first access; the call also returns
 * the cached instance on every subsequent call.
 * @category Audio
 */
export function getAudioContext(): AudioContext | null {
	if (audioEngine.noAudio) return null;
	// Creates the context on first access. This used to nudge
	// `audioEngine.volume()` to trigger the backend's internal setup, because
	// that setup was private to a third-party dependency; the backend is now
	// maintained in-tree, so the real function is called directly.
	return audioEngine.ensureContext();
}

/**
 * Return the audio module's master gain node — the single `GainNode`
 * every playback path runs through on its way to `ctx.destination`,
 * and the lever that {@link setVolume} / {@link muteAll} manipulate.
 *
 * Connect to this node (instead of `ctx.destination`) whenever you
 * build a custom WebAudio graph and want the result to respect the
 * engine's mute / volume state. Returns `null` when audio is disabled
 * or unavailable.
 * @category Audio
 */
export function getMasterGain(): GainNode | null {
	// Chains through `getAudioContext` so the same lazy-init nudge
	// covers both — when audio runs on HTML5 Audio instead of WebAudio,
	// `audioEngine.ctx` is null and we short-circuit here. The remaining
	// `?? null` defends against the narrow iOS-8-webview edge case where
	// ctx is created but `masterGain` isn't (audioEngine flips
	// `usingWebAudio` to false between the two steps).
	if (!getAudioContext()) return null;
	return audioEngine.masterGain ?? null;
}

/**
 * Where the sounds made in code go: the volume of the effects, then the master
 * one. `null` when there is no Web Audio.
 * @ignore
 * @internal
 */
export function getEffectsOutput(): GainNode | null {
	if (!getAudioContext()) return null;
	return audioEngine._channelGains?.effects ?? null;
}

/**
 * Which of the browser's two ways of playing sound the game's sounds go
 * through: `"webaudio"`, an `AudioContext`, the usual one; `"html5"`,
 * `<audio>` elements, the fallback where the browser has no Web Audio or
 * refuses a context; or `"none"` where it plays no audio at all.
 *
 * It only reads: unlike {@link getAudioContext}, it never creates the
 * context, so a tool can ask without changing the game. Before the first
 * sound has made the context, it is the one the engine will use. A clip
 * loaded with `stream: true` plays through an `<audio>` element whichever
 * this is.
 * @returns how the game's sounds are played
 * @category Audio
 * @example
 * if (me.audio.getBackend() === "html5") {
 *     // no AudioContext: tone, noise and getMasterGain have nothing to work with
 * }
 */
export function getBackend(): "webaudio" | "html5" | "none" {
	if (audioEngine.noAudio) {
		return "none";
	}
	if (audioEngine.ctx !== null) {
		return "webaudio";
	}
	// no context yet: what the engine will find when it makes one
	if (
		audioEngine.usingWebAudio &&
		typeof globalThis.AudioContext !== "undefined"
	) {
		return "webaudio";
	}
	return typeof globalThis.Audio !== "undefined" ? "html5" : "none";
}

// ---------------------------------------------------------------------
// Thin wrappers over audioEngine's global surface. Kept internal (not
// re-exported from `audio.ts`) so users still go through the public
// `setVolume` / `muteAll` / `hasFormat` / etc. helpers. Their job is
// to isolate the audioEngine reference to this file — when the backend
// gets swapped, only these wrappers change.
// ---------------------------------------------------------------------

/**
 * Get the audio module's global volume.
 * @ignore
 * @internal
 */
export function getGlobalVolume(): number {
	return audioEngine.volume() as number;
}

/**
 * Set the audio module's global volume.
 * @ignore
 * @internal
 */
export function setGlobalVolume(v: number): void {
	audioEngine.volume(v);
}

/**
 * Get the volume of one channel.
 * @ignore
 * @internal
 */
export function getChannelVolume(channel: AudioChannel): number {
	return audioEngine._channelVolumes[channel];
}

/**
 * Set the volume of one channel.
 * @ignore
 * @internal
 */
export function setChannelVolume(channel: AudioChannel, volume: number): void {
	audioEngine.setChannelVolume(channel, volume);
}

/**
 * Make the shared context run for a caller about to produce sound outside
 * a `Sound` (the procedural generators). Same path a `Sound#play` takes, so
 * the engine's own state and "resume" event follow; the generators used to
 * carry a private `ctx.resume()` that did neither.
 * @ignore
 * @internal
 */
export function resumeAudioContext(): void {
	// Straight to the owner, the same entry point the gesture and visibility
	// nets use. The procedural generators used to carry their own copy of
	// this and poke `ctx.resume()` directly, which brought the hardware back
	// and left the engine's own state behind: one context, two owners, and
	// only one of them keeping the books.
	audioEngine.contextOwner.requestResume();
}

/**
 * The sounds made in code that are not over. The context is kept awake while
 * one that is not paused is in it.
 * @ignore
 * @internal
 */
export function getGeneratedVoices(): Set<GeneratedVoice> {
	return audioEngine._generated;
}

/**
 * Let the context go to sleep after a while, if nothing plays any more.
 * @ignore
 * @internal
 */
export function sleepWhenIdle(): void {
	audioEngine._autoSuspend();
}

/**
 * Mute or unmute the audio module globally.
 * @ignore
 * @internal
 */
/**
 * Move the Web Audio listener. Coordinates are AUDIO space (+Y up).
 * @param x - audio-space x
 * @param y - audio-space y
 * @param z - audio-space z
 * @ignore
 * @internal
 */
export function setListenerPosition(x: number, y: number, z: number): void {
	if (!isAudioAvailable()) return;
	audioEngine.pos(x, y, z);
}

/**
 * Read the Web Audio listener position, in AUDIO space.
 * @returns a fresh `[x, y, z]`, or null when there is no context
 * @ignore
 * @internal
 */
export function getListenerPosition(): [number, number, number] | null {
	if (!isAudioAvailable()) return null;
	// the backend returns the engine itself when it has nothing to report,
	// and otherwise hands back its own array by reference
	const read = audioEngine.pos();
	return Array.isArray(read) ? [read[0], read[1], read[2]] : null;
}

/**
 * Aim the Web Audio listener. Vectors are AUDIO space (+Y up).
 * @param fx - forward x
 * @param fy - forward y
 * @param fz - forward z
 * @param ux - up x
 * @param uy - up y
 * @param uz - up z
 * @ignore
 * @internal
 */
export function setListenerOrientation(
	fx: number,
	fy: number,
	fz: number,
	ux: number,
	uy: number,
	uz: number,
): void {
	if (!isAudioAvailable()) return;
	audioEngine.orientation(fx, fy, fz, ux, uy, uz);
}

/**
 * Read the Web Audio listener orientation, in AUDIO space.
 * @returns a fresh six-tuple, or null when there is no context
 * @ignore
 * @internal
 */
export function getListenerOrientation():
	| [number, number, number, number, number, number]
	| null {
	if (!isAudioAvailable()) return null;
	const read = audioEngine.orientation();
	return Array.isArray(read)
		? [read[0], read[1], read[2], read[3], read[4], read[5]]
		: null;
}

export function setGlobalMuted(muted: boolean): void {
	audioEngine.mute(muted);
}

/**
 * Whether the audio module is currently muted globally.
 * @ignore
 * @internal
 */
export function isGlobalMuted(): boolean {
	// audioEngine doesn't expose a public muted getter — peek at the private
	// flag that `audioEngine.mute(true/false)` sets internally. Narrow cast
	// (vs. `as any`) documents the single field we're reaching for.
	return (audioEngine as unknown as { _muted: boolean })._muted;
}

/**
 * Stop every playing sound on every channel.
 * @ignore
 * @internal
 */
export function stopAllPlayback(): void {
	audioEngine.stop();
}

/**
 * Whether the given audio codec is supported by the backend / browser.
 * @ignore
 * @internal
 */
export function hasCodec(codec: string): boolean {
	if (!isAudioAvailable()) return false;
	// `audioEngine.codecs(...)` is declared `boolean` by the backend but at
	// runtime returns `undefined` for unrecognised codecs (lookup in a
	// dict). Widen the cast so a strict comparison yields a clean
	// boolean for the public surface (`audio.hasFormat`).
	return (audioEngine.codecs(codec) as boolean | undefined) === true;
}

/**
 * Whether at least one audio backend (HTML5 or WebAudio) is available.
 * @ignore
 * @internal
 */
export function isAudioAvailable(): boolean {
	return !audioEngine.noAudio;
}
