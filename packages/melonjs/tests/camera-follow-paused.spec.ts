/**
 * A camera on its way to what it follows stops with the game: it used to go
 * on by itself, over a world that stood still.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	Camera2d,
	Camera3d,
	Renderable,
	Stage,
	state,
	video,
} from "../src/index.js";

for (const [name, Camera] of [
	["Camera2d", Camera2d],
	["Camera3d", Camera3d],
] as const) {
	describe(`${name}: following during a pause`, () => {
		let app: Application;
		let camera: Camera2d;
		let hero: Renderable;

		/** where the camera is, and which way it is turned */
		const view = () => {
			return [
				camera.pos.x,
				camera.pos.y,
				camera instanceof Camera3d ? camera.yaw : camera.roll,
			];
		};
		const run = (frames: number) => {
			for (let i = 0; i < frames; i++) {
				camera.update(16);
			}
		};

		beforeEach(async () => {
			boot();
			app = new Application(320, 240, {
				parent: "screen",
				renderer: video.CANVAS,
			});
			await app.init();
			state.set(state.PLAY, new Stage());
			state.change(state.PLAY, true);
			camera = new Camera(0, 0, 320, 240);
			camera.setBounds(-5000, -5000, 10000, 10000);
			hero = new Renderable(0, 0, 10, 10);
			camera.follow(hero, camera.AXIS.BOTH, 0.1);
			camera.followRotation = true;
			camera.rotationDamping = 0.1;
			run(200);
			// it goes away, and turns: the camera is behind
			hero.pos.set(900, 700);
			if (camera instanceof Camera3d) {
				hero.currentTransform.rotate(1, { x: 0, y: 1, z: 0 } as never);
			} else {
				hero.currentTransform.rotate(1);
			}
			run(2);
		});

		afterEach(() => {
			state.resume();
			app.destroy();
		});

		it("holds still, and goes on from there", () => {
			const before = view();
			state.pause();
			run(60);
			expect(view()).toEqual(before);

			state.resume();
			run(1);
			const after = view();
			expect(after[0]).toBeGreaterThan(before[0]);
			expect(after[1]).toBeGreaterThan(before[1]);
			expect(after[2]).not.toBe(before[2]);
		});

		it("goes on when it is told to, or when what it follows does", () => {
			for (const awake of [camera, hero]) {
				const before = view();
				state.pause();
				awake.updateWhenPaused = true;
				run(5);
				expect(view()[0]).toBeGreaterThan(before[0]);
				awake.updateWhenPaused = false;
				state.resume();
			}
		});

		it("still shakes and fades during a pause", () => {
			state.pause();
			let done = false;
			camera.shake(5, 100, camera.AXIS.BOTH, () => {
				done = true;
			});
			run(20);
			expect(done).toBe(true);
		});
	});
}
