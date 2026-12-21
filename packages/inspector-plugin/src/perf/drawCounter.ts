/** what a frame asked of the graphics card */
export interface DrawStats {
	/** how many draw calls */
	calls: number;
	/** how many triangles those drew */
	triangles: number;
}

type GL = WebGL2RenderingContext;
type Pass = GPURenderPassEncoder;

// how many triangles a draw call of `count` vertices makes, by its mode
function trianglesOf(gl: GL, mode: number, count: number): number {
	switch (mode) {
		case gl.TRIANGLES:
			return Math.floor(count / 3);
		case gl.TRIANGLE_STRIP:
		case gl.TRIANGLE_FAN:
			return Math.max(count - 2, 0);
		default:
			// lines and points
			return 0;
	}
}

/** how a WebGPU pipeline puts its vertices together */
type Topology = "triangle-list" | "triangle-strip" | "lines or points";

// The topology of a WebGPU pipeline, read from its label: the engine's
// pipeline cache labels each pipeline with the state it was made for,
// topology included ("melonJS quad|triangle-list|…"). A pipeline without it
// draws triangle lists, as a WebGPU pipeline does by default.
function topologyOf(pipeline: unknown): Topology {
	const label: unknown = (pipeline as { label?: unknown } | null)?.label;
	if (typeof label !== "string") {
		return "triangle-list";
	}
	if (label.includes("|triangle-strip|")) {
		return "triangle-strip";
	}
	if (/\|(?:line-list|line-strip|point-list)\|/.test(label)) {
		return "lines or points";
	}
	return "triangle-list";
}

// how many triangles a WebGPU draw of `count` vertices makes
function gpuTriangles(topology: Topology, count: number): number {
	switch (topology) {
		case "triangle-list":
			return Math.floor(count / 3);
		case "triangle-strip":
			return Math.max(count - 2, 0);
		default:
			return 0;
	}
}

// a number argument of a draw call, or its default when it is left out
const numberOr = (value: unknown, fallback: number): number =>
	typeof value === "number" ? value : fallback;

/**
 * Counts what each frame asks of the graphics card: the draw calls, and the
 * triangles they draw, on WebGL and on WebGPU. The engine batches what it
 * draws, so this is not how many things are drawn but how many times the
 * card is asked: the number that tells whether batching is working.
 *
 * It listens in while it is installed, and puts everything back when it is
 * removed: on WebGL, the context's own draw functions; on WebGPU, the
 * device's `createCommandEncoder`, and through it the draw calls of each
 * render pass. A Canvas renderer has no draw calls: there is no count.
 */
export class DrawCounter {
	/** the WebGL context or the WebGPU device listened in on */
	private target: object | null = null;
	/** what the target had of its own under each name, and what replaced it */
	private readonly wrapped = new Map<
		string,
		{ own: PropertyDescriptor | undefined; wrapper: unknown }
	>();
	private calls = 0;
	private triangles = 0;
	/** one more each install: a render pass counts for the install it began in */
	private installs = 0;

	/** whether there is a context or a device to count on */
	get counting(): boolean {
		return this.target !== null;
	}

	/**
	 * Start counting on a renderer's context or device, if it has one.
	 * @param renderer - the game's renderer
	 */
	install(renderer: object): void {
		this.remove();
		this.installs++;
		const gl: unknown = (renderer as { gl?: unknown }).gl;
		if (
			typeof gl === "object" &&
			gl !== null &&
			typeof (gl as { drawElements?: unknown }).drawElements === "function"
		) {
			this.installGL(gl as GL);
			return;
		}
		const device: unknown = (renderer as { device?: unknown }).device;
		if (
			typeof device === "object" &&
			device !== null &&
			typeof (device as { createCommandEncoder?: unknown })
				.createCommandEncoder === "function"
		) {
			this.installGPU(device as GPUDevice);
		}
	}

	/** stop counting, and give the context or the device its own functions back */
	remove(): void {
		const target = this.target;
		if (target !== null) {
			for (const [name, { own, wrapper }] of this.wrapped) {
				// wrapped again since by something else: that one is left alone
				if (Object.getOwnPropertyDescriptor(target, name)?.value !== wrapper) {
					continue;
				}
				if (own === undefined) {
					Reflect.deleteProperty(target, name);
				} else {
					Object.defineProperty(target, name, own);
				}
			}
			this.wrapped.clear();
			this.target = null;
		}
		this.calls = 0;
		this.triangles = 0;
	}

