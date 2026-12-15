import {
	Application,
	Box3d,
	boot,
	Camera3d,
	Capsule3d,
	Color,
	Container,
	ConvexHull3d,
	collision,
	Matrix3d,
	Mesh,
	plugin,
	Renderable,
	Sphere,
	TriangleMesh3d,
	video,
} from "melonjs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DebugPanelPlugin } from "../src/index.js";

/**
 * The hitbox overlay in a 3D scene.
 *
 * Under a `Camera3d` the renderer is mid-perspective-projection, so the flat
 * `renderer.stroke(shape)` the 2D overlay uses draws nothing viewable — a box
 * has to be projected corner by corner and stroked against a screen ortho.
 * Only the mesh GEOMETRY box did that, which left two holes:
 *
 * - a `Mesh` returned straight after its green box and never drew the
 *   collision shapes, so a 3D body was invisible in the overlay;
 * - a `GLTFModel` is a `Container`, not a `Mesh`, so it fell through to the
 *   2D path and drew nothing at all.
 */

/** the 12 edges of a box — what one wireframe costs in `strokeLine` calls */
const BOX_EDGE_COUNT = 12;

/** the overlay's colours by name, as a stroke is drawn in them */
const COLOR_NAMES = new Map(
	["green", "red", "orange", "blue"].map((name) => {
		return [new Color().copy(name).toHex(), name];
	}),
);

/**
 * A renderer double that records the overlay's drawing calls. The overlay is
 * pure geometry, so the test asserts WHAT was asked for rather than pixels.
 * @returns the double plus the recorded calls
 */
function recorder() {
	const lines = [];
	const strokes = [];
	const rects = [];
	const roundRects = [];
	const projections = [];
	// the order of the saves, projection switches and flushes
	const state = { flushes: 0, order: [] };
	let color = null;
	const base = {
		projectionMatrix: new Matrix3d(),
		currentTransform: new Matrix3d(),
		lineWidth: 1,
		setColor(value) {
			// a copy, by name, as the renderer takes one: the overlay reuses
			// its colours
			const hex = new Color().copy(value).toHex();
			color = COLOR_NAMES.get(hex) ?? hex;
		},
		setProjection(matrix) {
			this.projectionMatrix.copy(matrix);
			projections.push(matrix.clone());
			state.order.push("projection");
		},
		save() {
			state.order.push("save");
		},
		restore() {
			state.order.push("restore");
		},
		flush() {
			state.flushes++;
			state.order.push("flush");
		},
		stroke(shape) {
			strokes.push({ color, type: shape.type });
		},
		strokeLine(x0, y0, x1, y1) {
			lines.push({ color, x0, y0, x1, y1 });
		},
		strokeRect(x, y, w, h) {
			rects.push({ color, x, y, w, h });
		},
		strokeRoundRect(x, y, w, h, radius) {
			roundRects.push({ color, x, y, w, h, radius });
		},
	};
	// `postDraw` runs the renderable's whole teardown, not just the overlay, so
	// anything the double does not care about answers with a no-op rather than
	// being listed here — the test is about the geometry, not the state calls
	const renderer = new Proxy(base, {
		get(target, key) {
			if (key in target) {
				return target[key];
			}
			return () => {};
		},
	});

	return { renderer, lines, strokes, rects, roundRects, projections, state };
}

/** a sensor body definition carrying a single Box3d */
const box3dBody = () => {
	return {
		type: "static",
		shapes: [new Box3d(0, 0, 0, 40, 50, 60)],
		collisionType: collision.types.ENEMY_OBJECT,
		collisionMask: collision.types.ALL_OBJECT,
		isSensor: true,
	};
};

