/**
 * melonJS — masks and clips inside one another, in the cabin of a submarine.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	Application,
	BitmapText,
	CanvasRenderTarget,
	Container,
	GlowEffect,
	loader,
	RoundRect,
	ScanlineEffect,
	Stage,
	state,
	video,
} from "melonjs";
import { createExampleComponent } from "../utils";
import * as art from "./art";
import {
	circle,
	Darkness,
	DepthGauge,
	Drawing,
	Fish,
	Glass,
	Readout,
	Sailing,
	Window,
} from "./entities";

const base = `${import.meta.env.BASE_URL}assets/`;

/** how much of the sea is seen through each window */
const PORTHOLE = { x: 470, y: 425, radius: 340 };
const RADAR = { x: 1340, y: 232, radius: 150 };
const GAUGE = { x: 940, y: 92, width: 116, height: 280 };
const HATCH = { x: 1275, y: 640, width: 470, height: 196, angle: -0.25 };

/**
 * Whatever is in a frame stays in it, which is how to see that the masks work:
 *
 *   porthole > sea, fish, and a submarine
 *                         > its windows > a cat
 *                                       > a bowl > a goldfish
 *                                                > a diver's helmet > a face
 *   radar     a mask and two post effects > a readout that clips
 *   hatch     a mask that is a turned rectangle
 *   gauge     a container that clips
 *   darkness  inverted masks: the torch, and the windows
 *   glass     two masks that meet: the window, and the torch on it
 */
class MaskingStage extends Stage {
	override onResetEvent(app: Application) {
		const { world, viewport, renderer } = app;
		const { width, height } = viewport;

		// the four pictures of the fish, out of the aquarium's image
		const sheet = new CanvasRenderTarget(128, 128, { context: "2d" });
		sheet.context.drawImage(
			loader.getImage("aquarium"),
			873,
			228,
			128,
			128,
			0,
			0,
			128,
			128,
		);
		const fish = sheet.canvas as HTMLCanvasElement;

		const pipe = new Drawing(925, 740, 300, (r) => art.pipe(r, 240));
		world.addChild(
			new Drawing(width / 2, height / 2, width / 2, (r) =>
				art.wall(r, width, height),
			),
			1,
		);
		world.addChild(pipe, 2);
		const wheel = new Drawing(925, 640, 60, (r, time) => {
			r.rotate(0.5 * Math.sin(time));
			art.wheel(r);
		});
		world.addChild(wheel, 3);

		world.addChild(this.porthole(fish), 4);
		world.addChild(this.hatch(fish), 4);

		// a mask and two effects, on a container
		const radar = new Window(RADAR.x, RADAR.y, circle(RADAR.radius));
		radar.addChild(
			new Drawing(0, 0, RADAR.radius, (r, time) =>
				art.radar(r, RADAR.radius, time),
			),
			1,
		);
		// a container that clips, in the mask
		const line = { x: -66, y: 62, width: 132, height: 30 };
		radar.addChild(new Readout(line.x, line.y, line.width, line.height), 2);
		radar.addChild(
			new Drawing(0, 0, RADAR.radius, (r) => {
				r.setColor("#1f8f5c");
				r.lineWidth = 3;
				r.strokeRect(line.x - 1, line.y - 1, line.width + 2, line.height + 2);
			}),
			3,
		);
		radar.addPostEffect(new ScanlineEffect(renderer, { opacity: 0.3 }));
		radar.addPostEffect(
			new GlowEffect(renderer, { color: [0.3, 1, 0.6], width: 4 }),
		);
		world.addChild(radar, 4);

		world.addChild(
			new DepthGauge(GAUGE.x, GAUGE.y, GAUGE.width, GAUGE.height),
			4,
		);

		// the frames, drawn around the windows
		world.addChild(
			new Drawing(PORTHOLE.x, PORTHOLE.y, 380, (r) =>
				art.rim(r, PORTHOLE.radius, 16),
			),
			5,
		);
		world.addChild(
			new Drawing(RADAR.x, RADAR.y, 190, (r) => art.rim(r, RADAR.radius, 8)),
			5,
		);
		const hatch = this.hatchShape(12);
		world.addChild(
			new Drawing(HATCH.x, HATCH.y, 280, (r) => art.frame(r, hatch)),
			5,
		);
		const slot = new RoundRect(
			-GAUGE.width / 2 - 11,
			-GAUGE.height / 2 - 11,
			GAUGE.width + 22,
			GAUGE.height + 22,
			12,
		);
		world.addChild(
			new Drawing(
				GAUGE.x + GAUGE.width / 2,
				GAUGE.y + GAUGE.height / 2,
				160,
				(r) => {
					art.frame(r, slot);
					r.setColor("#c0392b");
					r.fillRect(-GAUGE.width / 2, -2, GAUGE.width, 4);
				},
			),
			5,
		);

		// the windows let their light in
		const opening = this.hatchShape(0);
		opening.translate(HATCH.x, HATCH.y);
		const windows = [
			circle(PORTHOLE.radius, PORTHOLE.x, PORTHOLE.y),
			circle(RADAR.radius, RADAR.x, RADAR.y),
			opening,
			new RoundRect(GAUGE.x, GAUGE.y, GAUGE.width, GAUGE.height, 1),
		];
		const darkness = new Darkness(app, windows);
		world.addChild(darkness, 6);
		for (const shape of windows) {
			world.addChild(new Glass(app, shape, darkness.torch), 7);
		}

		world.addChild(
			new BitmapText(width / 2, height - 18, {
				font: "PressStart2P",
				size: 0.5,
				fillStyle: "#d8e6ea",
				textAlign: "center",
				textBaseline: "bottom",
				text: "Everything stays behind its glass. A fish on the wall is a broken mask!",
			}),
			8,
		);
	}

