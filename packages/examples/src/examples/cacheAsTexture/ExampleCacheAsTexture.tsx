/**
 * melonJS — `Container.cacheAsTexture`: a car park drawn as one quad.
 *
 * The car park is one `Container` holding 56 bays, each with its painted
 * lines, its number and its car. None of it moves, so drawing it again on
 * every frame is wasted work. With `cacheAsTexture` on, its children are drawn
 * once into a texture, and the container is drawn from it: same picture, no
 * child drawn. The cars on the road are outside the container.
 *
 * - C, or the first checkbox, turns the flag on and off.
 * - M moves, turns, scales and fades the car park: still no child drawn.
 * - A click on a bay sends its car away, or brings it back. The engine sees a
 *   child removed or added, and draws the texture again.
 * - P paints the lines another colour. They are shapes that read a colour of
 *   this file, a change the engine is not told of: a cached car park keeps
 *   its old lines until `invalidateCache()` (I).
 *
 * The cars are from Kenney's Racing Pack (CC0, see `packages/examples/LICENSE.md`).
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	Application,
	BitmapText,
	Color,
	ColorLayer,
	Container,
	event,
	input,
	loader,
	Renderable,
	type Renderer,
	RoundRect,
	Sprite,
	Stage,
	state,
	Text,
	TextureAtlas,
	Tween,
	timer,
	UICheckbox,
	UIPanel,
	UITextButton,
	video,
} from "melonjs";
import { addKenneyCredit, KENNEY_LOGO } from "../kenneyCredit";
import { createExampleComponent } from "../utils";

const BASE = `${import.meta.env.BASE_URL}assets/`;
const FONT = "raptor-rush-small";

const WIDTH = 1120;
const HEIGHT = 630;
const ROAD = { y: 8, height: 76 };

// the car park: four rows of bays, two by two around the driving lanes
const COLUMNS = 14;
const BAY_WIDTH = 48;
const BAY_HEIGHT = 96;
const ROWS = [
	{ y: 40, open: "down" },
	{ y: 150, open: "up" },
	{ y: 246, open: "down" },
	{ y: 356, open: "up" },
] as const;
const LOT = { x: 392, y: 92, width: 704, height: 460 };

const CARS = ["black", "blue", "green", "red", "yellow"].flatMap((color) => {
	return [1, 2, 3, 4, 5].map((n) => {
		return `car_${color}_small_${n}.png`;
	});
});

/** the colours the lines are painted in, and the one they have now */
const PAINTS = ["#f4f4f4", "#ffd23f", "#6fe3ff"];
const paint = new Color().parseCSS(PAINTS[0]);

/** how many children of the car park were drawn in this frame */
let drawn = 0;

/** the tarmac under the bays */
class Tarmac extends Renderable {
	private readonly shape = new RoundRect(0, 0, LOT.width, LOT.height, 18);

	constructor() {
		super(0, 0, LOT.width, LOT.height);
		this.anchorPoint.set(0, 0);
	}

	override draw(renderer: Renderer) {
		drawn++;
		renderer.setColor("#4b5058");
		renderer.fill(this.shape);
	}
}

/** the painted lines of a bay, around the three sides that are not open */
class Lines extends Renderable {
	constructor(private readonly open: "up" | "down") {
		super(0, 0, BAY_WIDTH, BAY_HEIGHT);
		this.anchorPoint.set(0, 0);
	}

	override draw(renderer: Renderer) {
		drawn++;
		const top = this.open === "down" ? 0 : 20;
		renderer.setColor(paint);
		renderer.fillRect(-1, top, 2, BAY_HEIGHT - 20);
		renderer.fillRect(BAY_WIDTH - 1, top, 2, BAY_HEIGHT - 20);
		renderer.fillRect(-1, this.open === "down" ? 0 : BAY_HEIGHT - 2, 50, 2);
	}
}

/** a label of the car park */
class Label extends BitmapText {
	override draw(renderer: Renderer) {
		drawn++;
		super.draw(renderer);
	}
}

/** a parked car */
class Car extends Sprite {
	override draw(renderer: Renderer) {
		drawn++;
		super.draw(renderer);
	}
}

/** one bay: its lines, its number and, most of the time, its car */
class Bay extends Container {
	private car: Car | null = null;

