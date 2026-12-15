import { afterEach, describe, expect, it } from "vitest";
import { event, video } from "../src/index.js";
import { useGPUBackend } from "./helpers/backends.js";
import { copyFrame } from "./helpers/pixels.js";
import { diff } from "./helpers/tile-layer-compare.js";
import { splitTexture, uvQuad } from "./helpers/uv-quads.js";

/**
 * Face culling on WebGL, as the renderer keeps it.
 *
 * A run of grouped meshes (automatic instancing, #1890) culls each group as
 * its meshes ask, then puts back the culling it found: the mesh whose draw
 * flushed the run may have set its own. It used to find that culling by
 * asking the context (`isEnabled`, `getParameter`), which waits for the GPU
 * process to answer, on every run of every frame. The renderer now keeps the
 * culling it set (`_culling`, through `_setCulling`), so that record has to
 * be what the context holds at every moment a run can start, or a run puts
 * back the wrong culling and a mesh shows its back, or loses its front.
 */

const SIZE = 64;
const TEXTURE = splitTexture();
const OTHER_TEXTURE = splitTexture(true);

/**
 * A quad 6 across at (x, y). Under this spec's projection (orthographic, y
 * down) a culled one is seen from behind and not drawn, unless it is
 * mirrored (`scale(-1, 1)`), which turns it round.
 */
const quad = (x, y, extra = {}) => {
	const mesh = uvQuad(3, x, y, { texture: TEXTURE, ...extra });
	// `uvQuad` turns culling off: a test asking for it gets it back
	mesh.cullBackFaces = extra.cullBackFaces ?? false;
	return mesh;
};

/** what the context holds, asked of it */
const contextCulling = (gl) => {
	return {
		enabled: gl.isEnabled(gl.CULL_FACE),
		front: gl.getParameter(gl.FRONT_FACE),
		face: gl.getParameter(gl.CULL_FACE_MODE),
	};
};

/** draw meshes as a frame does, and end it */
const drawFrame = (renderer, meshes, between) => {
	renderer.backgroundColor.parseCSS("#000000");
	renderer.clear();
	renderer.save();
	meshes.forEach((mesh, i) => {
		renderer.save();
		mesh.preDraw(renderer);
		mesh.draw(renderer);
		mesh.postDraw(renderer);
		renderer.restore();
		between?.(i);
	});
	renderer.restore();
	renderer.flush();
};

/**
 * Call `check` at every draw call the context is given.
 * @returns {() => void} what puts the context's own calls back
 */
const atEveryDraw = (gl, check) => {
	const names = [
		"drawElements",
		"drawElementsInstanced",
		"drawArrays",
		"drawArraysInstanced",
	];
	const saved = names.map((name) => {
		return gl[name];
	});
	names.forEach((name, i) => {
		gl[name] = (...args) => {
			check(name);
			return saved[i].apply(gl, args);
		};
	});
	return () => {
		names.forEach((name, i) => {
			gl[name] = saved[i];
		});
	};
};

/**
 * 16 quads in four rows: culled and not, left and right handed, on two
 * textures, half of them mirrored to face away. Several groups of each kind.
 */
const mixedScene = () => {
	const meshes = [];
	for (let i = 0; i < 16; i++) {
		const mesh = quad(8 + (i % 4) * 16, 8 + Math.floor(i / 4) * 16, {
			cullBackFaces: i % 2 === 0,
			rightHanded: i % 3 === 0,
			texture: i % 4 < 2 ? TEXTURE : OTHER_TEXTURE,
		});
		if (Math.floor(i / 2) % 2 === 1) {
			mesh.scale(-1, 1);
		}
		meshes.push(mesh);
	}
	return meshes;
};

