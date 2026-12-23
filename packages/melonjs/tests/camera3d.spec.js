import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	Box3d,
	boot,
	Camera2d,
	Camera3d,
	Container,
	Frustum,
	Matrix3d,
	Mesh,
	Renderable,
	timer,
	Vector2d,
	Vector3d,
	video,
} from "../src/index.js";

/**
 * Unit tests for the Camera3d class.
 * Most tests run without WebGL — the camera's math (frustum,
 * pitch/yaw, follow logic) is pure JS.
 */
describe("Camera3d", () => {
	let app;
	beforeAll(async () => {
		// some Camera2d subclass paths need a renderer to construct
		// (e.g. Renderable observableVector callbacks). Boot a Canvas
		// renderer for those.
		boot();
		app = new Application(800, 600, {
			parent: "screen",
			scale: "auto",
			renderer: video.CANVAS,
		});
		await app.init();
	});

	afterAll(() => {
		// release the WebGL context this describe owns — browsers cap
		// live contexts, and a leak surfaces as UNRELATED specs failing
		app?.destroy();
	});

	describe("constructor + defaults", () => {
		it("extends Camera2d (drop-in compatible)", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			expect(cam).toBeInstanceOf(Camera2d);
			expect(cam).toBeInstanceOf(Camera3d);
		});

		it("creates a Frustum with sensible defaults", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			expect(cam.frustum).toBeInstanceOf(Frustum);
			expect(cam.fov).toBeCloseTo(Math.PI / 3, 5); // 60°
			// aspect derived from viewport rect (800/600 = 4/3)
			expect(cam.aspect).toBeCloseTo(800 / 600, 5);
			expect(cam.near).toBe(0.1);
			expect(cam.far).toBe(1000);
		});

		it("honors constructor opts", () => {
			const cam = new Camera3d(0, 0, 800, 600, {
				fov: Math.PI / 4,
				near: 0.5,
				far: 2000,
				aspect: 16 / 9,
			});
			expect(cam.fov).toBeCloseTo(Math.PI / 4, 5);
			expect(cam.near).toBe(0.5);
			expect(cam.far).toBe(2000);
			expect(cam.aspect).toBeCloseTo(16 / 9, 5);
		});

		it("initializes orientation to zero (looking straight ahead)", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			expect(cam.pitch).toBe(0);
			expect(cam.yaw).toBe(0);
		});

		it("initializes followOffset/lookAhead Vector3d's", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			expect(cam.followOffset).toBeInstanceOf(Vector3d);
			expect(cam.followOffset.x).toBe(0);
			expect(cam.followOffset.y).toBe(0);
			expect(cam.followOffset.z).toBe(0);
			expect(cam.lookAhead).toBeInstanceOf(Vector3d);
		});

		it("uses perspective projection (not ortho)", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			// perspective matrix has element [11] != 0 (the -1 from the
			// perspective divide row). Ortho would have [11] = 0.
			// After our Y-flip + Z-flip scale, element [11] is still
			// non-zero (it's part of the unscaled perspective divide row).
			expect(cam.projectionMatrix.val[11]).not.toBe(0);
		});
	});

	describe("fov / aspect setters", () => {
		it("setting fov updates the projection matrix", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			const before = cam.projectionMatrix.val[0];
			cam.fov = Math.PI / 2; // change to 90°
			const after = cam.projectionMatrix.val[0];
			expect(after).not.toBeCloseTo(before, 5);
			expect(cam.fov).toBeCloseTo(Math.PI / 2, 5);
		});

		it("setting aspect updates the projection matrix", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			cam.aspect = 2.0;
			expect(cam.aspect).toBeCloseTo(2.0, 5);
			expect(cam.frustum.aspect).toBeCloseTo(2.0, 5);
		});
	});

	describe("resize", () => {
		it("recomputes aspect from new viewport rect", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			expect(cam.aspect).toBeCloseTo(800 / 600, 5);
			cam.resize(1920, 1080);
			expect(cam.aspect).toBeCloseTo(1920 / 1080, 5);
		});

		it("rebuilds projection matrix on resize", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			const before = cam.projectionMatrix.val[0];
			cam.resize(1920, 1080); // different aspect
			const after = cam.projectionMatrix.val[0];
			expect(after).not.toBeCloseTo(before, 5);
		});
	});

	describe("screenProjection (Camera3d clip planes)", () => {
		// Regression for PR #1464 Copilot comment 3324143818:
		// `screenProjection` used to use the perspective `near` (0.1)
		// as its ortho near plane, which clipped floating UI sitting
		// at the default `depth = 0` because 0 < 0.1.
		it("ortho z range includes 0 so floating UI at depth=0 isn't clipped", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			// Force a rebuild path (super-constructor only calls the
			// frustum-copy branch; we want to exercise the regular
			// ortho-writing branch too).
			cam.resize(800, 600);
			// Project (px, py, 0) through screenProjection and check that
			// the resulting NDC z lands in [-1, +1] — the visible
			// post-clip range. Anything outside gets clipped by the GPU.
			const v = new Vector3d(100, 100, 0);
			cam.screenProjection.apply(v);
			expect(v.z).toBeGreaterThanOrEqual(-1);
			expect(v.z).toBeLessThanOrEqual(1);
		});

		it("does not depend on the perspective near/far", () => {
			// Pushing far out (AfterBurner-class scenes do this) shouldn't
			// shift the screen-space ortho's z behavior — the ortho is
			// supposed to be independent of perspective settings.
			const cam = new Camera3d(0, 0, 800, 600);
			cam.setClipPlanes(0.1, 1000);
			const v1 = new Vector3d(0, 0, 0);
			cam.screenProjection.apply(v1);

			cam.setClipPlanes(5, 50000);
			const v2 = new Vector3d(0, 0, 0);
			cam.screenProjection.apply(v2);

			expect(v2.z).toBeCloseTo(v1.z, 5);
		});
	});

	describe("non-default Camera3d projection (split-screen)", () => {
		// Regression for PR #1464 Copilot comment 3324143943:
		// `Camera2d._setupNonDefaultProjection` builds `worldProjection`
		// as a 2D ortho. For Camera3d that erases the perspective —
		// non-default Camera3d would silently render the world flat.
		it("worldProjection mirrors the perspective projectionMatrix", () => {
			// 256×192 sub-rect inside a 800×600 renderer (the canonical
			// split-screen test fixture).
			const cam = new Camera3d(0, 0, 256, 192);
			cam.screenX = 32;
			cam.screenY = 32;
			// Stub renderer — `_setupNonDefaultProjection` only needs
			// `setProjection` plus width/height for ortho math, which
			// Camera3d's override doesn't use.
			let installed = null;
			const stubRenderer = {
				width: 800,
				height: 600,
				setProjection(m) {
					installed = m;
				},
				setViewport() {},
			};

			cam._setupNonDefaultProjection(stubRenderer);

			// Same matrix instance as worldProjection (we install it).
			expect(installed).toBe(cam.worldProjection);
			// And worldProjection now equals the perspective matrix
			// element-for-element (Camera2d would have made this ortho).
			for (let i = 0; i < 16; i++) {
				expect(cam.worldProjection.val[i]).toBeCloseTo(
					cam.projectionMatrix.val[i],
					5,
				);
			}
			// Sanity: this is a perspective matrix, not ortho — element
			// [11] is non-zero (the perspective divide row). Ortho would
			// have [11] = 0.
			expect(cam.worldProjection.val[11]).not.toBe(0);
		});

		// Regression for PR #1464 review round 2: a non-default
		// Camera3d previously installed only the perspective
		// projection — no WebGL viewport remap. NDC then mapped to
		// the full canvas while `clipRect` clipped to the sub-rect,
		// producing a cropped slice of the full-canvas view instead
		// of a fresh perspective inside the sub-rect. The fix calls
		// `renderer.setViewport` with the sub-rect coordinates
		// (Y-flipped from canvas-top-left to WebGL bottom-left) so
		// NDC fills the sub-rect properly.
		it("_setupNonDefaultProjection sets the WebGL viewport to the sub-rect", () => {
			const cam = new Camera3d(0, 0, 256, 192);
			cam.screenX = 32;
			cam.screenY = 64;
			let viewportSet = null;
			const stubRenderer = {
				width: 800,
				height: 600,
				setProjection() {},
				setViewport(x, y, w, h) {
					viewportSet = [x, y, w, h];
				},
			};
			cam._setupNonDefaultProjection(stubRenderer);
			expect(viewportSet).not.toBeNull();
			// Y-flip: canvas-top-y = 64 → WebGL-bottom-y = 600 - 64 - 192 = 344
			expect(viewportSet).toEqual([32, 344, 256, 192]);
		});
	});

	describe("lookAt", () => {
		it("leaves a non-zero roll exactly alone when given no up", () => {
			// The single most load-bearing assertion for this API. `up` is
			// optional and has NO default on purpose: give it one and every
			// existing camera that had banked its horizon is silently
			// levelled the next time it looks at something.
			const cam = new Camera3d(0, 0, 800, 600);
			cam.pos.set(0, 0, 0);
			cam.roll = 0.7;
			cam.lookAt(0, 10, 100);
			expect(cam.roll).toBe(0.7);
		});

		it("solves the same yaw and pitch it always did, to the last bit", () => {
			// Pinned with `toBe`, not `toBeCloseTo`: the no-up path must stay
			// the original two expressions rather than being re-routed
			// through the basis decode, which would agree to ~1e-7 and no
			// further.
			const cam = new Camera3d(0, 0, 800, 600);
			cam.pos.set(1, 2);
			cam.depth = 3;
			cam.lookAt(7, -4, 11);
			expect(cam.yaw).toBe(Math.atan2(6, 8));
			expect(cam.pitch).toBe(Math.atan2(6, Math.hypot(6, 8)));
		});

		it("still dispatches every call shape", () => {
			// none of the object forms had a test before the overloads were
			// added, so this pins the branch they were added on top of
			const cam = new Camera3d(0, 0, 800, 600);
			cam.pos.set(0, 0, 0);

			cam.lookAt(new Vector3d(0, 0, 100));
			expect(cam.yaw).toBeCloseTo(0, 6);

			cam.lookAt({ x: 100, y: 0, z: 0 });
			expect(cam.yaw).toBeCloseTo(Math.PI / 2, 6);

			// `.pos` form, placed away from the origin so it discriminates
			const target = new Renderable(0, 0, 8, 8);
			target.pos.set(-100, 0, 0);
			cam.lookAt(target);
			expect(cam.yaw).toBeCloseTo(-Math.PI / 2, 6);

			// z defaults to 0 in the numeric form
			cam.lookAt(0, 10);
			expect(cam.pitch).toBeLessThan(0);
		});

		it("derives yaw from XZ direction (target to the right → positive yaw)", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			cam.pos.set(0, 0, 0);
			// target directly to the right (+x), at the same z+depth
			cam.lookAt(10, 0, 1);
			// atan2(10, 1) ≈ PI/2 - epsilon. Direction to the right.
			expect(cam.yaw).toBeGreaterThan(0);
		});

		it("derives pitch from vertical direction", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			cam.pos.set(0, 0, 0);
			// target below the camera (positive y in Y-down)
			cam.lookAt(0, 10, 1);
			// Y-down: pitch should be negative (camera points downward)
			expect(cam.pitch).toBeLessThan(0);
		});

		it("yaw=0, pitch=0 when target is straight ahead (+z)", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			cam.pos.set(0, 0, 0);
			cam.lookAt(0, 0, 100);
			expect(cam.yaw).toBeCloseTo(0, 5);
			expect(cam.pitch).toBeCloseTo(0, 5);
		});

		it("setLookAt accepts Vector3d", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			cam.pos.set(0, 0, 0);
			cam.setLookAt(new Vector3d(0, 0, 100));
			expect(cam.yaw).toBeCloseTo(0, 5);
			expect(cam.pitch).toBeCloseTo(0, 5);
		});

		it("returns this for chaining", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			expect(cam.lookAt(1, 2, 3)).toBe(cam);
			expect(cam.setLookAt(new Vector3d(1, 2, 3))).toBe(cam);
		});
	});

	describe("followOffset / target follow", () => {
		it("setFollowOffset sets the offset vector", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			cam.setFollowOffset(1, 2, 3);
			expect(cam.followOffset.x).toBe(1);
			expect(cam.followOffset.y).toBe(2);
			expect(cam.followOffset.z).toBe(3);
		});

		it("setFollowOffset returns this for chaining", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			expect(cam.setFollowOffset(0, 0, 0)).toBe(cam);
		});

		it("updateTarget resolves to target.pos + followOffset", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			const target = new Vector3d(100, 50, 200);
			cam.target = target;
			cam.setFollowOffset(0, -5, -10);

			cam.updateTarget();

			expect(cam.pos.x).toBe(100); // target.x + 0
			expect(cam.pos.y).toBe(45); // target.y + -5
			expect(cam.pos.z).toBe(190); // target.z + -10
		});

		it("follow() starts at the target, then trails behind it by its damping", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			const target = new Vector3d(100, 50, 200);
			cam.setFollowOffset(0, -5, -10);
			cam.follow(target, cam.AXIS.BOTH, 0.1);
			expect(cam.pos.x).toBe(100);
			expect(cam.pos.y).toBe(45);
			expect(cam.pos.z).toBe(190);

			// one frame at the target rate covers the damping's share
			target.set(200, 150, 300);
			cam.updateTarget(1000 / timer.maxfps);
			expect(cam.pos.x).toBeCloseTo(110, 3);
			expect(cam.pos.y).toBeCloseTo(55, 3);
			expect(cam.pos.z).toBeCloseTo(200, 3);
		});

		it("a damped follow is as fast at any frame rate", () => {
			const after = (frames) => {
				const cam = new Camera3d(0, 0, 800, 600);
				const target = new Vector3d(0, 0, 0);
				cam.follow(target, cam.AXIS.BOTH, 0.1);
				target.set(100, 0, 100);
				for (let i = 0; i < frames; i++) {
					cam.updateTarget(500 / frames);
				}
				return cam.pos.z;
			};
			expect(after(15)).toBeCloseTo(after(60), 3);
			expect(after(60)).toBeGreaterThan(90);
		});

		it("follow() without a damping stays exactly on the target", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			const target = new Vector3d(0, 0, 0);
			cam.follow(target);
			target.set(100, 20, 300);
			cam.updateTarget(16);
			expect(cam.pos.x).toBe(100);
			expect(cam.pos.y).toBe(20);
			expect(cam.pos.z).toBe(300);
		});

		/** a turn of a renderable about the vertical */
		const facing = (yaw) => {
			const target = new Renderable(100, 50, 32, 32);
			target.depth = 200;
			target.currentTransform.rotate(yaw, new Vector3d(0, 1, 0));
			return target;
		};

		it("followRotation keeps the camera behind its target, facing the same way", () => {
			for (const yaw of [0, 0.7, Math.PI / 2, -2.5]) {
				const cam = new Camera3d(0, 0, 800, 600);
				cam.setFollowOffset(3, -5, -10);
				cam.pitch = -0.4;
				cam.followRotation = true;
				cam.follow(facing(yaw), cam.AXIS.BOTH, 0.1);
				expect(cam.yaw).toBeCloseTo(yaw, 5);
				expect(cam.pitch).toBe(-0.4);
				// ten behind it, and three to its right
				const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
				expect(cam.pos.x).toBeCloseTo(100 - 10 * sin + 3 * cos, 3);
				expect(cam.pos.y).toBeCloseTo(45, 3);
				expect(cam.pos.z).toBeCloseTo(200 - 10 * cos - 3 * sin, 3);
			}
		});

		it("followRotation reads a model's own yaw, whichever way its file faces", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			const model = new Mesh(0, 0, {
				vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
				uvs: new Float32Array(6),
				indices: new Uint16Array([0, 1, 2]),
				width: 10,
				rightHanded: true,
			});
			model.yaw = 1.2;
			cam.followRotation = true;
			cam.follow(model);
			expect(cam.yaw).toBeCloseTo(1.2, 5);
		});

		it("followRotation turns by rotationDamping, the shorter way, round the target", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			const target = facing(3);
			cam.setFollowOffset(0, 0, -10);
			cam.followRotation = true;
			cam.rotationDamping = 0.1;
			cam.follow(target, cam.AXIS.BOTH, 0.1);
			target.currentTransform
				.identity()
				.rotate(3 - 2 * Math.PI + 1, new Vector3d(0, 1, 0));
			for (let i = 0; i < 5; i++) {
				cam.updateTarget(1000 / timer.maxfps);
				// on its circle all the way: it does not cut across
				expect(Math.hypot(cam.pos.x - 100, cam.pos.z - 200)).toBeCloseTo(10, 3);
			}
			expect(cam.yaw).toBeCloseTo(3 + 1 - 0.9 ** 5, 3);
			// 0 holds it
			cam.rotationDamping = 0;
			const held = cam.yaw;
			cam.updateTarget(100);
			expect(cam.yaw).toBeCloseTo(held, 10);
		});

		it("its pitch is an angle of its view, past 1 too: it leans nothing in 2D", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			const projection = [...cam.projectionMatrix.val];
			const { left, top, right, bottom } = cam.worldView;
			const at = cam.localToWorld(20, 30);
			cam.pitch = 1.4;
			expect(cam.pitch).toBe(1.4);
			expect([...cam.projectionMatrix.val]).toEqual(projection);
			const seen = cam.worldView;
			expect([seen.left, seen.top, seen.right, seen.bottom]).toEqual([
				left,
				top,
				right,
				bottom,
			]);
			const again = cam.localToWorld(20, 30);
			expect([again.x, again.y]).toEqual([at.x, at.y]);
			expect(cam.getForward(new Vector3d()).y).toBeCloseTo(-Math.sin(1.4), 5);
		});

		it("followRotation leaves the camera's yaw alone for a position, and is off after a reset", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			cam.yaw = 0.5;
			cam.followRotation = true;
			cam.setFollowOffset(0, 0, -10);
			cam.follow(new Vector3d(1, 2, 3));
			expect(cam.yaw).toBe(0.5);
			expect(cam.pos.z).toBe(-7);
			cam.reset();
			expect(cam.followRotation).toBe(false);
			expect(cam.rotationDamping).toBe(1);
		});

		it("updateTarget with Renderable target uses target.pos", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			const target = new Renderable(10, 20, 32, 32);
			cam.target = target.pos;
			cam.setFollowOffset(0, 0, -8);

			cam.updateTarget();

			expect(cam.pos.x).toBe(10);
			expect(cam.pos.y).toBe(20);
			expect(cam.pos.z).toBe(-8); // pos.z defaults to 0, + offset.z
		});

		it("updateTarget tracks z from a Renderable with non-zero depth (Copilot review #1463)", () => {
			// Regression: `Camera2d.follow(renderable)` assigns
			// `cam.target = renderable.pos`, which is an
			// ObservableVector3d (not a plain Vector3d). The first cut
			// of updateTarget did `target instanceof Vector3d` to read
			// z, which silently treated z as 0 for every Renderable
			// target. Duck-typed `typeof target.z === "number"` fixes it.
			const cam = new Camera3d(0, 0, 800, 600);
			const target = new Renderable(10, 20, 32, 32);
			target.pos.z = 500; // non-zero depth — this MUST flow to the camera
			cam.target = target.pos;
			cam.setFollowOffset(0, 0, -8);

			cam.updateTarget();

			expect(cam.pos.x).toBe(10);
			expect(cam.pos.y).toBe(20);
			expect(cam.pos.z).toBe(492); // target.pos.z (500) + offset.z (-8)
		});

		it("no-op when target is null (falls through to Camera2d behavior)", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			cam.pos.set(50, 60, 70);
			cam.target = null;

			cam.updateTarget();

			// position unchanged
			expect(cam.pos.x).toBe(50);
			expect(cam.pos.y).toBe(60);
			expect(cam.pos.z).toBe(70);
		});
	});

	describe("isVisible of a mesh modelled away from its origin", () => {
		/** a road 2 wide and 400 long, from its origin forward */
		const road = (settings = {}) => {
			return new Mesh(0, 0, {
				shape: new Box3d(0, 0, 200, 2, 0, 400),
				...settings,
			});
		};
		const camera = (x, y, z) => {
			const cam = new Camera3d(0, 0, 800, 600);
			cam.setPosition(x, y, z);
			cam.update(16);
			return cam;
		};

		it("sees the far end of one whose origin is behind it", () => {
			expect(camera(0, -10, 100).isVisible(road())).toBe(true);
		});

		it("does not see one that is all behind it", () => {
			expect(camera(0, -10, 700).isVisible(road())).toBe(false);
		});

		it("follows its turn, its scale and its parents", () => {
			// turned round, it runs the other way
			const turned = road();
			turned.rotate(Math.PI, new Vector3d(0, 1, 0));
			expect(camera(0, -10, 300).isVisible(turned)).toBe(false);
			expect(camera(0, -10, -300).isVisible(turned)).toBe(true);
			// three times as long
			expect(camera(0, -10, 900).isVisible(road({ scale: 3 }))).toBe(true);
			const parent = new Container(0, 0, 10, 10);
			const child = road();
			parent.addChild(child, 0);
			parent.pos.z = 600;
			expect(camera(0, -10, 700).isVisible(child)).toBe(true);
		});
	});

	describe("isVisible (plane-based frustum culling)", () => {
		// Camera2d's `isVisible` tests a 2D rect overlap against
		// `worldView` — invalid under perspective, because the visible
		// region is a frustum that widens with distance and rotates
		// with the camera. Camera3d overrides to do proper plane-based
		// frustum culling: each renderable's bounding sphere is tested
		// against the six frustum planes built in `update()`.
		const setupCam = () => {
			const cam = new Camera3d(0, 0, 800, 600);
			// camera behind the origin, looking straight ahead
			cam.pos.set(0, 0, -200);
			cam.yaw = 0;
			cam.pitch = 0;
			cam.update(); // rebuild planes for the current pose
			return cam;
		};

		it("sprite in front of the camera is visible", () => {
			const cam = setupCam();
			const sprite = new Renderable(0, 0, 32, 32);
			sprite.pos.z = 200; // in front of camera at z=-200
			expect(cam.isVisible(sprite)).toBe(true);
		});

		it("sprite behind the camera is culled", () => {
			const cam = setupCam();
			const sprite = new Renderable(0, 0, 32, 32);
			sprite.pos.z = -500; // behind camera at z=-200 (past near plane)
			expect(cam.isVisible(sprite)).toBe(false);
		});

		it("sprite far past the far plane is culled", () => {
			const cam = setupCam();
			const sprite = new Renderable(0, 0, 32, 32);
			sprite.pos.z = 5000; // past far=1000
			expect(cam.isVisible(sprite)).toBe(false);
		});

		it("sprite far to the right (outside horizontal FOV) is culled", () => {
			const cam = setupCam();
			const sprite = new Renderable(5000, 0, 32, 32);
			sprite.pos.z = 100;
			expect(cam.isVisible(sprite)).toBe(false);
		});

		it("rotating the camera brings a previously off-screen sprite into view", () => {
			const cam = setupCam();
			// sprite at world z = -400: behind camera (which is at z = -200
			// looking +Z, so anything at z < -200 is behind it)
			const sprite = new Renderable(0, 0, 64, 64);
			sprite.pos.z = -400;
			expect(cam.isVisible(sprite)).toBe(false);

			// turn 180° around Y — camera now faces -Z, sprite at z=-400
			// is in front
			cam.yaw = Math.PI;
			cam.update();
			expect(cam.isVisible(sprite)).toBe(true);
		});

		it("delegates to Camera2d's 2D rect test for floating elements", () => {
			const cam = setupCam();
			const inViewport = new Renderable(100, 100, 32, 32);
			inViewport.floating = true;
			expect(cam.isVisible(inViewport)).toBe(true);

			const outsideViewport = new Renderable(5000, 5000, 32, 32);
			outsideViewport.floating = true;
			expect(cam.isVisible(outsideViewport)).toBe(false);
		});

		// ---- vertical FOV / pitch ----

		it("sprite far above the camera (outside vertical FOV) is culled", () => {
			const cam = setupCam();
			// Y-down: large negative y is "above" (off the top of the screen)
			const sprite = new Renderable(0, -5000, 32, 32);
			sprite.pos.z = 100;
			expect(cam.isVisible(sprite)).toBe(false);
		});

		it("sprite far below the camera (outside vertical FOV) is culled", () => {
			const cam = setupCam();
			const sprite = new Renderable(0, 5000, 32, 32);
			sprite.pos.z = 100;
			expect(cam.isVisible(sprite)).toBe(false);
		});

		it("pitching up reveals a sprite that's above the original frustum", () => {
			const cam = setupCam();
			// sprite well above the camera in Y-down coords
			const sprite = new Renderable(0, -800, 32, 32);
			sprite.pos.z = 200;
			expect(cam.isVisible(sprite)).toBe(false);

			// pitch up — frustum tilts to include things above
			cam.pitch = Math.PI / 3; // 60° upward
			cam.update();
			expect(cam.isVisible(sprite)).toBe(true);
		});

		it("pitching down reveals a sprite that's below the original frustum", () => {
			const cam = setupCam();
			const sprite = new Renderable(0, 800, 32, 32);
			sprite.pos.z = 200;
			expect(cam.isVisible(sprite)).toBe(false);

			cam.pitch = -Math.PI / 3; // 60° downward
			cam.update();
			expect(cam.isVisible(sprite)).toBe(true);
		});

		// ---- sphere edge cases ----

		it("sprite straddling the near plane (center behind, radius pokes through) is visible", () => {
			const cam = new Camera3d(0, 0, 800, 600, { near: 1, far: 1000 });
			cam.pos.set(0, 0, 0);
			cam.update();
			// sprite center at z=-0.5 (behind near plane at z=1) but radius
			// large enough that the sphere overlaps the near plane
			const sprite = new Renderable(0, 0, 200, 200);
			sprite.pos.z = -0.5;
			expect(cam.isVisible(sprite)).toBe(true);
		});

		it("sprite at exactly the far plane is visible (edge of frustum)", () => {
			const cam = new Camera3d(0, 0, 800, 600, { near: 0.1, far: 1000 });
			cam.pos.set(0, 0, 0);
			cam.update();
			const sprite = new Renderable(0, 0, 32, 32);
			sprite.pos.z = 1000; // exactly at far
			expect(cam.isVisible(sprite)).toBe(true);
		});

		it("very small sprite (1px) deep in the frustum is still classified correctly", () => {
			const cam = setupCam();
			const sprite = new Renderable(0, 0, 1, 1);
			sprite.pos.z = 500; // well inside frustum
			expect(cam.isVisible(sprite)).toBe(true);
		});

		// ---- off-axis camera positions ----

		it("works with camera offset in X (not just at origin)", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			cam.pos.set(1000, 0, 0); // camera shifted right
			cam.update();
			// sprite at world (1000, 0, 200) is straight ahead of THIS camera
			const sprite = new Renderable(1000, 0, 32, 32);
			sprite.pos.z = 200;
			expect(cam.isVisible(sprite)).toBe(true);
			// sprite at world (0, 0, 200) is 1000 units to the left of camera —
			// outside the horizontal FOV
			const sprite2 = new Renderable(0, 0, 32, 32);
			sprite2.pos.z = 200;
			expect(cam.isVisible(sprite2)).toBe(false);
		});

		// ---- narrow FOV ----

		it("narrow FOV culls sprites that wide FOV would include", () => {
			const wideCam = new Camera3d(0, 0, 800, 600, { fov: Math.PI / 2 });
			wideCam.pos.set(0, 0, -200);
			wideCam.update();
			const narrowCam = new Camera3d(0, 0, 800, 600, {
				fov: Math.PI / 12, // 15° — very narrow telephoto
			});
			narrowCam.pos.set(0, 0, -200);
			narrowCam.update();

			// sprite off to the side: wide FOV should see it, narrow shouldn't
			const sprite = new Renderable(150, 0, 32, 32);
			sprite.pos.z = 100;
			expect(wideCam.isVisible(sprite)).toBe(true);
			expect(narrowCam.isVisible(sprite)).toBe(false);
		});

		// ---- regression: PR #1464 user report ----

		it("user-reported regression: sprites stay visible after a single left-arrow click", () => {
			// Reproduces the exact scenario from the user report on
			// PR #1464: Camera3d example with 3 monsters at z=200/400/600,
			// camera at (0, 0, -300) orbiting target z=400 at distance=700,
			// one left-arrow click (yaw -= 0.15). Pre-frustum-culling fix,
			// inheriting Camera2d's worldView 2D-rect test silently culled
			// the monsters because the rect was at the camera's pos.x/y,
			// not in the actual perspective view.
			const cam = new Camera3d(0, 0, 1024, 768, {
				fov: Math.PI / 3,
				near: 0.1,
				far: 1000,
			});

			const sprites = [200, 400, 600].map((z) => {
				const s = new Renderable(0, 0, 112, 112); // monster size after 0.5 scale
				s.pos.z = z;
				return s;
			});

			// initial camera pose: yaw=0 pitch=0 distance=700 orbiting z=400
			const orbit = (yaw, pitch, distance, target) => {
				cam.pos.set(
					Math.sin(yaw) * Math.cos(pitch) * -distance,
					Math.sin(pitch) * distance,
					target - Math.cos(yaw) * Math.cos(pitch) * distance,
				);
				cam.lookAt(0, 0, target);
				cam.update();
			};

			orbit(0, 0, 700, 400);
			// at initial pose, all 3 monsters in front of camera → visible
			for (const s of sprites) {
				expect(cam.isVisible(s)).toBe(true);
			}

			// simulate one left-arrow click — yaw decreases by 0.15
			orbit(-0.15, 0, 700, 400);
			// regression: every monster must STILL be visible after the
			// camera orbits slightly. Pre-fix, all 3 silently disappeared.
			for (const s of sprites) {
				expect(cam.isVisible(s)).toBe(true);
			}

			// stress: 8 clicks to the left (yaw = -1.2 ≈ 69°) — camera
			// orbits to the side; front monster might rotate out of view
			// but the middle (target) one should remain inside
			orbit(-1.2, 0, 700, 400);
			expect(cam.isVisible(sprites[1])).toBe(true); // middle, orbited around
		});

		// ---- multi-update consistency ----

		it("planes update correctly on every update() call (no stale state)", () => {
			const cam = setupCam();
			const sprite = new Renderable(0, 0, 32, 32);
			sprite.pos.z = 200;
			expect(cam.isVisible(sprite)).toBe(true);

			// move camera way off, no update yet. This used to pin the stale
			// answer (the planes only rebuilt in update()), which is exactly
			// what made culling lag a frame behind a camera moved from a
			// GAME_UPDATE listener (see camera3d_cull_same_frame.spec.js):
			// isVisible now rebuilds them itself once the camera has changed
			cam.pos.set(10000, 10000, 10000);
			expect(cam.isVisible(sprite)).toBe(false);

			// after update, planes refresh and reflect the new pose
			cam.update();
			expect(cam.isVisible(sprite)).toBe(false);

			// move back, update again — planes refresh
			cam.pos.set(0, 0, -200);
			cam.update();
			expect(cam.isVisible(sprite)).toBe(true);
		});

		// ---- regression: nested container child z is local ----
		// PR #1464 review: `isVisible` mixes `getAbsolutePosition()`
		// (which sums ancestor x/y) with `obj.depth` (which is the
		// local pos.z), so a child inside a container that itself has
		// a non-zero depth gets culled at its local z instead of its
		// world z. For example: a particle at local z=0 inside an
		// emitter at world z=500 should be inside the frustum at
		// world z=500, but the current code tests it at z=0.
		it("child inside a deep container is tested at its WORLD z, not local z", async () => {
			// Camera at world z=100 with a tight near=10 / far=300 frustum
			// so its visible z range is [110, 400]. Place the parent
			// container at world z=200 and the child at LOCAL z=0:
			//   - true world z of child = parent.z + child.z = 200 → INSIDE
			//   - obj.depth (= local pos.z) = 0                 → OUTSIDE
			// The current `isVisible` reads `obj.depth` and tests at z=0,
			// returning false; the fix should test at the true world z
			// and return true.
			const cam = new Camera3d(0, 0, 800, 600, { near: 10, far: 300 });
			cam.pos.set(0, 0, 100);
			cam.yaw = 0;
			cam.pitch = 0;
			cam.update();

			const Container = (await import("../src/renderable/container.js"))
				.default;
			const parent = new Container(0, 0, 1, 1);
			parent.autoDepth = false; // keep our explicit z, no auto-renumber
			parent.pos.z = 200;
			const child = new Renderable(0, 0, 32, 32);
			parent.addChild(child, 0);
			expect(child.pos.z).toBe(0); // local — sanity-check the test setup
			expect(cam.isVisible(child)).toBe(true);
		});

		it("ADVERSARIAL: a sizeless container (infinite bounds) is always visible, never NaN-culled", async () => {
			// A logical grouping container with no intrinsic size has
			// infinite / cleared bounds (left=+∞, right=-∞), so width/height
			// are non-finite and the bounding-sphere radius would be NaN.
			// `intersectsSphere(_, NaN)` is false, which would silently cull the
			// container AND skip its whole subtree (both draw and update). Such a
			// container can't be frustum-culled meaningfully, so it must report
			// visible and let its children be culled individually — the bug that
			// kept a GLTFModel rig (meshes nested under a sizeless container)
			// from rendering under a 3D camera.
			const cam = setupCam();
			const Container = (await import("../src/renderable/container.js"))
				.default;
			const group = new Container(0, 0); // default width/height = Infinity
			expect(group.getBounds().isFinite()).toBe(false);
			// place it well outside any finite frustum sphere — still visible
			group.pos.set(99999, 99999);
			expect(cam.isVisible(group)).toBe(true);
		});
	});

	describe("backward compat with Camera2d API", () => {
		it("near/far inherited and overridden by perspective defaults", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			// Camera2d defaults to ±1e6; Camera3d narrows to 0.1/1000
			// for meaningful perspective z resolution
			expect(cam.near).toBe(0.1);
			expect(cam.far).toBe(1000);
		});

		it("inherits shake / fade / camera-effect plumbing", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			expect(typeof cam.shake).toBe("function");
			expect(typeof cam.fadeIn).toBe("function");
			expect(typeof cam.fadeOut).toBe("function");
			expect(Array.isArray(cam.cameraEffects)).toBe(true);
		});

		it("inherits follow() from Camera2d", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			expect(typeof cam.follow).toBe("function");
		});

		it("name defaults to 'default'", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			expect(cam.name).toBe("default");
		});

		it("projectionMatrix is a Matrix3d", () => {
			const cam = new Camera3d(0, 0, 800, 600);
			expect(cam.projectionMatrix).toBeInstanceOf(Matrix3d);
		});
	});

	describe("defaultSortOn (Camera2d/3d bootstrap hint)", () => {
		it("Camera2d.defaultSortOn is 'z' (preserves pre-19.7 default)", () => {
			expect(Camera2d.defaultSortOn).toBe("z");
		});

		it("Camera3d.defaultSortOn is 'depth' (perspective painter's sort)", () => {
			expect(Camera3d.defaultSortOn).toBe("depth");
		});

		it("Camera3d.defaultSortOn is statically inherited (own property override, not the Camera2d value)", () => {
			// guards against a regression where someone deletes the
			// `static override defaultSortOn` line on Camera3d, which
			// would silently inherit Camera2d's 'z' and break all 3D apps
			expect(Object.hasOwn(Camera3d, "defaultSortOn")).toBe(true);
			expect(Camera3d.defaultSortOn).not.toBe(Camera2d.defaultSortOn);
		});

		it("A custom Camera3d subclass inherits 'depth' unless it overrides", () => {
			class MyCam extends Camera3d {}
			expect(MyCam.defaultSortOn).toBe("depth");
		});

		it("A custom Camera2d subclass can declare its own preferred mode", () => {
			class IsoCam extends Camera2d {
				static defaultSortOn = "y";
			}
			expect(IsoCam.defaultSortOn).toBe("y");
			// the base class is untouched
			expect(Camera2d.defaultSortOn).toBe("z");
		});
	});

	describe("worldToScreen", () => {
		const W = 800;
		const H = 600;
		// camera at the origin looking straight down +Z (the engine's
		// "forward / away" axis), Y-down. A forward-axis point lands at the
		// screen centre; offsets move predictably.
		const mk = () => {
			const cam = new Camera3d(0, 0, W, H);
			cam.pos.set(0, 0, 0);
			cam.lookAt(0, 0, 100); // yaw = pitch = 0, looking down +Z
			return cam;
		};

		it("projects a forward-axis point to the screen centre", () => {
			const p = mk().worldToScreen(new Vector3d(0, 0, 100));
			expect(p.x).toBeCloseTo(W / 2, 0);
			expect(p.y).toBeCloseTo(H / 2, 0);
		});

		it("maps +X world to the right and +Y world downward (Y-down)", () => {
			const cam = mk();
			const right = cam.worldToScreen(new Vector3d(10, 0, 100));
			const down = cam.worldToScreen(new Vector3d(0, 10, 100));
			expect(right.x).toBeGreaterThan(W / 2); // +X → right
			expect(right.y).toBeCloseTo(H / 2, 0);
			expect(down.y).toBeGreaterThan(H / 2); // +Y → down
			expect(down.x).toBeCloseTo(W / 2, 0);
		});

		it("keeps an on-axis point centred regardless of depth (perspective)", () => {
			const cam = mk();
			expect(cam.worldToScreen(new Vector3d(0, 0, 50)).x).toBeCloseTo(W / 2, 0);
			expect(cam.worldToScreen(new Vector3d(0, 0, 900)).x).toBeCloseTo(
				W / 2,
				0,
			);
		});

		it("foreshortens: an off-axis point's screen offset shrinks with depth", () => {
			const cam = mk();
			const close = cam.worldToScreen(new Vector3d(10, 0, 50));
			const far = cam.worldToScreen(new Vector3d(10, 0, 500));
			expect(close.x - W / 2).toBeGreaterThan(far.x - W / 2);
			expect(far.x).toBeGreaterThan(W / 2); // still right of centre
		});

		it("writes into the provided out vector and returns it", () => {
			const out = new Vector2d();
			const r = mk().worldToScreen(new Vector3d(0, 0, 100), out);
			expect(r).toBe(out);
			expect(out.x).toBeCloseTo(W / 2, 0);
		});

		it("reacts to camera yaw — a forward point shifts off-centre when the camera turns", () => {
			const cam = mk();
			const centred = cam.worldToScreen(new Vector3d(0, 0, 100)).x;
			cam.yaw = 0.3; // turn right → the point is now to the left of view
			const turned = cam.worldToScreen(new Vector3d(0, 0, 100)).x;
			expect(Math.abs(turned - centred)).toBeGreaterThan(1);
		});

		it("H3: returns null for a point behind the camera (clip w ≤ 0)", () => {
			const cam = mk(); // at origin, looking down +Z
			// in front → a real pixel
			expect(cam.worldToScreen(new Vector3d(0, 0, 100))).not.toBeNull();
			// behind the camera (−Z) → null, not a mirrored garbage pixel
			expect(cam.worldToScreen(new Vector3d(0, 0, -100))).toBeNull();
		});

		it("H3: does NOT write into `out` when the point is behind the camera", () => {
			const cam = mk();
			const out = new Vector2d();
			out.set(-12345, -67890); // sentinel
			const r = cam.worldToScreen(new Vector3d(0, 0, -50), out);
			expect(r).toBeNull();
			expect(out.x).toBe(-12345); // untouched
			expect(out.y).toBe(-67890);
		});
	});
	describe("roll", () => {
		const W = 800;
		const H = 600;
		// looking straight down +Z from the origin, as the worldToScreen
		// suite does — a forward-axis point lands dead centre, so anything a
		// roll does to an OFF-axis point is unambiguous.
		const mk = () => {
			const cam = new Camera3d(0, 0, W, H);
			cam.pos.set(0, 0, 0);
			cam.lookAt(0, 0, 100);
			return cam;
		};

		it("initializes to zero", () => {
			expect(new Camera3d(0, 0, W, H).roll).toBe(0);
		});

		it("leaves the projection untouched at roll = 0", () => {
			const cam = mk();
			const before = cam.worldToScreen(new Vector3d(10, 0, 100)).clone();
			cam.roll = 0;
			const after = cam.worldToScreen(new Vector3d(10, 0, 100));
			expect(after.x).toBeCloseTo(before.x, 5);
			expect(after.y).toBeCloseTo(before.y, 5);
		});

		it("does not move a point ON the view axis", () => {
			// the roll axis passes through the screen centre, so the one point
			// a bank must NOT move is the one it turns about
			const cam = mk();
			cam.roll = Math.PI / 3;
			const p = cam.worldToScreen(new Vector3d(0, 0, 100));
			expect(p.x).toBeCloseTo(W / 2, 0);
			expect(p.y).toBeCloseTo(H / 2, 0);
		});

		it("rotates an off-axis point about the screen centre", () => {
			// a point on the +x axis, rolled a quarter turn, lands on the
			// vertical through the centre — the radius is preserved, the angle
			// has moved by exactly 90 degrees
			const cam = mk();
			const flat = cam.worldToScreen(new Vector3d(10, 0, 100)).clone();
			const radius = Math.abs(flat.x - W / 2);
			expect(radius).toBeGreaterThan(1); // guard: the fixture must be off-axis

			cam.roll = Math.PI / 2;
			const rolled = cam.worldToScreen(new Vector3d(10, 0, 100));
			expect(rolled.x).toBeCloseTo(W / 2, 0);
			expect(Math.abs(rolled.y - H / 2)).toBeCloseTo(radius, 0);
		});

		it("is signed: opposite rolls mirror across the axis", () => {
			const cam = mk();
			cam.roll = Math.PI / 4;
			const cw = cam.worldToScreen(new Vector3d(10, 0, 100)).clone();
			cam.roll = -Math.PI / 4;
			const ccw = cam.worldToScreen(new Vector3d(10, 0, 100));
			// same distance from the centre line, opposite sides of it
			expect(cw.y - H / 2).toBeCloseTo(-(ccw.y - H / 2), 0);
			expect(cw.x).toBeCloseTo(ccw.x, 0);
		});

		it("a full turn returns the projection to where it started", () => {
			const cam = mk();
			const before = cam.worldToScreen(new Vector3d(10, -7, 100)).clone();
			cam.roll = Math.PI * 2;
			const after = cam.worldToScreen(new Vector3d(10, -7, 100));
			expect(after.x).toBeCloseTo(before.x, 0);
			expect(after.y).toBeCloseTo(before.y, 0);
		});

		it("rolls the basis: the right axis tilts, the forward axis does not", () => {
			// roll turns the camera ABOUT its forward axis, so `forward` is the
			// one basis vector a bank must leave alone
			const cam = mk();
			const right = new Vector3d();
			const up = new Vector3d();
			const forward = new Vector3d();

			cam.roll = 0;
			cam.getBasis(right, up, forward);
			const forward0 = forward.clone();
			const right0 = right.clone();

			cam.roll = Math.PI / 2;
			cam.getBasis(right, up, forward);
			expect(forward.x).toBeCloseTo(forward0.x, 5);
			expect(forward.y).toBeCloseTo(forward0.y, 5);
			expect(forward.z).toBeCloseTo(forward0.z, 5);
			// the right axis has swung a quarter turn away from where it was
			const dot = right.x * right0.x + right.y * right0.y + right.z * right0.z;
			expect(dot).toBeCloseTo(0, 5);
		});

		it("is absolute, not cumulative: assigning twice does not double it", () => {
			const cam = mk();
			cam.roll = 0.3;
			cam.roll = 0.3;
			expect(cam.roll).toBeCloseTo(0.3, 6);
			// and the projection agrees with a camera that got there in one step
			const twice = cam.worldToScreen(new Vector3d(10, 0, 100)).clone();
			const once = mk();
			once.roll = 0.3;
			const direct = once.worldToScreen(new Vector3d(10, 0, 100));
			expect(twice.x).toBeCloseTo(direct.x, 4);
			expect(twice.y).toBeCloseTo(direct.y, 4);
		});

		it("does NOT touch currentTransform (the 3D view never reads it)", () => {
			// the 2D accessor rolls by rotating currentTransform; the 3D
			// override must not, or a 3D camera ends up with a transform that
			// draws nothing but still skews worldToLocal
			const cam = mk();
			cam.roll = 0.9;
			expect(cam.currentTransform.isIdentity()).toBe(true);
		});

		it("the frustum follows the bank", () => {
			// The planes are extracted from projection x view, so a roll has to
			// reach culling too. A tall-thin camera sees far along its own up
			// axis and not along its right axis; rolling a quarter turn must
			// swap which of the two a point is visible in.
			const cam = new Camera3d(0, 0, 200, 900);
			cam.pos.set(0, 0, 0);
			cam.lookAt(0, 0, 100);
			// fov 60 deg at z=400 -> half-height tan(30)*400 = 231, and
			// half-width = 231 * (200/900) = 51. y=150 clears the tall axis
			// and busts the narrow one, so the bank decides visibility.
			const probe = new Renderable(0, 0, 1, 1);
			probe.pos.set(0, 150, 400);
			probe.depth = 400;

			cam.roll = 0;
			cam.update(16);
			expect(cam.isVisible(probe)).toBe(true);

			cam.roll = Math.PI / 2;
			cam.update(16);
			expect(cam.isVisible(probe)).toBe(false);
		});

		it("survives the container apply/revert round trip", () => {
			// `_applyContainerViewTransform` must be undone exactly by its
			// revert, or the transform leaks into whatever draws next
			const cam = mk();
			cam.roll = 0.7;
			const container = new Renderable(0, 0, 1, 1);
			container.currentTransform.identity();
			const before = new Matrix3d().copy(container.currentTransform);

			cam._applyContainerViewTransform(container, 5, 9);
			expect(container.currentTransform.isIdentity()).toBe(false);
			cam._revertContainerViewTransform(container, 5, 9);

			const a = container.currentTransform.val;
			const b = before.val;
			for (let i = 0; i < 16; i++) {
				expect(a[i]).toBeCloseTo(b[i], 5);
			}
		});
		// Not a defect — a measurement, kept so the numbers behind a recurring
		// "the shadow is missing" report stay checkable.
		//
		// A blob ground shadow is a decal lying IN the ground plane. Seen from a
		// camera only a little above that plane it is viewed at a grazing angle,
		// so its on-screen HEIGHT falls off with the square of the distance while
		// its width falls off linearly. Past a certain range it is thinner than a
		// pixel and no opacity can rescue it, because the primitive covers no
		// sample point at all.
		//
		// jungleRabbit's numbers: camera ~221 units above the water, 480x270,
		// 60-degree vertical fov. A carrot's blob is ~41 units across.
		describe("ground-plane decals at grazing incidence", () => {
			const W = 480;
			const H = 270;
			const CAM_HEIGHT = 221;

			/** screen height in px of a `size`-deep ground patch `dist` ahead */
			const patchHeightPx = (dist, size) => {
				const cam = new Camera3d(0, 0, W, H);
				cam.fov = Math.PI / 3;
				cam.pos.set(0, 0, 0);
				cam.depth = 0;
				cam.lookAt(0, 0, 100);
				// two points on the ground plane, `size` apart in depth
				const near = cam.worldToScreen(new Vector3d(0, CAM_HEIGHT, dist));
				const far = cam.worldToScreen(new Vector3d(0, CAM_HEIGHT, dist + size));
				return near === null || far === null ? 0 : Math.abs(near.y - far.y);
			};

			it("falls off quadratically, not linearly, with distance", () => {
				// doubling the distance quarters the height — the property that
				// makes a decal vanish so much faster than the object casting it
				const a = patchHeightPx(1000, 41);
				const b = patchHeightPx(2000, 41);
				expect(a / b).toBeGreaterThan(3.4);
				expect(a / b).toBeLessThan(4.6);
			});

			it("is sub-pixel well before the far plane", () => {
				// the reported symptom: nothing renders, at any opacity
				expect(patchHeightPx(620, 41)).toBeGreaterThan(3);
				expect(patchHeightPx(5820, 41)).toBeLessThan(1);
			});

			it("cannot be rescued by making the blob bigger", () => {
				// visibility range goes as sqrt(size), so 2.5x the blob buys 1.6x
				// the range — still sub-pixel where a carrot actually spawns
				expect(patchHeightPx(5820, 41 * 2.5)).toBeLessThan(1);
			});
		});
	});
});
