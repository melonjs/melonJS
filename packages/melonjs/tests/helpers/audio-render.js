import { audioEngine } from "../../src/audio/backend/core.ts";

/**
 * Hear what `tone` and `noise` really sound like: the engine is given an
 * `OfflineAudioContext`, which needs no gesture and renders to samples faster
 * than it would play.
 * @param {number} seconds - how long to render
 * @param {Function} play - starts the sounds
 * @param {Array<[number, Function]>} [at] - what to do at a given time
 * @returns {Promise<{left: Float32Array, right: Float32Array, peak: Function, pitch: Function}>}
 *   the samples, and the highest level and the pitch between two times
 */
export const render = async (seconds, play, at = []) => {
	const rate = 44100;
	const offline = new OfflineAudioContext(2, rate * seconds, rate);
	const resume = offline.resume.bind(offline);
	offline.resume = () => {
		return Promise.resolve();
	};
	const saved = {
		ctx: audioEngine.ctx,
		masterGain: audioEngine.masterGain,
		_channelGains: audioEngine._channelGains,
	};
	audioEngine.ctx = offline;
	audioEngine.masterGain = offline.createGain();
	audioEngine.masterGain.gain.value = audioEngine._muted
		? 0
		: audioEngine._volume;
	audioEngine.masterGain.connect(offline.destination);
	audioEngine._channelGains = {
		music: audioEngine._createChannelGain("music"),
		effects: audioEngine._createChannelGain("effects"),
	};
	try {
		play();
		for (const [time, action] of at) {
			offline.suspend(time).then(() => {
				action();
				return resume();
			});
		}
		const buffer = await offline.startRendering();
		// the nodes' "ended" events come after the rendering
		await new Promise((resolve) => {
			setTimeout(resolve, 50);
		});
		const left = buffer.getChannelData(0);
		const right = buffer.getChannelData(1);
		const part = (from, to) => {
			return left.subarray(Math.floor(from * rate), Math.floor(to * rate));
		};
		return {
			left,
			right,
			peak: (from, to) => {
				return part(from, to).reduce((max, v) => {
					return Math.max(max, Math.abs(v));
				}, 0);
			},
			// from the upward crossings of zero
			pitch: (from, to) => {
				const samples = part(from, to);
				const crossings = [];
				for (let i = 1; i < samples.length; i++) {
					if (samples[i - 1] < 0 && samples[i] >= 0) {
						crossings.push(i - samples[i] / (samples[i] - samples[i - 1]));
					}
				}
				return (
					((crossings.length - 1) * rate) / (crossings.at(-1) - crossings[0])
				);
			},
		};
	} finally {
		Object.assign(audioEngine, saved);
	}
};
