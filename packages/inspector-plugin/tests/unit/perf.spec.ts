import { Container, Renderable } from "melonjs";
import { describe, expect, it } from "vitest";
import { addressFor, addressRenderer } from "../../src/perf/backends.ts";
import { CostRecorder } from "../../src/perf/costRecorder.ts";
import {
	CostRecording,
	RECORDING_SAMPLES,
} from "../../src/perf/costRecording.ts";
import { DrawCounter } from "../../src/perf/drawCounter.ts";
import { heapBytes } from "../../src/perf/frameMeter.ts";

// busy for a while, as a costly update is
function spin(ms: number): void {
	const until = performance.now() + ms;
	while (performance.now() < until) {
		// nothing
	}
}

class Slow extends Renderable {
	override update(): boolean {
		spin(4);
		return true;
	}
}

class Quick extends Renderable {}

// a container that updates what it holds, with no stage to ask
class Group extends Container {
	override update(dt: number): boolean {
		for (const child of this.getChildren()) {
			child.update(dt);
		}
		return true;
	}
}

function tree() {
	const root = new Group(0, 0, 100, 100);
	const slow = new Slow(0, 0, 4, 4);
	const quick = [new Quick(0, 0, 4, 4), new Quick(0, 0, 4, 4)];
	root.addChild(slow);
	for (const one of quick) {
		root.addChild(one);
	}
	return { root, slow, quick };
}

describe("CostRecorder", () => {
	it("times each class's own update, a frame", () => {
		const { root } = tree();
		const costs = new CostRecorder();
		expect(costs.take()).toEqual([]);
		costs.start(root);
		expect(costs.isRecording).toBe(true);
		// before a frame has gone by there is nothing to divide by
		expect(costs.take()).toEqual([]);
		const start = performance.now();
		for (let i = 0; i < 4; i++) {
			root.update(16);
			costs.frame();
		}
		const elapsed = (performance.now() - start) / 4;
		const rows = costs.take();
		expect(rows.map((row) => row.name)).toContain("Slow");
		// the dearest first
		expect(rows[0].name).toBe("Slow");
		expect(rows[0].count).toBe(1);
		expect(rows[0].update).toBeGreaterThan(3);
		const quick = rows.find((row) => row.name === "Quick");
		expect(quick?.count).toBe(2);
		// what a container spends in its children is theirs
		const group = rows.find((row) => row.name === "Group");
		expect(group?.count).toBe(1);
		// so nothing is counted twice: together, no more than the time that went
		// by, however slow the machine
		const total = rows.reduce((sum, row) => sum + row.update, 0);
		expect(total).toBeLessThan(elapsed + 0.01);
		// taken, the figures start again
		expect(costs.take()).toEqual([]);
		costs.stop();
	});

	it("gives every object exactly what it had, when it stops", () => {
		const { root, slow, quick } = tree();
		const mine = (): boolean => false;
		quick[0].update = mine;
		// one a game defined out of sight
		Object.defineProperty(quick[1], "draw", {
			value: mine,
			enumerable: false,
			writable: false,
			configurable: true,
		});
		const costs = new CostRecorder();
		costs.start(root);
		expect(Object.hasOwn(slow, "update")).toBe(true);
		expect(quick[0].update).not.toBe(mine);
		// while it records, the object does not look any different
		expect(Object.keys(slow)).not.toContain("update");
		costs.stop();
		expect(costs.isRecording).toBe(false);
		expect(Object.hasOwn(slow, "update")).toBe(false);
		expect(Object.hasOwn(slow, "draw")).toBe(false);
		expect(Object.hasOwn(root, "update")).toBe(false);
		expect(slow.update).toBe(Slow.prototype.update);
		expect(quick[0].update).toBe(mine);
		expect(
			Object.getOwnPropertyDescriptor(quick[0], "update")?.enumerable,
		).toBe(true);
		expect(Object.getOwnPropertyDescriptor(quick[1], "draw")).toMatchObject({
			value: mine,
			enumerable: false,
			writable: false,
		});
	});

	it("leaves alone a method the game changed while it recorded", () => {
		const { root, slow } = tree();
		const costs = new CostRecorder();
		costs.start(root);
		const mine = (): boolean => true;
		slow.update = mine;
		costs.stop();
		expect(slow.update).toBe(mine);
	});

	it("takes in what is added to the tree since, when asked", () => {
		const { root } = tree();
		const costs = new CostRecorder();
		costs.start(root);
		const late = new Quick(0, 0, 4, 4);
		root.addChild(late);
		expect(Object.hasOwn(late, "update")).toBe(false);
		costs.include(root);
		expect(Object.hasOwn(late, "update")).toBe(true);
		costs.stop();
		expect(Object.hasOwn(late, "update")).toBe(false);
		// not recording: nothing is listened in on
		costs.include(root);
		expect(Object.hasOwn(late, "update")).toBe(false);
	});

	it("lets go of what left the tree, and no longer counts it", () => {
		const { root, slow, quick } = tree();
		const costs = new CostRecorder();
		costs.start(root);
		root.update(16);
		costs.frame();
		root.removeChildNow(slow, true);
		root.removeChildNow(quick[0], true);
		costs.include(root);
		// it has its own methods back, and nothing holds on to it
		expect(Object.hasOwn(slow, "update")).toBe(false);
		expect(Object.hasOwn(slow, "draw")).toBe(false);
		let rows = costs.take();
		expect(rows.find((row) => row.name === "Quick")?.count).toBe(1);
		// what it cost before it left is still told, once
		const gone = rows.find((row) => row.name === "Slow");
		expect(gone?.count).toBe(0);
		expect(gone?.update).toBeGreaterThan(3);
		root.update(16);
		costs.frame();
		rows = costs.take();
		expect(rows.map((row) => row.name)).not.toContain("Slow");
		// back in the game, as one from a pool is: it is timed again
		root.addChild(slow);
		costs.include(root);
		const start = performance.now();
		root.update(16);
		const elapsed = performance.now() - start;
		costs.frame();
		const back = costs.take().find((row) => row.name === "Slow");
		expect(back?.count).toBe(1);
		expect(back?.update).toBeGreaterThan(3);
		expect(back?.update).toBeLessThan(elapsed + 0.01);
		costs.stop();
		expect(Object.hasOwn(slow, "update")).toBe(false);
	});

	it("passes on what a method is given and what it returns", () => {
		const root = new Container(0, 0, 10, 10);
		const seen: unknown[] = [];
		const one = new Renderable(0, 0, 4, 4);
		one.update = function (this: Renderable, dt: number): boolean {
			seen.push(this, dt);
			return dt > 10;
		};
		root.addChild(one);
		const costs = new CostRecorder();
		costs.start(root);
		expect(one.update(16)).toBe(true);
		expect(one.update(5)).toBe(false);
		expect(seen).toEqual([one, 16, one, 5]);
		costs.stop();
	});

	it("goes on when an object cannot be listened in on", () => {
		const { root, slow } = tree();
		const frozen = new Quick(0, 0, 4, 4);
		Object.freeze(frozen);
		root.getChildren().push(frozen);
		const costs = new CostRecorder();
		expect(() => {
			costs.start(root);
		}).not.toThrow();
		expect(Object.hasOwn(slow, "update")).toBe(true);
		costs.stop();
		expect(Object.hasOwn(slow, "update")).toBe(false);
	});
});