describe("WebGL face culling, as the renderer keeps it", () => {
	const getRenderer = useGPUBackend(video.WEBGL, SIZE, {
		failIfMajorPerformanceCaveat: false,
	});
	let current;
	const use = (ctx) => {
		current = getRenderer(ctx);
		return current;
	};

	afterEach(() => {
		if (current !== undefined) {
			current.settings.autoInstancing = true;
		}
	});

	it("draws a frame of grouped meshes without asking the context what culling is on", (ctx) => {
		const renderer = use(ctx);
		const gl = renderer.gl;
		const asked = [];
		const isEnabled = gl.isEnabled;
		const getParameter = gl.getParameter;
		gl.isEnabled = (cap) => {
			if (cap === gl.CULL_FACE) {
				asked.push("CULL_FACE");
			}
			return isEnabled.call(gl, cap);
		};
		gl.getParameter = (name) => {
			if (name === gl.CULL_FACE_MODE || name === gl.FRONT_FACE) {
				asked.push(name === gl.FRONT_FACE ? "FRONT_FACE" : "CULL_FACE_MODE");
			}
			return getParameter.call(gl, name);
		};
		let instanced = 0;
		const undo = atEveryDraw(gl, (name) => {
			if (name === "drawElementsInstanced") {
				instanced++;
			}
		});
		try {
			drawFrame(renderer, mixedScene());
		} finally {
			gl.isEnabled = isEnabled;
			gl.getParameter = getParameter;
			undo();
		}
		// groups were drawn as runs, and not one asked
		expect(instanced).toBeGreaterThan(1);
		expect(asked).toEqual([]);
	});

	it("keeps what the context holds, at every draw of 40 random frames", (ctx) => {
		const renderer = use(ctx);
		const gl = renderer.gl;
		const batcher = renderer.batchers.get("mesh");
		// seeded: the same frames every run
		let seed = 7;
		const rand = () => {
			seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
			return seed / 0x7fffffff;
		};
		let draws = 0;
		let culledDraws = 0;
		const mismatches = [];
		const undo = atEveryDraw(gl, (name) => {
			draws++;
			const kept = renderer._culling;
			const real = contextCulling(gl);
			if (real.enabled) {
				culledDraws++;
			}
			if (
				kept.enabled !== real.enabled ||
				kept.front !== real.front ||
				real.face !== gl.BACK
			) {
				mismatches.push({ name, kept: { ...kept }, real });
			}
		});
		// a run drawn in the middle of a culled mesh's own draw: the case
		// where what is put back is not the default
		let runsInsideCulled = 0;
		const drawRun = batcher.drawRun;
		batcher.drawRun = function () {
			if (renderer._culling.enabled) {
				runsInsideCulled++;
			}
			return drawRun.call(this);
		};
		try {
			for (let f = 0; f < 40; f++) {
				renderer.settings.autoInstancing = rand() < 0.8;
				const meshes = [];
				const count = 4 + Math.floor(rand() * 12);
				for (let i = 0; i < count; i++) {
					const mesh = quad(4 + rand() * 56, 4 + rand() * 56, {
						cullBackFaces: rand() < 0.5,
						rightHanded: rand() < 0.3,
						texture: rand() < 0.5 ? TEXTURE : OTHER_TEXTURE,
						// one in five drawn on its own: its draw ends the run
						autoInstancing: rand() < 0.2 ? false : undefined,
					});
					if (rand() < 0.4) {
						mesh.scale(-1, 1);
					}
					meshes.push(mesh);
				}
				drawFrame(renderer, meshes, () => {
					// now and then a 2D draw between meshes, which ends a run too
					if (rand() < 0.15) {
						renderer.fillRect(0, 0, 2, 2);
					}
				});
				// a frame ends at the context's default, and the renderer knows it
				expect(contextCulling(gl)).toEqual({
					enabled: false,
					front: gl.CCW,
					face: gl.BACK,
				});
				expect(renderer._culling).toEqual({ enabled: false, front: gl.CCW });
				for (const mesh of meshes) {
					mesh.destroy();
				}
			}
		} finally {
			undo();
			batcher.drawRun = drawRun;
		}
		expect(mismatches).toEqual([]);
		// and the frames did what they were meant to
		expect(draws).toBeGreaterThan(100);
		expect(culledDraws).toBeGreaterThan(10);
		expect(runsInsideCulled).toBeGreaterThan(0);
	});

	it("a run drawn while a culled mesh is drawn puts its culling back for it", (ctx) => {
		const renderer = use(ctx);
		const gl = renderer.gl;
		const scene = () => {
			// a run of eight, not culled
			const meshes = [];
			for (let i = 0; i < 8; i++) {
				meshes.push(quad(8 + (i % 4) * 16, 8 + Math.floor(i / 4) * 16));
			}
			// then two culled quads drawn on their own: the first one's draw
			// draws the run, after its culling is set. One is seen from
			// behind, the other turned round to face the camera.
			const behind = quad(40, 48, {
				cullBackFaces: true,
				autoInstancing: false,
			});
			const facing = quad(24, 48, {
				cullBackFaces: true,
				autoInstancing: false,
			});
			facing.scale(-1, 1);
			meshes.push(behind, facing);
			return meshes;
		};
		const single = [];
		let instanced = 0;
		const undo = atEveryDraw(gl, (name) => {
			if (name === "drawElements") {
				single.push(contextCulling(gl));
			} else if (name === "drawElementsInstanced") {
				instanced++;
			}
		});
		try {
			drawFrame(renderer, scene());
		} finally {
			undo();
		}
		const grouped = copyFrame(renderer);
		// the run was one draw, and each culled quad drew with its culling
		expect(instanced).toBe(1);
		const culled = { enabled: true, front: gl.CW, face: gl.BACK };
		expect(single).toEqual([culled, culled]);

		// pixel for pixel what one by one draws
		renderer.settings.autoInstancing = false;
		drawFrame(renderer, scene());
		const alone = copyFrame(renderer);
		expect(diff(alone, grouped).different).toBe(0);
		// the one seen from behind is not there, the one facing the camera is
		const at = (image, x, y) => {
			const o = (y * image.width + x) * 4;
			return image.data[o] + image.data[o + 1] + image.data[o + 2];
		};
		expect(at(grouped, 40, 48)).toBe(0);
		expect(at(grouped, 24, 48)).toBeGreaterThan(0);
	});

	it("a run that throws still puts the culling back", (ctx) => {
		const renderer = use(ctx);
		const gl = renderer.gl;
		const batcher = renderer.batchers.get("mesh");
		renderer.clear();
		for (const mesh of [quad(8, 8), quad(24, 8)]) {
			mesh.preDraw(renderer);
			mesh.draw(renderer);
			mesh.postDraw(renderer);
		}
		// held, not drawn yet
		expect(batcher.meshRun.length).toBe(2);
		const drawGroup = batcher.drawGroup;
		batcher.drawGroup = () => {
			renderer._setCulling(true, gl.CW);
			throw new Error("boom");
		};
		try {
			expect(() => {
				renderer.flush();
			}).toThrow("boom");
		} finally {
			batcher.drawGroup = drawGroup;
		}
		expect(renderer._culling).toEqual({ enabled: false, front: gl.CCW });
		expect(contextCulling(gl)).toEqual({
			enabled: false,
			front: gl.CCW,
			face: gl.BACK,
		});
	});
});

