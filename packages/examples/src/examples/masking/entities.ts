/**
 * melonJS — masking example: what the scene is made of.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	type Application,
	BitmapText,
	Container,
	Ellipse,
	type Gradient,
	input,
	math,
	type Pointer,
	type Polygon,
	Renderable,
	type Renderer,
	type RoundRect,
	Sprite,
} from "melonjs";
import { streaks } from "./art";

export type Shape = Ellipse | Polygon | RoundRect;

/** a circle around the origin */
export const circle = (radius: number, x = 0, y = 0) => {
	return new Ellipse(x, y, radius * 2, radius * 2);
};

/** something drawn with shapes, around its position */
export class Drawing extends Renderable {
	private time = 0;

	/**
	 * @param reach - how far from its position it is drawn
	 */
	constructor(
		x: number,
		y: number,
		reach: number,
		private readonly paint: (renderer: Renderer, time: number) => void,
	) {
		super(x, y, reach * 2, reach * 2);
	}

	override update(dt: number) {
		this.time += dt / 1000;
		return true;
	}

	override draw(renderer: Renderer) {
		// its anchor is its middle
		renderer.translate(
			this.pos.x + this.width / 2,
			this.pos.y + this.height / 2,
		);
		this.paint(renderer, this.time);
	}
}

/**
 * A window: its children are seen through a shape, whatever they do. One inside
 * another is seen through both.
 */
export class Window extends Container {
	private time = 0;

	/**
	 * @param rocking - how far what is behind it rolls, in radians: the mask of
	 * a container does not follow its own transform, only its parents'
	 */
	constructor(
		x: number,
		y: number,
		mask: Shape,
		private readonly rocking = 0,
	) {
		super(x, y);
		this.mask = mask;
		// it has no size of its own: it is where its children are
		this.enableChildBoundsUpdate = true;
	}

	override update(dt: number) {
		this.time += dt / 1000;
		if (this.rocking !== 0) {
			this.currentTransform.identity();
			this.currentTransform.rotate(this.rocking * Math.sin(this.time * 0.8));
		}
		return super.update(dt) || this.rocking !== 0;
	}
}

/** a clownfish, that swims from one side to the other and comes back */
export class Fish extends Sprite {
	private time = 0;
	private readonly startX: number;
	private readonly startY: number;

	constructor(
		x: number,
		y: number,
		sheet: HTMLCanvasElement,
		private readonly range: number,
		private readonly speed: number,
		size: number,
		tint = "#ffffff",
	) {
		super(x, y, { image: sheet, framewidth: 64, frameheight: 64 });
		this.addAnimation("swim", [0, 1, 2, 3], 120);
		this.setCurrentAnimation("swim");
		this.scale(size);
		this.tint.parseCSS(tint);
		this.startX = x;
		this.startY = y;
		// not all at the same place on their way
		this.time = Math.abs(y * 7) % 10;
	}

	override update(dt: number) {
		this.time += dt / 1000;
		const way = this.time * this.speed;
		this.pos.x = this.startX + this.range * Math.sin(way);
		this.pos.y = this.startY + 8 * Math.sin(this.time * 2);
		// drawn facing left
		this.flipX(Math.cos(way) > 0);
		super.update(dt);
		return true;
	}
}

/** a container that sails by, over and over, pitching as it goes */
export class Sailing extends Container {
	private time = 0;

	constructor(
		private readonly reach: number,
		private readonly speed: number,
		private readonly size: number,
	) {
		super(-reach * 0.35, 0);
		this.enableChildBoundsUpdate = true;
	}

	override update(dt: number) {
		this.time += dt / 1000;
		this.pos.x += (this.speed * dt) / 1000;
		if (this.pos.x > this.reach) {
			this.pos.x = -this.reach;
		}
		this.pos.y = 20 * Math.sin(this.time * 0.7);
		this.currentTransform.identity();
		this.currentTransform.rotate(0.07 * Math.sin(this.time * 0.9));
		this.currentTransform.scale(this.size, this.size);
		super.update(dt);
		return true;
	}
}

/** the depth in meters, on a tape that scrolls in a slot: it clips, no mask */
export class DepthGauge extends Container {
	private time = 0;
	private readonly labels: BitmapText[] = [];

	constructor(x: number, y: number, width: number, height: number) {
		super(x, y, width, height);
		this.clipping = true;
		this.backgroundColor.parseCSS("#f3ead2");
		for (let i = 0; i < 6; i++) {
			const label = new BitmapText(width / 2, 0, {
				font: "PressStart2P",
				size: 0.75,
				fillStyle: "#222222",
				textAlign: "center",
				textBaseline: "middle",
				text: "0",
			});
			// also while it is past an end
			label.alwaysUpdate = true;
			this.labels.push(label);
			this.addChild(label);
		}
	}

	override update(dt: number) {
		this.time += dt / 1000;
		const depth = 150 + 60 * Math.sin(this.time * 0.25);
		const step = 66;
		const first = Math.floor(depth / 10) - 2;
		this.labels.forEach((label, i) => {
			label.setText(String((first + i) * 10));
			label.pos.y = this.height / 2 + (first + i - depth / 10) * step;
		});
		super.update(dt);
		return true;
	}
}

