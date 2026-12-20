/**
 * Clipping on Canvas against the Spine runtime's own.
 *
 * The plugin's canvas renderer clips with a path on the 2D context, where
 * the runtime's `SkeletonClipping` cuts the triangles it is given (which is
 * what WebGL and WebGPU draw). Both must keep the same part of a skeleton,
 * whatever the clip polygon: here they are given the same random polygons,
 * drawn side by side, and compared.
 *
 * - "ours" is a Spine object as the plugin draws it;
 * - "theirs" is one drawn by the runtime's own canvas renderer
 *   (spine-canvas, which draws what `SkeletonRendererCore` returns, triangle
 *   by triangle: an image shows the seam between its two, which is why the
 *   two pictures are compared by area and not pixel for pixel);
 * - for a polygon whose edges do not cross, the picture expected is also
 *   worked out here, and ours is held to it pixel for pixel, the pixels an
 *   edge runs through or by aside. A clip made of several pieces must not
 *   show where they join.
 *
 * A polygon whose edges cross is clipped by the runtime however its
 * triangulator cuts it up: there is no picture to expect, only the
 * runtime's to match.
 *
 * The skeletons are those of canvas-clipping.spec.ts: `box`, 150..190 by
 * 80..120 on screen for an object at 100, 120, is clipped, and `after`,
 * 200..240, is past the clip's end slot.
 */

import { SkeletonRenderer } from "@esotericsoftware/spine-canvas";
import type {
	ClippingAttachment,
	Skeleton,
} from "@esotericsoftware/spine-core";
import { type Application, video } from "melonjs";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import Spine from "../src/index.js";
import { boot } from "./helpers/stage.js";

type Point = [number, number];

// polygons of each kind, for each of the two skeletons
const COUNT = 60;

// "theirs" is drawn this far below "ours"
const BELOW = 200;

// the part of the screen `box` and `after` can reach
const LEFT = 130;
const TOP = 60;
const WIDTH = 130;
const HEIGHT = 80;

/**
 * A seeded random number generator (mulberry32): the same polygons each run.
 * @param seed - where the sequence starts
 * @returns a function giving the next number, from 0 to 1
 */
const sequence = (seed: number): (() => number) => {
	let state = seed;
	return () => {
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
};

/**
 * Which side of the line from a to b the point c is on.
 * @param a - a point of the line
 * @param b - another
 * @param c - the point
 * @returns above 0 to its left, below 0 to its right, 0 on it
 */
const side = (a: Point, b: Point, c: Point): number => {
	return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
};

/**
 * The convex hull of some points.
 * @param points - the points
 * @returns the points of the hull, in order
 */
const hullOf = (points: Point[]): Point[] => {
	const sorted = [...points].sort((a, b) => {
		return a[0] - b[0] || a[1] - b[1];
	});
	const chain = (list: Point[]): Point[] => {
		const out: Point[] = [];
		for (const point of list) {
			while (
				out.length >= 2 &&
				side(out[out.length - 2], out[out.length - 1], point) <= 0
			) {
				out.pop();
			}
			out.push(point);
		}
		return out.slice(0, -1);
	};
	return chain(sorted).concat(chain(sorted.reverse()));
};

/**
 * Whether no two edges of a polygon cross.
 * @param points - the polygon
 * @returns true when none do
 */
const isSimple = (points: Point[]): boolean => {
	const n = points.length;
	for (let i = 0; i < n; i++) {
		for (let j = i + 1; j < n; j++) {
			// two edges that share a vertex meet there, and do not cross
			if (j === i + 1 || (i === 0 && j === n - 1)) {
				continue;
			}
			const a = points[i];
			const b = points[(i + 1) % n];
			const c = points[j];
			const d = points[(j + 1) % n];
			if (
				Math.sign(side(a, b, c)) !== Math.sign(side(a, b, d)) &&
				Math.sign(side(c, d, a)) !== Math.sign(side(c, d, b))
			) {
				return false;
			}
		}
	}
	return true;
};

/**
 * Whether a point is inside a polygon whose edges do not cross.
 * @param points - the polygon
 * @param x - the point's x
 * @param y - the point's y
 * @returns true when it is inside
 */
const isInside = (points: Point[], x: number, y: number): boolean => {
	let winding = 0;
	for (let i = 0; i < points.length; i++) {
		const a = points[i];
		const b = points[(i + 1) % points.length];
		const s = side(a, b, [x, y]);
		if (a[1] <= y) {
			if (b[1] > y && s > 0) {
				winding++;
			}
		} else if (b[1] <= y && s < 0) {
			winding--;
		}
	}
	return winding !== 0;
};

/**
 * How far a point is from a segment.
 * @param a - one end of the segment
 * @param b - the other
 * @param x - the point's x
 * @param y - the point's y
 * @returns the distance
 */
const distanceTo = (a: Point, b: Point, x: number, y: number): number => {
	const dx = b[0] - a[0];
	const dy = b[1] - a[1];
	const length = dx * dx + dy * dy;
	const t =
		length === 0
			? 0
			: Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / length));
	return Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy));
};