describe("WebGL face culling across a lost context", () => {
	// an application of its own: the context is lost and restored
	const getRenderer = useGPUBackend(video.WEBGL, SIZE, {
		failIfMajorPerformanceCaveat: false,
	});

	it("a restored context has no culling on, and the renderer knows it", async (ctx) => {
		const renderer = getRenderer(ctx);
		const gl = renderer.gl;
		const ext = gl.getExtension("WEBGL_lose_context");
		if (ext === null) {
			ctx.skip("WEBGL_lose_context not available");
		}
		// lost in the middle of a culled draw
		renderer._setCulling(true, gl.CW);
		const restored = new Promise((resolve) => {
			event.once(event.ONCONTEXT_RESTORED, resolve);
		});
		ext.loseContext();
		await new Promise((resolve) => {
			setTimeout(resolve, 0);
		});
		ext.restoreContext();
		await restored;
		// the driver set the context back to its default: so did the renderer
		expect(contextCulling(gl)).toEqual({
			enabled: false,
			front: gl.CCW,
			face: gl.BACK,
		});
		expect(renderer._culling).toEqual({ enabled: false, front: gl.CCW });

		// and culls as before: a run, then a culled quad seen from behind,
		// and one turned to face the camera
		const behind = quad(40, 48, { cullBackFaces: true, autoInstancing: false });
		const facing = quad(24, 48, { cullBackFaces: true, autoInstancing: false });
		facing.scale(-1, 1);
		drawFrame(renderer, [quad(8, 8), quad(24, 8), behind, facing]);
		expect(gl.getError()).toBe(gl.NO_ERROR);
		const image = copyFrame(renderer);
		const at = (x, y) => {
			const o = (y * image.width + x) * 4;
			return image.data[o] + image.data[o + 1] + image.data[o + 2];
		};
		expect(at(40, 48)).toBe(0);
		expect(at(24, 48)).toBeGreaterThan(0);
	});
});
