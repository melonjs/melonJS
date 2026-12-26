import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	Box3d,
	Camera3d,
	ColorMatrixEffect,
	FlashEffect,
	GLShader,
	Light3d,
	Mesh,
	Sphere,
	Stage,
	state,
	Vector3d,
} from "../src/index.js";
import { GPU_BACKENDS, useGPUApp } from "./helpers/backends.js";
import { grabFrame, solidCanvas } from "./helpers/pixels.js";

/**
 * A mesh drawn by a shader of its own, or through an effect: what of it that
 * shader draws, and what it must leave alone, the shadow on the floor and the
 * outline. Drawn after another mesh, the floor, as in any scene.
 */
const SIZE = 128;
// a shader that is green whatever it draws, and declares nothing it does not
// use: neither the tint nor the fog
const GREEN = {
	vertex: `
		attribute vec3 aVertex;
		attribute vec2 aRegion;
		attribute vec4 aColor;
		uniform mat4 uProjectionMatrix;
		uniform mat4 uViewMatrix;
		uniform mat4 uModelMatrix;
		void main(void) {
			gl_Position =
				uProjectionMatrix * uViewMatrix * uModelMatrix * vec4(aVertex, 1.0);
		}`,
	fragment: `
		void main(void) {
			gl_FragColor = vec4(0.0, 1.0, 0.0, 1.0);
		}`,
	wgsl: `
		struct FrameUniforms { projection : mat4x4<f32>, lineWidth : f32 };
		struct MeshUniforms { model : mat4x4<f32>, view : mat4x4<f32> };
		@group(0) @binding(0) var<uniform> uFrame : FrameUniforms;
		@group(3) @binding(0) var<uniform> uMesh : MeshUniforms;
		@vertex
		fn vertex_main(@location(0) aVertex : vec3f) -> @builtin(position) vec4f {
			let clip = uFrame.projection * uMesh.view * uMesh.model
				* vec4f(aVertex, 1.0);
			return vec4f(clip.xy, (clip.z + clip.w) * 0.5, clip.w);
		}
		@fragment
		fn fragment_main() -> @location(0) vec4f {
			return vec4f(0.0, 1.0, 0.0, 1.0);
		}`,
};

// a shader that shows which way the surface faces, for a lit mesh: its
// attributes are declared on one line, as GLSL allows
const FACING = {
	vertex: `
		attribute vec3 aVertex; attribute vec2 aRegion; attribute vec4 aColor; attribute vec3 aNormal;
		uniform mat4 uProjectionMatrix;
		uniform mat4 uViewMatrix;
		uniform mat4 uModelMatrix;
		varying vec3 vNormal;
		void main(void) {
			vNormal = (uModelMatrix * vec4(aNormal, 0.0)).xyz;
			gl_Position =
				uProjectionMatrix * uViewMatrix * uModelMatrix * vec4(aVertex, 1.0);
		}`,
	fragment: `
		varying vec3 vNormal;
		void main(void) {
			gl_FragColor = vec4(normalize(vNormal) * 0.5 + 0.5, 1.0);
		}`,
	wgsl: `
		struct FrameUniforms { projection : mat4x4<f32>, lineWidth : f32 };
		struct MeshUniforms { model : mat4x4<f32>, view : mat4x4<f32> };
		@group(0) @binding(0) var<uniform> uFrame : FrameUniforms;
		@group(3) @binding(0) var<uniform> uMesh : MeshUniforms;
		struct VSOut {
			@builtin(position) position : vec4f,
			@location(0) normal : vec3f,
		};
		@vertex
		fn vertex_main(@location(0) aVertex : vec3f,
		               @location(3) aNormal : vec3f) -> VSOut {
			var out : VSOut;
			let clip = uFrame.projection * uMesh.view * uMesh.model
				* vec4f(aVertex, 1.0);
			out.position = vec4f(clip.xy, (clip.z + clip.w) * 0.5, clip.w);
			out.normal = (uMesh.model * vec4f(aNormal, 0.0)).xyz;
			return out;
		}
		@fragment
		fn fragment_main(in : VSOut) -> @location(0) vec4f {
			return vec4f(normalize(in.normal) * 0.5 + 0.5, 1.0);
		}`,
};

