/**
 * melonJS — Pet Parade: the game, as one `Stage`.
 *
 * It builds the round (the meadow, the hero, the pets, the HUD), runs it
 * (finding pets, the clock, the sunset, putting back whoever fell off the
 * meadow), and ends it, won or lost. Playing again is `state.reload()`, which
 * builds the stage again on an emptied world.
 *
 * The hero and the pets move with the built-in physics: the application was
 * given no `physic` adapter, so the world's is melonJS's own.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	type Application,
	audio,
	type BuiltinAdapter,
	type Camera3d,
	device,
	event,
	math,
	Stage,
	state,
} from "melonjs";
import { FollowCamera } from "../camera/FollowCamera";
import {
	FALL_Y,
	GROUND_Y,
	MEADOW_RADIUS,
	PETS,
	TIME_LIMIT,
} from "../constants";
import { Hero } from "../entities/Hero";
import { Pet } from "../entities/Pet";
import { Bursts } from "../fx/Bursts";
import { addPostEffects } from "../fx/postEffects";
import {
	bindControls,
	touchControlsShown,
	unbindControls,
} from "../input/controls";
import { Daylight } from "../scenery/Daylight";
import { buildMeadow } from "../scenery/Meadow";
import { Hud } from "../ui/Hud";
import { Footsteps } from "./Footsteps";

/** how often a running hero kicks up dust, in ms */
const DUST_EVERY = 90;
/** how long the end of a round shows before it can be played again, in ms */
const END_PAUSE = 600;

/**
 * A few notes, played by the engine's tone generator.
 * @param notes - the notes' frequencies, in Hz
 */
