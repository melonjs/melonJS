/**
 * The race of the two racing games: a countdown, the laps, and the result. A
 * game's own stage puts its cars on the road, then calls `lineUp`.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	type Application,
	audio,
	device,
	input,
	Stage,
	state,
	timer,
} from "melonjs";
import { showTouchControls } from "../controls";
import type { Driver, Race, Racer } from "../Race";
import { beep, CarSound, playImpact } from "../sounds";
import { clockTime, placeName } from "../ui/format";
import { Hud } from "../ui/Hud";
import { holdWhileSpinning } from "../view";

const COUNTDOWN = ["3", "2", "1", "GO!"];
/** the time between two of them, in ms */
const BEAT = 800;
/** how long the result stays before it can be left, in ms */
const RESULT_FOR = 1000;

/** a knock harder than this shakes the view, by this many pixels at most */
const SHAKE_FROM = 0.3;
const SHAKE = 10;

export class RaceStage extends Stage {
	private app!: Application;
	private race!: Race;
	/** the player's car */
	private car!: Racer;
	private hud!: Hud;
	private sound!: CarSound;
	private phase: "countdown" | "racing" | "over" = "countdown";
	/** how many words of the countdown were said */
	private counted = 0;
	/** how long the race has lasted, in ms */
	private raceTime = 0;
	/** the timers that are running, to stop them with the stage */
	private countdownTimer = 0;
	private resultTimer = 0;
	private canLeave = false;

	/**
	 * @param hudDepth - a depth in front of the scene, for the text
	 * @param afterRace - who drives the player's car once it has finished
	 */
	constructor(
		private readonly hudDepth: number,
		private readonly afterRace: Driver,
	) {
		super();
	}

	/** The cars are on the grid: the countdown can start. */
	protected lineUp(app: Application, race: Race) {
		this.app = app;
		this.race = race;
		this.car = race.cars[0];
		this.hud = new Hud(app, this.hudDepth);
		this.sound = new CarSound();
		this.phase = "countdown";
		this.counted = 0;
		this.raceTime = 0;
		this.canLeave = false;
		for (const car of race.cars) {
			car.onKnock = (force) => {
				this.knock(car, force);
			};
		}
		audio.setListener(app.viewport);
		showTouchControls(true);
		this.hud.showHint(
			device.touch
				? "drag to steer · hold the right side for gas"
				: "arrows or WASD to drive",
		);
		// a timer of the engine's waits while the game is paused
		this.countdownTimer = timer.setInterval(this.countDown, BEAT);
	}

	override onDestroyEvent() {
		timer.clearInterval(this.countdownTimer);
		timer.clearTimeout(this.resultTimer);
		this.sound.stop();
		showTouchControls(false);
		input.releasePointerEvent("pointerdown", this.app.viewport, this.leave);
	}

	override update(dt: number) {
		// a stage updates during a pause, unlike the world
		if (!state.isPaused()) {
			this.race.update();
			if (this.phase === "racing") {
				this.updateRace(dt);
			} else if (this.phase === "over" && input.isKeyJustPressed("start")) {
				this.leave();
			}
			holdWhileSpinning(this.app.viewport, this.car);
			this.sound.update(this.car, dt);
		}
		return super.update(dt);
	}

	private updateRace(dt: number) {
		const { car, hud, race } = this;
		this.raceTime += dt;
		hud.showRace(race.placeOf(car), race.lapOf(car), this.raceTime);
		if (race.finished.includes(car)) {
			this.finish();
		}
	}

	/** Something hit a car, or it hit something. */
	private knock(car: Racer, force: number) {
		playImpact(force, car);
		if (car === this.car && force > SHAKE_FROM) {
			this.app.viewport.shake(force * SHAKE, 200);
		}
	}

	/** Say the next word of the countdown. The last one starts the race. */
	private readonly countDown = () => {
		const go = this.counted === COUNTDOWN.length - 1;
		this.hud.showBanner(COUNTDOWN[this.counted], BEAT / 2);
		beep(go);
		this.counted++;
		if (go) {
			timer.clearInterval(this.countdownTimer);
			this.hud.showHint("");
			this.phase = "racing";
			this.race.start();
		}
	};

	private finish() {
		const place = this.race.placeOf(this.car);
		const howToLeave = device.touch ? "tap" : "press Enter";
		this.hud.showBanner(place === 1 ? "You win!" : `${placeName(place)} place`);
		this.hud.showHint(`${clockTime(this.raceTime)} · ${howToLeave} to go on`);
		this.phase = "over";
		this.car.driver = this.afterRace;
		showTouchControls(false);
		input.registerPointerEvent("pointerdown", this.app.viewport, this.leave);
		this.resultTimer = timer.setTimeout(() => {
			this.canLeave = true;
		}, RESULT_FOR);
	}

	/** A key, a button or a tap, once the result has been read. */
	private readonly leave = () => {
		if (this.canLeave) {
			state.change(state.MENU);
		}
	};
}