	/** the hatch is a rounded rectangle that is turned, larger by a margin */
	private hatchShape(margin: number) {
		const width = HATCH.width + margin * 2;
		const height = HATCH.height + margin * 2;
		const shape = new RoundRect(
			-width / 2,
			-height / 2,
			width,
			height,
			height / 2,
		);
		return shape.rotate(HATCH.angle, { x: 0, y: 0 });
	}

	private water(reach: number) {
		return new Drawing(0, 0, reach, (r) => {
			const sea = r.createLinearGradient(0, -reach, 0, reach);
			sea.addColorStop(0, "#39b6d8").addColorStop(1, "#0a3c6e");
			r.setColor(sea);
			r.fillRect(-reach, -reach, reach * 2, reach * 2);
		});
	}

	private porthole(fish: HTMLCanvasElement) {
		const sea = new Window(
			PORTHOLE.x,
			PORTHOLE.y,
			circle(PORTHOLE.radius),
			0.05,
		);
		sea.addChild(this.water(410), 1);
		sea.addChild(new Fish(0, -250, fish, 250, 0.35, 1, "#9fb8d8"), 2);
		sea.addChild(new Fish(0, 195, fish, 330, 0.5, 1.1, "#b8c8e0"), 2);
		sea.addChild(this.submarine(fish), 3);
		sea.addChild(new Fish(0, 240, fish, 290, 0.6, 1.9), 4);
		sea.addChild(new Fish(0, -195, fish, 340, 0.42, 1.6), 4);
		for (const [x, size] of [
			[-220, 170],
			[-165, 250],
			[155, 195],
			[215, 270],
		]) {
			sea.addChild(
				new Drawing(x, 375, 290, (r, time) => art.seaweed(r, size, time + x)),
				5,
			);
		}
		const beams = new Drawing(0, 0, 420, art.beams);
		beams.blendMode = "overlay";
		sea.addChild(beams, 6);
		return sea;
	}