/** a line of text that runs through a slot, from right to left: it clips too */
export class Readout extends Container {
	private readonly label: BitmapText;

	constructor(x: number, y: number, width: number, height: number) {
		super(x, y, width, height);
		this.clipping = true;
		this.backgroundColor.parseCSS("#03150f");
		this.label = new BitmapText(width, height / 2, {
			font: "PressStart2P",
			size: 0.45,
			fillStyle: "#4dff9e",
			textAlign: "left",
			textBaseline: "middle",
			text: "4 CONTACTS: 3 CATS, 1 DIVER",
		});
		// also while it is past an end
		this.label.alwaysUpdate = true;
		this.addChild(this.label);
	}

	override update(dt: number) {
		this.label.pos.x -= (60 * dt) / 1000;
		if (this.label.pos.x < -this.label.measureText().width) {
			this.label.pos.x = this.width;
		}
		super.update(dt);
		return true;
	}
}

/**
 * The dark of the cabin, with holes in it: an inverted mask for each window,
 * and one for the torch, which follows the pointer and wanders without one.
 */
export class Darkness extends Renderable {
	/** where its light falls */
	readonly torch = circle(150);
	private target: { x: number; y: number } | undefined;
	private time = 0;
	private idle = 0;

	constructor(
		private readonly app: Application,
		private readonly holes: Shape[],
	) {
		super(0, 0, app.viewport.width, app.viewport.height);
		this.anchorPoint.set(0, 0);
		this.torch.pos.set(1000, 660);
	}

	override onActivateEvent() {
		const follow = (pointer: Pointer) => {
			this.target = { x: pointer.gameWorldX, y: pointer.gameWorldY };
			this.idle = 0;
		};
		input.registerPointerEvent("pointerdown", this.app.viewport, follow);
		input.registerPointerEvent("pointermove", this.app.viewport, follow);
	}

	override onDeactivateEvent() {
		input.releasePointerEvent("pointerdown", this.app.viewport);
		input.releasePointerEvent("pointermove", this.app.viewport);
	}

	override update(dt: number) {
		const seconds = dt / 1000;
		this.time += seconds;
		this.idle += seconds;
		const to =
			this.target !== undefined && this.idle < 4
				? this.target
				: {
						x: this.width * (0.5 + 0.42 * Math.sin(this.time * 0.35 + 0.6)),
						y: this.height * (0.72 + 0.16 * Math.sin(this.time * 0.9)),
					};
		this.torch.pos.set(
			math.damp(this.torch.pos.x, to.x, 6, seconds),
			math.damp(this.torch.pos.y, to.y, 6, seconds),
		);
		return true;
	}

	override draw(renderer: Renderer) {
		renderer.setMask(this.torch, true);
		for (const hole of this.holes) {
			renderer.setMask(hole, true);
		}
		renderer.setColor("rgba(4, 10, 20, 0.5)");
		renderer.fillRect(this.pos.x, this.pos.y, this.width, this.height);
		renderer.clearMask();
	}
}

/**
 * The glass of a window. It shines a little, and a lot more in the light of the
 * torch: two masks at once, the window and the torch, so only where they meet.
 */
export class Glass extends Renderable {
	private glow: Gradient | undefined;

	constructor(
		app: Application,
		private readonly shape: Shape,
		private readonly torch: Ellipse,
	) {
		super(0, 0, app.viewport.width, app.viewport.height);
		this.anchorPoint.set(0, 0);
		this.blendMode = "screen";
	}

	override update() {
		// it follows the torch
		return true;
	}

	override draw(renderer: Renderer) {
		const { centerX, centerY, width, height } = this.shape.getBounds();
		const reach = Math.max(width, height) / 2;
		const { x, y } = this.torch.pos;

		// around the torch, which is what moves
		this.glow ??= renderer
			.createRadialGradient(0, 0, 0, 0, 0, 150)
			.addColorStop(0, "rgba(255, 244, 214, 0.55)")
			.addColorStop(0.45, "rgba(255, 244, 214, 0.16)")
			.addColorStop(1, "rgba(255, 244, 214, 0)");

		renderer.setMask(this.shape);
		renderer.translate(centerX, centerY);
		renderer.setColor("rgba(255, 255, 255, 0.06)");
		streaks(renderer, reach);
		renderer.translate(-centerX, -centerY);

		renderer.setMask(this.torch);
		renderer.setColor("rgba(255, 244, 214, 0.1)");
		renderer.fillEllipse(x, y, 160, 160);
		renderer.translate(centerX, centerY);
		renderer.setColor("rgba(255, 255, 255, 0.2)");
		streaks(renderer, reach);
		// the lamp in the glass is a little behind the light it casts
		renderer.translate((x - centerX) * 0.8, (y - centerY) * 0.8);
		renderer.setColor(this.glow);
		renderer.fillEllipse(0, 0, 150, 150);
		renderer.setColor("rgba(255, 250, 235, 0.5)");
		renderer.lineWidth = 3;
		renderer.strokeEllipse(0, 0, 34, 34);
		renderer.setColor("rgba(255, 255, 255, 0.85)");
		renderer.fillEllipse(0, 0, 13, 13);
		renderer.clearMask();
	}
}
