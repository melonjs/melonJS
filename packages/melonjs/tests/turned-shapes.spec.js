/**
 * A shape turned by `rotate()` or `toIso()`, or mirrored, is drawn where its
 * points are, which is where it collides: a renderer that draws it from its
 * position and its size draws it as if it had not been turned. A Tiled map has
 * such shapes, a rotated capsule for one.
 */
import { describe, expect, it } from "vitest";
import { Polygon, RoundRect, video } from "../src/index.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { grabFrame } from "./helpers/pixels.js";

const SIZE = 128;

/** [name, the shape, where it is, where it was before its turn] */
const SHAPES = [
	[
		"a rotated RoundRect",
		() => {
			return new RoundRect(60, 10, 60, 20, 10).rotate(Math.PI / 2);
		},
		[50, 60],
		[100, 20],
	],
	[
		"a RoundRect of an isometric map",
		() => {
			return new RoundRect(60, 10, 60, 30, 10).toIso();
		},
		[80, 32],
		[112, 25],
	],
	[
		"a mirrored RoundRect",
		() => {
			return new RoundRect(60, 10, 50, 30, 10).scale(-1, 1);
		},
		[20, 25],
		[90, 25],
	],
];

/** the same outline, as a polygon */
function polygonOf({ pos, points }) {
	return new Polygon(
		pos.x,
		pos.y,
		points.map(({ x, y }) => {
			return { x, y };
		}),
	);
}

const DRAWS = {
	"fill()": (renderer, shape) => {
		renderer.fill(shape);
	},
	"stroke()": (renderer, shape) => {
		renderer.lineWidth = 4;
		renderer.stroke(shape);
	},
	"setMask()": (renderer, shape) => {
		renderer.setMask(shape);
		renderer.fillRect(0, 0, SIZE, SIZE);
		renderer.clearMask();
	},
	"setMask(), inverted": (renderer, shape) => {
		renderer.setMask(shape, true);
		renderer.fillRect(0, 0, SIZE, SIZE);
		renderer.clearMask();
	},
};

describe.for([["Canvas", video.CANVAS], ...GPU_BACKENDS])(
	"Turned shapes: %s",
	([, backend]) => {
		const getRenderer = useGPUBackend(backend, SIZE, {
			antiAlias: false,
			failIfMajorPerformanceCaveat: false,
		});

		/** what `draw` paints of a shape, in white on black */
		const frameOf = (renderer, draw, shape) => {
			renderer.clear();
			renderer.save();
			renderer.resetTransform();
			renderer.clearColor("#000000", true);
			renderer.setGlobalAlpha(1);
			renderer.setColor("#ffffff");
			draw(renderer, shape);
			renderer.restore();
			return grabFrame(renderer);
		};

		const isLit = ({ data, width }, [x, y]) => {
			return data[(y * width + x) * 4] > 127;
		};

		describe.for(SHAPES)("%s", ([, make, inside, before]) => {
			it.for(Object.entries(DRAWS))("%s", async ([name, draw], ctx) => {
				const renderer = getRenderer(ctx);
				const frame = await frameOf(renderer, draw, make());
				const expected = await frameOf(renderer, draw, polygonOf(make()));
				if (name !== "stroke()") {
					const inverted = name.endsWith("inverted");
					expect(isLit(frame, inside)).toBe(!inverted);
					expect(isLit(frame, before)).toBe(inverted);
				}
				const differences = frame.data.filter((value, i) => {
					return Math.abs(value - expected.data[i]) > 2;
				});
				expect(differences.length).toBe(0);
			});
		});
	},
);