describe("CostRecording", () => {
	const source = { engine: "1.2.3", inspector: "4.5.6", renderer: "Test" };
	const row = (name: string, count: number, update: number, draw: number) => ({
		name,
		count,
		update,
		draw,
	});

	it("averages over the frames, not over the readings", () => {
		const recording = new CostRecording(source);
		recording.add([row("Hero", 1, 1, 1), row("Bolt", 5, 0, 0.5)], 30);
		// a slower stretch, of fewer frames, with no bolt left
		recording.add([row("Hero", 1, 5, 9)], 10);
		expect(recording.frames).toBe(40);
		expect(recording.average()).toEqual([
			row("Hero", 1, 2, 3),
			row("Bolt", 5, 0, 0.375),
		]);
	});

	it("is empty until a frame goes by", () => {
		const recording = new CostRecording(source);
		recording.add([], 0);
		expect(recording.frames).toBe(0);
		expect(recording.average()).toEqual([]);
		expect(recording.report().samples).toEqual([]);
	});

	it("is told as plain data, with what it was recorded on", () => {
		const recording = new CostRecording(source);
		recording.add([row("Hero", 1, 1.23456, 0)], 15);
		const report = recording.report();
		expect(JSON.parse(JSON.stringify(report))).toEqual(report);
		expect(report).toMatchObject({
			...source,
			frames: 15,
			costs: [row("Hero", 1, 1.235, 0)],
			samples: [{ frames: 15, costs: [row("Hero", 1, 1.235, 0)] }],
		});
		expect(Number.isNaN(Date.parse(report.recorded))).toBe(false);
		expect(recording.fileName).toMatch(/^melonjs-costs-[\d-]+\.json$/);
	});

	it("takes no more room the longer it is, and loses no frame", () => {
		const recording = new CostRecording(source);
		const readings = RECORDING_SAMPLES * 5 + 3;
		for (let i = 0; i < readings; i++) {
			recording.add([row("Hero", 1, i % 2, 1)], 15);
			expect(recording.report().samples.length).toBeLessThanOrEqual(
				RECORDING_SAMPLES * 2,
			);
		}
		const { samples, frames, costs } = recording.report();
		expect(frames).toBe(readings * 15);
		expect(samples.reduce((sum, one) => sum + one.frames, 0)).toBe(frames);
		expect(samples.length).toBeLessThanOrEqual(RECORDING_SAMPLES);
		expect(costs[0].update).toBeCloseTo(0.5, 2);
		// still in order
		for (let i = 1; i < samples.length; i++) {
			expect(samples[i].at).toBeGreaterThanOrEqual(samples[i - 1].at);
		}
	});
});