/**
 * The edges of a polygon.
 * @param points - the polygon
 * @returns its edges, as pairs of points
 */
const edgesOf = (points: Point[]): [Point, Point][] => {
	return points.map((point, i) => {
		return [point, points[(i + 1) % points.length]];
	});
};

// `box` and `after`, in the skeleton's space (y up), and for the skeleton of
// meshes the edge their two triangles share, which the canvas shows
const BOX: Point[] = [
	[50, 0],
	[90, 0],
	[90, 40],
	[50, 40],
];
const AFTER: Point[] = [
	[100, 0],
	[140, 0],
	[140, 40],
	[100, 40],
];
const OUTLINES = [...edgesOf(BOX), ...edgesOf(AFTER)];
const MESH_SEAMS: [Point, Point][] = [
	[BOX[0], BOX[2]],
	[AFTER[0], AFTER[2]],
];

/**
 * A random polygon around `box`, in the skeleton's space.
 * @param random - the random sequence
 * @param shape - "convex", "concave" (edges that do not cross, mostly) or "crossing"
 * @returns the polygon
 */
const polygonOf = (random: () => number, shape: string): Point[] => {
	const count = 3 + Math.floor(random() * 6);
	let points: Point[] = [];
	if (shape === "crossing") {
		// points in no order: their edges cross more often than not
		for (let i = 0; i <= count; i++) {
			points.push([35 + random() * 70, -15 + random() * 70]);
		}
	} else {
		// points in order of their angle around a centre
		const cx = 55 + random() * 30;
		const cy = 5 + random() * 30;
		const angles: number[] = [];
		for (let i = 0; i < count; i++) {
			angles.push(random() * Math.PI * 2);
		}
		angles.sort((a, b) => {
			return a - b;
		});
		points = angles.map((angle) => {
			const radius = 6 + random() * 34;
			return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius];
		});
		if (shape === "convex") {
			points = hullOf(points);
		}
	}
	// either way round
	if (random() < 0.5) {
		points.reverse();
	}
	return points;
};

/**
 * The pixels of two pictures that differ, counting those only whose four
 * neighbours differ too: a part of the skeleton kept by one and cut by the
 * other, and not an edge drawn a little differently, or a seam.
 * @param a - one picture, a number per pixel
 * @param b - the other
 * @returns how many
 */
const areaOff = (a: Uint8Array, b: Uint8Array): number => {
	let count = 0;
	for (let y = 1; y < HEIGHT - 1; y++) {
		for (let x = 1; x < WIDTH - 1; x++) {
			const i = y * WIDTH + x;
			if (
				a[i] !== b[i] &&
				a[i - 1] !== b[i - 1] &&
				a[i + 1] !== b[i + 1] &&
				a[i - WIDTH] !== b[i - WIDTH] &&
				a[i + WIDTH] !== b[i + WIDTH]
			) {
				count++;
			}
		}
	}
	return count;
};

