/**
 * melonJS — 3D Platformer: one run of the level, and its rules.
 *
 * It builds the level, the hero, the camera and the HUD, then referees: it
 * counts the coins and the time, puts a hero that fell off the level back on
 * the last safe platform it stood on, and ends the run at the flag.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	type Application,
	audio,
	Camera3d,
	event,
	input,
	type PhysicsAdapter,
	Renderable,
	timer,
	Vector3d,
	type World,
} from "melonjs";
import { addKenneyCredit } from "../../kenneyCredit";
import { FollowCamera } from "../camera/FollowCamera";
import {
	CARD_DEPTH,
	FALLEN_Y,
	HUD_DEPTH,
	INK,
	SKY_HORIZON,
	UNIT,
	yOf,
} from "../constants";
import { Hero, type HeroHost } from "../entities/Hero";
import { Puffs } from "../fx/Puffs";
import {
	bindControls,
	touchControlsShown,
	unbindControls,
} from "../input/controls";
import { Level, type LevelHost } from "../level/Level";
import { COIN_COUNT, START } from "../level/layout";
import { EndCard } from "../ui/EndCard";
import { Hud } from "../ui/Hud";

const KEYS_HINT = "arrows / WASD  move     SPACE  jump, twice     Q  E  turn";
// a view narrower than this has no room for the hint
const HINT_MIN_WIDTH = 620;
// the card comes this long after the flag is reached
const CARD_DELAY = 900;

export class Run extends Renderable implements HeroHost, LevelHost {
	readonly adapter: PhysicsAdapter;
	readonly hero: Hero;
	// the run's numbers
	coins = 0;
	falls = 0;
	time = 0;
	over = false;

	private readonly world: World;
	private readonly camera: Camera3d;
	private readonly follow: FollowCamera;
	private readonly level: Level;
	private readonly puffs: Puffs;
	private readonly hud: Hud;
	private card: EndCard | null = null;
	// the clock starts with the hero's first move
	private started = false;
	// a hero being put back after a fall
	private returning = false;
	// the timer that shows the card, a moment after the flag is reached
	private cardTimer: number | null = null;
	private readonly onResize = (width: number, height: number) => {
		this.layout(width, height);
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

		this.world = app.world;
		// the built-in physics: the Application was given no `physic` adapter
		this.adapter = this.world.adapter;
		// the application's `cameraClass` gave the stage a Camera3d of its own
		const camera = app.viewport;
		if (!(camera instanceof Camera3d)) {
			throw new Error("the 3D platformer needs a Camera3d");
		}
		this.camera = camera;

		this.level = new Level(this.world, this);
		this.puffs = new Puffs(this.world);
		this.follow = new FollowCamera(camera);

		this.hero = new Hero(this);
		this.hero.checkpoint.set(
			START.x * UNIT,
			yOf(START.top) - 8,
			START.z * UNIT,
		);
		this.hero.pos.set(this.hero.checkpoint.x, this.hero.checkpoint.y);
		// the depth is given with the child, or the world would number it
		this.world.addChild(this.hero, this.hero.checkpoint.z);
		this.follow.snapTo(this.hero.feet());

		this.hud = new Hud(this.world);
		// the credit keeps to its corner by itself; it is given the HUD's
		// depth, since under a Camera3d the small depth is the one in front
		addKenneyCredit(app, INK, HUD_DEPTH);
		this.layout(camera.width, camera.height);
		this.hud.show(0, COIN_COUNT, 0);
		// the scene fades in from the sky's colour
		camera.fadeOut(SKY_HORIZON, 500);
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
		// the view is resized with the window: lay the HUD out again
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
		return this.level.groundUnder(at);
	}

	collect(at: Vector3d) {
		this.coins++;
		audio.play("coin", false, null, 0.6);
		this.puffs.sparkle(at);
		this.hud.bump();
	}

	finish() {
		if (this.over) {
			return;
		}
		this.over = true;
		this.hero.frozen = true;
		// a timer of the engine's, which waits while the game is paused
		this.cardTimer = timer.setTimeout(
			() => {
				this.cardTimer = null;
				this.showCard();
			},
			CARD_DELAY,
			true,
		);
		// confetti, of a sort, and a cheer
		const at = new Vector3d();
		for (const [dx, dy] of [
			[-60, -150],
			[60, -190],
			[0, -110],
		]) {
			this.puffs.sparkle(
				at.set(this.hero.pos.x + dx, this.hero.pos.y + dy, this.hero.depth),
			);
		}
		audio.play("coin", false, null, 0.7);
		audio.rate("coin", 1.5);
		this.camera.shake(4, 220);
	}

	// ── every frame ───────────────────────────────────────────────────────

	override update(dt: number) {
		const { hero } = this;
		if (!this.started && !this.over) {
			// any of the game's keys, pads or touch controls sets the clock off
			this.started = ["left", "right", "up", "down", "jump"].some((action) => {
				return input.keyStatus(action);
			});
			if (this.started) {
				this.hud.hideHint();
			}
		}
		if (this.started && !this.over) {
			this.time += dt;
		}

		// off the level: back to the last safe platform, through a fade
		if (hero.pos.y > FALLEN_Y && !this.returning) {
			this.returning = true;
			hero.frozen = true;
			if (!this.over) {
				this.falls++;
			}
			audio.play("fall", false, null, 0.7);
			this.camera.fadeIn(SKY_HORIZON, 220, () => {
				hero.placeAt(hero.checkpoint);
				this.follow.snapTo(hero.feet());
				hero.frozen = this.over;
				this.returning = false;
				this.camera.fadeOut(SKY_HORIZON, 320);
			});
		}

		// the camera stays put while the hero drops out of the sky
		if (!this.returning) {
			this.follow.update(hero.feet(), dt, hero.grounded && !this.over);
		}

		this.hud.show(this.coins, COIN_COUNT, this.time);
		return true;
	}

	/** The run is over: its card drops in. */
	private showCard() {
		this.card = new EndCard({
			time: this.time,
			coins: this.coins,
			coinCount: COIN_COUNT,
			falls: this.falls,
		});
		this.card.place(this.camera.width, this.camera.height);
		this.world.addChild(this.card, CARD_DEPTH);
		this.card.dropIn();
	}

	/**
	 * Place everything drawn over the scene for a view of this size.
	 * @param width - the view's width
	 * @param height - the view's height
	 */
	private layout(width: number, height: number) {
		this.hud.layout(width, height);
		this.hud.setHint(
			touchControlsShown() || width < HINT_MIN_WIDTH ? "" : KEYS_HINT,
		);
		this.card?.place(width, height);
	}
}
