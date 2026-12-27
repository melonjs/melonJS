/**
 * Raptor Rush: the game. `onResetEvent` builds the world, once: it has no end,
 * so a run starts wherever the last one stopped.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	type Application,
	audio,
	BloomEffect,
	BuiltinAdapter,
	Camera3d,
	input,
	math,
	Stage,
	save,
	state,
	timer,
	VignetteEffect,
	type World,
} from "melonjs";
import { GROUND_Y, INK, METRE } from "../constants";
import { Raptor, TOP_SPEED } from "../entities/Raptor";
import { Saucer } from "../entities/Saucer";
import { ColorSplit } from "../fx/ColorSplit";
import { Effects } from "../fx/Effects";
import { Meteor } from "../fx/Meteor";
import { Shockwave } from "../fx/Shockwave";
import { sounds } from "../sounds";
import { Hud } from "../ui/Hud";
import { Course } from "../world/Course";
import { Daylight } from "../world/Daylight";
import { Ground, Lane } from "../world/Ground";
import { Jungle } from "../world/Jungle";
import { Landmarks } from "../world/Landmarks";

/** kept from one visit to the next */
const records = save.add({ raptorRushBest: 0 });

const COIN_POINTS = 10;
const STOMP_POINTS = 50;
/** a chime every so many points */
const MILESTONE = 500;
/** before another run can start, in ms */
const END_PAUSE = 700;
/** coins taken this close together climb the scale, in ms */
const STREAK_TIME = 700;

/** the camera: where it looks, from the raptor, and from where */
const VIEW = { ahead: 600, up: -230, yaw: 0.24, pitch: -0.13, distance: 1250 };
/** how closely it follows: the faster the raptor, the more it gets ahead */
const FOLLOW_DAMPING = 0.08;
/** how wide it sees, in radians */
const FOV = { strolling: 1.03, fastest: 1.17 };

/** bright enough to hide a change of sky, and to see an obstacle through */
const METEOR_FLASH = "rgba(255, 236, 200, 0.7)";
const SLIME = "#b8ff5a";

export class PlayStage extends Stage {
	private camera!: Camera3d;
	private raptor!: Raptor;
	private readonly saucer = new Saucer();
	private readonly ground = new Ground();
	private readonly lane = new Lane();
	private readonly meteor = new Meteor();
	private readonly shockwave = new Shockwave();
	private jungle!: Jungle;
	private landmarks!: Landmarks;
	private daylight!: Daylight;
	private course!: Course;
	private effects!: Effects;
	private hud!: Hud;
	private colorSplit!: ColorSplit;

	private phase: "title" | "running" | "over" | "restarting" = "title";
	/** whether a press starts a run */
	private ready = false;
	/** where the run started, and what was earned on the way */
	private start = 0;
	private coins = 0;
	private bonus = 0;
	private milestone = MILESTONE;
	private streak = 0;
	private lastCoinAt = 0;

	override onResetEvent(app: Application) {
		const { world, viewport: camera } = app;
		if (
			!(camera instanceof Camera3d) ||
			!(world.adapter instanceof BuiltinAdapter)
		) {
			throw new Error("Raptor Rush needs a Camera3d and the built-in physics.");
		}
		this.camera = camera;

		this.addScenery(world);
		this.addRaptor(world, world.adapter);
		this.addCourse(world);
		this.setUpCamera(app.renderer);

		this.hud = new Hud(app);
		this.hud.showBest(records.raptorRushBest);
		this.hud.showTitle();
		this.follow();
		this.waitForPlayer();
	}

	private addScenery(world: World) {
		this.daylight = new Daylight(world, this.camera);
		this.jungle = new Jungle(world);
		this.landmarks = new Landmarks(world);
		this.effects = new Effects(world);
		world.addChild(this.ground, 0);
		world.addChild(this.lane, 0);
		world.addChild(this.saucer, this.saucer.depth);
		world.addChild(this.meteor, this.meteor.depth);
		world.addChild(this.shockwave, 0);
	}

	private addRaptor(world: World, adapter: BuiltinAdapter) {
		this.raptor = new Raptor(adapter);
		this.raptor.onStep = () => {
			this.effects.burst("dust", this.raptor.pos.x, GROUND_Y - 14);
			sounds.step();
		};
		this.raptor.onLand = () => {
			this.effects.burst("dust", this.raptor.pos.x, GROUND_Y - 14);
			this.camera.shake(3, 90);
			sounds.land();
		};
		world.addChild(this.raptor, 0);
	}

	private addCourse(world: World) {
		this.course = new Course({
			hit: () => {
				this.end();
			},
			stomp: (alien) => {
				this.squash(alien.pos.x, alien.pos.y);
			},
			shot: (bolt) => {
				this.effects.burst("zap", bolt.pos.x, bolt.pos.y);
				sounds.shoot();
			},
			coin: (coin) => {
				this.takeCoin(coin.pos.x, coin.pos.y);
			},
		});
		world.addChild(this.course, 0);
	}