	private submarine(fish: HTMLCanvasElement) {
		const submarine = new Sailing(720, 70, 1.3);
		submarine.addChild(new Drawing(-262, 0, 60, art.propeller), 1);
		submarine.addChild(new Drawing(0, 0, 270, art.submarine), 2);

		for (const [x, fur, speed] of [
			[-135, "#7d8792", 1.1],
			[0, "#e8954a", 0.8],
			[135, "#4b4e57", 1.4],
		] as const) {
			const cabin = new Window(x, -10, circle(52));
			cabin.addChild(
				new Drawing(0, 0, 60, (r) => {
					r.setColor("#ffe2a0");
					r.fillRect(-60, -60, 120, 120);
				}),
				1,
			);
			// it walks up to the edge of its window, and a little past it
			cabin.addChild(
				new Drawing(0, 0, 110, (r, time) => {
					r.translate(34 * Math.sin(time * speed), x === 0 ? -14 : 14);
					art.cat(r, fur, Math.cos(time * speed));
				}),
				2,
			);
			if (x === 0) {
				cabin.addChild(this.bowl(fish), 3);
			}
			submarine.addChild(cabin, 3);
			submarine.addChild(
				new Drawing(x, -10, 70, (r) => {
					r.setColor("#8a6a12");
					r.lineWidth = 9;
					r.strokeEllipse(0, 0, 55, 55);
				}),
				4,
			);
		}
		return submarine;
	}

	/** a goldfish bowl, in the window of the submarine, in the porthole */
	private bowl(fish: HTMLCanvasElement) {
		const bowl = new Container(0, 18);
		bowl.enableChildBoundsUpdate = true;
		const glass = new Window(0, 0, circle(33));
		glass.addChild(this.water(38), 1);
		glass.addChild(this.diver(), 2);
		glass.addChild(new Fish(0, 12, fish, 36, 1.1, 0.6), 3);
		bowl.addChild(glass, 1);
		bowl.addChild(
			new Drawing(0, 0, 40, (r) => {
				r.setColor("#ffffff");
				r.lineWidth = 3;
				r.strokeEllipse(0, 0, 34, 34);
			}),
			2,
		);
		return bowl;
	}

	/** and a diver in it, whose face is behind the fourth glass */
	private diver() {
		const diver = new Container(-6, -8);
		diver.enableChildBoundsUpdate = true;
		diver.addChild(new Drawing(0, 0, 36, art.diver), 1);
		const helmet = new Window(0, 0, circle(9));
		helmet.addChild(
			new Drawing(0, 0, 20, (r, time) => {
				r.setColor("#123a4a");
				r.fillRect(-12, -12, 24, 24);
				r.translate(5 * Math.sin(time * 1.7), 1);
				art.face(r, Math.cos(time * 1.7));
			}),
		);
		diver.addChild(helmet, 2);
		return diver;
	}

	private hatch(fish: HTMLCanvasElement) {
		const hatch = new Window(HATCH.x, HATCH.y, this.hatchShape(0));
		hatch.addChild(this.water(270), 1);
		hatch.addChild(new Fish(0, -36, fish, 255, 0.55, 1.8), 2);
		hatch.addChild(new Fish(0, 38, fish, 265, 0.4, 2.3, "#ffd0e0"), 2);
		return hatch;
	}
}

const createGame = async () => {
	const app = new Application(1600, 900, {
		parent: "screen",
		scaleMethod: "fit",
		renderer: video.AUTO,
		antiAlias: true,
	});
	await app.init();

	state.set(state.PLAY, new MaskingStage());
	loader.preload(
		[
			{ name: "aquarium", type: "image", src: `${base}aquarium/aquarium.webp` },
			{
				name: "PressStart2P",
				type: "image",
				src: `${base}platformer/fnt/PressStart2P.png`,
			},
			{
				name: "PressStart2P",
				type: "binary",
				src: `${base}platformer/fnt/PressStart2P.fnt`,
			},
		],
		() => {
			state.change(state.PLAY);
		},
	);
};

export const ExampleMasking = createExampleComponent(createGame);
