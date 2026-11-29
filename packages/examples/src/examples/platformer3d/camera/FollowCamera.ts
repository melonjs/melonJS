/**
 * melonJS — 3D Platformer: the camera that follows the hero.
 *
 * It looks down on the hero from behind, and `Camera3d#orbit` puts it there:
 * a yaw, a pitch and a distance round the point it looks at. That point
 * chases the hero with `math.damp`, quickly along the ground and slowly in
 * height, so a jump does not shake the view. The yaw eases the same way: it
 * swings behind a hero walking across the view, and turns when asked to.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { type Camera3d, input, math, Vector3d } from "melonjs";
import {
	CAMERA_DISTANCE,
	CAMERA_FOLLOW_GRIP,
	CAMERA_HEIGHT_GRIP,
	CAMERA_LIFT,
	CAMERA_PITCH,
	CAMERA_STEER,
	CAMERA_TURN,
	CAMERA_TURN_GRIP,
	SKY_HORIZON,
} from "../constants";

export class FollowCamera {
	/** the camera's forward and right, along the ground */
	readonly forward = new Vector3d(0, 0, 1);
	readonly right = new Vector3d(1, 0, 0);
	/** where it is turned: 0 looks into the screen, along +Z */
	yaw = 0;
	private wantYaw = 0;
	private readonly camera: Camera3d;
	// the point it looks at
	private readonly focus = new Vector3d();

	/**
	 * Take over the stage's camera.
	 * @param camera - the stage's `Camera3d`
	 */
	constructor(camera: Camera3d) {
		this.camera = camera;
		camera.setClipPlanes(20, 12000);
		// the far platforms and clouds fade into the sky
		camera.setFog({ near: 2200, far: 9000, color: SKY_HORIZON });
	}

	/**
	 * Cut to a target, with no easing: at the start, and after a fall.
	 * @param target - the hero's feet
	 */
	snapTo(target: Vector3d) {
		this.focus.set(target.x, target.y - CAMERA_LIFT, target.z);
		this.place();
	}

	/**
	 * Follow the target, and turn.
	 * @param target - the hero's feet
	 * @param dt - the time since the last frame, in milliseconds
	 * @param steering - whether walking across the view swings the camera
	 */
	update(target: Vector3d, dt: number, steering: boolean) {
		const seconds = dt / 1000;
		// asked to turn: Q and E, or the right stick
		let turn =
			(input.isKeyPressed("turnRight") ? 1 : 0) -
			(input.isKeyPressed("turnLeft") ? 1 : 0);
		let rate = CAMERA_TURN;
		if (turn === 0 && steering) {
			// not asked: swing behind a hero walking across the view
			turn =
				(input.isKeyPressed("right") ? 1 : 0) -
				(input.isKeyPressed("left") ? 1 : 0);
			rate = CAMERA_STEER;
		}
		this.wantYaw += turn * rate * seconds;
		this.yaw = math.damp(this.yaw, this.wantYaw, CAMERA_TURN_GRIP, seconds);

		const { focus } = this;
		focus.x = math.damp(focus.x, target.x, CAMERA_FOLLOW_GRIP, seconds);
		focus.z = math.damp(focus.z, target.z, CAMERA_FOLLOW_GRIP, seconds);
		focus.y = math.damp(
			focus.y,
			target.y - CAMERA_LIFT,
			CAMERA_HEIGHT_GRIP,
			seconds,
		);
		this.place();
	}

	/** Put the camera where the yaw says, looking at the focus. */
	private place() {
		// a narrow view (a phone held upright) stands further back
		const aspect = this.camera.width / this.camera.height;
		const distance = CAMERA_DISTANCE * (aspect < 1 ? 1.2 + (1 - aspect) : 1);
		this.camera.orbit(this.focus, this.yaw, CAMERA_PITCH, distance);

		// the camera's own axes, laid flat: it looks down on the hero, and
		// the hero walks along the ground
		this.camera.getForward(this.forward);
		this.camera.getRight(this.right);
		for (const axis of [this.forward, this.right]) {
			axis.y = 0;
			axis.normalize();
		}
	}
}
