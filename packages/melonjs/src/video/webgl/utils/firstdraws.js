import WebGLVertexState from "../buffer/vertexstate.js";

/**
 * @import {default as WebGLRenderer} from "../webgl_renderer.js";
 * @import {default as WebGLBatcher} from "../batchers/batcher.js";
 * @import {default as GLShader} from "../glshader.js";
 */

// side of the targets drawn into: nothing drawn here is ever looked at
const TARGET_SIZE = 4;

// bytes of zeroes the vertices are read from: three of the widest layout
const VERTEX_BYTES = 1024;

// longest wait for the driver to report one step done, in milliseconds: a
// driver that never answers must not keep a game behind its loading screen
const STEP_TIMEOUT = 2000;

// a wait shorter than this, in milliseconds, is the wait itself rather than
// the driver at work: it had those shaders already, from an earlier visit
const QUICK = 10;

// how long one run may go on, in milliseconds. A desktop is done well before
// that; a slow device has made the likely draws by then, and leaves the rest
// to the frame that needs them, as they were without this
const RUN_BUDGET = 2000;

/**
 * Draws every shader once behind the loading screen.
 *
 * Linking a program is not the end of the work: a driver finishes a shader
 * the first time something is drawn with it, for the blend state, the colour
 * format and the sample count of that draw, and the frame waits for it (5 to
 * 35 ms each on a desktop). So each one is drawn here first, in the states
 * the engine draws it with, as one triangle without a surface into a target
 * of a few pixels: one that matches the canvas, which is not touched, and
 * one that matches what an effect or a second camera renders into.
 *
 * A few at a time, waiting for the GPU in between, so a loading screen keeps
 * moving.
 * @ignore
 * @internal
 */
export default class FirstDraws {
	/**
	 * @param {WebGLRenderer} renderer - the renderer whose shaders to draw
	 */
	constructor(renderer) {
		this.renderer = renderer;
		this.gl = renderer.gl;
		/** @type {object[]} the draws still to make */
		this.queue = [];
		/** @type {WeakMap<WebGLProgram, Set<string>>} the states each program was drawn in */
		this.drawn = new WeakMap();
		/** @type {WeakMap<object, Map<string, WebGLVertexState>>} vertex states, by batcher */
		this.vertexStates = new WeakMap();
		/** @type {Promise<void>|undefined} settles once the queue is empty */
		this.running = undefined;
		this.targets = undefined;
	}

	/**
	 * Queue the first draws of a shader.
	 * @param {WebGLBatcher} batcher - the batcher that draws with it
	 * @param {GLShader} shader - the shader
	 * @param {string[]} blendModes - the blend modes it is drawn in
	 * @param {object} [options] - what sets the draw apart
	 * @param {string} [options.layout=""] - names the vertex layout, where it is not the batcher's own
	 * @param {object[]} [options.groups] - the buffer groups of that layout
	 * @param {boolean} [options.colorless=false] - also without writing colour, as a mask is drawn
	 * @param {boolean} [options.copied=false] - also into what a chain of effects goes through, which only effects and sprites are drawn into
	 * @param {number} [options.rank=0] - how soon to draw it: 0 before 1. The first blend mode comes before the others of the same rank
	 */
	add(batcher, shader, blendModes, options = {}) {
		const {
			layout = "",
			groups,
			colorless = false,
			copied = false,
			rank = 0,
		} = options;
		const program = shader?.program;
		// one still being linked is drawn once the warm-up that started it is done
		if (program == null || shader._linking !== undefined) {
			return;
		}
		let states = this.drawn.get(program);
		if (states === undefined) {
			states = new Set();
			this.drawn.set(program, states);
		}
		const variants = blendModes.map((mode) => {
			return [mode, true];
		});
		if (colorless) {
			variants.push(["normal", false]);
		}
		for (const [i, [blendMode, color]] of variants.entries()) {
			const key = `${layout}|${blendMode}|${color}`;
			if (!states.has(key)) {
				states.add(key);
				this.queue.push({
					batcher,
					shader,
					program,
					blendMode,
					color,
					layout,
					groups,
					copied,
					order: rank * 2 + (i === 0 ? 0 : 1),
				});
			}
		}
	}

