import {
	afterAll,
	afterEach,
	beforeAll,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { Application, boot, video } from "../src/index.js";

// the headless browser has no `KHR_parallel_shader_compile`: stand in for it,
// with links that never report as complete until the test says so
const COMPLETION_STATUS_KHR = 0x91b1;

describe("prewarm() links the engine's programs side by side", () => {
	let app;
	let gl;
	let complete;

	beforeAll(async () => {
		boot();
		app = new Application(64, 64, {
			parent: "screen",
			renderer: video.WEBGL,
			consoleHeader: false,
			prewarm: false,
		});
		await app.init();
		gl = app.renderer.gl;
	});

	afterAll(() => {
		app.destroy();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	const fakeExtension = () => {
		const getExtension = gl.getExtension.bind(gl);
		const getProgramParameter = gl.getProgramParameter.bind(gl);
		vi.spyOn(gl, "getExtension").mockImplementation((name) => {
			return name === "KHR_parallel_shader_compile"
				? { COMPLETION_STATUS_KHR }
				: getExtension(name);
		});
		vi.spyOn(gl, "getProgramParameter").mockImplementation((program, name) => {
			return name === COMPLETION_STATUS_KHR
				? complete
				: getProgramParameter(program, name);
		});
	};

	const meshBatcher = () => {
		return app.renderer.batchers.get("mesh");
	};

	it("waits for the links, and finishes a program that is needed first", async () => {
		fakeExtension();
		complete = false;
		const batcher = meshBatcher();
		let done = false;
		const warming = batcher.prewarm().then(() => {
			done = true;
		});

		await vi.waitFor(() => {
			expect(batcher.shaderVariants.has("shadow|fog")).toBe(true);
		});
		const pending = [...batcher.shaderVariants.values()];
		expect(
			pending.filter((shader) => {
				return shader._linking === undefined;
			}),
		).toEqual([]);
		expect(done).toBe(false);

		// drawn before the warm-up is over
		const early = pending[0];
		early.bind();
		expect(early._linking).toBeUndefined();
		expect(gl.getParameter(gl.CURRENT_PROGRAM)).toBe(early.program);
		expect(early.uniforms.uProjectionMatrix).toBeDefined();

		complete = true;
		await warming;
		for (const shader of pending) {
			expect(shader._linking).toBeUndefined();
			expect(gl.getProgramParameter(shader.program, gl.LINK_STATUS)).toBe(true);
		}
	});

	it("can destroy a shader whose link is still pending", async () => {
		fakeExtension();
		complete = false;
		const batcher = meshBatcher();
		for (const shader of batcher.shaderVariants.values()) {
			shader.destroy();
		}
		batcher.shaderVariants.clear();
		const warming = batcher.prewarm();
		await vi.waitFor(() => {
			expect(batcher.shaderVariants.size).toBeGreaterThan(0);
		});
		const [shader] = batcher.shaderVariants.values();
		shader.destroy();
		expect(shader.program).toBeNull();
		complete = true;
		await warming;
	});
});