describe("DebugPanelPlugin hitbox overlay in 3D", () => {
	let panel;
	let app;

	beforeAll(async () => {
		await boot();
		app = new Application(320, 240, {
			parent: "screen",
			renderer: video.AUTO,
			cameraClass: Camera3d,
		});
		await app.init();
		plugin.register(DebugPanelPlugin, "debugPanel");
		panel = plugin.cache.debugPanel;
	});

	beforeEach(() => {
		panel.options.hitbox = true;
		panel.options.velocity = false;
		app.world.reset();
	});

	/**
	 * Put a renderable in the world so it resolves `parentApp` (for the camera
	 * and the physics adapter), and register its body.
	 * @param child - the renderable to add
	 * @returns the same renderable
	 */
	const place = (child) => {
		child.isKinematic = false;
		app.world.addChild(child, 400);
		child.pos.set(0, 0, 400);
		return child;
	};

	const mesh = () => {
		return new Mesh(0, 0, {
			vertices: new Float32Array([-8, -8, 0, 8, -8, 0, 0, 8, 0]),
			width: 16,
			height: 16,
		});
	};

	/**
	 * Draw a renderable's overlay as a frame does: its lines are collected as
	 * it draws, and stroked once the camera is done with the world.
	 * @param child - the renderable drawn
	 * @param renderer - the renderer double
	 */
	const outline = (child, renderer) => {
		child.postDraw(renderer);
		app.viewport.postDraw(renderer);
	};

	it("draws a mesh's collision shape, not just its geometry box", () => {
		const subject = mesh();
		subject.bodyDef = box3dBody();
		place(subject);
		const { renderer, lines } = recorder();

		outline(subject, renderer);

		// green is the geometry box, red is what it collides as — the red one
		// was never drawn, because the mesh path returned first
		const red = lines.filter((line) => {
			return line.color === "red";
		});
		const green = lines.filter((line) => {
			return line.color === "green";
		});
		expect(green).toHaveLength(BOX_EDGE_COUNT);
		expect(red).toHaveLength(BOX_EDGE_COUNT);
	});

	it("draws the shapes of a CONTAINER that is not a Mesh", () => {
		// the `GLTFModel` shape: a container carrying the body, which used to
		// fall through to the 2D path and render nothing
		const model = new Container(0, 0, Infinity, Infinity);
		model.bodyDef = box3dBody();
		place(model);
		const { renderer, lines, strokes } = recorder();

		outline(model, renderer);

		expect(
			lines.filter((line) => {
				return line.color === "red";
			}),
		).toHaveLength(BOX_EDGE_COUNT);
		// and NOT via the flat 2D path, which cannot project
		expect(strokes).toHaveLength(0);
	});

	it("draws a Box3d at its real depth, not as a flat rectangle", () => {
		const subject = mesh();
		subject.bodyDef = box3dBody();
		place(subject);
		const { renderer, lines } = recorder();

		outline(subject, renderer);

		// A flat box projects its two faces to identical screen points, so
		// every connecting edge would have zero length. A box with depth
		// projects them apart.
		const red = lines.filter((line) => {
			return line.color === "red";
		});
		const withLength = red.filter((line) => {
			return line.x0 !== line.x1 || line.y0 !== line.y1;
		});
		expect(withLength).toHaveLength(BOX_EDGE_COUNT);
	});

	it("draws a Sphere as three rings, each a whole circle round its centre", () => {
		const subject = mesh();
		subject.bodyDef = {
			type: "static",
			shapes: [new Sphere(0, 0, 0, 20)],
			isSensor: true,
		};
		place(subject);
		const { renderer, lines, strokes } = recorder();

		outline(subject, renderer);

		const red = lines.filter((line) => {
			return line.color === "red";
		});
		// 24 segments a ring, three rings
		expect(red).toHaveLength(24 * 3);
		expect(strokes).toHaveLength(0);
		for (let ring = 0; ring < 3; ring++) {
			const loop = red.slice(ring * 24, ring * 24 + 24);
			// connected: each segment starts where the one before ended
			for (let i = 1; i < loop.length; i++) {
				expect(loop[i].x0).toBeCloseTo(loop[i - 1].x1, 6);
				expect(loop[i].y0).toBeCloseTo(loop[i - 1].y1, 6);
			}
			// and closed: all the way round, back to where it started
			expect(loop[23].x1).toBeCloseTo(loop[0].x0, 4);
			expect(loop[23].y1).toBeCloseTo(loop[0].y0, 4);
		}
		// the ring that faces the camera is a circle: as wide as it is tall
		const front = red.slice(0, 24);
		const xs = front.flatMap((line) => {
			return [line.x0, line.x1];
		});
		const ys = front.flatMap((line) => {
			return [line.y0, line.y1];
		});
		const width = Math.max(...xs) - Math.min(...xs);
		const height = Math.max(...ys) - Math.min(...ys);
		expect(width).toBeGreaterThan(0);
		expect(width).toBeCloseTo(height, 3);
	});

	it("draws a Capsule3d as a capsule: two end rings and two upright outlines", () => {
		// melonJS 20.19 keeps a capsule as itself on the built-in physics. It
		// has no `halfExtents`, so without a case of its own it was drawn as
		// its flat XY footprint at the renderable's depth
		const subject = mesh();
		subject.bodyDef = {
			type: "static",
			shapes: [new Capsule3d(0, 0, 0, 10, 60)],
			isSensor: true,
		};
		place(subject);
		const { renderer, lines, strokes } = recorder();

		outline(subject, renderer);

		const red = lines.filter((line) => {
			return line.color === "red";
		});
		// 24 segments a loop, and one more closing each upright outline
		expect(red).toHaveLength(24 * 4 + 2);
		expect(strokes).toHaveLength(0);
		// every loop is a closed, connected line: each segment starts where
		// the one before ended, and the outline's two straight sides are
		// longer than any step round its ends
		const lengths = red.map((line) => {
			return Math.hypot(line.x1 - line.x0, line.y1 - line.y0);
		});
		const longest = Math.max(...lengths);
		const sides = lengths.filter((length) => {
			return length > longest * 0.9;
		});
		// the two outlines are seen from the front and from the side: at
		// least the front one's two straight sides stand out
		expect(sides.length).toBeGreaterThanOrEqual(2);
		// and it has a real height on screen: taller than it is wide
		const xs = red.flatMap((line) => {
			return [line.x0, line.x1];
		});
		const ys = red.flatMap((line) => {
			return [line.y0, line.y1];
		});
		const width = Math.max(...xs) - Math.min(...xs);
		const height = Math.max(...ys) - Math.min(...ys);
		expect(height).toBeGreaterThan(width * 2);
	});

	it("draws a TriangleMesh3d as its own triangles, each edge once", () => {
		// melonJS 20.19 keeps a mesh as a body shape of its own on the
		// built-in physics: a character walks on its triangles, so the
		// overlay shows them, not the box around them
		const subject = mesh();
		subject.bodyDef = {
			type: "static",
			// two triangles sharing an edge: a tilted quad, a ramp
			shapes: [
				new TriangleMesh3d(
					[-40, 20, -30, 40, -20, -30, 40, -20, 30, -40, 20, 30],
					[0, 1, 2, 0, 2, 3],
				),
			],
		};
		place(subject);
		const { renderer, lines, strokes } = recorder();

		outline(subject, renderer);

		const red = lines.filter((line) => {
			return line.color === "red";
		});
		// four sides and the one diagonal, drawn once though two triangles
		// share it; a box would have been twelve
		expect(red).toHaveLength(5);
		expect(strokes).toHaveLength(0);
		// it is tilted on screen: its four corners are not a level rectangle
		const ys = new Set(
			red.flatMap((line) => {
				return [Math.round(line.y0), Math.round(line.y1)];
			}),
		);
		expect(ys.size).toBeGreaterThan(2);
	});

	describe.each([
		{
			name: "a Capsule3d",
			at: (x, y, z) => {
				return new Capsule3d(x, y, z, 10, 60);
			},
		},
		{
			name: "a TriangleMesh3d",
			at: (x, y, z) => {
				// a ramp, as above
				return new TriangleMesh3d(
					[-40, 20, -30, 40, -20, -30, 40, -20, 30, -40, 20, 30],
					[0, 1, 2, 0, 2, 3],
				).shift(x, y, z);
			},
		},
	])("$name off its body's origin", ({ at }) => {
		/** the red lines of a body carrying the shape at an offset */
		const drawn = (x, y, z) => {
			app.world.reset();
			const subject = mesh();
			subject.bodyDef = { type: "static", shapes: [at(x, y, z)] };
			place(subject);
			const { renderer, lines } = recorder();
			outline(subject, renderer);
			return lines.filter((line) => {
				return line.color === "red";
			});
		};
		/** how far each end of each line moved from one drawing to another */
		const moved = (from, to) => {
			expect(to).toHaveLength(from.length);
			const dx = [];
			const dy = [];
			from.forEach((line, i) => {
				dx.push(to[i].x0 - line.x0, to[i].x1 - line.x1);
				dy.push(to[i].y0 - line.y0, to[i].y1 - line.y1);
			});
			return { dx, dy };
		};
		const span = (lines, a, b) => {
			const values = lines.flatMap((line) => {
				return [line[a], line[b]];
			});
			return Math.max(...values) - Math.min(...values);
		};

		it("is drawn where the shape is, across and down the screen", () => {
			const centred = drawn(0, 0, 0);
			expect(centred.length).toBeGreaterThan(0);

			// to the right: every point of it by the same amount, none up
			// or down
			const right = moved(centred, drawn(20, 0, 0));
			expect(Math.min(...right.dx)).toBeGreaterThan(1);
			expect(Math.max(...right.dx) - Math.min(...right.dx)).toBeLessThan(
				Math.min(...right.dx),
			);
			for (const d of right.dy) {
				expect(d).toBeCloseTo(0, 3);
			}

			// down (Y grows downward): the same, the other way about
			const down = moved(centred, drawn(0, 20, 0));
			expect(Math.min(...down.dy)).toBeGreaterThan(1);
			for (const d of down.dx) {
				expect(d).toBeCloseTo(0, 3);
			}
		});

		it("is drawn at the shape's depth: smaller further away", () => {
			const centred = drawn(0, 0, 0);
			// the body is 400 from the camera: its shape 400 further is
			// half the size on screen
			const far = drawn(0, 0, 400);
			expect(far).toHaveLength(centred.length);
			expect(span(far, "x0", "x1")).toBeLessThan(
				span(centred, "x0", "x1") * 0.75,
			);
			expect(span(far, "y0", "y1")).toBeLessThan(
				span(centred, "y0", "y1") * 0.75,
			);
			expect(span(far, "x0", "x1")).toBeGreaterThan(
				span(centred, "x0", "x1") * 0.25,
			);
		});
	});

	describe("a shape partly behind the camera", () => {
		// the camera is at the origin looking along +z, and the body 400 in
		// front of it: a shape 400 nearer than its body is around the camera
		/** the red lines of a body carrying one shape, and what drawing it did */
		const drawn = (shape) => {
			app.world.reset();
			const subject = mesh();
			subject.bodyDef = { type: "static", shapes: [shape] };
			place(subject);
			const { renderer, lines, strokes, rects } = recorder();
			expect(() => {
				outline(subject, renderer);
			}).not.toThrow();
			const red = lines.filter((line) => {
				return line.color === "red";
			});
			for (const line of red) {
				// a point at or behind the camera has no place on screen: a
				// line to one would come out mirrored, or not a number
				for (const value of [line.x0, line.y0, line.x1, line.y1]) {
					expect(Number.isFinite(value)).toBe(true);
				}
			}
			return { red, strokes, rects };
		};

		it("a Capsule3d: only the loops wholly in front of it are drawn", () => {
			// its axis 2 in front of the camera, its radius 10: the two end
			// rings and the outline in depth pass behind it, and the outline
			// across the screen, flat at that depth, does not
			const around = drawn(new Capsule3d(0, 0, -398, 10, 60));
			// one loop: 24 segments and the one that closes it
			expect(around.red).toHaveLength(25);
			// and that loop is closed: it ends where it began
			const first = around.red[0];
			const last = around.red.at(-1);
			expect(last.x1).toBeCloseTo(first.x0, 6);
			expect(last.y1).toBeCloseTo(first.y0, 6);
			// never as the flat rectangle or the box it was drawn as before
			expect(around.strokes).toHaveLength(0);
			expect(around.rects).toHaveLength(0);

			// wholly behind the camera: nothing of it
			expect(drawn(new Capsule3d(0, 0, -450, 10, 60)).red).toHaveLength(0);
			// and wholly in front, all four loops, as ever
			expect(drawn(new Capsule3d(0, 0, -300, 10, 60)).red).toHaveLength(
				24 * 4 + 2,
			);
		});

		it("a TriangleMesh3d: only the edges with both ends in front of it are drawn", () => {
			// the ramp above, 60 deep: its near side 30 behind the camera and
			// its far side 30 in front
			const ramp = (z) => {
				return new TriangleMesh3d(
					[-40, 20, -30, 40, -20, -30, 40, -20, 30, -40, 20, 30],
					[0, 1, 2, 0, 2, 3],
				).shift(0, 0, z);
			};
			const around = drawn(ramp(-400));
			// of its five edges, the far side alone: the two sides and the
			// diagonal run back through the camera
			expect(around.red).toHaveLength(1);
			// that side runs across the screen, from one end of the ramp to
			// the other
			const [far] = around.red;
			expect(Math.abs(far.x1 - far.x0)).toBeGreaterThan(10);
			// drawn as its triangles still, not handed on to the box
			expect(around.strokes).toHaveLength(0);

			// wholly behind the camera: nothing of it
			expect(drawn(ramp(-500)).red).toHaveLength(0);
			// and wholly in front, all five
			expect(drawn(ramp(-300)).red).toHaveLength(5);
		});
	});

	it("draws a mesh of too many triangles as the box around it", () => {
		const vertices = [];
		const indices = [];
		// a strip of 4000 triangles: more than 6000 edges
		for (let i = 0; i <= 2001; i++) {
			vertices.push(i * 0.05 - 50, 0, -10, i * 0.05 - 50, 0, 10);
		}
		for (let i = 0; i < 2000; i++) {
			const a = i * 2;
			indices.push(a, a + 2, a + 3, a, a + 3, a + 1);
		}
		const subject = mesh();
		subject.bodyDef = {
			type: "static",
			shapes: [new TriangleMesh3d(vertices, indices)],
		};
		place(subject);
		const { renderer, lines } = recorder();

		outline(subject, renderer);

		expect(
			lines.filter((line) => {
				return line.color === "red";
			}),
		).toHaveLength(BOX_EDGE_COUNT);
	});

	it("draws any other shape with depth as the box around it, at its depth", () => {
		// a hull or a triangle mesh, as a 3D physics adapter reports them
		// (the built-in reports its stand-in Box3d instead)
		const subject = mesh();
		subject.bodyDef = box3dBody();
		place(subject);
		const hull = new ConvexHull3d([
			-20, -25, -30, 20, -25, -30, 0, 25, -30, 0, 0, 30,
		]);
		const adapter = app.world.adapter;
		const getBodyShapes = adapter.getBodyShapes;
		adapter.getBodyShapes = () => {
			return [hull];
		};
		const { renderer, lines, strokes } = recorder();
		try {
			outline(subject, renderer);
		} finally {
			adapter.getBodyShapes = getBodyShapes;
		}

		const red = lines.filter((line) => {
			return line.color === "red";
		});
		expect(red).toHaveLength(BOX_EDGE_COUNT);
		// with a depth: the edges joining its two faces have a length
		expect(
			red.filter((line) => {
				return line.x0 !== line.x1 || line.y0 !== line.y1;
			}),
		).toHaveLength(BOX_EDGE_COUNT);
		expect(strokes).toHaveLength(0);
	});

	it("draws nothing extra when the overlay is off", () => {
		const subject = mesh();
		subject.bodyDef = box3dBody();
		place(subject);
		panel.options.hitbox = false;
		const { renderer, lines, strokes } = recorder();

		outline(subject, renderer);

		expect(lines).toHaveLength(0);
		expect(strokes).toHaveLength(0);
	});

	it("leaves a body-less mesh to its geometry box alone", () => {
		const subject = place(mesh());
		const { renderer, lines } = recorder();

		outline(subject, renderer);

		expect(
			lines.filter((line) => {
				return line.color === "green";
			}),
		).toHaveLength(BOX_EDGE_COUNT);
		expect(
			lines.filter((line) => {
				return line.color === "red";
			}),
		).toHaveLength(0);
	});

	describe("one pass a frame, whatever the shapes", () => {
		/** n meshes in a row, each with a Box3d body */
		const row = (n) => {
			const subjects = [];
			for (let i = 0; i < n; i++) {
				const subject = mesh();
				subject.bodyDef = box3dBody();
				place(subject);
				subject.pos.set(i * 30 - 150, 0, 400);
				subjects.push(subject);
			}
			return subjects;
		};

		it("strokes every line once the camera is done, not before", () => {
			const [subject] = row(1);
			const { renderer, lines } = recorder();
			subject.postDraw(renderer);
			expect(lines).toHaveLength(0);
			app.viewport.postDraw(renderer);
			expect(lines).toHaveLength(BOX_EDGE_COUNT * 2);
		});

		it("switches to the screen projection once, and flushes once", () => {
			const subjects = row(10);
			const { renderer, lines, projections, state } = recorder();
			const before = renderer.projectionMatrix.clone();
			// (a frame resets them, and this one is drawn by hand)
			panel.counters.reset();
			for (const subject of subjects) {
				subject.postDraw(renderer);
			}
			app.viewport.postDraw(renderer);
			// a green box and a red one each
			expect(lines).toHaveLength(10 * BOX_EDGE_COUNT * 2);
			expect(panel.counters.get("shapes")).toBe(20);
			// the screen ortho, then the projection it found
			expect(projections).toHaveLength(2);
			expect(projections[0].val[0]).toBeCloseTo(2 / app.viewport.width, 9);
			expect(projections[1].equals(before)).toBe(true);
			expect(renderer.projectionMatrix.equals(before)).toBe(true);
			expect(state.flushes).toBe(1);
			// flushed under the screen ortho, before the projection goes back:
			// a renderer that does not flush on its own as the projection
			// changes would draw the lines through the perspective instead
			// all of it within a save, so nothing it set outlives it
			expect(state.order.slice(-5)).toEqual([
				"save",
				"projection",
				"flush",
				"projection",
				"restore",
			]);
		});

		it("strokes each colour in one run: green boxes, then red shapes", () => {
			const subjects = row(3);
			const { renderer, lines } = recorder();
			for (const subject of subjects) {
				subject.postDraw(renderer);
			}
			app.viewport.postDraw(renderer);
			const colors = lines.map((line) => {
				return line.color;
			});
			const green = BOX_EDGE_COUNT * 3;
			expect(colors.slice(0, green)).toEqual(Array(green).fill("green"));
			expect(colors.slice(green)).toEqual(Array(green).fill("red"));
		});

		it("draws the same lines as one shape at a time did", () => {
			// one subject alone, then the same among others: its lines are
			// where they were, whatever else the frame holds
			const [alone] = row(1);
			const first = recorder();
			outline(alone, first.renderer);
			app.world.reset();
			const subjects = row(4);
			const second = recorder();
			for (const subject of subjects) {
				subject.postDraw(second.renderer);
			}
			app.viewport.postDraw(second.renderer);
			const pick = (lines, color, count) => {
				return lines
					.filter((line) => {
						return line.color === color;
					})
					.slice(0, count);
			};
			expect(pick(second.lines, "green", BOX_EDGE_COUNT)).toEqual(
				pick(first.lines, "green", BOX_EDGE_COUNT),
			);
			expect(pick(second.lines, "red", BOX_EDGE_COUNT)).toEqual(
				pick(first.lines, "red", BOX_EDGE_COUNT),
			);
		});

		it("starts every frame afresh", () => {
			const subjects = row(3);
			const frame = () => {
				const { renderer, lines } = recorder();
				for (const subject of subjects) {
					subject.postDraw(renderer);
				}
				app.viewport.postDraw(renderer);
				return lines;
			};
			const first = frame();
			const second = frame();
			expect(second).toHaveLength(first.length);
			expect(second).toEqual(first);
		});

		it("grows to fit a frame of many lines", () => {
			// far past the lines it starts with room for
			const subjects = row(40);
			const { renderer, lines } = recorder();
			for (const subject of subjects) {
				subject.postDraw(renderer);
			}
			app.viewport.postDraw(renderer);
			expect(lines).toHaveLength(40 * BOX_EDGE_COUNT * 2);
			for (const line of lines) {
				for (const value of [line.x0, line.y0, line.x1, line.y1]) {
					expect(Number.isFinite(value)).toBe(true);
				}
			}
			// and the first and last boxes are where they are when drawn
			// alone: growing kept what was there, and added after it
			const alone = (index) => {
				app.world.reset();
				const subject = mesh();
				subject.bodyDef = box3dBody();
				place(subject);
				subject.pos.set(index * 30 - 150, 0, 400);
				const { renderer: r, lines: drawn } = recorder();
				outline(subject, r);
				return drawn;
			};
			const green = (all) => {
				return all.filter((line) => {
					return line.color === "green";
				});
			};
			const red = (all) => {
				return all.filter((line) => {
					return line.color === "red";
				});
			};
			const first = alone(0);
			const last = alone(39);
			expect(green(lines).slice(0, BOX_EDGE_COUNT)).toEqual(green(first));
			expect(red(lines).slice(0, BOX_EDGE_COUNT)).toEqual(red(first));
			expect(green(lines).slice(-BOX_EDGE_COUNT)).toEqual(green(last));
			expect(red(lines).slice(-BOX_EDGE_COUNT)).toEqual(red(last));
		});

		it("leaves to another camera nothing to draw, and nothing for later", () => {
			// a minimap: its view of the world is not the one the lines were
			// projected through, so it drops them rather than drawing them
			const [subject] = row(1);
			const minimap = new Camera3d(0, 0, 80, 60);
			const { renderer, lines } = recorder();
			subject.postDraw(renderer);
			minimap.postDraw(renderer);
			expect(lines).toHaveLength(0);
			app.viewport.postDraw(renderer);
			expect(lines).toHaveLength(0);
		});

		it("draws nothing once the overlay is turned off mid-frame", () => {
			const [subject] = row(1);
			const { renderer, lines } = recorder();
			panel.options.hitbox = false;
			subject.postDraw(renderer);
			app.viewport.postDraw(renderer);
			expect(lines).toHaveLength(0);
		});

		describe("on the real renderer", () => {
			/** GPU draw calls in one frame of the application */
			const drawCalls = () => {
				const gl = app.renderer.gl;
				const names = ["drawElements", "drawArrays"];
				const saved = names.map((name) => {
					return gl[name];
				});
				let calls = 0;
				for (const name of names) {
					const original = gl[name];
					gl[name] = function (...args) {
						calls++;
						return original.apply(this, args);
					};
				}
				try {
					// an update first: it is what finds the objects in view
					app.world.update(16);
					app.repaint();
					app.draw();
				} finally {
					names.forEach((name, i) => {
						gl[name] = saved[i];
					});
				}
				return calls;
			};

			it("draws a frame's outlines in one draw, however many shapes", (ctx) => {
				if (app.renderer.gl === undefined) {
					ctx.skip();
				}
				/** the draws the overlay adds to a frame of n bodies */
				const added = (n) => {
					app.world.reset();
					row(n);
					panel.options.hitbox = false;
					const off = drawCalls();
					panel.options.hitbox = true;
					const on = drawCalls();
					expect(panel.counters.get("shapes")).toBe(n * 2);
					return on - off;
				};
				const one = added(1);
				// 24 shapes cost what 2 do: all their lines go out in one draw
				// (and a flat 2D box the world container gets, as before)
				expect(added(12)).toBe(one);
				expect(one).toBeLessThanOrEqual(2);
			});

			it("lands its lines where the box is on screen", (ctx) => {
				if (app.renderer.gl === undefined) {
					ctx.skip();
				}
				const [subject] = row(1);
				subject.pos.set(0, 0, 400);
				// read before the frame is shown, so its pixels are still there
				const gl = app.renderer.gl;
				app.world.update(16);
				app.repaint();
				app.draw();
				const { width, height } = app.renderer.getCanvas();
				const pixels = new Uint8Array(width * height * 4);
				gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
				// the red outline's extent on screen (rows read bottom up)
				let minX = Infinity;
				let maxX = -Infinity;
				let minY = Infinity;
				let maxY = -Infinity;
				for (let y = 0; y < height; y++) {
					for (let x = 0; x < width; x++) {
						const o = (y * width + x) * 4;
						if (pixels[o] > 150 && pixels[o + 1] < 90 && pixels[o + 2] < 90) {
							minX = Math.min(minX, x);
							maxX = Math.max(maxX, x);
							minY = Math.min(minY, height - 1 - y);
							maxY = Math.max(maxY, height - 1 - y);
						}
					}
				}
				expect(Number.isFinite(minX)).toBe(true);
				// where the camera puts the box's corners
				const { renderer, lines } = recorder();
				outline(subject, renderer);
				const red = lines.filter((line) => {
					return line.color === "red";
				});
				const xs = red.flatMap((line) => {
					return [line.x0, line.x1];
				});
				const ys = red.flatMap((line) => {
					return [line.y0, line.y1];
				});
				expect(minX).toBeGreaterThanOrEqual(Math.floor(Math.min(...xs)) - 1);
				expect(maxX).toBeLessThanOrEqual(Math.ceil(Math.max(...xs)) + 1);
				expect(minY).toBeGreaterThanOrEqual(Math.floor(Math.min(...ys)) - 1);
				expect(maxY).toBeLessThanOrEqual(Math.ceil(Math.max(...ys)) + 1);
				// and spans it, not just a corner of it
				expect(maxX - minX).toBeGreaterThan(
					(Math.max(...xs) - Math.min(...xs)) * 0.9,
				);
			});
		});
	});
});

