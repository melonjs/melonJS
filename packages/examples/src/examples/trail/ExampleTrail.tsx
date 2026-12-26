/**
 * melonJS — motion-trail effect demo example.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	Application,
	ColorLayer,
	loader,
	Sprite,
	Stage,
	state,
	Text,
	Trail,
	Vector2d,
	video,
} from "melonjs";
import { createExampleComponent } from "../utils";

const base = `${import.meta.env.BASE_URL}assets/trail/`;

const WIDTH = 1218;
const HEIGHT = 562;

/** A sprite going round in a figure of eight: what the trails follow. */
class Leader extends Sprite {
	center: Vector2d;
	speed: number;
	/** turned the way it goes, or, for a picture seen from the side, flipped */
	turns: boolean;
	elapsed = 0;
	next = new Vector2d();

	constructor(
		image: string,
		center: Vector2d,
		{ scale = 1, speed = 1, turns = true } = {},
	) {
		super(center.x, center.y, { image, anchorPoint: new Vector2d(0.5, 0.5) });
		this.scale(scale);
		this.alwaysUpdate = true;
		this.center = center;
		this.speed = speed;
		this.turns = turns;
	}

	override update(dt: number): boolean {
		this.elapsed += dt;
		const t = (this.elapsed / 1500) * this.speed;
		this.next.set(
			this.center.x + Math.sin(t) * 215,
			this.center.y + Math.sin(t * 2) * 70,
		);
		if (this.turns) {
			this.lookAt(this.next);
		} else {
			this.flipX(this.next.x > this.pos.x);
		}
		this.pos.x = this.next.x;
		this.pos.y = this.next.y;
		return super.update(dt);
	}
}

/** Four ribbons, each in its quarter of the screen. */
class TrailScene extends Stage {
	override onResetEvent(app: Application) {
		app.world.addChild(new ColorLayer("background", "#101020"), 0);

		const left = WIDTH * 0.25;
		const right = WIDTH * 0.75;
		const top = HEIGHT * 0.28;
		const bottom = HEIGHT * 0.78;

		/** put a leader, its trail under it, and a title above them */
		const show = (title: string, leader: Leader, trail: Trail) => {
			app.world.addChild(trail, 1);
			app.world.addChild(leader, 2);
			app.world.addChild(
				new Text(leader.center.x, leader.center.y - 145, {
					font: "Arial",
					size: 18,
					fillStyle: "#9fb0d0",
					textAlign: "center",
					text: title,
				}),
				3,
			);
		};

		// no texture: a color gradient, along a ribbon that narrows
		const monster = new Leader("monster", new Vector2d(left, top), {
			scale: 0.18,
			turns: false,
		});
		show(
			"color gradient",
			monster,
			new Trail({
				target: monster,
				length: 100,
				lifetime: 2500,
				width: 50,
				widthCurve: [1, 0.95, 0.85, 0.7, 0.5, 0.25, 0],
				gradient: [
					"#ff0000",
					"#ff8800",
					"#ffff00",
					"#00ff00",
					"#0088ff",
					"#8800ff",
					"#8800ff00",
				],
				opacity: 0.8,
				blendMode: "additive",
			}),
		);

		// "stretch": the image once, from the head to the tail
		const meteor = new Leader("meteor", new Vector2d(right, top), {
			speed: 1.3,
		});
		show(
			'texture, "stretch"',
			meteor,
			new Trail({
				target: meteor,
				length: 80,
				lifetime: 1600,
				width: 64,
				widthCurve: [1, 0.6],
				texture: "flame",
				textureMode: "stretch",
				gradient: ["#ffffff", "#ff8866"],
				blendMode: "additive",
			}),
		);

		// "tile": the image over and over, held where it was laid. White from
		// end to end leaves its colors alone
		const ball = new Leader("ball", new Vector2d(left, bottom), {
			scale: 0.7,
		});
		show(
			'texture, "tile"',
			ball,
			new Trail({
				target: ball,
				length: 80,
				lifetime: 60000,
				width: 22,
				widthCurve: [1, 1],
				texture: "chain",
				textureMode: "tile",
				gradient: ["#ffffff", "#ffffff"],
			}),
		);

		// "fit": as "tile", with no image cut at either end
		const head = new Leader("head", new Vector2d(right, bottom), {
			scale: 0.65,
			speed: 0.7,
		});
		show(
			'texture, "fit"',
			head,
			new Trail({
				target: head,
				length: 70,
				lifetime: 60000,
				width: 46,
				widthCurve: [1, 1, 0.9, 0.6],
				texture: "segment",
				textureMode: "fit",
				gradient: ["#ffffff", "#ffffff"],
			}),
		);
	}
}

const createGame = async () => {
	const app = new Application(WIDTH, HEIGHT, {
		parent: "screen",
		scale: "auto",
		renderer: video.AUTO,
	});
	await app.init();

	await loader.preload(
		["monster", "meteor", "flame", "ball", "chain", "head", "segment"].map(
			(name) => {
				return { name, type: "image", src: `${base}${name}.png` };
			},
		),
	);

	state.set(state.PLAY, new TrailScene());
	state.change(state.PLAY);
};

export const ExampleTrail = createExampleComponent(createGame);