	/**
	 * What was drawn since the last call: read at the end of each frame.
	 * @returns the counts, or `null` when there is nothing to count on
	 */
	take(): DrawStats | null {
		if (this.target === null) {
			return null;
		}
		const stats = { calls: this.calls, triangles: this.triangles };
		this.calls = 0;
		this.triangles = 0;
		return stats;
	}

	// Put a wrapper on an object under a name, as a property of its own: the
	// one on its prototype is untouched, and comes back when it is deleted.
	// Read by name, as the wrapper will be: not taken off the object.
	private wrap(
		target: object,
		name: string,
		make: (original: (...args: unknown[]) => unknown) => unknown,
		keep = true,
	): void {
		const original = Reflect.get(target, name) as unknown;
		if (typeof original !== "function") {
			return;
		}
		const wrapper = make(original as (...args: unknown[]) => unknown);
		if (keep) {
			this.wrapped.set(name, {
				own: Object.getOwnPropertyDescriptor(target, name),
				wrapper,
			});
		}
		Object.defineProperty(target, name, {
			configurable: true,
			writable: true,
			value: wrapper,
		});
	}

	private installGL(gl: GL): void {
		this.target = gl;
		const count = (mode: number, vertices: number, instances: number): void => {
			this.calls++;
			this.triangles += trianglesOf(gl, mode, vertices) * instances;
		};
		const draw = (
			name: string,
			read: (
				args: number[],
			) => [mode: number, vertices: number, instances: number],
		): void => {
			this.wrap(gl, name, (original) => (...args: number[]): void => {
				count(...read(args));
				original.apply(gl, args);
			});
		};
		draw("drawArrays", ([mode, , vertices]) => [mode, vertices, 1]);
		draw("drawElements", ([mode, vertices]) => [mode, vertices, 1]);
		draw("drawArraysInstanced", ([mode, , vertices, instances]) => [
			mode,
			vertices,
			instances,
		]);
		draw("drawElementsInstanced", ([mode, vertices, , , instances]) => [
			mode,
			vertices,
			instances,
		]);
	}

	// Each command encoder the device makes, then each render pass it begins:
	// both are made anew every frame, so the wrappers go on each one as it is
	// made, and only the device's is kept to be taken off again.
	private installGPU(device: GPUDevice): void {
		this.target = device;
		this.wrap(
			device,
			"createCommandEncoder",
			(create) =>
				(...args: unknown[]) => {
					const encoder = create.apply(device, args) as GPUCommandEncoder;
					this.wrap(
						encoder,
						"beginRenderPass",
						(begin) =>
							(...passArgs: unknown[]) =>
								this.watch(begin.apply(encoder, passArgs) as Pass),
						false,
					);
					return encoder;
				},
		);
	}

	// count the draw calls of one render pass, and the triangles they draw
	private watch(pass: Pass): Pass {
		const install = this.installs;
		let topology: Topology = "triangle-list";
		const draw = (
			name: string,
			triangles: (args: unknown[]) => number,
		): void => {
			this.wrap(
				pass,
				name,
				(original) =>
					(...args: unknown[]): unknown => {
						// not a pass begun before counting stopped, or started again
						if (this.target !== null && this.installs === install) {
							this.calls++;
							this.triangles += triangles(args);
						}
						return original.apply(pass, args);
					},
				false,
			);
		};
		this.wrap(
			pass,
			"setPipeline",
			(original) =>
				(...args: unknown[]): unknown => {
					topology = topologyOf(args[0]);
					return original.apply(pass, args);
				},
			false,
		);
		// (vertex or index count, instance count = 1, ...)
		const counted = (args: unknown[]): number =>
			gpuTriangles(topology, numberOr(args[0], 0)) * numberOr(args[1], 1);
		draw("draw", counted);
		draw("drawIndexed", counted);
		// the counts are in a buffer on the card: a call, triangles unknown
		draw("drawIndirect", () => 0);
		draw("drawIndexedIndirect", () => 0);
		return pass;
	}
}
