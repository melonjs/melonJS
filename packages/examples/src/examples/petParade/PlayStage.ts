/**
 * Pet Parade: the game. `onResetEvent` builds a round, `update` runs it.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	type Application,
	audio,
	BloomEffect,
	BuiltinAdapter,
	Camera3d,
	device,
	input,
	math,
	type Renderable,
	Stage,
	state,
	Vector3d,
	VignetteEffect,
	type World,
} from "melonjs";
import { GROUND_Y, MEADOW_RADIUS, PETS } from "./constants";
import { Daylight } from "./Daylight";
import { FollowCamera } from "./FollowCamera";
import { Hero } from "./Hero";
import { Hud } from "./Hud";
import { buildMeadow } from "./Meadow";
import { Pet } from "./Pet";
import { celebrate, Dust, sparkle } from "./particles";

/** in seconds */
const TIME_LIMIT = 60;
/** whoever falls this far is put back on the meadow */
const FALL_Y = 1400;
const DROP_HEIGHT = 100;
/** before a round can be played again, in ms */
const END_PAUSE = 1000;

/** Play notes, given in Hz. */
const playTune = (notes: number[]) => {
	notes.forEach((freq, i) => {
		audio.tone({
			freq,
			duration: 0.22,
			wave: "triangle",
			gain: 0.1,
			delay: i * 0.13,
		});
	});
};

export class PlayStage extends Stage {
	private world!: World;
	private adapter!: BuiltinAdapter;
	private camera!: Camera3d;
	private follow!: FollowCamera;
	private daylight!: Daylight;
	private hud!: Hud;
	private hero!: Hero;
	private dust!: Dust;
	private pets: Pet[] = [];
	private found = 0;
	private timeLeft = TIME_LIMIT;
	/** "ready" until the hero's first step */
	private phase: "ready" | "playing" | "won" | "lost" = "ready";
	private overFor = 0;

	override onResetEvent(app: Application) {
		const { world, viewport: camera } = app;
		const { adapter } = world;
		if (!(camera instanceof Camera3d) || !(adapter instanceof BuiltinAdapter)) {
			throw new Error("Pet Parade needs a Camera3d and the built-in physics.");
		}
		this.world = world;
		this.adapter = adapter;
		// each round has a new camera, so its effects are added each time
		this.camera = camera;
		camera.addPostEffect(
			new BloomEffect(app.renderer, {
				threshold: 0.88,
				intensity: 0.45,
				radius: 3,
			}),
		);
		camera.addPostEffect(new VignetteEffect(app.renderer));

		this.found = 0;
		this.timeLeft = TIME_LIMIT;
		this.phase = "ready";
		this.overFor = 0;

		this.daylight = new Daylight(world, camera);
		buildMeadow(world);
		this.hero = new Hero(adapter);
		world.addChild(this.hero, 0);
		this.dust = new Dust();
		world.addChild(this.dust, 0);
		this.pets = PETS.map((name, i) => {
			return this.addPet(name, i);
		});
		this.follow = new FollowCamera(camera, this.hero);

		this.hud = new Hud(app);
		this.hud.showScore(this.found, this.pets.length, this.timeLeft);
		this.hud.showHint(
			device.touch
				? "drag to walk · hold the right side to run · find the lost pets!"
				: "WASD / arrows to walk · Shift to run · find the lost pets!",
		);
	}

	/** Place a pet in a ring, every other one closer to the middle. */
	private addPet(name: string, i: number) {
		const angle = (i / PETS.length) * math.TAU + 0.35;
		const radius = MEADOW_RADIUS * (i % 2 === 0 ? 0.78 : 0.45);
		const x = Math.sin(angle) * radius;
		const pet = new Pet(this.adapter, this.hero.footsteps, name, x);
		pet.onReached = () => {
			if (this.phase === "playing") {
				pet.join(this.found++);
				sparkle(this.world, pet.pos.x, pet.pos.y, pet.depth);
			}
		};
		this.world.addChild(pet, Math.cos(angle) * radius);
		return pet;
	}

	override update(dt: number) {
		// a stage updates during a pause, unlike the world
		if (!state.isPaused()) {
			if (this.phase === "won" || this.phase === "lost") {
				if (this.phase === "won") {
					this.follow.circle(dt);
				}
				this.overFor += dt;
				// "run" too: it is the only button on a touch screen
				const again =
					input.isKeyJustPressed("restart") || input.isKeyJustPressed("run");
				if (again && this.overFor > END_PAUSE) {
					state.reload();
				}
			} else {
				this.play(dt);
			}
			this.dust.follow(this.hero);
			this.catchFalls();
			this.follow.update(dt);
		}
		return super.update(dt);
	}

	/** Run the clock, and see whether the round is over. */
	private play(dt: number) {
		if (this.phase === "ready") {
			if (!this.hero.moving) {
				return;
			}
			this.phase = "playing";
			this.hud.showHint("");
		}
		this.timeLeft = Math.max(0, this.timeLeft - dt / 1000);
		this.daylight.set(1 - this.timeLeft / TIME_LIMIT);
		this.hud.showScore(this.found, this.pets.length, this.timeLeft);

		if (this.found === this.pets.length) {
			this.win();
		} else if (this.timeLeft === 0) {
			this.lose();
		}
	}

	private win() {
		this.phase = "won";
		this.hero.pose("emote-yes");
		for (const pet of this.pets) {
			pet.dancing = true;
		}
		celebrate(this.world, this.hero);
		playTune([523, 659, 784, 1047]);
		this.hud.showBanner("Parade complete!");
		this.showResult(`All pets home with ${Math.ceil(this.timeLeft)}s to spare`);
	}

	private lose() {
		this.phase = "lost";
		this.hero.pose("sit");
		playTune([392, 330, 262]);
		this.hud.showBanner("The sun has set...");
		this.showResult(`You found ${this.found} of ${this.pets.length}`);
	}

	private showResult(result: string) {
		const again = device.touch ? "tap the right side" : "press R";
		this.hud.showHint(`${result} · ${again} to play again`);
	}

	/** Put back whoever fell off the meadow. */
	private catchFalls() {
		const { hero } = this;
		if (hero.pos.y > FALL_Y) {
			this.putBack(hero, 0, 0);
			this.follow.cut();
			// a flash hides the jump
			this.camera.fadeOut("#fdf3dc", 400);
		}
		for (const pet of this.pets) {
			if (pet.pos.y > FALL_Y) {
				this.putBack(pet, hero.pos.x, hero.depth);
			}
		}
	}

	/** Drop someone onto the meadow. Bodies are moved through the physics. */
	private putBack(who: Renderable, x: number, z: number) {
		this.adapter.setPosition(who, new Vector3d(x, GROUND_Y - DROP_HEIGHT, z));
		this.adapter.setVelocity(who, new Vector3d());
	}
}
