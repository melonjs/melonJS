/**
 * The race of the two racing games: a countdown, the laps, and the result. A
 * game's own stage puts its cars on the road, then calls `lineUp`.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Application, audio, device, input, Stage, state } from "melonjs";
import { showTouchControls } from "./controls";
import { clockTime, Hud, placeName } from "./hud";
import type { Driver, Race, Racer } from "./Race";
import { beep, CarSound, playImpact } from "./sounds";
import { holdWhileSpinning } from "./view";

const COUNTDOWN = ["3", "2", "1", "GO!"];
/** between two of them, in ms */
const BEAT = 800;
/** before the result can be left, in ms */
const END_PAUSE = 1000;

/** a knock harder than this shakes the view, by this many pixels at most */
const SHAKE_FROM = 0.3;
const SHAKE = 10;

export class RaceStage extends Stage {
	private app!: Application;
	private race!: Race;
	/** the player's */
	private car!: Racer;
	private hud!: Hud;
	private sound!: CarSound;
	/** what the countdown has said so far */
	private counted = 0;
	/** since the stage began, then since the start, then since the end */
	private clock = 0;
	private phase: "countdown" | "racing" | "over" = "countdown";

	/**
	 * @param hudDepth - in front of the scene
	 * @param home - who drives the player's car once it has finished
	 */
	constructor(
		private readonly hudDepth: number,
		private readonly home: Driver,
	) {
		super();
	}

	/** The cars are on the grid: the countdown can start. */
	protected lineUp(app: Application, race: Race) {
		this.app = app;
		this.race = race;
		this.car = race.cars[0];
		for (const car of race.cars) {
			car.onKnock = (force) => {
				playImpact(force, car);
				if (car === this.car && force > SHAKE_FROM) {
					app.viewport.shake(force * SHAKE, 200);
				}
			};
		}
		audio.setListener(app.viewport);
		this.hud = new Hud(app, this.hudDepth);
		this.sound = new CarSound();
		this.counted = 0;
		this.clock = 0;
		this.phase = "countdown";
		showTouchControls(true);
		this.hud.showHint(
			device.touch
				? "drag to steer · hold the right side for gas"
				: "arrows or WASD to drive",
		);
	}

	override onDestroyEvent() {
		this.sound.stop();
		showTouchControls(false);
		input.releasePointerEvent("pointerdown", this.app.viewport, this.leave);
	}

	override update(dt: number) {
		// a stage updates during a pause, unlike the world
		if (!state.isPaused()) {
			this.clock += dt;
			this.race.update();
			if (this.phase === "countdown") {
				this.countDown();
			} else if (this.phase === "racing") {
				this.hud.showRace(
					this.race.placeOf(this.car),
					this.race.lapOf(this.car),
					this.clock,
				);
				if (this.race.finished.includes(this.car)) {
					this.finish();
				}
			} else if (input.isKeyJustPressed("start")) {
				this.leave();
			}
			holdWhileSpinning(this.app.viewport, this.car);
			this.sound.update(this.car, dt);
		}
		return super.update(dt);
	}

	private countDown() {
		if (this.clock < (this.counted + 1) * BEAT) {
			return;
		}
		const go = this.counted === COUNTDOWN.length - 1;
		this.hud.showBanner(COUNTDOWN[this.counted], BEAT / 2);
		beep(go);
		this.counted++;
		if (go) {
			this.race.start();
			this.phase = "racing";
			this.clock = 0;
			this.hud.showHint("");
		}
	}

	private finish() {
		const place = this.race.placeOf(this.car);
		this.hud.showBanner(place === 1 ? "You win!" : `${placeName(place)} place`);
		this.hud.showHint(
			`${clockTime(this.clock)} · ${device.touch ? "tap" : "press Enter"} to go on`,
		);
		this.car.driver = this.home;
		this.phase = "over";
		showTouchControls(false);
		input.registerPointerEvent("pointerdown", this.app.viewport, this.leave);
		this.clock = 0;
	}

	/** Once the result has been read: a key, a button or a tap. */
	private readonly leave = () => {
		if (this.clock > END_PAUSE) {
			state.change(state.MENU);
		}
	};
}