	/** Look at the raptor from the side, from a little behind and above it. */
	private setUpCamera(renderer: Application["renderer"]) {
		const { camera } = this;
		camera.setClipPlanes(20, 16000);
		camera.orbit(
			{ x: VIEW.ahead, y: GROUND_Y + VIEW.up, z: 0 },
			VIEW.yaw,
			VIEW.pitch,
			VIEW.distance,
		);
		camera.setFollowOffset(camera.pos.x, camera.pos.y, camera.depth);
		camera.follow(this.raptor, camera.AXIS.BOTH, FOLLOW_DAMPING);

		camera.addPostEffect(
			new BloomEffect(renderer, { threshold: 0.9, intensity: 0.45, radius: 3 }),
		);
		this.colorSplit = new ColorSplit(renderer);
		camera.addPostEffect(this.colorSplit);
		camera.addPostEffect(new VignetteEffect(renderer, { size: 60 }));
	}

	override onDestroyEvent() {
		audio.stopTrack();
	}

	override update(dt: number) {
		// a stage updates during a pause, unlike the world
		if (!state.isPaused()) {
			if (this.phase === "running") {
				this.course.follow(this.raptor);
				this.countScore();
			} else if (this.ready && input.isKeyJustPressed("jump")) {
				this.ready = false;
				if (this.phase === "title") {
					this.begin();
				} else {
					this.restart();
				}
			}
			this.widenView(dt);
			this.follow();
		}
		return super.update(dt);
	}

	/** Everything that goes along with the camera. */
	private follow() {
		const x = this.camera.pos.x - this.camera.followOffset.x;
		this.ground.pos.x = x;
		this.lane.pos.x = x;
		this.jungle.follow(x);
		this.landmarks.follow(x);
		this.effects.follow(x);
		this.saucer.follow(this.raptor.pos.x);

		const { characters } = this.daylight;
		this.raptor.tint.copy(characters);
		this.course.tintCharacters(characters);
	}

	/** See wider the faster it runs, which makes it feel faster still. */
	private widenView(dt: number) {
		const share = math.clamp(this.raptor.speed / TOP_SPEED, 0, 1);
		const fov = math.lerp(FOV.strolling, FOV.fastest, share);
		this.camera.fov = math.damp(this.camera.fov, fov, 2, dt / 1000);
	}

	private get score() {
		const metres = Math.floor((this.raptor.pos.x - this.start) / METRE);
		return metres + this.coins * COIN_POINTS + this.bonus;
	}

	/** Let a press start a run, once the last ones of this one are over. */
	private waitForPlayer() {
		timer.setTimeout(() => {
			this.ready = true;
		}, END_PAUSE);
	}

	/** Clear the course where it cannot be seen: behind a fade. */
	private restart() {
		this.phase = "restarting";
		this.camera.fadeIn(INK, 160, () => {
			this.begin();
			this.camera.fadeOut(INK, 260);
		});
	}

	private begin() {
		this.phase = "running";
		this.start = this.raptor.pos.x;
		this.coins = 0;
		this.bonus = 0;
		this.milestone = MILESTONE;
		this.course.clear(this.start);
		this.raptor.run();
		this.hud.clear();
		if (!audio.getCurrentTrack()) {
			audio.playTrack("jungle-confusion", 0.8);
		}
	}

	private countScore() {
		const { score } = this;
		this.hud.showScore(score, this.coins);
		if (score >= this.milestone) {
			this.hud.flash(`${this.milestone}!`);
			this.milestone += MILESTONE;
			sounds.milestone();
			this.dropMeteor();
		}
	}

	/** It gets later behind the flash of a meteor. */
	private dropMeteor() {
		const { camera } = this;
		this.meteor.launch(camera.pos.x - camera.followOffset.x, () => {
			this.daylight.advance();
			camera.fadeOut(METEOR_FLASH, 600);
			camera.shake(9, 700);
			sounds.impact();
		});
	}

	private squash(x: number, y: number) {
		this.bonus += STOMP_POINTS;
		this.raptor.bounce();
		this.effects.burst("slime", x, y - 50);
		this.shockwave.start(x, SLIME);
		this.camera.shake(6, 160);
		sounds.squash();
	}

	private takeCoin(x: number, y: number) {
		if (this.phase !== "running") {
			return;
		}
		const now = timer.getTime();
		this.streak = now - this.lastCoinAt < STREAK_TIME ? this.streak + 1 : 0;
		this.lastCoinAt = now;
		this.coins++;
		this.effects.burst("sparkle", x, y, this.raptor.speed);
		this.hud.hopCoins();
		sounds.coin(this.streak);
	}

	private end() {
		if (this.phase !== "running") {
			return;
		}
		this.phase = "over";
		this.waitForPlayer();
		this.raptor.fall();
		this.course.stop();
		this.shockwave.start(this.raptor.pos.x, "#ffffff");
		this.camera.shake(16, 350);
		this.camera.fadeOut("#ffffff", 180);
		this.colorSplit.start();
		sounds.crash();

		const { score } = this;
		const isBest = score > records.raptorRushBest;
		if (isBest) {
			records.raptorRushBest = score;
			this.hud.showBest(score);
		}
		this.hud.showScore(score, this.coins);
		this.hud.showResult(score, isBest);
	}
}
