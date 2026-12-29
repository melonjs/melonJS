import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Application, GLShader, ShaderEffect, video } from "../src/index.js";
import { requireWebGL } from "./helpers/webgl-context.js";

/**
 * A context is lost and restored for one application, whatever others there
 * are on the page: those keep their shaders, and none is left behind by one
 * that went through it.
 */
describe("a lost context and the other applications of a page", () => {
	const APPLY = "vec4 apply(vec4 color, vec2 uv) { return color.bgra; }";
	let apps;
	let errors;

	const onError = (event) => {
		errors.push(event.message ?? String(event.reason));
		event.preventDefault();
	};
	const wait = (ms) => {
		return new Promise((resolve) => {
			setTimeout(resolve, ms);
		});
	};
	const start = async () => {
		const app = new Application(48, 48, {
			parent: "screen",
			renderer: video.WEBGL,
			failIfMajorPerformanceCaveat: false,
			consoleHeader: false,
		});
		await app.init();
		apps.push(app);
		return app;
	};
	/** lose the context and have it restored */
	const cycle = async (app, meanwhile) => {
		const context = app.renderer.gl.getExtension("WEBGL_lose_context");
		context.loseContext();
		await vi.waitUntil(() => {
			return app.renderer.isContextValid === false;
		});
		meanwhile?.();
		// a context cannot be restored from the event of its loss
		await wait(20);
		context.restoreContext();
		await vi.waitUntil(() => {
			return app.renderer.isContextValid;
		});
	};
	const defaults = (app) => {
		return [...app.renderer.batchers.values()]
			.map((batcher) => {
				return batcher.defaultShader;
			})
			.filter(Boolean);
	};

	beforeEach(async (ctx) => {
		apps = [];
		errors = [];
		addEventListener("error", onError);
		addEventListener("unhandledrejection", onError);
		const app = await start().catch(() => {});
		requireWebGL(ctx, app?.renderer);
	});
	afterEach(() => {
		removeEventListener("error", onError);
		removeEventListener("unhandledrejection", onError);
		for (const app of apps) {
			app.destroy();
		}
	});

	it("destroys the shaders a restore replaces", async () => {
		const [app] = apps;
		const before = defaults(app);
		expect(before.length).toBeGreaterThan(0);
		await cycle(app);
		const after = defaults(app);
		expect(after.length).toBe(before.length);
		for (const shader of before) {
			expect(shader.destroyed).toBe(true);
		}
		for (const shader of after) {
			expect(app.renderer.gl.isProgram(shader.program)).toBe(true);
		}
	});

	it("builds the shaders of the new context once", async () => {
		const [app] = apps;
		const build = vi.spyOn(GLShader.prototype, "_compile");
		await cycle(app);
		const built = build.mock.contexts.slice();
		build.mockRestore();
		for (const shader of defaults(app)) {
			const times = built.filter((one) => {
				return one === shader;
			}).length;
			expect(times).toBe(1);
		}
	});

	it("leaves nothing that throws once the application is destroyed", async () => {
		const [first] = apps;
		await cycle(first);
		first.destroy();
		apps.length = 0;
		const second = await start();
		await cycle(second);
		await wait(50);
		expect(errors).toEqual([]);
	});

	it("leaves the shaders of another application alone", async () => {
		const [first] = apps;
		const second = await start();
		const shader = new GLShader(
			second.renderer.gl,
			"attribute vec2 aVertex; void main() { gl_Position = vec4(aVertex, 0.0, 1.0); }",
			"uniform vec4 uColor; void main() { gl_FragColor = uColor; }",
		);
		const effect = new ShaderEffect(second.renderer, APPLY);
		const program = shader.program;
		const own = effect.program;
		const disabled = new ShaderEffect(second.renderer, APPLY);
		disabled.enabled = false;
		const usable = () => {
			expect(shader.suspended).toBe(false);
			expect(shader.program).toBe(program);
			expect(effect.program).toBe(own);
			expect(effect.enabled).toBe(true);
			// switched off by the game, and still so
			expect(disabled.enabled).toBe(false);
			for (const one of defaults(second)) {
				expect(second.renderer.gl.isProgram(one.program)).toBe(true);
			}
		};
		await cycle(first, usable);
		usable();
		shader.destroy();
		effect.destroy();
		disabled.destroy();
		expect(errors).toEqual([]);
	});

	it("does not build on a context still lost", async () => {
		const [first] = apps;
		const second = await start();
		const context = second.renderer.gl.getExtension("WEBGL_lose_context");
		await cycle(first, () => {
			context.loseContext();
		});
		await wait(50);
		expect(errors).toEqual([]);
		context.restoreContext();
		await vi.waitUntil(() => {
			return second.renderer.isContextValid;
		});
		for (const shader of defaults(second)) {
			expect(second.renderer.gl.isProgram(shader.program)).toBe(true);
		}
		expect(errors).toEqual([]);
	});
});