describe("DrawCounter", () => {
	// a context of the page's own, and a triangle to draw with it
	function context() {
		const canvas = document.createElement("canvas");
		const gl = canvas.getContext("webgl2", {
			failIfMajorPerformanceCaveat: false,
		}) as WebGL2RenderingContext;
		return gl;
	}

	it("counts the draw calls of a frame and the triangles they draw", () => {
		const gl = context();
		const counter = new DrawCounter();
		expect(counter.take()).toBeNull();
		counter.install({ gl });
		expect(counter.counting).toBe(true);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		gl.drawArrays(gl.LINES, 0, 8);
		gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, 5);
		expect(counter.take()).toEqual({ calls: 4, triangles: 2 + 2 + 0 + 5 });
		// read at the end of each frame: the next starts from nothing
		expect(counter.take()).toEqual({ calls: 0, triangles: 0 });
		counter.remove();
	});

	it("gives the context its own functions back", () => {
		const gl = context();
		const counter = new DrawCounter();
		counter.install({ gl });
		expect(Object.hasOwn(gl, "drawArrays")).toBe(true);
		counter.remove();
		expect(Object.hasOwn(gl, "drawArrays")).toBe(false);
		expect(Object.hasOwn(gl, "drawElementsInstanced")).toBe(false);
		expect(gl.drawArrays).toBe(WebGL2RenderingContext.prototype.drawArrays);
		expect(counter.counting).toBe(false);
		expect(counter.take()).toBeNull();
	});

	it("leaves alone what something else put on the context", () => {
		const gl = context();
		// another tool listening in before the counter, and one after
		let before = 0;
		const original = gl.drawArrays.bind(gl);
		gl.drawArrays = (...args: Parameters<typeof original>): void => {
			before++;
			original(...args);
		};
		const first = gl.drawArrays;
		const counter = new DrawCounter();
		counter.install({ gl });
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		expect(before).toBe(1);
		counter.remove();
		expect(gl.drawArrays).toBe(first);

		counter.install({ gl });
		const counted = gl.drawElements;
		const later = (): void => undefined;
		gl.drawElements = later;
		counter.remove();
		expect(gl.drawElements).toBe(later);
		expect(counted).not.toBe(later);
	});

	it("counts nothing on a renderer without such a context", () => {
		const counter = new DrawCounter();
		counter.install({});
		expect(counter.counting).toBe(false);
		counter.install({ gl: document.createElement("canvas").getContext("2d") });
		expect(counter.counting).toBe(false);
		expect(counter.take()).toBeNull();
	});

	describe("on WebGPU", () => {
		// a device as the engine's WebGPU renderer uses it: an encoder a
		// frame, render passes, pipelines labelled by the engine's cache
		function gpu() {
			const drawn: string[] = [];
			const pass = () => ({
				setPipeline: (_pipeline: unknown) => undefined,
				draw: (count: number) => drawn.push(`draw ${String(count)}`),
				drawIndexed: (count: number) => drawn.push(`indexed ${String(count)}`),
				drawIndirect: () => drawn.push("indirect"),
				drawIndexedIndirect: () => drawn.push("indexed indirect"),
			});
			const ownCreate = () => ({ beginRenderPass: pass });
			const device = { createCommandEncoder: ownCreate };
			return { device, drawn, ownCreate };
		}
		const pipeline = (topology: string) => ({
			label: `melonJS quad|${topology}|normal|1|none|bgra8unorm|1`,
		});
		type Device = ReturnType<typeof gpu>["device"];
		const passOf = (device: Device) =>
			device.createCommandEncoder().beginRenderPass();

		it("counts the draw calls of each render pass and the triangles they draw", () => {
			const { device, drawn } = gpu();
			const counter = new DrawCounter();
			counter.install({ device });
			expect(counter.counting).toBe(true);
			const pass = passOf(device);
			// two quads, indexed
			pass.setPipeline(pipeline("triangle-list"));
			pass.drawIndexed(12);
			// a mesh of 12 triangles, drawn 10 times over
			(pass.drawIndexed as (count: number, instances: number) => void)(36, 10);
			// lines draw no triangles; a strip of 4 draws 2
			pass.setPipeline(pipeline("line-list"));
			pass.draw(8);
			pass.setPipeline(pipeline("triangle-strip"));
			pass.draw(4);
			// a pipeline without the engine's label draws triangle lists
			pass.setPipeline({ label: "" });
			pass.draw(3);
			// counts on the card: a call, its triangles unknown
			pass.drawIndirect();
			expect(counter.take()).toEqual({
				calls: 6,
				triangles: 4 + 120 + 0 + 2 + 1 + 0,
			});
			// every call still reaches the pass
			expect(drawn).toEqual([
				"indexed 12",
				"indexed 36",
				"draw 8",
				"draw 4",
				"draw 3",
				"indirect",
			]);
			// the next frame, another encoder and pass, from nothing
			passOf(device).draw(6);
			expect(counter.take()).toEqual({ calls: 1, triangles: 2 });
			counter.remove();
		});

		it("gives the device its own function back, and counts no pass after", () => {
			const { device, ownCreate } = gpu();
			const counter = new DrawCounter();
			counter.install({ device });
			const pass = passOf(device);
			expect(device.createCommandEncoder).not.toBe(ownCreate);
			counter.remove();
			expect(device.createCommandEncoder).toBe(ownCreate);
			expect(counter.counting).toBe(false);
			// begun while counting, drawn after it stopped
			counter.install({ device });
			counter.take();
			pass.draw(3);
			expect(counter.take()).toEqual({ calls: 0, triangles: 0 });
			counter.remove();
		});
	});
});

