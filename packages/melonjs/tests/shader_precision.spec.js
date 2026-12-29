import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Application, boot, ShaderEffect, video } from "../src/index.js";

/**
 * `highPrecisionShader: false` is a promise about every shader the engine
 * builds, so this records what reaches the driver rather than asking any one
 * batcher what it meant to do.
 */
describe("highPrecisionShader", () => {
	/** the default float precision a source ends up with: the last one wins */
	function floatPrecision(source) {
		return [...source.matchAll(/^\s*precision\s+(\w+)\s+float\s*;/gm)].at(
			-1,
		)?.[1];
	}

	/** every engine shader compiled for an application with these settings */
	async function compiled(settings, then) {
		boot();
		const sources = [];
		const proto = WebGL2RenderingContext.prototype;
		const original = proto.shaderSource;
		proto.shaderSource = function (shader, source) {
			sources.push({
				stage:
					this.getShaderParameter(shader, this.SHADER_TYPE) ===
					this.VERTEX_SHADER
						? "vertex"
						: "fragment",
				source,
			});
			return original.call(this, shader, source);
		};
		let app;
		try {
			app = new Application(64, 64, {
				parent: "screen",
				renderer: video.WEBGL,
				...settings,
			});
			await app.init();
			// every version the engine has of the mesh shaders
			for (const name of ["mesh", "litMesh"]) {
				await app.renderer.batchers.get(name).prewarm();
			}
			then?.(app);
		} catch (error) {
			if (app?.renderer?.gl === undefined) {
				return undefined;
			}
			throw error;
		} finally {
			proto.shaderSource = original;
		}
		app.destroy(true);
		return sources;
	}

	let low;
	let high;
	beforeAll(async () => {
		low = await compiled({ highPrecisionShader: false });
		high = await compiled({});
	});
	afterAll(() => {
		low = high = undefined;
	});

	it("reaches the instanced and fog versions of the mesh shaders", (ctx) => {
		if (low === undefined) {
			ctx.skip("WebGL not available");
		}
		const variants = low.filter(({ stage, source }) => {
			return (
				stage === "fragment" &&
				source.includes("uAlphaCutoff") &&
				/#define (FOG|INSTANCE_DATA)/.test(source)
			);
		});
		expect(variants.length).toBeGreaterThan(0);
		for (const { source } of variants) {
			expect(floatPrecision(source)).toBe("mediump");
		}
	});

	it("still places the vertices of a mesh at high precision", (ctx) => {
		if (low === undefined) {
			ctx.skip("WebGL not available");
		}
		const vertices = low.filter(({ stage, source }) => {
			return stage === "vertex" && source.includes("uModelMatrix");
		});
		expect(vertices.length).toBeGreaterThan(0);
		for (const { source } of vertices) {
			expect(floatPrecision(source)).toBe("highp");
		}
	});

	it("still measures a mesh's positions, normals and coordinates at high precision", (ctx) => {
		if (low === undefined) {
			ctx.skip("WebGL not available");
		}
		const fragments = low.filter(({ stage, source }) => {
			return stage === "fragment" && source.includes("uAlphaCutoff");
		});
		expect(fragments.length).toBeGreaterThan(0);
		for (const { source } of fragments) {
			// what a phone's medium precision rounds: anything placed in the
			// world, and the coordinates a texture is read at
			const placed = source.match(
				/\b(?:in|varying)\s+(?:\w+\s+)?vec\d\s+v(?:Region|Normal|WorldPos|MapPos|MapNormal|FogPos)\b/g,
			);
			expect(placed).not.toBeNull();
			for (const declaration of placed) {
				expect(declaration).toMatch(/\bhighp\b/);
			}
		}
	});

	it("leaves every shader at high precision by default", (ctx) => {
		if (high === undefined) {
			ctx.skip("WebGL not available");
		}
		for (const { source } of high) {
			expect(floatPrecision(source)).toBe("highp");
		}
	});

	it.each([
		["the application's", undefined, "mediump"],
		["its own", "highp", "highp"],
	])(
		"compiles an effect on a mesh at %s precision",
		async (_, own, expected) => {
			const found = [];
			const sources = await compiled({ highPrecisionShader: false }, (app) => {
				const effect = new ShaderEffect(
					app.renderer,
					`uniform highp float uAmount;
				vec4 apply(vec4 color, vec2 uv) { return color * uAmount; }`,
					own,
				);
				// a uniform with a precision is one like any other
				effect.setUniform("uAmount", 0.5);
				for (const name of ["mesh", "litMesh"]) {
					const shader = app.renderer.batchers
						.get(name)
						.effectShaderFor(effect);
					expect(shader).not.toBeNull();
					expect(shader.uniforms.uAmount).toBeDefined();
					found.push(floatPrecision(shader.fragment));
				}
				effect.destroy();
			});
			if (sources !== undefined) {
				expect(found).toEqual([expected, expected]);
			}
		},
	);
});
