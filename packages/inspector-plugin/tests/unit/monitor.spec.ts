import { describe, expect, it } from "vitest";
import {
	type MonitorReadings,
	PerformanceMonitor,
} from "../../src/perf/performanceMonitor.ts";

// a monitor on a clock and readings the test moves itself
function monitored(readings: MonitorReadings) {
	const clock = { now: 0 };
	const monitor = new PerformanceMonitor(
		() => ({ ...readings }),
		() => clock.now,
	);
	return { monitor, clock };
}

const quiet: MonitorReadings = {
	heapBytes: 1000,
	assetBytes: 500,
	objects: 10,
	pooled: 2,
};

describe("PerformanceMonitor", () => {
	it("sums up the frames it is given: their times, the slow ones, the rate", () => {
		const { monitor, clock } = monitored(quiet);
		monitor.start(100000);
		for (const [update, draw] of [
			[1, 2],
			[2, 4],
			[3, 20],
			[2, 2],
		]) {
			monitor.frame({ updateTime: update, drawTime: draw, drawn: null });
		}
		clock.now = 2000;
		const report = monitor.stop();
		expect(report.duration).toBe(2000);
		expect(report.frames).toBe(4);
		expect(report.fps).toBe(2);
		expect(report.updateMs).toEqual({ min: 1, max: 3, average: 2 });
		expect(report.drawMs).toEqual({ min: 2, max: 20, average: 7 });
		expect(report.frameMs.max).toBe(23);
		expect(report.frameMs.p95).toBe(23);
		// one frame took more than a sixtieth of a second
		expect(report.slowFrames).toBe(1);
		// nothing counted the draw calls
		expect(report.drawCalls).toBeNull();
		expect(report.triangles).toBeNull();
		expect(monitor.isRunning).toBe(false);
	});

	it("follows memory from the first reading to the last", () => {
		const readings = { ...quiet };
		const { monitor, clock } = monitored(readings);
		const live = new PerformanceMonitor(
			() => ({ ...readings }),
			() => clock.now,
		);
		live.start(100000);
		readings.heapBytes = 5000;
		readings.assetBytes = 900;
		readings.objects = 14;
		readings.pooled = 6;
		clock.now = 4000;
		const report = live.stop();
		expect(report.heap).toEqual({
			start: 1000,
			end: 5000,
			min: 1000,
			max: 5000,
			growth: 4000,
			growthPerSecond: 1000,
		});
		expect(report.assets).toEqual({ start: 500, end: 900 });
		expect(report.pooled).toEqual({ start: 2, end: 6 });
		expect(report.objects).toEqual({ min: 10, max: 14, average: 12 });
		expect(report.samples.map((sample) => sample.at)).toEqual([0, 4000]);
		monitor.cancel();
	});

	it("says nothing of the heap where the browser does not tell it", () => {
		const { monitor, clock } = monitored({ ...quiet, heapBytes: null });
		monitor.start(100000);
		clock.now = 1000;
		expect(monitor.stop().heap).toBeNull();
	});

	it("counts draw calls where they are given", () => {
		const { monitor } = monitored(quiet);
		monitor.start(100000);
		monitor.frame({
			updateTime: 1,
			drawTime: 1,
			drawn: { calls: 10, triangles: 200 },
		});
		monitor.frame({
			updateTime: 1,
			drawTime: 1,
			drawn: { calls: 30, triangles: 400 },
		});
		const report = monitor.stop();
		expect(report.drawCalls).toEqual({ min: 10, max: 30, average: 20 });
		expect(report.triangles).toEqual({ min: 200, max: 400, average: 300 });
	});

	it("ignores frames outside a monitoring, and reports none for a game that drew none", () => {
		const { monitor, clock } = monitored(quiet);
		monitor.frame({ updateTime: 5, drawTime: 5, drawn: null });
		monitor.start(100000);
		clock.now = 1000;
		const report = monitor.stop();
		expect(report.frames).toBe(0);
		expect(report.fps).toBe(0);
		expect(report.frameMs).toEqual({ min: 0, max: 0, average: 0, p95: 0 });
		// stopped again, with none under way: a report of nothing, not a throw
		expect(monitor.stop().frames).toBe(0);
	});

	it("starts again from now when started twice", () => {
		const { monitor, clock } = monitored(quiet);
		monitor.start(100000);
		monitor.frame({ updateTime: 9, drawTime: 9, drawn: null });
		clock.now = 500;
		monitor.start(100000);
		monitor.frame({ updateTime: 1, drawTime: 1, drawn: null });
		clock.now = 1500;
		const report = monitor.stop();
		expect(report.duration).toBe(1000);
		expect(report.frames).toBe(1);
	});
});