let app: Application;
let spines: Spine[] = [];

describe("Spine on Canvas: clipping, against the runtime's SkeletonClipping", () => {
	beforeAll(async () => {
		app = await boot(video.CANVAS, 320, 440, [
			"clip-region.json",
			"clip-mesh.json",
		]);
	});

	afterEach(() => {
		for (const spine of spines) {
			app.world.removeChildNow(spine);
		}
		spines = [];
	});

	/**
	 * One part of the frame just drawn.
	 * @param dy - how far below "ours" it is
	 * @returns the red channel of each of its pixels
	 */
	const read = (dy: number): Uint8Array => {
		const canvas = app.renderer.getCanvas();
		const context = canvas.getContext("2d") as CanvasRenderingContext2D;
		const { data } = context.getImageData(LEFT, TOP + dy, WIDTH, HEIGHT);
		const red = new Uint8Array(WIDTH * HEIGHT);
		for (let i = 0; i < red.length; i++) {
			red[i] = data[i * 4];
		}
		return red;
	};

	/**
	 * Add the two Spine objects to compare: "ours", and "theirs" below it.
	 * @param jsonFile - the skeleton of both
	 * @returns the clipping attachment of each, which is its own
	 */
	const pair = (jsonFile: string): ClippingAttachment[] => {
		const ours = new Spine(100, 120, { atlasFile: "box.atlas", jsonFile });
		const theirs = new Spine(100, 120 + BELOW, {
			atlasFile: "box.atlas",
			jsonFile,
		});
		// the runtime's renderer in place of the plugin's
		const official = new SkeletonRenderer(
			app.renderer.getContext() as CanvasRenderingContext2D,
		);
		official.triangleRendering = true;
		(theirs as unknown as { skeletonRenderer: unknown }).skeletonRenderer = {
			draw: (_renderer: unknown, skeleton: Skeleton) => {
				official.draw(skeleton);
			},
		};
		spines = [ours, theirs];
		app.world.addChild(ours);
		app.world.addChild(theirs);
		// an object is drawn from the update after the one that finds it
		// in view
		app.world.update(16);
		app.world.update(16);
		return spines.map((spine) => {
			return spine.findSlot("clip").pose.attachment as ClippingAttachment;
		});
	};

	/**
	 * Draw a frame with the given clip polygon on both objects.
	 * @param clips - the clipping attachment of each
	 * @param points - the polygon
	 * @param convex - whether it is marked convex
	 * @param inverse - whether it is an inverse clip
	 * @param open - whether it has no end slot
	 * @returns the picture of ours, and of theirs
	 */
	const drawn = (
		clips: ClippingAttachment[],
		points: Point[],
		convex = false,
		inverse = false,
		open = false,
	): [Uint8Array, Uint8Array] => {
		for (const clip of clips) {
			clip.vertices = points.flat();
			clip.worldVerticesLength = points.length * 2;
			clip.convex = convex;
			clip.inverse = inverse;
			if (open) {
				clip.endSlot = null;
			}
		}
		app.world.update(16);
		app.isDirty = true;
		app.draw();
		return [read(0), read(BELOW)];
	};

	/**
	 * A picture as lit and unlit pixels.
	 * @param red - the red channel of each pixel
	 * @returns 1 for a lit pixel, 0 for an unlit one
	 */
	const lit = (red: Uint8Array): Uint8Array => {
		return red.map((v) => {
			return v > 127 ? 1 : 0;
		});
	};

	for (const [attachments, jsonFile] of [
		["regions", "clip-region.json"],
		["meshes", "clip-mesh.json"],
	] as const) {
		for (const [kind, shape, convex, inverse, open] of [
			["a convex polygon", "convex", false, false, false],
			["a concave polygon", "concave", false, false, false],
			["a concave polygon marked convex", "concave", true, false, false],
			["a convex polygon, inverse", "convex", false, true, false],
			["a concave polygon, inverse", "concave", false, true, false],
			["a concave polygon with no end slot", "concave", false, false, true],
			["a polygon whose edges cross", "crossing", false, false, false],
			["a polygon whose edges cross, inverse", "crossing", false, true, false],
		] as const) {
			it(`${attachments}: ${kind}`, () => {
				const clips = pair(jsonFile);
				const random = sequence(kind.length * 7919 + jsonFile.length);

				let simple = 0;
				for (let n = 0; n < COUNT; n++) {
					const points = polygonOf(random, shape);
					const [a, b] = drawn(clips, points, convex, inverse, open);
					const polygon = JSON.stringify(
						points.map((point) => {
							return point.map((v) => {
								return Math.round(v * 10) / 10;
							});
						}),
					);

					// the same part of the skeleton is kept by both
					expect(areaOff(lit(a), lit(b)), `against theirs: ${polygon}`).toBe(0);

					// and it is the part expected, to the pixel, away from
					// the edges: those are drawn smoothed
					const hull = convex || inverse;
					if (!hull && !isSimple(points)) {
						continue;
					}
					simple++;
					const shapeKept = hull ? hullOf(points) : points;
					const edges = [
						...edgesOf(shapeKept),
						...OUTLINES,
						...(attachments === "meshes" ? MESH_SEAMS : []),
					];
					let wrong = 0;
					for (let y = 0; y < HEIGHT; y++) {
						for (let x = 0; x < WIDTH; x++) {
							// the pixel's centre, in the skeleton's space: x
							// from 100 on screen, y up from 120
							const px = LEFT + x + 0.5 - 100;
							const py = 120 - (TOP + y + 0.5);
							if (
								edges.some(([from, to]) => {
									return distanceTo(from, to, px, py) < 1.5;
								})
							) {
								continue;
							}
							const inBox = isInside(BOX, px, py);
							const inAfter = isInside(AFTER, px, py);
							const inside = isInside(shapeKept, px, py);
							const kept = inverse ? !inside : inside;
							const lit = (inBox && kept) || (inAfter && (open ? kept : true));
							if (a[y * WIDTH + x] !== (lit ? 255 : 0)) {
								wrong++;
							}
						}
					}
					expect(wrong, `against the expected picture: ${polygon}`).toBe(0);
				}
				// the polygons made are of the kind the test is named after
				// (a hull is expected whatever the polygon)
				if (convex || inverse) {
					expect(simple).toBe(COUNT);
				} else if (shape === "crossing") {
					expect(simple).toBeLessThan(COUNT / 2);
				} else {
					expect(simple).toBeGreaterThan(COUNT / 2);
				}
			});
		}

		// What the random polygons never are: these are the shapes the
		// runtime's clipper has had fixes for.
		it(`${attachments}: polygons with repeated, aligned or missing points`, () => {
			const clips = pair(jsonFile);
			for (const points of [
				// a vertex twice
				[
					[50, -10],
					[70, -10],
					[70, -10],
					[70, 50],
					[50, 50],
				],
				// three vertices in a line
				[
					[50, -10],
					[60, -10],
					[70, -10],
					[70, 50],
					[50, 50],
				],
				// an edge gone over twice, out and back
				[
					[50, -10],
					[70, -10],
					[70, 50],
					[85, 20],
					[70, 50],
					[50, 50],
				],
				// two edges on the same line
				[
					[50, 0],
					[80, 0],
					[60, 0],
					[60, 40],
					[50, 40],
				],
				// every vertex on one line
				[
					[50, 10],
					[60, 20],
					[70, 30],
				],
				// one point, and none
				[[60, 20]],
				[],
			] as Point[][]) {
				for (const [convex, inverse] of [
					[false, false],
					[true, false],
					[false, true],
				]) {
					const [a, b] = drawn(clips, points, convex, inverse);
					expect(
						areaOff(lit(a), lit(b)),
						`${JSON.stringify(points)} convex ${convex} inverse ${inverse}`,
					).toBe(0);
				}
			}
		});
	}
});