const fanfare = (notes: number[]) => {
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
	private camera!: Camera3d;
	private hero!: Hero;
	private pets: Pet[] = [];
	private footsteps!: Footsteps;
	private daylight!: Daylight;
	private bursts!: Bursts;
	private cameraRig!: FollowCamera;
	private hud!: Hud;
	private found = 0;
	private timeLeft = TIME_LIMIT;
	private over = false;
	private won = false;
	/** how long the round has been over, in ms */
	private overFor = 0;
	/** the time to the next puff of dust, in ms */
	private dustIn = 0;

	/**
	 * A key was pressed: play again once the round is over, with R, Enter, or
	 * a fresh press of the run button (on a pad or a touch screen).
	 * @param action - the action the key is bound to
	 */
	private readonly onKey = (action?: string) => {
		const again = action === "restart" || action === "run";
		if (again && this.over && this.overFor > END_PAUSE) {
			state.reload();
		}
	};

	override onResetEvent(app: Application) {
		const world = app.world;
		const camera = app.viewport as Camera3d;
		const adapter = world.adapter as BuiltinAdapter;
		this.camera = camera;

		buildMeadow(world);
		this.daylight = new Daylight(app);
		this.bursts = new Bursts(world);
		addPostEffects(camera, app.renderer);

		// a body is made when its renderable joins the world: the hero is
		// placed through the physics once it is in
		this.hero = new Hero(adapter);
		world.addChild(this.hero, 0);
		this.hero.placeAt(0, GROUND_Y - 4, 0);
		this.pets = this.scatterPets(world, adapter);
		this.footsteps = new Footsteps();

		this.found = 0;
		this.timeLeft = TIME_LIMIT;
		this.over = false;
		this.won = false;
		this.overFor = 0;

		this.cameraRig = new FollowCamera(camera);
		this.cameraRig.snapTo(this.hero);

		this.hud = new Hud(app);
		this.hud.show(this.found, this.pets.length, this.timeLeft);
		this.hud.showHint(
			device.touch
				? "drag to walk · hold the right side to run · find the lost pets!"
				: "WASD / arrows to walk · Shift to run · find the lost pets!",
		);

		bindControls();
		event.on(event.KEYDOWN, this.onKey);
	}

	/**
	 * The lost pets, on two rings round the middle, so you have to go looking.
	 * @param world - the world to put them in
	 * @param adapter - the physics they move with
	 * @returns the pets
	 */
	private scatterPets(world: Application["world"], adapter: BuiltinAdapter) {
		return PETS.map((name, i) => {
			const angle = (i / PETS.length) * math.TAU + 0.35;
			const radius = MEADOW_RADIUS * (i % 2 ? 0.45 : 0.78);
			const z = Math.cos(angle) * radius;
			const pet = new Pet(adapter, name, Math.sin(angle) * radius, z);
			world.addChild(pet, z);
			return pet;
		});
	}

	override update(dt: number) {
		// a stage keeps updating while the game is paused (a lost focus, or the
		// inspector): leave the game alone until it resumes
		if (state.isPaused()) {
			return super.update(dt);
		}
		if (this.over) {
			this.overFor += dt;
			if (this.won) {
				this.victoryLap(dt);
			}
		} else {
			this.play(dt);
		}

		// the parade follows the hero's steps on the grass, never into the void
		if (this.hero.grounded) {
			this.footsteps.record(this.hero.pos.x, this.hero.depth);
		}
		for (const pet of this.pets) {
			pet.step(this.footsteps, dt);
		}
		this.catchFalls();
		this.cameraRig.update(this.hero, dt);
		return super.update(dt);
	}

	/**
	 * One frame of the round: find pets, run the clock, set the sun.
	 * @param dt - the time since the last frame, in ms
	 */
	private play(dt: number) {
		const { hero } = this;
		this.timeLeft = Math.max(0, this.timeLeft - dt / 1000);
		if (hero.moving) {
			this.hud.showHint("");
		}

		// say hello to any waiting pet within reach
		for (const pet of this.pets) {
			if (!pet.found && pet.near(hero)) {
				pet.join(this.found++);
				this.bursts.sparkle(pet.pos.x, pet.pos.y, pet.depth);
			}
		}

		// dust at the hero's heels while running
		this.dustIn -= dt;
		if (hero.running && hero.grounded && this.dustIn <= 0) {
			this.bursts.kick(hero.pos.x, hero.feetY, hero.depth);
			this.dustIn = DUST_EVERY;
		}

		this.hud.show(this.found, this.pets.length, this.timeLeft);
		this.daylight.set(1 - this.timeLeft / TIME_LIMIT);

		if (this.found === this.pets.length) {
			this.finish(true);
		} else if (this.timeLeft === 0) {
			this.finish(false);
		}
	}

	/**
	 * Whoever walked or was bumped off the meadow fell into the clouds: the
	 * hero comes back in the middle, a pet next to the hero.
	 */
	private catchFalls() {
		const { hero } = this;
		if (hero.pos.y > FALL_Y) {
			hero.placeAt(0, GROUND_Y - 4, 0);
			this.cameraRig.snapTo(hero);
			// a soft flash of the sky's colour hides the jump
			this.camera.fadeOut("#fdf3dc", 400);
		}
		for (const pet of this.pets) {
			if (pet.pos.y > FALL_Y) {
				pet.placeAt(hero.pos.x, hero.depth);
			}
		}
	}

	/**
	 * After a win, the camera circles slowly round the dancing parade.
	 * @param dt - the time since the last frame, in ms
	 */
	private victoryLap(dt: number) {
		const seconds = dt / 1000;
		this.cameraRig.yaw += 0.35 * seconds;
		this.cameraRig.distance = math.damp(
			this.cameraRig.distance,
			900,
			2,
			seconds,
		);
	}

	/**
	 * End the round.
	 * @param won - whether every pet was found in time
	 */
	private finish(won: boolean) {
		const { hero } = this;
		this.over = true;
		this.won = won;
		hero.frozen = true;
		hero.switchClip(won ? "emote-yes" : "sit");
		this.hud.show(this.found, this.pets.length, this.timeLeft);

		const again = touchControlsShown() ? "tap RUN" : "R";
		if (won) {
			for (const pet of this.pets) {
				pet.dancing = true;
			}
			this.bursts.party(hero.pos.x, hero.feetY, hero.depth);
			this.hud.showEnd(
				"Parade complete!",
				`All pets home with ${Math.ceil(this.timeLeft)}s to spare · ${again} to play again`,
			);
			fanfare([523, 659, 784, 1047]);
		} else {
			this.hud.showEnd(
				"The sun is setting...",
				`You found ${this.found} of ${this.pets.length} · ${again} to try again`,
			);
			fanfare([392, 330, 262]);
		}
	}

	/** a debug button in the inspector: every pet found, the round won */
	findAll() {
		for (const pet of this.pets) {
			if (!pet.found) {
				pet.join(this.found++);
			}
		}
		if (!this.over) {
			this.finish(true);
		}
	}

	/**
	 * A debug button in the inspector: more time before sunset.
	 * @param seconds - the time to add
	 */
	addTime(seconds: number) {
		this.timeLeft += seconds;
	}

	override onDestroyEvent() {
		event.off(event.KEYDOWN, this.onKey);
		this.daylight.destroy();
		unbindControls();
	}
}
