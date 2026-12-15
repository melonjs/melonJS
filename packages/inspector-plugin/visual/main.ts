/**
 * The inspector plugin's visual test page, for developers: a small scene
 * larger than the screen, with a hero the camera follows, a few groups of
 * things to click, and a HUD. Press I to open the inspector, or load the
 * page with `#open`. `?renderer=canvas|webgl|webgpu` picks the renderer.
 */
import {
	Application,
	Body,
	ColorLayer,
	Container,
	collision,
	input,
	plugin,
	Rect,
	Sprite,
	Stage,
	state,
	Text,
	video,
} from "melonjs";
import { InspectorPlugin } from "../src/index.ts";

const WORLD_WIDTH = 2400;
const WORLD_HEIGHT = 1350;

const renderers: Record<string, (typeof video)[keyof typeof video]> = {
	canvas: video.CANVAS,
	webgl: video.WEBGL,
	webgpu: video.WEBGPU,
	auto: video.AUTO,
};
const rendererName =
	new URLSearchParams(location.search).get("renderer") ?? "auto";

const app = new Application(960, 540, {
	parent: "screen",
	scaleMethod: "flex",
	renderer: renderers[rendererName] ?? video.AUTO,
	// a test harness has no graphics card: take the software one
	failIfMajorPerformanceCaveat: false,
});
await app.init();

// a texture drawn here, so the page downloads nothing
function swatch(
	width: number,
	height: number,
	color: string,
	round = false,
): HTMLCanvasElement {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d");
	if (context === null) {
		throw new Error("no 2D canvas");
	}
	context.fillStyle = color;
	if (round) {
		context.beginPath();
		context.ellipse(width / 2, height / 2, width / 2, height / 2, 0, 0, 7);
		context.fill();
	} else {
		context.fillRect(0, 0, width, height);
		context.strokeStyle = "rgba(0, 0, 0, 0.35)";
		context.lineWidth = 4;
		context.strokeRect(2, 2, width - 4, height - 4);
	}
	return canvas;
}

/** the hero: walks with the arrow keys, and has values of its own to read */
class Hero extends Sprite {
	health = 3;
	speed = 0.3;
	facing = "right";

	constructor(x: number, y: number) {
		super(x, y, { image: swatch(40, 56, "#f2c14e") });
		this.name = "hero";
		const body = new Body(this, new Rect(0, 0, 40, 56));
		body.collisionType = collision.types.PLAYER_OBJECT;
		body.gravityScale = 0;
		this.body = body;
		this.alwaysUpdate = true;
	}

	override update(dt: number): boolean {
		const step = this.speed * dt;
		if (input.isKeyPressed("left")) {
			this.pos.x -= step;
			this.facing = "left";
		}
		if (input.isKeyPressed("right")) {
			this.pos.x += step;
			this.facing = "right";
		}
		if (input.isKeyPressed("up")) {
			this.pos.y -= step;
		}
		if (input.isKeyPressed("down")) {
			this.pos.y += step;
		}
		super.update(dt);
		return true;
	}
}

/** an enemy that walks back and forth */
class Walker extends Sprite {
	private readonly from: number;
	private readonly range: number;
	private elapsed: number;
	state = "patrol";

	constructor(x: number, y: number, range: number, phase: number) {
		super(x, y, { image: swatch(36, 36, "#e4572e", true) });
		this.from = x;
		this.range = range;
		this.elapsed = phase;
		this.alwaysUpdate = true;
	}

	override update(dt: number): boolean {
		this.elapsed += dt;
		this.pos.x = this.from + Math.sin(this.elapsed / 900) * this.range;
		super.update(dt);
		return true;
	}
}

class PlayStage extends Stage {
	override onResetEvent(): void {
		const world = app.world;

		const background = new ColorLayer("background", "#1d2b3a");
		world.addChild(background, 0);

		// the ground, in tiles of two colors
		const ground = new Container(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
		ground.name = "ground";
		const tile = [swatch(150, 150, "#2f4858"), swatch(150, 150, "#33658a")];
		for (let row = 0; row < WORLD_HEIGHT / 150; row++) {
			for (let col = 0; col < WORLD_WIDTH / 150; col++) {
				const sprite = new Sprite(col * 150, row * 150, {
					image: tile[(row + col) % 2],
					anchorPoint: { x: 0, y: 0 },
				});
				ground.addChild(sprite);
			}
		}
		world.addChild(ground, 1);

		const crates = new Container(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
		crates.name = "crates";
		for (let i = 0; i < 14; i++) {
			const crate = new Sprite(
				180 + ((i * 337) % (WORLD_WIDTH - 360)),
				160 + ((i * 211) % (WORLD_HEIGHT - 320)),
				{ image: swatch(64, 64, "#86bbd8") },
			);
			crate.name = `crate ${String(i + 1)}`;
			crates.addChild(crate);
		}
		world.addChild(crates, 2);

		const enemies = new Container(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
		enemies.name = "enemies";
		for (let i = 0; i < 6; i++) {
			enemies.addChild(
				new Walker(400 + i * 320, 250 + ((i * 173) % 800), 120, i * 500),
			);
		}
		world.addChild(enemies, 3);

		const hero = new Hero(480, 270);
		world.addChild(hero, 4);

		const hud = new Container(0, 0, 960, 40);
		hud.name = "hud";
		hud.floating = true;
		const label = new Text(16, 12, {
			font: "sans-serif",
			size: 18,
			fillStyle: "#ffffff",
			text: "arrow keys walk — I opens the inspector",
		});
		label.name = "hint";
		hud.addChild(label);
		world.addChild(hud, 10);

		app.viewport.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
		app.viewport.follow(hero, app.viewport.AXIS.BOTH, 0.1);
	}
}

input.bindKey(input.KEY.LEFT, "left");
input.bindKey(input.KEY.RIGHT, "right");
input.bindKey(input.KEY.UP, "up");
input.bindKey(input.KEY.DOWN, "down");

state.set(state.PLAY, new PlayStage());
state.change(state.PLAY);

plugin.register(InspectorPlugin, "inspector", {
	open: location.hash === "#open",
});

// for the harness, and the console
Object.assign(globalThis, { app, inspector: plugin.cache.inspector });
