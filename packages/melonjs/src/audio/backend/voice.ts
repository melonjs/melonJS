// Import audioEngine singleton from core.ts
import type { AudioChannel } from "../types.ts";
import { audioEngine, type Sound } from "./core.ts";
import { describeAudioError } from "./errors.ts";
import { applySpatialAfterLoad, installSpatialOnVoice } from "./spatial.ts";
import {
	type GainNodeWithBufferSource,
	type HTMLAudioElementWithUnlocked,
	isHTMLAudioElement,
} from "./types.ts";

export class Voice {
	/**
	 * @ignore
	 * @internal
	 */
	_parent: Sound;
	/**
	 * @ignore
	 * @internal
	 */
	_muted: boolean = false;
	/**
	 * @ignore
	 * @internal
	 */
	_loop: boolean = false;
	/**
	 * @ignore
	 * @internal
	 */
	_volume: number = 1;
	/**
	 * @ignore
	 * @internal
	 */
	_rate: number = 1;
	/**
	 * @ignore
	 * @internal
	 */
	_seek: number = 0;
	/**
	 * @ignore
	 * @internal
	 */
	_paused: boolean = true;
	/**
	 * @ignore
	 * @internal
	 */
	_ended: boolean = true;
	/**
	 * @ignore
	 * @internal
	 */
	_sprite: string = "__default";
	/**
	 * the volume it plays under, besides the master one: `playTrack()` moves
	 * its voice to the music, see {@link Voice#setChannel}
	 * @ignore
	 * @internal
	 */
	_channel: AudioChannel = "effects";
	/**
	 * @ignore
	 * @internal
	 */
	_id: number = 0;
	/**
	 * @ignore
	 * @internal
	 */
	_node: HTMLAudioElementWithUnlocked | GainNodeWithBufferSource | null = null;
	/**
	 * @ignore
	 * @internal
	 */
	_playStart: number = 0;
	/**
	 * @ignore
	 * @internal
	 */
	_rateSeek: number = 0;
	/**
	 * @ignore
	 * @internal
	 */
	_errorFn?: (event: Event) => void;
	/**
	 * @ignore
	 * @internal
	 */
	_loadFn?: (event: Event) => void;
	/**
	 * @ignore
	 * @internal
	 */
	_endFn?: (event: Event) => void;
	/**
	 * @ignore
	 * @internal
	 */
	_pauseFn?: (event: Event) => void;
	/**
	 * @ignore
	 * @internal
	 */
	_playFn?: (event: Event) => void;
	/**
	 * Ends the voice when its element says it has ended; set only while it
	 * plays.
	 * @ignore
	 * @internal
	 */
	_endedFn?: (() => void) | undefined;
	/**
	 * @ignore
	 * @internal
	 */
	_start?: number;
	/**
	 * @ignore
	 * @internal
	 */
	_stop?: number;
	/**
	 * @ignore
	 * @internal
	 */
	_panner?: PannerNode | StereoPannerNode;
	/**
	 * @ignore
	 * @internal
	 */
	_fadeTo?: number | undefined;
	/**
	 * @ignore
	 * @internal
	 */
	_interval?: ReturnType<typeof setInterval> | undefined;
	/**
	 * Cancels the wait of a play the autoplay policy refused, which runs
	 * again on the player's next gesture; set only while it waits.
	 * @ignore
	 * @internal
	 */
	_gestureWait?: (() => void) | undefined;
	/**
	 * Starts the element a tick after `play()`; set only until then.
	 * @ignore
	 * @internal
	 */
	_startTimer?: ReturnType<typeof setTimeout> | undefined;

	constructor(sound: Sound) {
		this._parent = sound;
		this.init();
	}

	init(): this {
		const parent = this._parent;

		this._muted = parent._muted;
		this._loop = parent._loop;
		this._volume = parent._volume;
		this._rate = parent._rate;
		this._seek = 0;
		this._paused = true;
		this._ended = true;
		this._sprite = "__default";

		this._id = ++audioEngine._counter;

		parent._sounds.push(this);

		this.create();

		// Execute plugin hooks
		installSpatialOnVoice(this, parent);

		return this;
	}

