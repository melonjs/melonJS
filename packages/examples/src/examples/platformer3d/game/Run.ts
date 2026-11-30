/**
 * melonJS — 3D Platformer: one run of the level, and its rules.
 *
 * It builds the level, the hero, the camera and what is drawn over them,
 * then referees: it counts the coins and the falls, and ends the run at the
 * flag. The pieces of the level and the hero report to it (`LevelHost`,
 * `HeroHost`).
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	type Application,
	audio,
	Camera3d,
	event,
	type PhysicsAdapter,
	Renderable,
	timer,
	type Vector3d,
} from "melonjs";
import { FollowCamera } from "../camera/FollowCamera";
import { SKY_HORIZON } from "../constants/look";
import { UNIT, yOf } from "../constants/world";
import { Hero } from "../entities/hero/Hero";
import type { HeroHost } from "../entities/hero/HeroHost";
import { Puffs } from "../fx/Puffs";
import { bindControls, unbindControls } from "../input/bindings";
import { Level, type LevelHost } from "../level/Level";
import { START } from "../level/layout/landmarks";
import { COIN_COUNT } from "../level/layout/pickups";
import { Overlay } from "../ui/Overlay";
import { celebrate } from "./celebrate";
import { Respawn, type RespawnHost } from "./Respawn";
import { RunClock } from "./RunClock";

// the card comes this long after the flag is reached
const CARD_DELAY = 900;

export class Run
	extends Renderable
	implements HeroHost, LevelHost, RespawnHost
{
	readonly adapter: PhysicsAdapter;
	readonly hero: Hero;
	// the run's numbers
	coins = 0;
	falls = 0;
	over = false;

	private readonly camera: Camera3d;
	private readonly follow: FollowCamera;
	private readonly level: Level;
	private readonly puffs: Puffs;
	private readonly overlay: Overlay;
	private readonly clock = new RunClock();
	private readonly respawn: Respawn;
	// the timer that shows the card, a moment after the flag is reached
	private cardTimer: number | null = null;
	private readonly onResize = (width: number, height: number) => {
		this.overlay.layout(width, height);
	};

	/**
	 * Build a run into the application's world.
	 * @param app - the running application
	 */
	constructor(app: Application) {
		super(0, 0, 1, 1);
		this.name = "run";
		// it referees every frame, wherever the camera looks
		this.alwaysUpdate = true;

		const { world } = app;
		// the built-in physics: the Application was given no `physic` adapter
		this.adapter = world.adapter;
		// the application's `cameraClass` gave the stage a Camera3d of its own
		const camera = app.viewport;
		if (!(camera instanceof Camera3d)) {
			throw new Error("the 3D platformer needs a Camera3d");
		}
		this.camera = camera;

		this.level = new Level(world, this);
		this.puffs = new Puffs(world);
		this.follow = new FollowCamera(camera);
		this.respawn = new Respawn(camera, this.follow, this);

		this.hero = new Hero(this);
		this.hero.checkpoint.set(
			START.x * UNIT,
			yOf(START.top) - 8,
			START.z * UNIT,
		);
		this.hero.pos.set(this.hero.checkpoint.x, this.hero.checkpoint.y);
		// the depth is given with the child, or the world would number it
		world.addChild(this.hero, this.hero.checkpoint.z);
		this.follow.snapTo(this.hero.feet());

		this.overlay = new Overlay(app);
		this.overlay.hud.show(0, COIN_COUNT, 0);
		// the scene fades in from the sky's colour
		camera.fadeOut(SKY_HORIZON, 500);
	}

	/** the time played so far, in milliseconds */
	get time() {
		return this.clock.time;
	}

	// ── the camera's axes along the ground (HeroHost) ─────────────────────

	get cameraForward() {
		return this.follow.forward;
	}

	get cameraRight() {
		return this.follow.right;
	}

	override onActivateEvent() {
		bindControls();
		// the view is resized with the window: lay the overlay out again
		event.on(event.VIEWPORT_ONRESIZE, this.onResize);
	}

	override onDeactivateEvent() {
		unbindControls();
		event.off(event.VIEWPORT_ONRESIZE, this.onResize);
		if (this.cardTimer !== null) {
			timer.clearTimeout(this.cardTimer);
			this.cardTimer = null;
		}
	}

	// ── what the hero and the pieces ask ──────────────────────────────────

	dust(at: Vector3d, count: number) {
		this.puffs.dust(at, count);
	}

	crumble(at: Vector3d) {
		this.puffs.crumble(at);
		this.camera.shake(5, 180);
	}

	groundUnder(at: Vector3d) {
		return this.level.ground.under(at);
	}

	collect(at: Vector3d) {
		this.coins++;
		audio.play("coin", false, null, 0.6);
		this.puffs.sparkle(at);
		this.overlay.hud.bump();
	}

	finish() {
		if (this.over) {
			return;
		}
		this.over = true;
		this.hero.frozen = true;
		celebrate(this.hero, this.puffs, this.camera);
		// a timer of the engine's, which waits while the game is paused
		this.cardTimer = timer.setTimeout(
			() => {
				this.cardTimer = null;
				this.overlay.showCard({
					time: this.time,
					coins: this.coins,
					coinCount: COIN_COUNT,
					falls: this.falls,
				});
			},
			CARD_DELAY,
			true,
		);
	}

	// ── every frame ───────────────────────────────────────────────────────

	override update(dt: number) {
		const { hero } = this;
		if (!this.over && this.clock.update(dt)) {
			// the hero has found its feet: the controls need not be told
			this.overlay.hud.hideHint();
		}

		// off the level: back to the last safe platform
		if (this.respawn.check(hero) && !this.over) {
			this.falls++;
		}
		// the camera stays put while the hero drops out of the sky
		if (!this.respawn.returning) {
			this.follow.update(hero.feet(), dt, hero.grounded && !this.over);
		}

		this.overlay.hud.show(this.coins, COIN_COUNT, this.time);
		return true;
	}
}