describe("DebugPanelPlugin hitbox overlay in 2D", () => {
	// The 3D branch is entered on the CAMERA, not on the renderable, so a 2D
	// game must be completely unaffected by it: under a `Camera2d` a mesh
	// self-projects and everything falls through to the flat overlay, which is
	// the path the great majority of games are on.
	let panel;
	let app;

	beforeAll(async () => {
		await boot();
		app = new Application(320, 240, {
			parent: "screen",
			renderer: video.AUTO,
		});
		await app.init();
		panel = plugin.cache.debugPanel;
	});

	beforeEach(() => {
		panel.options.hitbox = true;
		app.world.reset();
	});

	it("strokes a Box3d body without leaning on the engine dispatcher", () => {
		// `Renderer#stroke` only learned `Box3d` in melonJS 20.5 and threw
		// `Invalid geometry` before that. The plugin supports older engines, so
		// the 2D path draws the footprint itself.
		const subject = new Renderable(0, 0, 32, 48);
		subject.isKinematic = false;
		subject.bodyDef = {
			type: "static",
			shapes: [new Box3d(0, 0, 0, 40, 50, 60)],
			collisionType: collision.types.ENEMY_OBJECT,
			collisionMask: collision.types.ALL_OBJECT,
			isSensor: true,
		};
		app.world.addChild(subject);
		const { renderer, strokes, rects } = recorder();

		expect(() => {
			return subject.postDraw(renderer);
		}).not.toThrow();

		// the footprint went out as a plain rect, never through `stroke(shape)`
		expect(rects.length).toBeGreaterThan(0);
		expect(
			strokes.some((entry) => {
				return entry.type === "Box3d";
			}),
		).toBe(false);
	});

	it("strokes a Capsule3d body as its rounded outline, itself", () => {
		const subject = new Renderable(0, 0, 32, 48);
		subject.isKinematic = false;
		subject.bodyDef = {
			type: "static",
			shapes: [new Capsule3d(0, 0, 0, 10, 60)],
			isSensor: true,
		};
		app.world.addChild(subject);
		const { renderer, strokes, roundRects } = recorder();

		expect(() => {
			return subject.postDraw(renderer);
		}).not.toThrow();

		// 20 wide, 60 tall, rounded by its radius; never through
		// `stroke(shape)`, which an engine before 20.19 does not know it by
		expect(roundRects).toHaveLength(1);
		expect(roundRects[0].w).toBe(20);
		expect(roundRects[0].h).toBe(60);
		expect(roundRects[0].radius).toBe(10);
		expect(
			strokes.some((entry) => {
				return entry.type === "Capsule3d";
			}),
		).toBe(false);
	});

	it("strokes a Capsule3d where it is on its body, by the size of its radius", () => {
		/** the rounded rectangles stroked for a body carrying one capsule */
		const stroked = (capsule, anchor) => {
			app.world.reset();
			const subject = new Renderable(0, 0, 32, 48);
			subject.anchorPoint.set(anchor, anchor);
			subject.isKinematic = false;
			subject.bodyDef = { type: "static", shapes: [capsule], isSensor: true };
			app.world.addChild(subject);
			const { renderer, roundRects } = recorder();
			subject.postDraw(renderer);
			return roundRects.map(({ x, y, w, h, radius }) => {
				return { x, y, w, h, radius };
			});
		};
		// On a renderable anchored at its corner, the overlay's frame is the
		// body's. About its origin: 10 either side of it, 30 above and below
		expect(stroked(new Capsule3d(0, 0, 0, 10, 60), 0)).toEqual([
			{ x: -10, y: -30, w: 20, h: 60, radius: 10 },
		]);
		// centred on (30, 40) of its body, wherever it is in depth
		expect(stroked(new Capsule3d(30, 40, 500, 10, 60), 0)).toEqual([
			{ x: 20, y: 10, w: 20, h: 60, radius: 10 },
		]);
		// a radius given negative is its size all the same
		expect(stroked(new Capsule3d(-5, 8, 0, -4, 20), 0)).toEqual([
			{ x: -9, y: -2, w: 8, h: 20, radius: 4 },
		]);
		// On one anchored at its middle (32 × 48), the frame it is drawn in
		// starts half its size before the body: the same capsule, 16 and 24
		// earlier, as the adapter reports its shapes
		expect(stroked(new Capsule3d(30, 40, 500, 10, 60), 0.5)).toEqual([
			{ x: 20 - 16, y: 10 - 24, w: 20, h: 60, radius: 10 },
		]);
	});

	it("hands a TriangleMesh3d body to the renderer, which draws the rectangle around it", () => {
		const subject = new Renderable(0, 0, 32, 48);
		subject.anchorPoint.set(0, 0);
		subject.isKinematic = false;
		const ramp = new TriangleMesh3d(
			[-40, 20, -30, 40, -20, -30, 40, -20, 30, -40, 20, 30],
			[0, 1, 2, 0, 2, 3],
		);
		subject.bodyDef = { type: "static", shapes: [ramp] };
		app.world.addChild(subject);
		const { renderer, strokes, lines, roundRects } = recorder();

		expect(() => {
			return subject.postDraw(renderer);
		}).not.toThrow();

		// once, in the colour of a collision shape, as itself: a flat view
		// has no depth to draw its triangles in
		expect(
			strokes.filter((entry) => {
				return entry.type === "TriangleMesh3d";
			}),
		).toEqual([{ color: "red", type: "TriangleMesh3d" }]);
		expect(lines).toHaveLength(0);
		expect(roundRects).toHaveLength(0);

		// and what the engine's own renderer makes of it: the rectangle
		// around it in X and Y
		const drawn = [];
		const real = app.renderer;
		const strokeRect = real.strokeRect;
		real.strokeRect = (x, y, w, h) => {
			drawn.push([x, y, w, h]);
		};
		try {
			real.stroke(ramp);
		} finally {
			real.strokeRect = strokeRect;
		}
		expect(drawn).toEqual([[-40, -20, 80, 40]]);
	});

	it("still strokes the flat bounds under a Camera2d", () => {
		const subject = new Renderable(0, 0, 32, 48);
		subject.isKinematic = false;
		app.world.addChild(subject);
		const { renderer, lines, strokes } = recorder();

		subject.postDraw(renderer);

		// the green renderable bounds, through the 2D path — and no projected
		// wireframe, because there is no 3D camera to project against
		expect(
			strokes.filter((entry) => {
				return entry.color === "green";
			}).length,
		).toBeGreaterThan(0);
		expect(lines).toHaveLength(0);
	});
});
