import {
	Application,
	Body,
	Box3d,
	Camera3d,
	Capsule3d,
	Container,
	event,
	input,
	Light3d,
	Mesh,
	Quaternion,
	Renderable,
	Sphere,
	Stage,
	state,
	Vector3d,
	video,
} from "melonjs";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
} from "vitest";
import { shapeLines } from "../src/geometry/sceneOverlays.ts";
import { screenBoundsOf } from "../src/geometry/screenBounds.ts";
import { InspectorPlugin } from "../src/index.ts";
import { resizePage } from "./helpers/dom.ts";
import { dragAt, pointerAt, wheelAt } from "./helpers/input.ts";
import { cleanUp } from "./helpers/lifecycle.ts";

// a cube around its origin
function cube(name: string, x: number, y: number, z: number, half = 50): Mesh {
	const h = half;
	const mesh = new Mesh(x, y, {
		vertices: new Float32Array([
			-h,
			-h,
			-h,
			h,
			-h,
			-h,
			h,
			h,
			-h,
			-h,
			h,
			-h,
			-h,
			-h,
			h,
			h,
			-h,
			h,
			h,
			h,
			h,
			-h,
			h,
			h,
		]),
		uvs: new Float32Array(16),
		indices: new Uint16Array([
			0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 3, 2, 6, 3, 6, 7, 0,
			3, 7, 0, 7, 4, 1, 5, 6, 1, 6, 2,
		]),
		width: h * 2,
		height: h * 2,
		scale: 1,
		normalize: false,
		cullBackFaces: false,
		castGroundShadow: false,
	});
	mesh.depth = z;
	mesh.name = name;
	return mesh;
}