	constructor(
		x: number,
		y: number,
		private readonly open: "up" | "down",
		number: number,
		private readonly atlas: TextureAtlas,
		private readonly onChange: () => void,
	) {
		super(x, y, BAY_WIDTH, BAY_HEIGHT);
		// listen to the pointer
		this.isKinematic = false;
		this.addChild(new Lines(open), 0);
		this.addChild(
			new Label(BAY_WIDTH / 2, open === "down" ? BAY_HEIGHT - 16 : 4, {
				font: FONT,
				size: 0.6,
				textAlign: "center",
				textBaseline: "top",
				fillStyle: "#c9ced6",
				text: String(number),
			}),
			2,
		);
	}

	get taken() {
		return this.car !== null;
	}

	/** park a car, or send the one there away */
	toggleCar(region: string) {
		if (this.car === null) {
			const down = this.open === "down";
			this.car = new Car(BAY_WIDTH / 2, down ? 40 : BAY_HEIGHT - 40, {
				image: this.atlas,
				region,
			});
			this.car.flipY(down);
			this.addChild(this.car, 1);
		} else {
			// at once, with the label: the two are then one draw of the texture
			this.removeChildNow(this.car);
			this.car = null;
		}
		this.onChange();
	}

	override onActivateEvent() {
		super.onActivateEvent();
		input.registerPointerEvent("pointerdown", this, () => {
			this.toggleCar(CARS[Math.floor(Math.random() * CARS.length)]);
		});
	}

	override onDeactivateEvent() {
		input.releasePointerEvent("pointerdown", this);
		super.onDeactivateEvent();
	}
}

/** the container worth caching: many children, and nothing that moves */
class CarPark extends Container {
	private readonly bays: Bay[] = [];
	private readonly count: Label;

	constructor(atlas: TextureAtlas) {
		super(LOT.x, LOT.y, LOT.width, LOT.height);
		this.addChild(new Tarmac(), 0);
		const sign = { font: FONT, textBaseline: "top", fillStyle: "#ffffff" };
		this.addChild(
			new Label(18, 11, { ...sign, textAlign: "left", text: "CAR PARK" }),
			1,
		);
		this.count = new Label(LOT.width - 18, 11, {
			...sign,
			textAlign: "right",
			text: "",
		});
		this.addChild(this.count, 1);

		for (const { y, open } of ROWS) {
			for (let column = 0; column < COLUMNS; column++) {
				const n = this.bays.length;
				const bay = new Bay(
					16 + column * BAY_WIDTH,
					y,
					open,
					n + 1,
					atlas,
					() => {
						this.showCount();
					},
				);
				this.bays.push(bay);
				this.addChild(bay, 1);
				// one bay in nine is free
				if (n % 9 !== 4) {
					bay.toggleCar(CARS[(n * 7) % CARS.length]);
				}
			}
		}
	}

	get parked() {
		return this.bays.filter((bay) => {
			return bay.taken;
		}).length;
	}

	/** everything there is to draw in it: the tarmac, the sign, the bays */
	get parts() {
		return 3 + this.bays.length * 2 + this.parked;
	}

	/** a label tells the engine it changed: nothing to invalidate by hand */
	private showCount() {
		this.count.setText(`${this.parked} / ${this.bays.length} parked`);
	}

	/**
	 * Move, turn, scale and fade it, about its centre.
	 * @param amount - from 0, at rest, to 1
	 */
	swing(amount: number) {
		const cx = LOT.width / 2;
		const cy = LOT.height / 2;
		this.pos.x = LOT.x - 40 * amount;
		this.currentTransform.identity();
		this.translate(cx, cy)
			.rotate(0.3 * amount)
			.scale(1 - 0.35 * amount)
			.translate(-cx, -cy);
		this.setOpacity(1 - 0.5 * amount);
	}
}

/** the road, outside the car park */
class Road extends Renderable {
	constructor() {
		super(0, ROAD.y, WIDTH, ROAD.height);
		this.anchorPoint.set(0, 0);
	}

	override draw(renderer: Renderer) {
		renderer.setColor("#3c4047");
		renderer.fillRect(this.pos.x, this.pos.y, this.width, this.height);
		renderer.setColor("#e8e8e8");
		for (let x = 10; x < this.width; x += 56) {
			renderer.fillRect(x, this.pos.y + this.height / 2 - 1, 30, 3);
		}
	}
}