	/**
	 * Make the queued draws, the most likely first.
	 * @param {number} [budget] - how long to go on for, in milliseconds
	 * @param {function(number): void} [onStep] - called with the share of the
	 * run that is behind, 0 to 1: of the draws, or of the time if that goes
	 * faster, as what is left when it is over is dropped
	 * @returns {Promise<void>} settles once the driver is done with them
	 */
	run(budget = RUN_BUDGET, onStep) {
		if (this.running === undefined && this.queue.length > 0) {
			this.running = this._run(budget, onStep).finally(() => {
				this.running = undefined;
			});
		}
		return this.running ?? Promise.resolve();
	}

	/**
	 * @returns {boolean} whether there is still a context to draw with
	 * @ignore
	 */
	get alive() {
		return this.renderer.gl === this.gl && !this.gl.isContextLost();
	}

	/** @ignore */
	async _run(budget, onStep) {
		const start = globalThis.performance.now();
		const total = this.queue.length;
		let count = 1;
		// the likely ones first (a stable sort keeps the rest in order)
		this.queue.sort((a, b) => {
			return a.order - b.order;
		});
		while (
			this.queue.length > 0 &&
			this.alive &&
			globalThis.performance.now() - start < budget
		) {
			for (const draw of this.queue.splice(0, count)) {
				this._step(draw);
			}
			const drawn = globalThis.performance.now();
			await this._settled();
			const now = globalThis.performance.now();
			count = now - drawn < QUICK ? count * 2 : 1;
			onStep?.(
				Math.min(
					Math.max(1 - this.queue.length / total, (now - start) / budget),
					1,
				),
			);
		}
		this.queue.length = 0;
	}

	/**
	 * One shader in one state, into each target. Everything it sets is put
	 * back: it runs between two frames.
	 * @param {object} draw - the queued draw
	 * @ignore
	 */
	_step(draw) {
		const { batcher, program, blendMode, color } = draw;
		// the shader went away while it waited
		if (draw.shader.program !== program) {
			return;
		}
		const gl = this.gl;
		const renderer = this.renderer;
		renderer.flush();
		const vertexState = this._vertexStateFor(draw);
		// the context keeps these itself: asking does not reach the driver
		const framebuffer = gl.getParameter(gl.FRAMEBUFFER_BINDING);
		const vertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
		const mode = renderer.currentBlendMode;
		const premultiplied = renderer.currentPremultipliedAlpha;
		try {
			batcher.prepareProgram?.(program);
			gl.useProgram(program);
			vertexState.bind();
			renderer.currentBlendMode = undefined;
			renderer.setBlendMode(blendMode, true);
			if (!color) {
				gl.colorMask(false, false, false, false);
			}
			for (const target of this._targets()) {
				if (target.copy && !draw.copied) {
					continue;
				}
				gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
				if (draw.groups === undefined) {
					gl.drawElements(gl.TRIANGLES, 3, gl.UNSIGNED_SHORT, 0);
				} else {
					gl.drawElementsInstanced(gl.TRIANGLES, 3, gl.UNSIGNED_SHORT, 0, 1);
				}
			}
		} finally {
			if (!color) {
				gl.colorMask(true, true, true, true);
			}
			gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
			gl.bindVertexArray(vertexArray);
			if (renderer.currentProgram != null) {
				gl.useProgram(renderer.currentProgram);
			}
			renderer.currentBlendMode = undefined;
			renderer.setBlendMode(mode, premultiplied);
			// a mesh batcher left current draws with blending off, whatever the mode
			if (renderer.currentBatcher?.blending === false) {
				gl.disable(gl.BLEND);
			}
		}
	}

