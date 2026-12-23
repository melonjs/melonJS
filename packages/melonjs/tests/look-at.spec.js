import { beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	Camera3d,
	Container,
	GLTFModel,
	Mesh,
	math,
	Renderable,
	Tween,
	Vector2d,
	Vector3d,
	video,
} from "../src/index.js";

/** where a point of a renderable's own space lands around its position */
const turned = (renderable, x, y) => {
	const m = renderable.currentTransform.val;
	return [m[0] * x + m[4] * y, m[1] * x + m[5] * y];
};

const expectVector = (v, [x, y, z], digits = 5) => {
	expect(v[0]).toBeCloseTo(x, digits);
	expect(v[1]).toBeCloseTo(y, digits);
	expect(v[2]).toBeCloseTo(z, digits);
};

beforeAll(async () => {
	const app = new Application(64, 64, {
		parent: "screen",
		renderer: video.CANVAS,
	});
	await app.init?.();
});

describe("math.lerpAngle", () => {
	const deg = math.degToRad;

	it("goes the shorter way round, across the half turn or the whole one", () => {
		expect(math.lerpAngle(deg(350), deg(10), 0.5)).toBeCloseTo(deg(360), 10);
		expect(math.lerpAngle(deg(10), deg(350), 0.5)).toBeCloseTo(0, 10);
		expect(math.lerpAngle(deg(170), deg(-170), 0.25)).toBeCloseTo(deg(175), 10);
		expect(math.lerpAngle(deg(-170), deg(170), 0.25)).toBeCloseTo(
			deg(-175),
			10,
		);
	});

	it("is a plain lerp for two angles close to each other", () => {
		expect(math.lerpAngle(0.2, 0.6, 0.25)).toBeCloseTo(0.3, 12);
		expect(math.lerpAngle(0.6, 0.2, 0.25)).toBeCloseTo(0.5, 12);
	});

	it("takes no notice of whole turns", () => {
		expect(math.lerpAngle(0, math.TAU * 3 + 0.4, 0.5)).toBeCloseTo(0.2, 10);
		expect(math.lerpAngle(math.TAU * 2, -math.TAU + 0.4, 1)).toBeCloseTo(
			math.TAU * 2 + 0.4,
			10,
		);
	});

	it("starts at the first angle and ends facing the second", () => {
		for (const [from, to] of [
			[0, Math.PI],
			[1, -2],
			[-3, 3],
			[7, -9],
		]) {
			expect(math.lerpAngle(from, to, 0)).toBe(from);
			const end = math.lerpAngle(from, to, 1);
			expect(Math.cos(end)).toBeCloseTo(Math.cos(to), 10);
			expect(Math.sin(end)).toBeCloseTo(Math.sin(to), 10);
			expect(Math.abs(end - from)).toBeLessThanOrEqual(Math.PI + 1e-9);
		}
	});
});

describe("Renderable#lookAt", () => {
	it("faces the target, however often it is called", () => {
		const turret = new Renderable(100, 100, 20, 20);
		for (let i = 0; i < 3; i++) {
			expect(turret.lookAt(new Vector2d(200, 200))).toBe(turret);
			const [x, y] = turned(turret, 1, 0);
			expect(Math.atan2(y, x)).toBeCloseTo(Math.PI / 4, 6);
		}
	});

	it("faces the target whichever way it was turned before", () => {
		const turret = new Renderable(0, 0, 20, 20);
		turret.rotate(2.5);
		turret.lookAt(new Vector2d(0, 50));
		const [x, y] = turned(turret, 1, 0);
		expect(x).toBeCloseTo(0, 6);
		expect(y).toBeCloseTo(1, 6);
	});

	it("keeps its scale, and stays square when that is uneven", () => {
		const turret = new Renderable(0, 0, 20, 20);
		turret.scale(3, 2);
		turret.lookAt(new Vector2d(50, 50));
		turret.lookAt(new Vector2d(-50, 20));
		const across = turned(turret, 1, 0);
		const down = turned(turret, 0, 1);
		expect(Math.hypot(...across)).toBeCloseTo(3, 5);
		expect(Math.hypot(...down)).toBeCloseTo(2, 5);
		expect(across[0] * down[0] + across[1] * down[1]).toBeCloseTo(0, 5);
		expect(Math.atan2(across[1], across[0])).toBeCloseTo(
			Math.atan2(20, -50),
			5,
		);
	});

	it("aims from where it turns, wherever its anchor is", () => {
		const turret = new Renderable(100, 100, 80, 10);
		turret.anchorPoint.set(0, 0.5);
		for (let i = 0; i < 3; i++) {
			turret.lookAt(new Vector2d(100, 300));
		}
		const [x, y] = turned(turret, 1, 0);
		expect(x).toBeCloseTo(0, 6);
		expect(y).toBeCloseTo(1, 6);
	});

	it("aims at a renderable in another container, from inside a turned one", () => {
		const world = new Container(0, 0, 1000, 1000);
		world.anchorPoint.set(0, 0);
		const tank = new Container(300, 200, 100, 100);
		tank.anchorPoint.set(0, 0);
		tank.rotate(1.1);
		tank.scale(2, 2);
		const turret = new Renderable(40, 10, 10, 10);
		const camp = new Container(50, 400, 100, 100);
		camp.anchorPoint.set(0, 0);
		const enemy = new Renderable(25, 30, 10, 10);
		world.addChild(tank);
		world.addChild(camp);
		tank.addChild(turret);
		camp.addChild(enemy);

		turret.lookAt(enemy);

		// the turret's right side, in the world
		const cos = Math.cos(1.1);
		const sin = Math.sin(1.1);
		const [lx, ly] = turned(turret, 1, 0);
		const ahead = Math.atan2(lx * sin + ly * cos, lx * cos - ly * sin);
		const at = [
			300 + 2 * (40 * cos - 10 * sin),
			200 + 2 * (40 * sin + 10 * cos),
		];
		expect(ahead).toBeCloseTo(Math.atan2(430 - at[1], 75 - at[0]), 5);
	});

	it("does not turn toward where it already is, or toward no place at all", () => {
		const turret = new Renderable(10, 10, 20, 20);
		turret.rotate(0.5);
		const before = Array.from(turret.currentTransform.val);
		turret.lookAt(new Vector2d(NaN, 4));
		expect(Array.from(turret.currentTransform.val)).toEqual(before);
	});
});

