/** what a frame asked of the graphics card */
export interface DrawStats {
	/** how many draw calls */
	calls: number;
	/** how many triangles those drew */
	triangles: number;
}

/** the draw calls of a WebGL context, with where each keeps its counts */
const DRAWS = [
	"drawArrays",
	"drawElements",
	"drawArraysInstanced",
	"drawElementsInstanced",
] as const;

type DrawName = (typeof DRAWS)[number];
type GL = WebGL2RenderingContext;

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

/**
 * Counts what each frame asks of the graphics card: the draw calls of a
 * WebGL context, and the triangles they draw. The engine batches what it
 * draws, so this is not how many things are drawn but how many times the
 * card is asked: the number that tells whether batching is working.
 *
 * It listens in on the context's own draw functions while it is installed,
 * and puts them back when it is removed. A Canvas renderer has no draw
 * calls, and a WebGPU one is not listened to: for those there is no count.
 */
export class DrawCounter {
	private gl: GL | null = null;
	private calls = 0;
	private triangles = 0;

	/** whether there is a context to count on */
	get counting(): boolean {
		return this.gl !== null;
	}

	/**
	 * Start counting on a renderer's context, if it has one.
	 * @param renderer - the game's renderer
	 */
	install(renderer: object): void {
		this.remove();
		const context: unknown = (renderer as { gl?: unknown }).gl;
		if (
			typeof context !== "object" ||
			context === null ||
			typeof (context as { drawElements?: unknown }).drawElements !== "function"
		) {
			return;
		}
		const gl = context as GL;
		this.gl = gl;
		const count = (mode: number, vertices: number, instances: number): void => {
			this.calls++;
			this.triangles += trianglesOf(gl, mode, vertices) * instances;
		};
		// each draw function, wrapped on the context itself: the one on its
		// prototype is untouched, and comes back when the wrapper is deleted
		const wrap = (
			name: DrawName,
			read: (
				args: number[],
			) => [mode: number, vertices: number, instances: number],
		): void => {
			// read by name, as the wrapper will be: not taken off the context
			const original = Reflect.get(gl, name) as unknown;
			if (typeof original !== "function") {
				return;
			}
			const draw = original as (...args: number[]) => void;
			Object.defineProperty(gl, name, {
				configurable: true,
				writable: true,
				value: (...args: number[]) => {
					count(...read(args));
					draw.apply(gl, args);
				},
			});
		};
		wrap("drawArrays", ([mode, , vertices]) => [mode, vertices, 1]);
		wrap("drawElements", ([mode, vertices]) => [mode, vertices, 1]);
		wrap("drawArraysInstanced", ([mode, , vertices, instances]) => [
			mode,
			vertices,
			instances,
		]);
		wrap("drawElementsInstanced", ([mode, vertices, , , instances]) => [
			mode,
			vertices,
			instances,
		]);
	}

	/** stop counting, and give the context its own functions back */
	remove(): void {
		if (this.gl !== null) {
			for (const name of DRAWS) {
				Reflect.deleteProperty(this.gl, name);
			}
			this.gl = null;
		}
		this.calls = 0;
		this.triangles = 0;
	}

	/**
	 * What was drawn since the last call: read at the end of each frame.
	 * @returns the counts, or `null` when there is no context to count on
	 */
	take(): DrawStats | null {
		if (this.gl === null) {
			return null;
		}
		const stats = { calls: this.calls, triangles: this.triangles };
		this.calls = 0;
		this.triangles = 0;
		return stats;
	}
}