	/**
	 * The vertex layout a draw reads, over buffers of zeroes: the driver
	 * finishes a shader for the layout as well.
	 * @param {object} draw - the queued draw
	 * @returns {WebGLVertexState} the vertex state
	 * @ignore
	 */
	_vertexStateFor({ batcher, shader, layout, groups }) {
		const gl = this.gl;
		let states = this.vertexStates.get(batcher);
		if (states === undefined) {
			states = new Map();
			this.vertexStates.set(batcher, states);
		}
		let state = states.get(layout);
		if (state === undefined) {
			if (this.vertices === undefined) {
				const bound = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
				this.vertices = gl.createBuffer();
				gl.bindBuffer(gl.ARRAY_BUFFER, this.vertices);
				gl.bufferData(gl.ARRAY_BUFFER, VERTEX_BYTES, gl.STATIC_DRAW);
				gl.bindBuffer(gl.ARRAY_BUFFER, bound);
				this.indices = gl.createBuffer();
			}
			const own = { stride: batcher.stride, attributes: batcher.attributes };
			// a shader hosted by a batcher reads the locations of the batcher's
			// own; an instanced one is wired to its own
			const wired = groups === undefined ? batcher.defaultShader : shader;
			state = new WebGLVertexState(gl, {
				buffers: (groups ?? [own]).map((group) => {
					return { ...group, buffer: this.vertices };
				}),
				indexBuffer: {
					bind: () => {
						gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indices);
						gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, 6, gl.STATIC_DRAW);
					},
				},
				resolveLocation: (name) => {
					return wired.getAttribLocation(name);
				},
			});
			states.set(layout, state);
		}
		return state;
	}

	/**
	 * One framebuffer per kind of target the engine draws into: the canvas,
	 * what a camera or a sprite with effects renders into, and what a chain
	 * of effects goes through.
	 * @returns {{framebuffer: WebGLFramebuffer, copy: boolean}[]} the
	 * framebuffers, `copy` for one only effects go through
	 * @ignore
	 */
	_targets() {
		if (this.targets !== undefined) {
			return this.targets;
		}
		const gl = this.gl;
		const renderer = this.renderer;
		const { alpha, antialias } = gl.getContextAttributes();
		const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
		const captured = renderer.settings.antiAlias === true ? samples : 0;
		const kinds = new Map();
		for (const [format, count, copy] of [
			// the canvas: without an alpha channel unless it is transparent
			[alpha ? gl.RGBA8 : gl.RGB8, antialias ? samples : 0, false],
			// a camera with effects, then a sprite with effects
			[renderer._colorFormat, captured, false],
			[gl.RGBA8, captured, true],
			// between two effects, never anti-aliased
			[renderer._colorFormat, 0, true],
			[gl.RGBA8, 0, true],
		]) {
			const key = `${format}|${count}`;
			if (!kinds.has(key)) {
				kinds.set(key, [format, count, copy]);
			}
		}
		const bound = gl.getParameter(gl.FRAMEBUFFER_BINDING);
		const attach = (format, count, attachment) => {
			const buffer = gl.createRenderbuffer();
			gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
			gl.renderbufferStorageMultisample(
				gl.RENDERBUFFER,
				count,
				format,
				TARGET_SIZE,
				TARGET_SIZE,
			);
			gl.framebufferRenderbuffer(
				gl.FRAMEBUFFER,
				attachment,
				gl.RENDERBUFFER,
				buffer,
			);
			this.renderbuffers.push(buffer);
		};
		this.renderbuffers = [];
		this.targets = [...kinds.values()].map(([format, count, copy]) => {
			const framebuffer = gl.createFramebuffer();
			gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
			attach(format, count, gl.COLOR_ATTACHMENT0);
			attach(gl.DEPTH24_STENCIL8, count, gl.DEPTH_STENCIL_ATTACHMENT);
			return { framebuffer, copy };
		});
		gl.bindRenderbuffer(gl.RENDERBUFFER, null);
		gl.bindFramebuffer(gl.FRAMEBUFFER, bound);
		return this.targets;
	}

	/**
	 * Wait until the GPU is done with what was drawn, without blocking the
	 * page.
	 * @returns {Promise<void>|undefined} settles when it is
	 * @ignore
	 */
	_settled() {
		// a hidden page has no frame to protect, and its timers are throttled
		if (globalThis.document?.hidden === true) {
			return undefined;
		}
		const gl = this.gl;
		const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
		if (fence === null) {
			return undefined;
		}
		gl.flush();
		const start = globalThis.performance.now();
		return new Promise((resolve) => {
			const poll = () => {
				if (
					!this.alive ||
					gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED ||
					globalThis.performance.now() - start > STEP_TIMEOUT
				) {
					gl.deleteSync(fence);
					resolve();
				} else {
					setTimeout(poll, 0);
				}
			};
			setTimeout(poll, 0);
		});
	}

	/** Release what this made on the GPU, and drop what is still queued. */
	destroy() {
		const gl = this.gl;
		this.queue.length = 0;
		for (const { framebuffer } of this.targets ?? []) {
			gl.deleteFramebuffer(framebuffer);
		}
		for (const buffer of this.renderbuffers ?? []) {
			gl.deleteRenderbuffer(buffer);
		}
		gl.deleteBuffer(this.vertices ?? null);
		gl.deleteBuffer(this.indices ?? null);
		this.targets = undefined;
		this.renderbuffers = undefined;
		this.vertices = undefined;
		this.indices = undefined;
		this.vertexStates = new WeakMap();
	}
}