describe("Mesh and GLTFModel: yaw and lookAt", () => {
	/** one triangle: its corners tell which way each axis of the file went */
	const corners = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);

	const makeMesh = (rightHanded, front) => {
		const mesh = new Mesh(0, 0, {
			vertices: corners,
			uvs: new Float32Array(6),
			indices: new Uint16Array([0, 1, 2]),
			width: 1,
			height: 1,
			scale: 1,
			normalize: false,
			rightHanded,
			front,
		});
		/** where the file's right, up and front point in the world */
		mesh.axes = () => {
			const m = mesh._composeModelMatrix().val;
			return [0, 4, 8].map((i) => {
				return [m[i], m[i + 1], m[i + 2]];
			});
		};
		return mesh;
	};

	const makeModel = (rightHanded, front) => {
		const identity = {
			translation: [0, 0, 0],
			rotation: [0, 0, 0, 1],
			scale: [1, 1, 1],
			children: [],
		};
		const node = {
			name: "body",
			nodeIndex: 0,
			vertices: corners,
			uvs: new Float32Array(6),
			indices: new Uint16Array([0, 1, 2]),
			image: null,
			world: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
		};
		const model = new GLTFModel(
			{
				nodes: [node],
				graph: {
					nodes: [{ name: "body", ...identity, primitives: [node] }],
					roots: [0],
				},
				animations: [],
				lights: [],
				cameras: [],
				bounds: { min: [0, 0, 0], max: [1, 1, 1] },
			},
			{ scale: 1, rightHanded, front },
		);
		model.axes = () => {
			model.update(0);
			const part = model.getChildren()[0];
			const m = part._composeModelMatrix().val;
			return [0, 4, 8].map((i) => {
				return [m[i], m[i + 1], m[i + 2]];
			});
		};
		return model;
	};

	for (const [name, make] of [
		[
			"Mesh, right-handed",
			() => {
				return makeMesh(true);
			},
		],
		[
			"Mesh, left-handed",
			() => {
				return makeMesh(false);
			},
		],
		[
			"GLTFModel, right-handed",
			() => {
				return makeModel(true);
			},
		],
		[
			"GLTFModel, left-handed",
			() => {
				return makeModel(false);
			},
		],
	]) {
		describe(name, () => {
			const start = name.includes("right") ? Math.PI : 0;

			it("starts facing the way its file does", () => {
				const model = make();
				expect(model.yaw).toBeCloseTo(start, 6);
				expectVector(model.axes()[2], [0, 0, start === 0 ? 1 : -1]);
			});

			it("faces the direction its yaw names, upright", () => {
				const model = make();
				const mirrored = start === 0 ? -1 : 1;
				for (const yaw of [0, 1, Math.PI / 2, -2, Math.PI, -0.3]) {
					model.yaw = yaw;
					// a half turn reads as either PI or -PI
					expect(Math.sin(model.yaw - yaw)).toBeCloseTo(0, 5);
					expect(Math.cos(model.yaw - yaw)).toBeCloseTo(1, 5);
					const [side, up, front] = model.axes();
					expectVector(front, [Math.sin(yaw), 0, Math.cos(yaw)]);
					expectVector(up, [0, -1, 0]);
					// up x front, or its opposite in a mirror image
					expectVector(side, [
						-Math.cos(yaw) * mirrored,
						0,
						Math.sin(yaw) * mirrored,
					]);
				}
			});

			it("keeps its tilt and its scale when its yaw changes", () => {
				const model = make();
				model.lookAt(0, -1, 1);
				model.scale(2, 3, 4);
				const tilt = model.axes()[2][1];
				model.yaw = 1.2;
				const [side, up, front] = model.axes();
				expect(model.yaw).toBeCloseTo(1.2, 5);
				expect(front[1]).toBeCloseTo(tilt, 5);
				expect(Math.hypot(...side)).toBeCloseTo(2, 5);
				expect(Math.hypot(...up)).toBeCloseTo(3, 5);
				expect(Math.hypot(...front)).toBeCloseTo(4, 5);
			});

			it("points its front at the target, however often it is called", () => {
				const model = make();
				model.pos.set(10, 20, 30);
				model.scale(2, 2, 2);
				model.rotate(0.7, new Vector3d(1, 2, 3));
				for (let i = 0; i < 3; i++) {
					expect(model.lookAt(new Vector3d(13, 16, 42))).toBe(model);
					const [side, up, front] = model.axes();
					// (3, -4, 12) is 13 long
					expectVector(front, [6 / 13, -8 / 13, 24 / 13]);
					expect(side[1]).toBeCloseTo(0, 5);
					expect(up[1]).toBeLessThan(0);
					expect(Math.hypot(...up)).toBeCloseTo(2, 5);
				}
			});

			it("is not turned inside out", () => {
				const model = make();
				const volume = () => {
					const [a, b, c] = model.axes();
					return (
						a[0] * (b[1] * c[2] - b[2] * c[1]) -
						a[1] * (b[0] * c[2] - b[2] * c[0]) +
						a[2] * (b[0] * c[1] - b[1] * c[0])
					);
				};
				const before = volume();
				model.lookAt(3, -5, 2);
				expect(volume()).toBeCloseTo(before, 5);
				model.scale(-1, 1, 1);
				model.lookAt(-3, 1, 2);
				expect(volume()).toBeCloseTo(-before, 5);
			});

			it("leans its head toward the `up` it is given", () => {
				const model = make();
				model.lookAt(0, 0, 5, new Vector3d(1, 0, 0));
				expectVector(model.axes()[1], [1, 0, 0]);
				model.lookAt(new Vector3d(0, 0, 5), new Vector3d(-1, 0, 0));
				expectVector(model.axes()[1], [-1, 0, 0]);
				model.lookAt(new Vector3d(0, 0, 5));
				expectVector(model.axes()[1], [0, -1, 0]);
			});

			it("looks straight up and straight down without losing its way", () => {
				const model = make();
				model.yaw = 0.8;
				for (const y of [-10, -10, 10, 10]) {
					model.lookAt(0, y, 0);
					const [, up, front] = model.axes();
					expectVector(front, [0, Math.sign(y), 0]);
					expect(up[1]).toBeCloseTo(0, 5);
					expect(Math.hypot(...up)).toBeCloseTo(1, 5);
				}
				model.lookAt(0, -10, 0);
				model.lookAt(5, 0, 5);
				expect(model.yaw).toBeCloseTo(Math.PI / 4, 5);
			});

			it("keeps its yaw when it tips over to look straight up", () => {
				const model = make();
				model.yaw = 0.8;
				model.lookAt(0, -10, 0);
				expect(model.yaw).toBeCloseTo(0.8, 5);
				const level = make();
				level.yaw = 0.8;
				level.lookAt(0, 10, 0);
				expect(level.yaw).toBeCloseTo(0.8, 5);
			});

			it("does nothing for a target where it stands, or a yaw that is no number", () => {
				const model = make();
				model.pos.set(1, 2, 3);
				model.yaw = 0.4;
				const before = Array.from(model.currentTransform.val);
				model.lookAt(new Vector3d(1, 2, 3));
				model.lookAt(NaN, 0, 0);
				model.yaw = NaN;
				expect(Array.from(model.currentTransform.val)).toEqual(before);
			});

			it("faces the same way as a camera aimed at the same place", () => {
				const model = make();
				const camera = new Camera3d(0, 0, 64, 64);
				camera.pos.set(4, 5, 6);
				model.pos.set(4, 5, 6);
				camera.lookAt(-20, 9, 1);
				model.lookAt(-20, 9, 1);
				expect(model.yaw).toBeCloseTo(camera.yaw, 5);
				const forward = camera.getForward(new Vector3d());
				expectVector(model.axes()[2], [forward.x, forward.y, forward.z]);
			});
		});
	}

	it.each([
		["Mesh, right-handed", makeMesh, true],
		["Mesh, left-handed", makeMesh, false],
		["GLTFModel, right-handed", makeModel, true],
		["GLTFModel, left-handed", makeModel, false],
	])("%s: turns the side `front` names", (_name, make, rightHanded) => {
		const model = make(rightHanded, "-z");
		const usual = make(rightHanded);
		expect(usual.front).toBe("+z");
		// the same picture, read the other way round
		expect(model.axes()).toEqual(usual.axes());
		expect(Math.cos(model.yaw - usual.yaw)).toBeCloseTo(-1, 6);
		const volume = () => {
			const [a, b, c] = model.axes();
			return new Vector3d(...a)
				.cross(new Vector3d(...b))
				.dot(new Vector3d(...c));
		};
		const before = volume();

		model.yaw = 0.8;
		const back = model.axes()[2];
		expectVector(back, [-Math.sin(0.8), 0, -Math.cos(0.8)]);
		expectVector(model.axes()[1], [0, -1, 0]);
		expect(volume()).toBeCloseTo(before, 5);

		model.pos.set(4, 5, 6);
		model.lookAt(-20, 9, 1);
		const camera = new Camera3d(0, 0, 64, 64);
		camera.pos.set(4, 5, 6);
		camera.lookAt(-20, 9, 1);
		const ahead = camera.getForward(new Vector3d());
		expectVector(model.axes()[2], [-ahead.x, -ahead.y, -ahead.z]);
		expect(model.axes()[1][1]).toBeLessThan(0);
		expect(volume()).toBeCloseTo(before, 5);

		// and a camera that turns with it is behind it
		camera.followRotation = true;
		camera.setFollowOffset(0, 0, -10);
		model.yaw = 0.8;
		camera.follow(model);
		expect(camera.pos.x).toBeCloseTo(4 - 10 * Math.sin(0.8), 3);
		expect(camera.pos.z).toBeCloseTo(6 - 10 * Math.cos(0.8), 3);
	});

	it("looks at a renderable of another container, from inside a turned one", () => {
		const world = new Container(0, 0);
		const ship = new Container(100, 0);
		ship.rotate(0.9, new Vector3d(0, 1, 0));
		const gunner = makeMesh(true);
		gunner.pos.set(5, -3, 7);
		const target = makeMesh(true);
		target.pos.set(-30, -60, 200);
		world.addChild(ship, 40);
		world.addChild(target, 200);
		ship.addChild(gunner, 7);

		gunner.lookAt(target);

		const cos = Math.cos(0.9);
		const sin = Math.sin(0.9);
		const toWorld = ([x, y, z]) => {
			return [x * cos + z * sin, y, z * cos - x * sin];
		};
		const place = toWorld([5, -3, 7]);
		const way = [-30 - place[0] - 100, -60 - place[1], 200 - place[2] - 40];
		const length = Math.hypot(...way);
		expectVector(
			toWorld(gunner.axes()[2]),
			way.map((n) => {
				return n / length;
			}),
		);
	});

	it("looks at one part of a model where that part is, not twice as far", () => {
		const world = new Container(0, 0);
		const model = makeModel(true);
		world.addChild(model, 300);
		model.pos.set(80, -40, 300);
		model.update(0);
		const watcher = makeMesh(true);
		watcher.pos.set(0, 10, 0);
		watcher.lookAt(model.getChildren()[0]);
		const length = Math.hypot(80, -50, 300);
		expectVector(watcher.axes()[2], [80 / length, -50 / length, 300 / length]);
	});

	it("takes a target with no depth as being at depth 0", () => {
		const mesh = makeMesh(true);
		mesh.pos.set(0, 0, 50);
		mesh.lookAt(new Vector2d(0, 0));
		expectVector(mesh.axes()[2], [0, 0, -1]);
	});

	it("can be turned by a tween", () => {
		const mesh = makeMesh(true);
		mesh.yaw = 0;
		const tween = new Tween(mesh).to({ yaw: 1 }, { duration: 100 }).start();
		tween.update(50);
		expect(mesh.yaw).toBeCloseTo(0.5, 5);
		tween.stop();
	});

	it("moves its box with it", () => {
		const mesh = makeMesh(true);
		mesh.yaw = 0;
		const ahead = mesh.getBounds3d().clone();
		mesh.yaw = Math.PI / 2;
		expect(ahead.max.z).toBeCloseTo(1, 5);
		expect(mesh.getBounds3d().max.x).toBeCloseTo(1, 5);
	});
});