describe("inspector under a Camera3d", () => {
	const WIDTH = 320;
	const HEIGHT = 200;
	let app: Application;
	let camera: Camera3d;
	let inspector: InspectorPlugin;
	let middle: Mesh;
	let side: Mesh;
	let floor: Mesh;
	let hud: Renderable;
	const point = new Vector3d();

	const pointer = (
		type: string,
		x: number,
		y: number,
		init: PointerEventInit = {},
	): void => {
		pointerAt(app, type, x, y, init);
	};

	// from the middle of the screen
	const drag = (dx: number, dy: number, init: PointerEventInit = {}): void => {
		dragAt(app, { x: 160, y: 100 }, { x: dx, y: dy }, init);
	};

	const wheel = (deltaY: number): void => {
		wheelAt(app, deltaY);
	};

	// how far the camera is from a point of the world
	function distanceTo(x: number, y: number, z: number): number {
		return Math.hypot(camera.pos.x - x, camera.pos.y - y, camera.depth - z);
	}

	function pose(): number[] {
		return [camera.pos.x, camera.pos.y, camera.depth, camera.yaw, camera.pitch];
	}

	beforeAll(async () => {
		await resizePage(1280, 800);
		app = new Application(WIDTH, HEIGHT, {
			parent: document.body,
			renderer: video.WEBGL,
			antiAlias: false,
			failIfMajorPerformanceCaveat: false,
		});
		await app.init();
		camera = new Camera3d(0, 0, WIDTH, HEIGHT);
		const scene = state.USER + 21;
		state.set(scene, new Stage({ cameras: [camera] }));
		state.change(scene, true);
		state.stop();

		middle = cube("middle", 0, 0, 0);
		side = cube("side", 300, 0, 0);
		floor = cube("floor", 0, 300, 0, 200);
		floor.pickable = false;
		hud = new Renderable(0, 0, 60, 20);
		hud.anchorPoint.set(0, 0);
		hud.name = "hud";
		hud.floating = true;
		const group = new Container(0, 0, Infinity, Infinity);
		group.name = "group";
		group.autoDepth = false;
		group.addChild(side);
		app.world.autoDepth = false;
		app.world.addChild(middle);
		app.world.addChild(group);
		app.world.addChild(floor);
		app.world.addChild(hud);
		app.world.sortNow(true);
	});
	afterAll(() => {
		app.destroy();
	});
	beforeEach(() => {
		camera.setClipPlanes(1, 5000);
		camera.setPosition(0, 0, -600);
		camera.yaw = 0;
		camera.pitch = 0;
		camera.roll = 0;
		camera.unfollow();
		camera.update(0);
		app.world.update(16);
		inspector = new InspectorPlugin({}, app);
	});
	afterEach(() => {
		cleanUp(inspector);
	});

	it("does not offer Canvas, which draws no 3D camera, and says why", async () => {
		inspector.open();
		const button = Array.from(
			document.querySelectorAll<HTMLButtonElement>(".mji-status-button"),
		).find((node) => node.textContent.startsWith("WebGL 2"));
		button?.click();
		const canvas = (): HTMLButtonElement | undefined =>
			Array.from(
				document.querySelectorAll<HTMLButtonElement>(
					".mji-menu-up .mji-menu-item",
				),
			).find((item) => item.textContent.includes("Canvas"));
		for (let tries = 0; canvas() === undefined && tries < 50; tries++) {
			await new Promise((resolve) => setTimeout(resolve, 20));
		}
		expect(canvas()?.disabled).toBe(true);
		expect(canvas()?.querySelector(".mji-menu-hint")?.textContent).toBe(
			"no 3D",
		);
		expect(canvas()?.title).toBe(
			"Canvas does not draw a 3D camera: this game needs WebGL 2 or WebGPU",
		);
	});

	it("selects the mesh under a click, and a HUD before a mesh", () => {
		inspector.open();
		pointer("pointerdown", 160, 100);
		pointer("pointerup", 160, 100);
		expect(inspector.selection.target).toBe(middle);
		expect(inspector.pick(10, 10)).toEqual([hud]);
		// nothing there but the sky
		expect(inspector.pick(160, 5)).toEqual([]);
	});

	it("selects a mesh the game keeps from its own picking, a floor", () => {
		// the floor fills the bottom of the screen; the game's pick skips it
		expect(camera.worldToScreen(point.set(0, 100, 0))?.y).toBeLessThan(HEIGHT);
		expect(camera.pick(160, 190, app.world)).toBeNull();
		expect(inspector.pick(160, 190)).toEqual([floor]);
		expect(floor.pickable).toBe(false);
	});

	it("goes to the mesh behind on a second click", () => {
		const behind = cube("behind", 0, 0, 400);
		app.world.addChild(behind);
		expect(inspector.pick(160, 100)).toEqual([middle, behind]);
		inspector.open();
		pointer("pointerdown", 160, 100);
		pointer("pointerup", 160, 100);
		pointer("pointerdown", 160, 100);
		pointer("pointerup", 160, 100);
		expect(inspector.selection.target).toBe(behind);
		app.world.removeChildNow(behind);
	});

	it("turns around what the camera looks at on a drag", () => {
		inspector.open();
		drag(60, 0);
		expect(camera.yaw).not.toBe(0);
		expect(camera.pos.x).not.toBeCloseTo(0, 0);
		// still looking at the cube, from as far: its face is 550 away
		expect(distanceTo(0, 0, -50)).toBeCloseTo(550, 0);
		const centre = camera.worldToScreen(point.set(0, 0, -50));
		expect(centre?.x).toBeCloseTo(WIDTH / 2, 0);
		expect(centre?.y).toBeCloseTo(HEIGHT / 2, 0);
	});

	it("tilts on a vertical drag, and stops short of straight up or down", () => {
		inspector.open();
		drag(0, 40);
		expect(camera.pitch).toBeLessThan(0);
		drag(0, 5000);
		expect(camera.pitch).toBeGreaterThan(-Math.PI / 2);
		expect(camera.pitch).toBeCloseTo(-1.5, 5);
	});

	it("slides on a drag with the right button, or with Shift", () => {
		inspector.open();
		const before = camera.worldToScreen(point.set(0, 0, -50))?.x ?? 0;
		drag(40, 0, { button: 2 });
		expect(camera.yaw).toBe(0);
		// the point under the pointer follows it
		expect(camera.worldToScreen(point.set(0, 0, -50))?.x).toBeCloseTo(
			before + 40,
			0,
		);
		drag(-40, 0, { shiftKey: true });
		expect(camera.worldToScreen(point.set(0, 0, -50))?.x).toBeCloseTo(
			before,
			0,
		);
	});

	it("goes closer and further on the wheel", () => {
		inspector.open();
		wheel(-400);
		expect(distanceTo(0, 0, -50)).toBeLessThan(550);
		wheel(2000);
		expect(distanceTo(0, 0, -50)).toBeGreaterThan(550);
	});

	// a click on one end of an axis of the orientation gizmo
	function clickAxis(axis: string, positive: boolean): void {
		const end = document.querySelector(
			`.mji-gizmo-end[data-axis="${axis}"][data-positive="${String(positive)}"] circle`,
		);
		if (end === null) {
			throw new Error(`no ${axis} end on the gizmo`);
		}
		for (const type of ["pointerdown", "pointerup"]) {
			end.dispatchEvent(
				new PointerEvent(type, { pointerId: 7, bubbles: true }),
			);
		}
	}

	it("shows where the world's axes point, on a gizmo that turns with the view", () => {
		inspector.open();
		const gizmo = document.querySelector<HTMLElement>(".mji-gizmo");
		expect(gizmo?.hidden).toBe(false);
		const centre = (axis: string): { x: number; y: number } => {
			const circle = document.querySelector(
				`.mji-gizmo-end[data-axis="${axis}"][data-positive="true"] circle`,
			);
			return {
				x: Number(circle?.getAttribute("cx")),
				y: Number(circle?.getAttribute("cy")),
			};
		};
		// from the front: X to the right, Y down the screen, Z into it
		expect(centre("x").x).toBeGreaterThan(20);
		expect(centre("x").y).toBeCloseTo(0, 0);
		expect(centre("y").y).toBeGreaterThan(20);
		expect(centre("z").x).toBeCloseTo(0, 0);
		expect(centre("z").y).toBeCloseTo(0, 0);
		drag(100, 0);
		expect(Math.abs(centre("z").x)).toBeGreaterThan(5);
	});

	it("looks from the end of an axis clicked on the gizmo, keeping what it looks at", () => {
		inspector.open();
		const looksAtCube = (): void => {
			const centre = camera.worldToScreen(point.set(0, 0, -50));
			expect(centre?.x).toBeCloseTo(WIDTH / 2, 0);
			expect(centre?.y).toBeCloseTo(HEIGHT / 2, 0);
			expect(distanceTo(0, 0, -50)).toBeCloseTo(550, 0);
		};
		clickAxis("x", false);
		// on the -X side of the cube, at its height
		expect(camera.pos.x).toBeCloseTo(-550, 0);
		expect(camera.pos.y).toBeCloseTo(0, 0);
		looksAtCube();
		clickAxis("x", true);
		expect(camera.pos.x).toBeCloseTo(550, 0);
		looksAtCube();
		clickAxis("y", false);
		// y is down: its negative end is above
		expect(camera.pos.y).toBeLessThan(-500);
		looksAtCube();
		clickAxis("y", true);
		expect(camera.pos.y).toBeGreaterThan(500);
		clickAxis("z", true);
		expect(camera.depth).toBeGreaterThan(400);
		clickAxis("z", false);
		expect(camera.yaw).toBe(0);
		expect(camera.depth).toBeCloseTo(-600, 0);
	});

	it("says where the view stands and which way it looks, after a move from the query", () => {
		const query = inspector.query;
		// from the negative end of y: above, y being down, looking down (the
		// view stops just short of straight down)
		const above = query.view({ along: "-y" });
		expect(above?.at.y).toBeLessThan(-500);
		expect(above?.looking?.x).toBeCloseTo(0, 2);
		expect(above?.looking?.y).toBeGreaterThan(0.99);
		expect(Math.abs(above?.looking?.z ?? 1)).toBeLessThan(0.1);
		// from the positive end of x, looking back toward -x
		const side = query.view({ along: "x" });
		expect(side?.at.x).toBeCloseTo(camera.pos.x, 3);
		expect(side?.at.z).toBeCloseTo(camera.depth, 3);
		expect(side?.looking?.x).toBeCloseTo(-1, 3);
		expect(side?.readout).toMatch(/away$/);
	});

	it("draws the game's own camera once the view has left it", () => {
		inspector.open();
		const marker = (): number =>
			document.querySelectorAll(".mji-gamecamera > *").length;
		// seen from where it stands, it is nowhere on the screen
		expect(marker()).toBe(0);
		drag(120, 20);
		wheel(600);
		// four edges, the frame of what it sees, and where it stands
		expect(marker()).toBe(6);
		inspector.resetView();
		expect(marker()).toBe(0);
	});

	it("lists the camera, with its angles and its lens", () => {
		inspector.open();
		inspector.select(camera);
		const value = (label: string): string | undefined =>
			Array.from(document.querySelectorAll(".mji-prop"))
				.find(
					(node) =>
						node.querySelector(".mji-prop-label")?.textContent === label,
				)
				?.querySelector(".mji-prop-value")?.textContent;
		expect(value("Class")).toBe("Camera3d");
		expect(value("Projection")).toBe("perspective");
		expect(value("Near")).toBe("1");
		expect(value("Far")).toBe("5000");
		expect(value("Yaw")).toBe("0°");
	});

	it("draws 3D collision shapes: a box by its edges, a sphere by its rings", () => {
		const crate = cube("crate", -200, 0, 0);
		crate.body = new Body(crate, new Box3d(0, 0, 0, 50, 50, 50));
		const ball = cube("ball", 200, 0, 0);
		ball.body = new Body(ball, new Sphere(0, 0, 0, 50));
		app.world.addChild(crate);
		app.world.addChild(ball);
		inspector.open();
		const drawn = (layer: string): number =>
			Number(
				document.querySelector<HTMLElement>(`.mji-${layer}`)?.dataset.count ??
					0,
			);
		inspector.toggleOverlay("shapes", true);
		// a box is two ends and the four lines between them; a sphere, three rings
		expect(drawn("allshapes")).toBe(6 + 3);
		inspector.toggleOverlay("shapes", false);
		// the selection's own are drawn without the overlay
		inspector.select(crate);
		expect(drawn("shapes")).toBe(6);
		inspector.toggleOverlay("bounds", true);
		expect(drawn("bounds")).toBeGreaterThanOrEqual(4);
		app.world.removeChildNow(crate);
		app.world.removeChildNow(ball);
	});

	it("draws a body's shapes turned as the body is, a capsule as its outline", () => {
		const long = cube("long", 0, 0, 0);
		long.body = new Body(long, new Box3d(0, 0, 0, 100, 10, 10));
		app.world.addChild(long);
		const adapter = app.world.adapter as unknown as {
			getRotation?: () => Quaternion;
			getBodyShapes: (target: Renderable) => readonly unknown[];
		};
		const width = (): number => {
			const xs = shapeLines(long, camera, app.world)
				.flatMap((line) => line.points)
				.map((point) => point.x);
			return Math.max(...xs) - Math.min(...xs);
		};
		const straight = width();
		// an adapter whose bodies turn in 3D gives how each is turned
		adapter.getRotation = () =>
			new Quaternion().rotate(Math.PI / 2, new Vector3d(0, 0, 1));
		const upright = width();
		delete adapter.getRotation;
		app.world.removeChildNow(long);

		const pill = cube("pill", 0, 0, 0);
		pill.body = new Body(pill, new Capsule3d(0, 0, 0, 10, 60));
		app.world.addChild(pill);
		const lines = shapeLines(pill, camera, app.world);
		app.world.removeChildNow(pill);
		// from end to end: 200 long, 20 thick
		expect(straight).toBeGreaterThan(upright * 5);
		// two rings, and the outline from the front and from the side
		expect(lines).toHaveLength(4);
		const ys = lines[2].points.map((point) => point.y);
		const xs = lines[2].points.map((point) => point.x);
		expect(
			(Math.max(...ys) - Math.min(...ys)) / (Math.max(...xs) - Math.min(...xs)),
		).toBeCloseTo(3, 1);
	});

	it("reads a body of an adapter, whose values are methods", () => {
		const target = cube("foreign", 0, 0, 0);
		app.world.addChild(target);
		const native = {
			mass: () => 2.5,
			gravityScale: () => 0.5,
			isFixed: () => false,
			isKinematic: () => true,
		};
		(target as unknown as { body: object }).body = native;
		const query = inspector.query;
		const rows = query
			.inspect(query.find({ name: "foreign" })[0].id)
			?.sections.find((section) => section.title === "Physics body")?.rows;
		(target as unknown as { body: undefined }).body = undefined;
		app.world.removeChildNow(target);
		const shown = Object.fromEntries(
			rows?.map((row) => [row.label, row.value]) ?? [],
		);
		expect(shown).toMatchObject({
			Type: "kinematic",
			Mass: "2.5",
			"Gravity scale": "0.5",
		});
	});

	describe("lights", () => {
		const drawn = (layer: string): number =>
			Number(
				document.querySelector<HTMLElement>(`.mji-${layer}`)?.dataset.count ??
					0,
			);
		const added: Light3d[] = [];
		const add = (light: Light3d, name: string): Light3d => {
			light.name = name;
			app.world.addChild(light);
			added.push(light);
			return light;
		};
		afterEach(() => {
			for (const light of added.splice(0)) {
				app.world.removeChildNow(light);
			}
		});

		it("draws an icon where each light stands, in its colour", () => {
			add(
				new Light3d({ type: "point", position: [0, 0, 0], color: "#ff8800" }),
				"lamp",
			);
			// a sun stands nowhere, and an ambient light is everywhere
			add(new Light3d({ type: "directional", direction: [0, 1, 0] }), "sun");
			add(new Light3d({ type: "ambient" }), "fill");
			inspector.open();
			expect(drawn("lights")).toBe(1);
			const disc = document.querySelector(".mji-lights .mji-light-disc");
			expect(disc?.getAttribute("fill")?.toLowerCase()).toBe("#ff8800");
			// the camera looks at the origin: the middle of the screen
			expect(Number(disc?.getAttribute("cx"))).toBeCloseTo(WIDTH / 2, 0);
			expect(Number(disc?.getAttribute("cy"))).toBeCloseTo(HEIGHT / 2, 0);
			expect(document.querySelector(".mji-lights title")?.textContent).toBe(
				"lamp",
			);
			// on by default, and off from the menu or the key
			event.emit(event.KEYDOWN, undefined, input.KEY.L, true);
			expect(drawn("lights")).toBe(0);
			inspector.toggleOverlay("lights", true);
			expect(drawn("lights")).toBe(1);
		});

		it("draws a selected point light's range as a sphere, and marks its icon", () => {
			const lamp = add(
				new Light3d({ type: "point", position: [0, 0, 0], range: 120 }),
				"lamp",
			);
			inspector.open();
			expect(drawn("lightreach")).toBe(0);
			expect(document.querySelector(".mji-light-ring")).toBeNull();
			inspector.select(lamp);
			// three rings, and no box: a light has no size
			expect(drawn("lightreach")).toBe(3);
			expect(document.querySelector(".mji-light-ring")).not.toBeNull();
			expect(document.querySelector<HTMLElement>(".mji-outline")?.hidden).toBe(
				true,
			);
			// a ring of 120 around the middle of the screen, seen from 600 away
			const d = document
				.querySelector(".mji-lightreach path")
				?.getAttribute("d");
			const xs = [...(d ?? "").matchAll(/[ML]([-\d.]+) /g)].map((m) =>
				Number(m[1]),
			);
			const half = (Math.max(...xs) - Math.min(...xs)) / 2;
			expect(half).toBeGreaterThan(20);
			expect(half).toBeLessThan(WIDTH / 2);
			// the overlay off, the selected light's icon still shows, as its
			// collision shapes would
			inspector.toggleOverlay("lights", false);
			expect(drawn("lights")).toBe(1);
			inspector.select(null);
			expect(drawn("lights")).toBe(0);
			expect(drawn("lightreach")).toBe(0);
		});

		it("draws what the camera sees of a range it stands inside", () => {
			// the camera is 100 behind the lamp, its range 400: two of the
			// sphere's rings pass behind the camera
			const lamp = add(
				new Light3d({ type: "point", position: [0, 0, -500], range: 400 }),
				"near",
			);
			inspector.open();
			inspector.select(lamp);
			// all three, the two cut to what is in front
			expect(drawn("lightreach")).toBe(3);
		});

		it("draws a selected spot's cone, and ticks its icon where it shines", () => {
			const spot = add(
				new Light3d({
					type: "spot",
					position: [-100, 0, 0],
					direction: [1, 0, 0],
					range: 150,
					innerConeAngle: 0.2,
					outerConeAngle: 0.4,
				}),
				"spot",
			);
			inspector.open();
			const aim = document.querySelector(".mji-light-aim");
			// it shines toward +x: to the right of the screen
			expect(Number(aim?.getAttribute("x2"))).toBeGreaterThan(
				Number(aim?.getAttribute("x1")) + 10,
			);
			inspector.select(spot);
			// the end of the cone, four lines from the light to it, the inner end
			expect(drawn("lightreach")).toBe(1 + 4 + 1);
		});

		it("shows a directional light on the gizmo, where its light comes from", () => {
			// shining down: y runs down the world
			add(
				new Light3d({
					type: "directional",
					direction: [0, 1, 0],
					color: "#ffee00",
				}),
				"sun",
			);
			inspector.open();
			const disc = (): Element | null =>
				document.querySelector(".mji-gizmo-sun circle");
			// seen from the front, its light comes from the top of the screen
			expect(Number(disc()?.getAttribute("cy"))).toBeLessThan(-20);
			expect(Math.abs(Number(disc()?.getAttribute("cx")))).toBeLessThan(1);
			expect(disc()?.getAttribute("fill")?.toLowerCase()).toBe("#ffee00");
			inspector.toggleOverlay("lights", false);
			expect(disc()).toBeNull();
		});

		it("selects a light from a click on its icon, before the mesh behind it", () => {
			// in front of the cube, a little to the right of its middle
			const lamp = add(
				new Light3d({ type: "point", position: [10, 0, -100] }),
				"lamp",
			);
			// and one off to the side, over nothing
			const side = add(
				new Light3d({ type: "point", position: [120, 0, -100] }),
				"side",
			);
			inspector.open();
			const icon = (light: Light3d): { x: number; y: number } => {
				const at = camera.worldToScreen(
					point.set(light.position.x, light.position.y, light.position.z),
				);
				return { x: at?.x ?? NaN, y: at?.y ?? NaN };
			};
			expect(inspector.pick(WIDTH / 2, HEIGHT / 2)).toEqual([lamp, middle]);
			const at = icon(side);
			expect(inspector.pick(at.x, at.y)).toEqual([side]);
			pointer("pointerdown", at.x, at.y);
			pointer("pointerup", at.x, at.y);
			expect(inspector.selection.target).toBe(side);
			// not while the lights are not drawn
			inspector.toggleOverlay("lights", false);
			expect(inspector.pick(WIDTH / 2, HEIGHT / 2)).toEqual([middle]);
			expect(inspector.pick(at.x, at.y)).toEqual([]);
		});

		it("tells lights apart by their type, and shows a light's values in its Light section alone", () => {
			add(
				new Light3d({ type: "spot", position: [0, -100, 0], range: 400 }),
				"lamp",
			);
			// as a level adds its fill: without a name
			add(new Light3d({ type: "ambient", intensity: 0.4 }), "");
			const query = inspector.query;
			const lights = query.find({ class: "Light3d" });
			expect(lights.map((light) => [light.name, light.detail])).toEqual([
				["lamp", "spot"],
				["", "ambient"],
			]);
			const report = query.inspect(lights[0].id);
			const titles = report?.sections.map((section) => section.title) ?? [];
			// no size, no transform, nothing drawn: none of those rows
			expect(titles).toContain("Light");
			expect(titles).not.toContain("Transform");
			expect(titles).not.toContain("Display");
			const labels = (title: string): string[] =>
				report?.sections
					.find((section) => section.title === title)
					?.rows.map((row) => row.label) ?? [];
			expect(labels("Light")).toEqual(
				expect.arrayContaining(["Type", "Color", "Placed at", "Range"]),
			);
			// and not again as fields of its own
			for (const key of ["direction", "position", "color", "range"]) {
				expect(labels("Own fields")).not.toContain(key);
			}
		});
	});

	it("never says a 3D light is off camera: it shines wherever the camera looks", () => {
		const lights = [
			new Light3d({ type: "ambient" }),
			new Light3d({ type: "directional", direction: [0, 1, 0] }),
			new Light3d({ type: "point", position: [0, 0, -5000], range: 10 }),
		];
		// away from the origin, where every light's own place is
		camera.setPosition(0, 0, 2000);
		camera.update(0);
		for (const light of lights) {
			app.world.addChild(light);
		}
		app.world.update(16);
		const said = inspector.query
			.find({ class: "Light3d" })
			.map((light) => [light.detail, light.notDrawn]);
		for (const light of lights) {
			app.world.removeChildNow(light);
		}
		expect(said).toEqual([
			["ambient", null],
			["directional", null],
			["point", null],
		]);
	});

	it("lists as touching what is at the same depth, not what stands behind", () => {
		const body = (name: string, z: number): Mesh => {
			const mesh = cube(name, 0, 0, z);
			mesh.bodyDef = {
				type: "dynamic",
				shapes: [new Box3d(0, 0, 0, 50, 50, 50)],
			};
			app.world.addChild(mesh);
			mesh.depth = z;
			return mesh;
		};
		const bodies = [body("car", 0), body("near", 60), body("far", 900)];
		app.world.update(16);
		const query = inspector.query;
		const touching = query
			.collisions(query.find({ name: "car" })[0].id)
			?.touching.map((entry) => entry.node.name);
		for (const mesh of bodies) {
			app.world.removeChildNow(mesh);
		}
		expect(touching).toEqual(["near"]);
	});

	it("shows the vehicle a body carries, on an adapter that has them", () => {
		const car = cube("car", 0, 0, 0);
		car.bodyDef = { type: "dynamic", shapes: [new Box3d(0, 0, 0, 50, 50, 50)] };
		app.world.addChild(car);
		const wheel = { sideFriction: 1, frictionSlip: 10.5 };
		const adapter = app.world.adapter as unknown as {
			getVehicle?: (target: Renderable) => object | undefined;
		};
		adapter.getVehicle = (target) =>
			target === car
				? {
						speed: 120,
						engineForce: 900,
						brake: 0,
						steering: Math.PI / 6,
						wheels: [
							{ ...wheel, isInContact: true },
							{ ...wheel, isInContact: false, sideFriction: 0.5 },
						],
					}
				: undefined;
		const query = inspector.query;
		const sectionOf = (name: string) =>
			query
				.inspect(query.find({ name })[0].id)
				?.sections.find((section) => section.title === "Vehicle");
		const shown = Object.fromEntries(
			sectionOf("car")?.rows.map((row) => [row.label, row.value]) ?? [],
		);
		const other = sectionOf("middle");
		delete adapter.getVehicle;
		const without = sectionOf("car");
		app.world.removeChildNow(car);
		expect(shown).toMatchObject({
			Speed: "120",
			"Engine force": "900",
			Steering: "30°",
			"Wheels on the ground": "1 of 2",
			"Side friction": "1, 0.5",
			"Friction slip": "10.5",
		});
		expect(other).toBeUndefined();
		expect(without).toBeUndefined();
	});

	it("turns the view on a drag of the gizmo", () => {
		inspector.open();
		const gizmo = document.querySelector<HTMLElement>(".mji-gizmo");
		const at = (type: string, x: number): void => {
			gizmo?.dispatchEvent(
				new PointerEvent(type, {
					pointerId: 7,
					bubbles: true,
					clientX: x,
					clientY: 0,
				}),
			);
		};
		at("pointerdown", 0);
		at("pointermove", 30);
		at("pointerup", 30);
		expect(camera.yaw).not.toBe(0);
		const centre = camera.worldToScreen(point.set(0, 0, -50));
		expect(centre?.x).toBeCloseTo(WIDTH / 2, 0);
	});

	it("goes closer and further from the camera bar and the keys", () => {
		inspector.open();
		const [further, readout, closer] = Array.from(
			document.querySelectorAll<HTMLElement>(".mji-viewbar .mji-button"),
		);
		expect(readout.textContent).toBe("550 away");
		closer.click();
		expect(distanceTo(0, 0, -50)).toBeCloseTo(440, 0);
		further.click();
		event.emit(event.KEYDOWN, undefined, input.KEY.MINUS, true);
		expect(distanceTo(0, 0, -50)).toBeCloseTo(687.5, 0);
		// an arrow key turns, and with Shift it slides
		event.emit(event.KEYDOWN, undefined, input.KEY.LEFT, true);
		expect(camera.yaw).not.toBe(0);
		const yaw = camera.yaw;
		event.emit(event.KEYDOWN, undefined, input.KEY.SHIFT, true);
		event.emit(event.KEYDOWN, undefined, input.KEY.LEFT, true);
		event.emit(event.KEYUP, undefined, input.KEY.SHIFT);
		expect(camera.yaw).toBe(yaw);
		event.emit(event.KEYDOWN, undefined, input.KEY.HOME, true);
		expect(pose()).toEqual([0, 0, -600, 0, 0]);
	});

	it("puts the camera back on closing, and on reset", () => {
		camera.setPosition(20, -40, -500);
		camera.yaw = 0.2;
		camera.pitch = -0.1;
		camera.update(0);
		const before = pose();
		inspector.open();
		drag(80, 30);
		drag(20, 10, { button: 2 });
		wheel(-300);
		expect(pose()).not.toEqual(before);
		inspector.resetView();
		expect(pose()).toEqual(before);
		drag(80, 30);
		inspector.close();
		expect(pose()).toEqual(before);
	});

	it("gives the game its camera for a stepped frame, and keeps a view turned away from it", () => {
		// a game that moves its camera at each frame
		let seen = Number.NaN;
		middle.alwaysUpdate = true;
		const update = middle.update;
		middle.update = () => {
			seen = camera.pos.x;
			camera.setPosition(camera.pos.x + 10, camera.pos.y, camera.depth);
			return true;
		};
		// a step is for a game whose loop runs: the stage here is stopped
		state.restart();
		try {
			inspector.open();
			// a view that was not moved goes with the game's camera
			expect(inspector.step()).toBe(true);
			expect(seen).toBe(0);
			expect(camera.pos.x).toBe(10);
			// one that was turned stays where it was put
			drag(80, 20);
			wheel(-100);
			const turned = pose();
			expect(inspector.step()).toBe(true);
			// the frame had the camera where the game had left it
			expect(seen).toBe(10);
			pose().forEach((value, index) => {
				expect(value).toBeCloseTo(turned[index], 3);
			});
			// and the game gets it back as its last frame left it
			inspector.close();
			expect(pose()).toEqual([20, 0, -600, 0, 0]);
		} finally {
			state.stop();
			middle.update = update;
		}
	});

	it("stops following while open, and follows again once closed", () => {
		camera.follow(middle);
		inspector.open();
		expect(camera.target).toBeNull();
		inspector.close();
		expect(camera.target).toBe(middle.pos);
		camera.unfollow();
	});

	it("brings the selection to the middle of the view when asked", () => {
		inspector.open();
		inspector.select(side);
		inspector.frameSelection();
		const centre = camera.worldToScreen(point.set(300, 0, 0));
		expect(centre?.x).toBeCloseTo(WIDTH / 2, 0);
		expect(centre?.y).toBeCloseTo(HEIGHT / 2, 0);
		// whole on the screen, and not a speck
		const corner = camera.worldToScreen(point.set(350, 50, -50));
		expect(corner?.x).toBeLessThan(WIDTH);
		expect(corner?.y).toBeLessThan(HEIGHT);
		expect((corner?.y ?? 0) - HEIGHT / 2).toBeGreaterThan(HEIGHT / 10);
	});

	it("outlines a mesh, and a container around what is in it", () => {
		inspector.open();
		const outline = document.querySelector<HTMLElement>(".mji-outline");
		const canvas = app.renderer.getCanvas().getBoundingClientRect();
		const scale = canvas.width / app.renderer.width;
		const centreOf = (): number => {
			const rect = outline?.getBoundingClientRect();
			return ((rect?.left ?? 0) + (rect?.width ?? 0) / 2 - canvas.left) / scale;
		};
		inspector.select(middle);
		expect(outline?.hidden).toBe(false);
		expect(centreOf()).toBeCloseTo(WIDTH / 2, 0);
		// `side` is to the right, and its container is around it alone
		inspector.select(side);
		const sideCentre = centreOf();
		expect(sideCentre).toBeGreaterThan(WIDTH / 2 + 20);
		inspector.select(side.ancestor);
		expect(centreOf()).toBeCloseTo(sideCentre, 0);
	});

	it("shows a mesh's box in the world", () => {
		inspector.open();
		inspector.select(side);
		const row = Array.from(document.querySelectorAll(".mji-prop")).find(
			(node) => node.querySelector(".mji-prop-label")?.textContent === "3D box",
		);
		expect(row?.querySelector(".mji-prop-value")?.textContent).toBe(
			"250, -50, -50  →  350, 50, 50",
		);
	});

	it("puts on the screen the part of a box in front of the camera, a floor it stands over", () => {
		// the camera stands at z -600, 100 above a floor running from
		// behind it to z 400 (y down: the floor's top is at y 100)
		const ground = cube("ground", 0, 1100, -600, 1000);
		const behind = cube("behind", 0, 0, -1200);
		app.world.addChild(ground);
		app.world.addChild(behind);
		try {
			const onScreen = screenBoundsOf(ground, camera, app.world);
			expect(onScreen).not.toBeNull();
			const rect = onScreen ?? { x: 0, y: 0, width: 0, height: 0 };
			// the lower half of the screen: from just below the horizon, at
			// the floor's far edge, to past the bottom, from side to side
			expect(rect.y).toBeGreaterThan(HEIGHT / 2);
			expect(rect.y).toBeLessThan(HEIGHT);
			expect(rect.y + rect.height).toBeGreaterThan(HEIGHT);
			expect(rect.x).toBeLessThan(0);
			expect(rect.x + rect.width).toBeGreaterThan(WIDTH);
			// a box all in front keeps its corners: the cube ahead, in the
			// middle of the screen
			const ahead = screenBoundsOf(middle, camera, app.world);
			expect((ahead?.x ?? 0) + (ahead?.width ?? 0) / 2).toBeCloseTo(
				WIDTH / 2,
				3,
			);
			expect(ahead?.x).toBeGreaterThan(0);
			// and one wholly behind the camera has no place on the screen
			expect(screenBoundsOf(behind, camera, app.world)).toBeNull();
		} finally {
			app.world.removeChildNow(ground);
			app.world.removeChildNow(behind);
		}
	});
});
