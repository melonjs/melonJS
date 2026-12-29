/**
 * @import {default as WebGLRenderer} from "../webgl_renderer.js";
 * @import {default as GLShader} from "../glshader.js";
 * @import {default as WarmProgress} from "../../gpu/warm_progress.ts";
 */

// what is not linked after this many milliseconds is finished on the spot
const LINK_TIMEOUT = 2000;

/**
 * Give the page a frame in the middle of a warm-up.
 *
 * Finishing a link is synchronous in WebGL, and a dozen in one task is a
 * dropped frame. `setTimeout` is throttled to a tick a second in a background
 * tab, though, which would push `LOADER_COMPLETE` tens of seconds out for
 * anyone who opened the game and switched away. Nothing is drawn in a hidden
 * tab, so there is no frame to be kind to: go straight on.
 * @returns {Promise<void>} settles in the next task, or now when hidden
 * @ignore
 * @internal
 */
export function nextTask() {
	if (globalThis.document?.hidden === true) {
		return Promise.resolve();
	}
	return new Promise((resolve) => {
		setTimeout(resolve, 0);
	});
}

/**
 * Wait for a link started ahead. Not on a hidden page, where
 * {@link nextTask} gives no time to wait in.
 * @param {GLShader} shader - the shader
 * @param {number} deadline - when to stop waiting
 * @param {function(): boolean} alive - whether there is still a use for it
 * @returns {Promise<void>} settles once it is linked, or the wait given up
 */
async function linked(shader, deadline, alive) {
	while (
		alive() &&
		shader._isLinking() &&
		globalThis.document?.hidden !== true &&
		globalThis.performance.now() < deadline
	) {
		await nextTask();
	}
}

/**
 * Link shaders ahead of their first draw, letting a frame through in between.
 *
 * With `KHR_parallel_shader_compile` every link is started before any is
 * waited for, and the driver works on several at once. Without it they are
 * linked one after the other.
 *
 * What was started is read from `shaders`, not from the steps: a step that
 * starts nothing is simply done in its turn.
 * @param {WebGLRenderer} renderer - the renderer the shaders are for
 * @param {Array<function(object=): void>} steps - what builds each shader. With
 * the extension each is called twice: with it, to only start the link, then
 * without, to finish it (see `GLShader#_finish`)
 * @param {object} options - how to go through them
 * @param {function(): GLShader[]} options.shaders - the shaders built so far
 * @param {function(): boolean} options.alive - whether to go on, asked each
 * time the page was given a frame: the context can be lost, or the
 * application destroyed, in it
 * @param {WarmProgress} [options.progress] - told of the steps now, then as
 * each is linked and finished
 * @param {Promise<void>} [options.after] - what to wait for before the first
 * @returns {Promise<void>} settles once all are done, or given up
 * @ignore
 * @internal
 */
export async function linkAhead(
	renderer,
	steps,
	{ shaders, alive, progress, after },
) {
	const advance = progress?.add(steps.length);
	try {
		if (after !== undefined) {
			await after;
			if (!alive()) {
				return;
			}
		}
		const parallel = renderer.extension("KHR_parallel_shader_compile");
		// the share of the progress that is waiting for the links
		let waiting = 0;
		if (parallel !== null) {
			for (const step of steps) {
				step(parallel);
			}
			const deadline = globalThis.performance.now() + LINK_TIMEOUT;
			// whoever else warms shaders up starts theirs before any is read
			await nextTask();
			if (!alive()) {
				return;
			}
			const started = shaders().filter((shader) => {
				return shader._linking !== undefined;
			});
			waiting = started.length > 0 ? 0.5 : 0;
			for (const [i, shader] of started.entries()) {
				await linked(shader, deadline, alive);
				if (!alive()) {
					return;
				}
				advance?.((waiting * (i + 1)) / started.length);
			}
		}
		for (const [i, step] of steps.entries()) {
			step();
			advance?.(waiting + ((1 - waiting) * (i + 1)) / steps.length);
			await nextTask();
			if (!alive()) {
				return;
			}
		}
	} finally {
		// given up or not, there is nothing more to wait for
		advance?.(1);
	}
}