class PlayScreen extends Stage {
	private carPark: CarPark | null = null;
	private stats: Text | null = null;
	private hint: Text | null = null;
	private cacheBox: UICheckbox | null = null;
	private motionBox: UICheckbox | null = null;
	private motion: Tween | null = null;
	private paintIndex = 0;
	/** the Canvas renderer has no cache: the flag changes nothing there */
	private canCache = true;

	// since the flag was last set: how many times the texture was drawn
	private redraws = 0;
	private drawStart = 0;
	private drawTotal = 0;
	private frames = 0;

	private readonly onBeforeDraw = (time: number) => {
		drawn = 0;
		this.drawStart = time;
	};

	private readonly onAfterDraw = (time: number) => {
		if (drawn > 0) {
			this.redraws++;
		}
		this.drawTotal += time - this.drawStart;
		if (++this.frames === 20) {
			this.showStats();
			this.frames = 0;
			this.drawTotal = 0;
		}
	};

	override onResetEvent(app: Application) {
		const world = app.world;
		this.canCache = app.renderer.type !== "CANVAS";
		const atlas = new TextureAtlas(loader.getXML("vehicles"), "vehicles");

		world.addChild(new ColorLayer("grass", "#57a65a"), 0);
		world.addChild(new Road(), 1);
		this.addTraffic(app, atlas);

		this.carPark = new CarPark(atlas);
		world.addChild(this.carPark, 3);

		this.addControls(app);
		addKenneyCredit(app, "#ffffff", 10);

		input.bindKey(input.KEY.C, "cache");
		input.bindKey(input.KEY.M, "motion");
		event.on(event.GAME_BEFORE_DRAW, this.onBeforeDraw);
		event.on(event.GAME_AFTER_DRAW, this.onAfterDraw);
		this.setCached(true);
	}

	/** cars driving by: they move on every frame, and the cache does not mind */
	private addTraffic(app: Application, atlas: TextureAtlas) {
		const DURATION = 9000;
		for (let i = 0; i < 6; i++) {
			const right = i % 2 === 0;
			const car = new Sprite(
				right ? -60 : WIDTH + 60,
				ROAD.y + (right ? 57 : 19),
				{ image: atlas, region: CARS[i * 4] },
			);
			car.rotate(right ? Math.PI / 2 : -Math.PI / 2);
			app.world.addChild(car, 2);
			new Tween(car.pos)
				.to(
					{ x: right ? WIDTH + 60 : -60 },
					{ duration: DURATION, repeat: Number.POSITIVE_INFINITY },
				)
				// each already part of the way along
				.start(timer.getTime() - (i * DURATION) / 6);
		}
	}

	private addControls(app: Application) {
		const text = {
			font: "Arial",
			size: 16,
			fillStyle: "#f2f2f2",
			textBaseline: "top",
		};
		const widget = { font: "Arial", labelFillStyle: "#f2f2f2" };
		const button = {
			...widget,
			fontSize: 15,
			width: 316,
			height: 34,
			hoverOffColor: "#33527a",
			hoverOnColor: "#41689b",
			borderColor: "#33527a",
		};
		const panel = new UIPanel(16, LOT.y, {
			width: 348,
			height: 100,
			fillColor: "rgba(20, 28, 40, 0.88)",
			radius: 12,
			layout: "column",
			padding: 16,
			gap: 14,
			align: "start",
			autoSize: true,
		});

		this.cacheBox = new UICheckbox(0, 0, {
			...widget,
			fontSize: 20,
			labelOn: "cacheAsTexture: ON   (C)",
			labelOff: "cacheAsTexture: OFF   (C)",
			onChange: (on: boolean) => {
				this.setCached(on);
			},
		});
		panel.addChild(this.cacheBox);

		this.stats = new Text(0, 0, {
			...text,
			font: "monospace",
			size: 15,
			lineHeight: 1.4,
			text: ["", "", ""],
		});
		panel.addChild(this.stats);

		this.motionBox = new UICheckbox(0, 0, {
			...widget,
			fontSize: 16,
			label: "move, turn, scale and fade   (M)",
			onChange: (on: boolean) => {
				this.setMotion(on);
			},
		});
		panel.addChild(this.motionBox);

		panel.addChild(
			new UITextButton(0, 0, {
				...button,
				text: "paint the lines   (P)",
				bindKey: input.KEY.P,
				onClick: () => {
					this.paintLines();
				},
			}),
		);
		panel.addChild(
			new UITextButton(0, 0, {
				...button,
				text: "invalidateCache()   (I)",
				bindKey: input.KEY.I,
				onClick: () => {
					this.carPark?.invalidateCache();
					this.showHint();
				},
			}),
		);

		this.hint = new Text(0, 0, {
			...text,
			size: 15,
			fillStyle: "#ffd98a",
			lineHeight: 1.3,
			text: ["", ""],
		});
		panel.addChild(this.hint);
		app.world.addChild(panel, 10);
		this.showHint();
	}