	create(): this {
		const parent = this._parent;
		const volume =
			audioEngine._muted || this._muted || parent._muted ? 0 : this._volume;

		this._errorFn = this._errorListener.bind(this);
		this._loadFn = this._loadListener.bind(this);
		this._endFn = this._endListener.bind(this);

		if (parent._webAudio && audioEngine.ctx) {
			const gainNode = audioEngine.ctx.createGain();
			if (gainNode) {
				this._node = gainNode;
				this._node.gain.setValueAtTime(volume, audioEngine.ctx.currentTime);
				(this._node as { paused?: boolean }).paused = true;
				this._node.connect(audioEngine._channelGains![this._channel]);
			}
		} else if (!audioEngine.noAudio) {
			this._node = audioEngine._obtainHtml5Audio();
			// the rate moves the pitch too, as it does for a decoded clip: an
			// element keeps the pitch unless told otherwise
			this._node.preservesPitch = false;

			this._errorFn = this._errorListener.bind(this);
			this._node.addEventListener("error", this._errorFn, false);

			this._loadFn = this._loadListener.bind(this);
			this._node.addEventListener(
				audioEngine._canPlayEvent,
				this._loadFn,
				false,
			);

			this._endFn = this._endListener.bind(this);
			this._node.addEventListener("ended", this._endFn, false);

			this._pauseFn = this._pauseListener.bind(this);
			this._node.addEventListener("pause", this._pauseFn, false);

			this._playFn = this._playListener.bind(this);
			this._node.addEventListener("play", this._playFn, false);

			const src =
				typeof parent._src === "string"
					? parent._src
					: Array.isArray(parent._src) && parent._src.length > 0
						? parent._src[0]
						: "";
			this._node.src = src;
			const preloadValue =
				parent._preload === true
					? "auto"
					: parent._preload === false
						? "none"
						: parent._preload === "metadata"
							? "metadata"
							: "auto";
			this._node.preload = preloadValue;
			this._node.volume = volume * audioEngine._elementLevel(this._channel);

			this._node.load();
		}

		return this;
	}

	/**
	 * Move this voice to a channel, and under its volume.
	 * @ignore
	 * @internal
	 */
	setChannel(channel: AudioChannel): void {
		if (channel === this._channel) {
			return;
		}
		this._channel = channel;
		const node = this._node;
		if (node === null) {
			return;
		}
		if (isHTMLAudioElement(node)) {
			node.volume = this._volume * audioEngine._elementLevel(channel);
		} else {
			node.disconnect();
			node.connect(audioEngine._channelGains![channel]);
		}
	}

	reset(): this {
		const parent = this._parent;

		// used again, for a sound of any kind
		this.setChannel("effects");

		this._muted = parent._muted;
		this._loop = parent._loop;
		this._volume = parent._volume;
		this._rate = parent._rate;
		this._seek = 0;
		this._rateSeek = 0;
		this._paused = true;
		this._ended = true;
		this._sprite = "__default";

		this._id = ++audioEngine._counter;

		return this;
	}

	_errorListener(): void {
		if (this._node && isHTMLAudioElement(this._node)) {
			// the element's own MediaError, which says whether the file was
			// missing, not audio, or cut short; its bare code was all that was
			// passed on
			const error = this._node.error;
			this._parent._emit(
				"loaderror",
				this._id,
				error ? describeAudioError(error) : "the audio element failed",
				error ?? undefined,
			);
			if (this._errorFn) {
				this._node.removeEventListener("error", this._errorFn, false);
			}
		}
	}

	_loadListener(): void {
		if (!this._node || !isHTMLAudioElement(this._node)) {
			return;
		}

		const parent = this._parent;

		parent._duration = Math.ceil(this._node.duration * 10) / 10;

		if (Object.keys(parent._sprite).length === 0) {
			parent._sprite = { __default: [0, parent._duration * 1000] };
		}

		if (parent._state !== "loaded") {
			parent._state = "loaded";
			parent._emit("load");
			parent._loadQueue();

			// Execute plugin hooks
			applySpatialAfterLoad(parent);
		}

		if (this._loadFn) {
			this._node.removeEventListener(
				audioEngine._canPlayEvent,
				this._loadFn,
				false,
			);
		}
	}

	_pauseListener(): void {
		const node = this._node;
		if (!node || !isHTMLAudioElement(node)) {
			return;
		}
		// An element also sends `pause` when it reaches its end, and a moment
		// after a pause() of ours, by when it may play again. Only one still
		// paused, short of its end, in a voice that should be playing, was
		// paused by something else.
		if (node.paused && !node.ended && !this._paused) {
			this._parent._pausedOutside(this);
		}
	}

	_playListener(): void {
		const node = this._node;
		// (a play() of ours has marked the voice by the time this runs)
		if (!node || !isHTMLAudioElement(node) || node.paused || !this._paused) {
			return;
		}
		if (this._ended) {
			// stopped, or over: a media key does not bring it back, as nothing
			// in the game could stop it again
			node.pause();
		} else {
			this._parent._resumedOutside(this, node);
		}
	}

	_endListener(): void {
		const parent = this._parent;

		if (
			parent._duration === Infinity &&
			this._node &&
			isHTMLAudioElement(this._node)
		) {
			parent._duration = Math.ceil(this._node.duration * 10) / 10;

			if (parent._sprite.__default[1] === Infinity) {
				parent._sprite.__default[1] = parent._duration * 1000;
			}

			parent._ended(this);
		}

		if (this._endFn && this._node) {
			this._node.removeEventListener("ended", this._endFn, false);
		}
	}
}