describe.each(GPU_BACKENDS)(
	"a mesh with a shader of its own, on %s",
	(name, backend) => {
		const getApp = useGPUApp(backend, SIZE, {
			failIfMajorPerformanceCaveat: false,
		});
		let app;
		let ball;

		beforeEach((ctx) => {
			app = getApp(ctx);
			// a stage of its own for each application, entered once
			const id = state.USER + 140 + backend;
			if (!state.isCurrent(id)) {
				state.set(id, new Stage({ cameraClass: Camera3d }));
				state.change(id, true);
				app.pause();
			}
			// not black: the outline is
			app.renderer.backgroundColor.setColor(32, 48, 96);
			app.viewport.pos.set(0, -70, -230);
			app.viewport.lookAt(new Vector3d(0, 15, 0));
			app.world.addChild(
				new Mesh(0, 41, {
					shape: new Box3d(0, 0, 0, 900, 2, 900),
					texture: solidCanvas("#8090b0"),
					castGroundShadow: false,
				}),
			);
			ball = new Mesh(0, 0, {
				shape: new Sphere(0, 0, 0, 40),
				texture: solidCanvas("#c04020"),
			});
			app.world.addChild(ball);
		});

		afterEach(() => {
			for (const child of [...app.world.getChildren()]) {
				app.world.removeChildNow(child);
			}
		});

		const frame = () => {
			app.world.update(16);
			app.repaint();
			app.draw();
			return grabFrame(app.renderer);
		};
		// a shader is checked while the first frames are drawn with it, and
		// given up then if the device refuses it
		const settled = async () => {
			await frame();
			await new Promise((resolve) => {
				setTimeout(resolve, 50);
			});
			return frame();
		};
		const at = (picture, i) => {
			return Array.from(picture.data.subarray(i * 4, i * 4 + 3));
		};
		const near = (a, b, by = 2) => {
			return a.every((channel, i) => {
				return Math.abs(channel - b[i]) <= by;
			});
		};
		/** the pixels where two pictures differ */
		const changed = (a, b) => {
			const out = [];
			for (let i = 0; i < SIZE * SIZE; i++) {
				if (!near(at(a, i), at(b, i))) {
					out.push(i);
				}
			}
			return out;
		};
		const MIDDLE = (SIZE / 2) * SIZE + SIZE / 2;

		/** the pixels of the ball, and those of its shadow beside it */
		const parts = async () => {
			ball.castGroundShadow = false;
			const alone = await frame();
			ball.setOpacity(0);
			const floor = await frame();
			ball.setOpacity(1);
			ball.castGroundShadow = true;
			const plain = await frame();
			return {
				plain,
				body: changed(floor, alone),
				shadow: changed(alone, plain),
			};
		};

		it("is drawn by it, and casts the shadow any mesh does", async () => {
			const { plain, body, shadow } = await parts();
			expect(body.length).toBeGreaterThan(500);
			expect(shadow.length).toBeGreaterThan(50);

			ball.addPostEffect(new GLShader(app.renderer.gl, GREEN));
			const own = await settled();
			for (const i of body) {
				expect(at(own, i)).toEqual([0, 255, 0]);
			}
			for (const i of shadow) {
				expect(near(at(own, i), at(plain, i)), String(at(own, i))).toBe(true);
			}
			// and nothing else is touched
			expect(changed(plain, own).sort()).toEqual([...body].sort());
		});

		/** a lit mesh in flat bands of light, as a cartoon is drawn */
		const toon = () => {
			app.world.addChild(
				new Light3d({ type: "directional", direction: [0.7, 1, 0.8] }),
			);
			app.world.addChild(new Light3d({ type: "ambient", intensity: 0.3 }));
			app.world.removeChildNow(ball);
			ball = new Mesh(0, 0, {
				shape: new Sphere(0, 0, 0, 40),
				texture: solidCanvas("#c04020"),
				lit: true,
				toonBands: 3,
			});
			app.world.addChild(ball);
		};

		for (const [look, prepare] of [
			["", () => {}],
			[" with toon shading", toon],
		]) {
			it(`keeps its outline in the color of the outline${look}`, async () => {
				prepare();
				ball.castGroundShadow = false;
				const bare = await frame();
				ball.outlineWidth = 6;
				const outlined = [];
				const colors = ["#000000", "#ff2020", "#00e5ff", "#ff30ff"];
				for (const color of colors) {
					ball.outlineColor = color;
					outlined.push(await frame());
				}
				const line = changed(outlined[0], outlined[1]);
				expect(line.length).toBeGreaterThan(50);
				expect(near(at(bare, line[0]), at(outlined[1], line[0]))).toBe(false);

				ball.addPostEffect(new GLShader(app.renderer.gl, GREEN));
				await settled();
				for (const [n, color] of colors.entries()) {
					ball.outlineColor = color;
					const own = await frame();
					for (const i of line) {
						expect(at(own, i), color).toEqual(at(outlined[n], i));
					}
					expect(at(own, MIDDLE)).toEqual([0, 255, 0]);
				}
			});
		}

		it("puts back the shader for what else the mesh draws", async () => {
			ball.outlineWidth = 6;
			ball.addPostEffect(new GLShader(app.renderer.gl, GREEN));
			const draw = ball.draw.bind(ball);
			const kept = [];
			ball.draw = (...args) => {
				const before = app.renderer.customShader;
				draw(...args);
				kept.push(before !== undefined && app.renderer.customShader === before);
			};
			ball.castGroundShadow = true;
			await frame();
			expect(new Set(kept)).toEqual(new Set([true]));
		});

		it("flashes white, and its shadow does not", async () => {
			const { plain, body, shadow } = await parts();
			expect(body.length).toBeGreaterThan(500);
			expect(shadow.length).toBeGreaterThan(50);
			ball.addPostEffect(new FlashEffect(app.renderer, { intensity: 1 }));
			const flashed = await settled();
			for (const i of body) {
				expect(at(flashed, i)).toEqual([255, 255, 255]);
			}
			for (const i of shadow) {
				expect(near(at(flashed, i), at(plain, i))).toBe(true);
			}
		});

		it("flashes with its outline", async () => {
			ball.castGroundShadow = false;
			const bare = await frame();
			ball.outlineWidth = 6;
			ball.outlineColor = "#000000";
			const line = changed(bare, await frame());
			expect(line.length).toBeGreaterThan(50);
			ball.addPostEffect(new FlashEffect(app.renderer, { intensity: 1 }));
			const flashed = await settled();
			for (const i of line) {
				expect(at(flashed, i)).toEqual([255, 255, 255]);
			}
		});

		it("toon shading goes through an effect, its shadow does not", async () => {
			toon();
			const { plain, body, shadow } = await parts();
			// bands of light: a few colors, and more than one
			const bands = new Set(
				body.map((i) => {
					return String(at(plain, i));
				}),
			);
			expect(bands.size).toBeGreaterThan(1);
			// one that changes nothing draws the same picture
			ball.addPostEffect(new ColorMatrixEffect(app.renderer));
			expect(changed(plain, await settled())).toEqual([]);
			ball.clearPostEffects();
			ball.addPostEffect(new FlashEffect(app.renderer, { intensity: 1 }));
			const flashed = await settled();
			expect(near(at(flashed, MIDDLE), at(plain, MIDDLE))).toBe(false);
			for (const i of shadow) {
				expect(near(at(flashed, i), at(plain, i))).toBe(true);
			}
		});

		it("on a lit mesh, its shader is given the normals", async () => {
			toon();
			ball.castGroundShadow = false;
			ball.addPostEffect(new GLShader(app.renderer.gl, FACING));
			const own = await settled();
			const pixel = (x, y) => {
				return at(own, (SIZE / 2 + y) * SIZE + SIZE / 2 + x);
			};
			// red is how far to the right the surface faces, green how far
			// down: a ball faces left on its left, and up at its top
			expect(pixel(12, 0)[0]).toBeGreaterThan(pixel(-12, 0)[0] + 60);
			expect(pixel(0, 12)[1]).toBeGreaterThan(pixel(0, -12)[1] + 60);
		});

		it("an effect that changes nothing draws the same picture", async () => {
			// the tint included, which the program of the effect missed when
			// the mesh drawn before had the same one
			const plain = await frame();
			ball.addPostEffect(new ColorMatrixEffect(app.renderer));
			expect(changed(plain, await settled())).toEqual([]);
			ball.tint.setColor(128, 255, 128);
			const tinted = await frame();
			ball.clearPostEffects();
			expect(changed(tinted, await frame())).toEqual([]);
		});
	},
);