	private setCached(on: boolean) {
		if (this.carPark && this.cacheBox) {
			this.carPark.cacheAsTexture = on;
			this.cacheBox.checked = on;
			this.redraws = 0;
			this.showHint();
		}
	}

	private setMotion(on: boolean) {
		const carPark = this.carPark;
		if (carPark && this.motionBox) {
			this.motionBox.checked = on;
			this.motion?.stop();
			this.motion = null;
			carPark.swing(0);
			if (on) {
				const swing = { amount: 0 };
				this.motion = new Tween(swing)
					.to(
						{ amount: 1 },
						{
							duration: 2500,
							easing: Tween.Easing.Sinusoidal.InOut,
							yoyo: true,
							repeat: Number.POSITIVE_INFINITY,
						},
					)
					.onUpdate(() => {
						carPark.swing(swing.amount);
					})
					.start();
			}
		}
	}

	/** change a colour the engine knows nothing about */
	private paintLines() {
		this.paintIndex = (this.paintIndex + 1) % PAINTS.length;
		paint.parseCSS(PAINTS[this.paintIndex]);
		if (this.canCache && this.carPark?.cacheAsTexture) {
			this.showHint([
				"Painted, but the texture was not told:",
				"press I to have it drawn again.",
			]);
		}
	}

	private showHint(lines = ["Click a bay: its car leaves,", "or one parks."]) {
		this.hint?.setText(lines);
	}

	private showStats() {
		const carPark = this.carPark;
		if (carPark) {
			let textureDraws = "-";
			if (carPark.cacheAsTexture) {
				textureDraws = this.canCache ? `${this.redraws}` : "none on Canvas";
			}
			this.stats?.setText([
				`children drawn  ${drawn} of ${carPark.parts}`,
				`texture draws   ${textureDraws}`,
				`frame draw time ${(this.drawTotal / this.frames).toFixed(2)} ms`,
			]);
		}
	}

	override update(dt: number) {
		if (input.isKeyJustPressed("cache")) {
			this.setCached(!this.carPark?.cacheAsTexture);
		}
		if (input.isKeyJustPressed("motion")) {
			this.setMotion(this.motion === null);
		}
		return super.update(dt);
	}

	override onDestroyEvent() {
		event.off(event.GAME_BEFORE_DRAW, this.onBeforeDraw);
		event.off(event.GAME_AFTER_DRAW, this.onAfterDraw);
		input.unbindKey(input.KEY.C);
		input.unbindKey(input.KEY.M);
		this.motion?.stop();
	}
}

const createGame = async () => {
	const app = new Application(WIDTH, HEIGHT, {
		parent: "screen",
		scale: "auto",
		renderer: video.AUTO,
		antiAlias: true,
	});
	await app.init();

	await loader.preload([
		{
			name: "vehicles",
			type: "image",
			src: `${BASE}pocketRacers/vehicles.png`,
		},
		{ name: "vehicles", type: "xml", src: `${BASE}pocketRacers/vehicles.xml` },
		{ name: FONT, type: "image", src: `${BASE}raptorRush/font/${FONT}.webp` },
		{ name: FONT, type: "binary", src: `${BASE}raptorRush/font/${FONT}.fnt` },
		KENNEY_LOGO,
	]);
	state.set(state.PLAY, new PlayScreen());
	state.change(state.PLAY);
};

export const ExampleCacheAsTexture = createExampleComponent(createGame);
