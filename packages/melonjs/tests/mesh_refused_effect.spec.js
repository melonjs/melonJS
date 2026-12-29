import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
	Application,
	Camera3d,
	Light3d,
	Mesh,
	ShaderEffect,
	video,
} from "../src/index.js";
import { requireWebGL } from "./helpers/webgl-context.js";

/**
 * An effect a mesh cannot be drawn with: its body does not compile in the
 * mesh shader (a uniform named as one of the engine's, a function the mesh
 * shader lacks), or it asks for what a mesh has not. The mesh is then drawn
 * with the built-in shading, as the warning says. It was drawn with the
 * program the effect has for a sprite, which knows neither its place nor the
 * camera, so not seen at all; and the body was compiled again at each frame.
 */
describe("a mesh whose effect is refused", () => {
	const SIZE = 64;
	let app;
	let renderer;
	let warn;

	// compiles for a sprite; the vertex stage of a mesh has a vec4 of that name
	const TAKEN_NAME = `
uniform vec3 uTint;
vec4 apply(vec4 color, vec2 uv) { return vec4(uTint * color.a, color.a); }
`;
	// reads the screen behind it, which a mesh has no copy of
	const READS_SCREEN = `
uniform sampler2D uScreen : screen_texture;
vec4 apply(vec4 color, vec2 uv) { return texture2D(uScreen, uv); }
`;

	beforeAll(async () => {
		warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		app = new Application(SIZE, SIZE, {
			parent: "screen",
			renderer: video.WEBGL,
			cameraClass: Camera3d,
			failIfMajorPerformanceCaveat: false,
			backgroundColor: "#000000",
			consoleHeader: false,
		});
		try {
			await app.init();
			renderer = app.renderer;
			app.world.addChild(
				new Light3d({ type: "ambient", color: "#ffffff", intensity: 1 }),
			);
		} catch {
			// no WebGL here: each test is skipped
		}
	});
	afterAll(() => {
		warn.mockRestore();
		app?.destroy();
	});

	// a red square that fills the view
	const square = (lit, body) => {
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = 4;
		const context = canvas.getContext("2d");
		context.fillStyle = "#ff0000";
		context.fillRect(0, 0, 4, 4);
		const mesh = new Mesh(0, 0, {
			vertices: new Float32Array([
				-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
			]),
			uvs: new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]),
			normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
			indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
			texture: canvas,
			width: 400,
			height: 400,
			lit,
			cullBackFaces: false,
		});
		if (body !== undefined) {
			mesh.addPostEffect(new ShaderEffect(renderer, body));
		}
		app.world.addChild(mesh, 0);
		return mesh;
	};
	const drawn = () => {
		// no loop runs here: what it does before a frame is done by hand
		app.world.update(16);
		app.viewport.update(16);
		for (const child of app.world.getChildren()) {
			child.inViewport = true;
		}
		app.repaint();
		app.draw();
		const { gl } = renderer;
		const pixel = new Uint8Array(4);
		gl.readPixels(SIZE / 2, SIZE / 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
		return [...pixel];
	};

	describe.each([
		["unlit", false],
		["lit", true],
	])("%s", (_name, lit) => {
		it.each([
			["a uniform named as one of the mesh shader's", TAKEN_NAME],
			["a body that reads the screen", READS_SCREEN],
		])("is drawn as without it: %s", (_why, body, ctx) => {
			requireWebGL(ctx, renderer);
			app.viewport.pos.set(0, 0, -200);
			const plain = square(lit);
			const expected = drawn();
			app.world.removeChildNow(plain);
			// the square is there to be compared with
			expect(expected).not.toEqual([0, 0, 0, 255]);

			const mesh = square(lit, body);
			expect(drawn()).toEqual(expected);
			expect(renderer.gl.getError()).toBe(0);
			app.world.removeChildNow(mesh);
			expect(drawn()).toEqual([0, 0, 0, 255]);
		});

		it("is not compiled again at each frame", (ctx) => {
			requireWebGL(ctx, renderer);
			app.viewport.pos.set(0, 0, -200);
			const mesh = square(lit, TAKEN_NAME);
			drawn();
			const link = vi.spyOn(renderer.gl, "linkProgram");
			drawn();
			drawn();
			expect(link).not.toHaveBeenCalled();
			link.mockRestore();
			app.world.removeChildNow(mesh);
		});
	});

	it("is tried again when it was the context that failed", (ctx) => {
		requireWebGL(ctx, renderer);
		const batcher = renderer.batchers.get("mesh");
		const effect = new ShaderEffect(
			renderer,
			"vec4 apply(vec4 color, vec2 uv) { return color.bgra; }",
		);
		const lost = vi.spyOn(renderer.gl, "isContextLost").mockReturnValue(true);
		const link = vi.spyOn(batcher, "shaderVariant").mockImplementation(() => {
			throw new Error("lost");
		});
		expect(batcher.effectShaderFor(effect)).toBeNull();
		lost.mockRestore();
		link.mockRestore();
		expect(batcher.effectShaderFor(effect)).not.toBeNull();
		effect.destroy();
	});
});
