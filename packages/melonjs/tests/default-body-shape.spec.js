import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	Collectable,
	collision,
	Rect,
	Renderable,
	Trigger,
	video,
	World,
} from "../src/index.js";
import Renderer from "../src/video/renderer.js";

/**
 * A Collectable or a Trigger made without `shapes` is as large as its box, so
 * the player touches it from any side.
 */
describe("Default body shape of Collectable and Trigger", () => {
	let app;
	let world;
	let image;

	beforeAll(async () => {
		boot();
		app = new Application(800, 600, {
			parent: "screen",
			scale: "auto",
			renderer: video.CANVAS,
		});
		await app.init();
		image = Renderer.createCanvas(64, 64);
	});

	afterAll(() => {
		app?.destroy();
	});

	beforeEach(() => {
		world = new World(0, 0, 800, 600);
	});

	// an 8 x 8 player, inside one corner of the 64 x 64 box at (100, 100)
	const touches = (object, x, y) => {
		let touched = false;
		object.onCollisionStart = () => {
			touched = true;
		};
		object.alwaysUpdate = true;
		world.addChild(object);

		const player = new Renderable(x, y, 8, 8);
		player.anchorPoint.set(0, 0);
		player.alwaysUpdate = true;
		player.bodyDef = {
			type: "dynamic",
			shapes: [new Rect(0, 0, 8, 8)],
			collisionType: collision.types.PLAYER_OBJECT,
			collisionMask: collision.types.ALL_OBJECT,
			gravityScale: 0,
		};
		world.addChild(player);

		world.update(16);
		return touched;
	};

	const corners = [
		["top left", 102, 102],
		["top right", 154, 102],
		["bottom right", 154, 154],
		["bottom left", 102, 154],
	];

	it.each(corners)("Collectable is touched at the %s", (_corner, x, y) => {
		const coin = new Collectable(100, 100, {
			image,
			framewidth: 64,
			frameheight: 64,
		});
		expect(touches(coin, x, y)).toEqual(true);
	});

	it.each(corners)("Trigger is touched at the %s", (_corner, x, y) => {
		const trigger = new Trigger(100, 100, {
			width: 64,
			height: 64,
			to: "map2",
		});
		expect(touches(trigger, x, y)).toEqual(true);
	});

	const makers = [
		[
			"Collectable",
			(settings) => {
				return new Collectable(100, 100, {
					image,
					framewidth: 64,
					frameheight: 64,
					...settings,
				});
			},
		],
		[
			"Trigger",
			(settings) => {
				return new Trigger(100, 100, {
					width: 64,
					height: 64,
					to: "map2",
					...settings,
				});
			},
		],
	];

	it.each(makers)("%s is not touched from just outside its box", (_, make) => {
		// left, right, above and below, 2 pixels away
		for (const [x, y] of [
			[90, 128],
			[166, 128],
			[128, 90],
			[128, 166],
		]) {
			world = new World(0, 0, 800, 600);
			expect(touches(make(), x, y), `${x}, ${y}`).toEqual(false);
		}
	});

	it.each(makers)("%s keeps the shapes it is given", (_, make) => {
		// the top left quarter of the box only
		const shapes = () => {
			return { shapes: [new Rect(0, 0, 32, 32)] };
		};
		expect(touches(make(shapes()), 102, 102)).toEqual(true);
		world = new World(0, 0, 800, 600);
		expect(touches(make(shapes()), 102, 154)).toEqual(false);
	});
});