describe("the memory a page uses", () => {
	it("is told where the browser tells it, as a number of bytes", () => {
		const bytes = heapBytes();
		// Chromium tells; where a browser does not, there is nothing to say
		if (bytes !== undefined) {
			expect(bytes).toBeGreaterThan(0);
		}
		expect(["number", "undefined"]).toContain(typeof bytes);
	});
});

describe("the renderer the page's address asks for", () => {
	it("is set in a page's address that had no flag", () => {
		expect(addressFor("", "webgpu")).toBe("#webgpu");
		expect(addressFor("#", "canvas")).toBe("#canvas");
	});

	it("replaces the one there, the other flags kept", () => {
		expect(addressFor("#debug&webgl", "webgpu")).toBe("#debug&webgpu");
		expect(addressFor("#webgl2&nocache", "canvas")).toBe("#nocache&canvas");
		expect(addressFor("#canvas&mytag=value", "webgl")).toBe(
			"#mytag=value&webgl",
		);
	});

	it("keeps a route before the flags", () => {
		expect(addressFor("#/level", "webgpu")).toBe("#/level?webgpu");
		expect(addressFor("#/level?webgl&debug", "webgpu")).toBe(
			"#/level?debug&webgpu",
		);
	});

	it("is taken out for the game's own choice", () => {
		expect(addressFor("#webgpu", null)).toBe("");
		expect(addressFor("#debug&webgl", null)).toBe("#debug");
		expect(addressFor("#/level?canvas", null)).toBe("#/level");
	});

	it("is read as the engine reads it", () => {
		expect(addressRenderer("")).toBeNull();
		expect(addressRenderer("#debug")).toBeNull();
		expect(addressRenderer("#webgpu")).toBe("webgpu");
		expect(addressRenderer("#/level?debug&webgl2")).toBe("webgl");
		// WebGL before Canvas before WebGPU
		expect(addressRenderer("#webgpu&canvas")).toBe("canvas");
		expect(addressRenderer("#canvas&webgl")).toBe("webgl");
		// only a bare flag counts
		expect(addressRenderer("#webgl=false")).toBeNull();
	});
});
