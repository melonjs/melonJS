import {
	input,
	math,
	type Renderer,
	Sprite,
	Text,
	type TextureAtlas,
} from "melonjs";
import type { VirtualPad } from "./pad.ts";
import type {
	ButtonOptions,
	ControlArea,
	Placement,
	StickKeys,
	StickOptions,
	StickTap,
} from "./types.ts";

const { AXES, BUTTONS } = input.GAMEPAD;

// each control presses its keys under its own source id, so a key also held
// on the keyboard stays down until both let go (gamepads use 256 and up)
let nextKeySource = 1024;

/** a key pressed or released by a control */
class KeyPress {
	private down = false;
	private readonly source = nextKeySource++;

	constructor(private readonly key: number | undefined) {}

	set(down: boolean): void {
		if (this.key === undefined || down === this.down) {
			return;
		}
		this.down = down;
		input.triggerKeyEvent(this.key, down, this.source);
	}
}

/**
 * where a placement puts a point in a viewport of this size
 * @param placement - the distances to the edges
 * @param width - the viewport width, in pixels
 * @param height - the viewport height, in pixels
 */
function resolve(
	placement: Placement,
	width: number,
	height: number,
): { x: number; y: number } {
	return {
		x:
			placement.left !== undefined
				? placement.left
				: width - (placement.right ?? 0),
		y:
			placement.top !== undefined
				? placement.top
				: height - (placement.bottom ?? 0),
	};
}

/**
 * whether a point is inside a floating control's area
 * @param area - the area option
 * @param x - in viewport pixels
 * @param y - in viewport pixels
 * @param width - the viewport width, in pixels
 * @param height - the viewport height, in pixels
 * @param left - for `"half"`: whether the control's half is the left one
 */
function inArea(
	area: ControlArea,
	x: number,
	y: number,
	width: number,
	height: number,
	left: boolean,
): boolean {
	if (area === "screen") {
		return x >= 0 && y >= 0 && x < width && y < height;
	}
	if (typeof area === "object") {
		return (
			x >= area.x &&
			y >= area.y &&
			x < area.x + area.width &&
			y < area.y + area.height
		);
	}
	return left ? x < width / 2 : x >= width / 2;
}

/** a stick's thumb, as a fraction of its base's radius */
const THUMB = 0.45;

/** how long the ring a tap leaves on a stick takes to fade, in milliseconds */
const TAP_RING_MS = 260;

/** how long a floating button hidden at rest takes to fade once let go, in milliseconds */
const BUTTON_FADE_MS = 180;

/**
 * how much a skinned button without a `pressed` region shrinks while held, so
 * a press shows even when the opacity leaves no room to brighten it (the
 * engine's UI buttons use the same `pressScale` idea)
 */
const PRESS_SCALE = 0.9;

/** the look shared by every control */
export interface Look {
	color: string;
	opacity: number;
}

/**
 * A control owns its sprites; the game keeps ownership of the atlas.
 * @param skin - the game's atlas
 * @param region - the part's optional region name
 */
function skinSprite(
	skin: TextureAtlas | undefined,
	region: string | undefined,
): Sprite | null {
	return skin && region !== undefined
		? new Sprite(0, 0, { image: skin, region, anchorPoint: { x: 0.5, y: 0.5 } })
		: null;
}

/**
 * Draw through Sprite so packed rotation, trimming and atlas pages still work.
 * @param renderer - the renderer drawing the controls
 * @param sprite - the cached skin sprite, at its local origin
 * @param x - the center in viewport pixels
 * @param y - the center in viewport pixels
 * @param radius - half the destination size
 * @param alpha - the control's opacity
 */
function drawSkin(
	renderer: Renderer,
	sprite: Sprite,
	x: number,
	y: number,
	radius: number,
	alpha: number,
): void {
	// Keep the sprite at its local origin, including while unpacking rotation.
	renderer.save();
	renderer.translate(x, y);
	renderer.scale((2 * radius) / sprite.width, (2 * radius) / sprite.height);
	renderer.setGlobalAlpha(alpha);
	sprite.preDraw(renderer);
	sprite.draw(renderer);
	sprite.postDraw(renderer);
	renderer.restore();
}

/**
 * These sprites are not in a container, which normally calls internal destroy.
 * @param sprite - the part to release
 */
function destroySkin(sprite: Sprite | null): void {
	(sprite as unknown as { destroy(): void } | null)?.destroy();
}

/**
 * A stick: a base and a thumb that follows the finger, reporting how far it
 * leans on two axes, from -1 to 1 (down and right are positive, as on a
 * real pad).
 */
export class VirtualStick {
	/** which stick of the pad it is */
	readonly side: "left" | "right";
	/** whether it is centered where the thumb lands */
	readonly floating: boolean;
	/** where a floating stick can be picked up */
	readonly area: ControlArea;
	/** whether a floating stick is drawn only while held */
	readonly hideAtRest: boolean;
	/** the radius of its base, in viewport pixels */
	radius = 0;
	/** where its base is drawn, in viewport pixels */
	readonly center = { x: 0, y: 0 };
	/** how far it leans, from -1 to 1 on each axis, after the deadzone */
	readonly value = { x: 0, y: 0 };
	/** where the thumb is drawn, from the center: under the finger, as far as it goes */
	private readonly thumb = { x: 0, y: 0 };
	/** how far the thumb is out, from 0 to its full reach, 1 */
	private lean = 0;
	/** the pointer holding it, or null */
	pointerId: number | null = null;
	/** whether a tap is pressing its button or key, until the frame has run */
	tapping = false;

	private readonly options: StickOptions;
	private readonly base: Sprite | null;
	private readonly thumbSprite: Sprite | null;
	/** where it rests, set by the layout */
	private readonly home = { x: 0, y: 0 };
	private readonly deadzone: number;
	private readonly dpadThreshold: number;
	private readonly axisX: number;
	private readonly axisY: number;
	private readonly dpad: boolean;
	private readonly keys: Record<keyof StickKeys, KeyPress>;
	private readonly tap: {
		key: KeyPress;
		button: number | null;
		time: number;
	} | null;
	/** when the finger holding it landed, and the most it has leaned since */
	private grabbedAt = 0;
	private maxLean = 0;
	/** where and when the last tap was, for its ring */
	private readonly tapRing = { x: 0, y: 0, at: -Infinity };
	private readonly directions = {
		up: false,
		down: false,
		left: false,
		right: false,
	};

	constructor(
		options: StickOptions,
		side: "left" | "right",
		private readonly pad: VirtualPad,
		skin?: TextureAtlas,
	) {
		this.options = options;
		this.base = skinSprite(skin, options.base);
		this.thumbSprite = skinSprite(skin, options.thumb);
		this.side = options.side ?? side;
		this.floating = options.floating ?? false;
		this.area = options.area ?? "half";
		this.hideAtRest = this.floating && options.hideAtRest === true;
		this.deadzone = math.clamp(options.deadzone ?? 0.1, 0, 0.95);
		this.dpadThreshold = math.clamp(options.dpadThreshold ?? 0.5, 0.05, 1);
		this.axisX = this.side === "left" ? AXES.LX : AXES.RX;
		this.axisY = this.side === "left" ? AXES.LY : AXES.RY;
		this.dpad = options.dpad ?? this.side === "left";
		const tap: StickTap | undefined = options.tap;
		this.tap = tap
			? {
					key: new KeyPress(tap.key),
					button:
						tap.button !== undefined
							? tap.button
							: tap.key !== undefined
								? null
								: BUTTONS.FACE_1,
					time: Math.max(0, tap.time ?? 250),
				}
			: null;
		const keys = options.keys ?? {};
		this.keys = {
			up: new KeyPress(keys.up),
			down: new KeyPress(keys.down),
			left: new KeyPress(keys.left),
			right: new KeyPress(keys.right),
		};
	}

	/**
	 * place it in a viewport of this size
	 * @param width - the viewport width, in pixels
	 * @param height - the viewport height, in pixels
	 * @param margin - the space kept from the edges
	 */
	layout(width: number, height: number, margin: number): void {
		const short = Math.min(width, height);
		this.radius = this.options.radius ?? Math.max(24, Math.round(short * 0.13));
		const offset = margin + this.radius;
		const placement: Placement = this.options.position ?? {
			bottom: offset,
			...(this.side === "left" ? { left: offset } : { right: offset }),
		};
		const { x, y } = resolve(placement, width, height);
		this.home.x = x;
		this.home.y = y;
		if (this.pointerId === null) {
			this.center.x = x;
			this.center.y = y;
		}
	}

	/**
	 * whether a finger landing here takes the stick
	 * @param x - in viewport pixels
	 * @param y - in viewport pixels
	 * @param width - the viewport width, in pixels
	 * @param height - the viewport height, in pixels
	 */
	hits(x: number, y: number, width: number, height: number): boolean {
		if (this.floating) {
			return inArea(this.area, x, y, width, height, this.side === "left");
		}
		// a little past its base, for a thumb
		return (
			Math.hypot(x - this.center.x, y - this.center.y) <= this.radius * 1.25
		);
	}

	/**
	 * @param pointerId - the pointer
	 * @param x - in viewport pixels
	 * @param y - in viewport pixels
	 */
	grab(pointerId: number, x: number, y: number): void {
		this.pointerId = pointerId;
		this.grabbedAt = performance.now();
		this.maxLean = 0;
		if (this.floating) {
			this.center.x = x;
			this.center.y = y;
		}
		this.move(x, y);
	}

	/**
	 * @param x - in viewport pixels
	 * @param y - in viewport pixels
	 */
	move(x: number, y: number): void {
		const dx = x - this.center.x;
		const dy = y - this.center.y;
		const distance = Math.hypot(dx, dy);
		const lean = Math.min(distance / this.reach, 1);
		this.lean = lean;
		this.maxLean = Math.max(this.maxLean, lean);
		const shown = distance > 0 ? (lean * this.reach) / distance : 0;
		this.thumb.x = dx * shown;
		this.thumb.y = dy * shown;
		if (lean <= this.deadzone) {
			this.value.x = 0;
			this.value.y = 0;
		} else {
			// from 0 at the deadzone to 1 at full reach
			const scaled = (lean - this.deadzone) / (1 - this.deadzone);
			this.value.x = (dx / distance) * scaled;
			this.value.y = (dy / distance) * scaled;
		}
		this.report();
	}

	/**
	 * how far the thumb moves from the center, in viewport pixels: the stick
	 * reads full when the finger is this far
	 */
	get reach(): number {
		return this.radius * (1 - THUMB);
	}

	/**
	 * back to rest
	 * @param cancel - the touch was taken away rather than lifted, so it is
	 * not a tap
	 * @returns whether the touch was a tap, which then presses its button
	 */
	release(cancel = false): boolean {
		const tapped =
			!cancel &&
			this.tap !== null &&
			this.pointerId !== null &&
			performance.now() - this.grabbedAt <= this.tap.time &&
			this.maxLean < this.dpadThreshold;
		if (tapped) {
			this.tapRing.x = this.center.x;
			this.tapRing.y = this.center.y;
			this.tapRing.at = performance.now();
		}
		this.pointerId = null;
		this.value.x = 0;
		this.value.y = 0;
		this.thumb.x = 0;
		this.thumb.y = 0;
		this.lean = 0;
		this.center.x = this.home.x;
		this.center.y = this.home.y;
		this.report();
		if (tapped) {
			this.setTap(true);
		}
		return tapped;
	}

	/** let go of the tap's press, once the game has had a frame to see it */
	endTap(): void {
		if (this.tapping) {
			this.setTap(false);
		}
	}

	private setTap(down: boolean): void {
		const tap = this.tap;
		if (!tap) {
			return;
		}
		this.tapping = down;
		if (tap.button !== null) {
			this.pad.setButton(tap.button, down);
		}
		tap.key.set(down);
	}

	/** write the stick to the pad and press the keys it leans to */
	private report(): void {
		this.pad.axes[this.axisX] = this.value.x;
		this.pad.axes[this.axisY] = this.value.y;

		// 8 directions once the thumb is past the threshold, 45 degrees
		// each; a diagonal presses two
		const { x, y } = this.value;
		const directions = this.directions;
		if (this.lean < this.dpadThreshold || (x === 0 && y === 0)) {
			directions.up = directions.down = false;
			directions.left = directions.right = false;
		} else {
			const sector = Math.round(Math.atan2(y, x) / (Math.PI / 4));
			// sectors: 0 right, 2 down, 4 / -4 left, -2 up
			directions.right = sector >= -1 && sector <= 1;
			directions.left = sector >= 3 || sector <= -3;
			directions.down = sector >= 1 && sector <= 3;
			directions.up = sector >= -3 && sector <= -1;
		}

		if (this.dpad) {
			this.pad.setButton(BUTTONS.UP, directions.up);
			this.pad.setButton(BUTTONS.DOWN, directions.down);
			this.pad.setButton(BUTTONS.LEFT, directions.left);
			this.pad.setButton(BUTTONS.RIGHT, directions.right);
		}
		this.keys.up.set(directions.up);
		this.keys.down.set(directions.down);
		this.keys.left.set(directions.left);
		this.keys.right.set(directions.right);
	}

	draw(renderer: Renderer, look: Look): void {
		const { x, y } = this.center;
		const r = this.radius;
		const held = this.pointerId !== null;
		// a tap leaves a ring, fading out where it landed
		const since = performance.now() - this.tapRing.at;
		if (since < TAP_RING_MS) {
			const k = since / TAP_RING_MS;
			renderer.setColor(look.color);
			renderer.setGlobalAlpha(math.clamp(look.opacity * 2 * (1 - k), 0, 1));
			renderer.strokeEllipse(
				this.tapRing.x,
				this.tapRing.y,
				r * THUMB * (1 + k),
				r * THUMB * (1 + k),
			);
		}
		if (!held && this.hideAtRest) {
			return;
		}
		const alpha = math.clamp(look.opacity * (held ? 2 : 1), 0, 1);
		renderer.setColor(look.color);
		if (this.base) {
			drawSkin(renderer, this.base, x, y, r, alpha);
		} else {
			renderer.setGlobalAlpha(alpha * 0.5);
			renderer.fillEllipse(x, y, r, r);
			renderer.setGlobalAlpha(alpha);
			renderer.strokeEllipse(x, y, r, r);
		}
		const thumb = r * THUMB;
		if (this.thumbSprite) {
			drawSkin(
				renderer,
				this.thumbSprite,
				x + this.thumb.x,
				y + this.thumb.y,
				thumb,
				alpha,
			);
		} else {
			renderer.setGlobalAlpha(alpha);
			renderer.fillEllipse(x + this.thumb.x, y + this.thumb.y, thumb, thumb);
		}
	}

	destroy(): void {
		destroySkin(this.base);
		destroySkin(this.thumbSprite);
	}
}

/**
 * Where the buttons gather from the bottom-right corner, in steps of a
 * button's width: across to the left, and up.
 */
const BUTTON_GRID = [
	[0, 0],
	[1, 0.55],
	[0, 1.1],
	[1, 1.65],
	[2, 0],
	[2, 1.1],
] as const;

const LABEL_FONT = "sans-serif";

/**
 * A button, pressed while a finger is on it.
 */
export class VirtualButton {
	/** the pad button it presses, or null */
	readonly button: number | null;
	/** its radius, in viewport pixels */
	radius = 0;
	/** where its center is, in viewport pixels: under the finger while a floating button is held */
	readonly center = { x: 0, y: 0 };
	/** whether it is pressed wherever a finger lands in its area */
	readonly floating: boolean;
	/** where a floating button can be pressed */
	readonly area: ControlArea;
	/** whether a floating button is drawn only while held */
	readonly hideAtRest: boolean;

	private readonly options: ButtonOptions;
	private readonly region: Sprite | null;
	private readonly pressedRegion: Sprite | null;
	/** where it rests, set by the layout */
	private readonly home = { x: 0, y: 0 };
	private readonly order: number;
	private readonly key: KeyPress;
	private text: Text | null = null;
	private _label: string;
	private _visible = true;
	private _dimmed = false;
	/** the pointers on it: pressed while there is one */
	private readonly pointers = new Set<number>();
	/** whether it is pressed, as the pad and the keys are told */
	private down = false;
	/**
	 * whether a frame has started since it was pressed. A tap quicker than a
	 * frame would otherwise press and let go between two updates, and the
	 * game would never see it: the release waits for the frame to run.
	 */
	private seen = true;
	/** where and when a floating button hidden at rest was let go, to fade it */
	private readonly fade = { x: 0, y: 0, at: -Infinity };

	constructor(
		options: ButtonOptions,
		order: number,
		private readonly pad: VirtualPad,
		private readonly changed: () => void,
		skin?: TextureAtlas,
	) {
		this.options = options;
		this.region = skinSprite(skin, options.region);
		this.pressedRegion = skinSprite(skin, options.pressed);
		this.order = order;
		const faces = [
			BUTTONS.FACE_1,
			BUTTONS.FACE_2,
			BUTTONS.FACE_3,
			BUTTONS.FACE_4,
		];
		this.button =
			options.button !== undefined
				? options.button
				: options.key !== undefined
					? null
					: (faces[order] ?? null);
		this.key = new KeyPress(options.key);
		this._label = options.label ?? "";
		this.floating = options.floating ?? false;
		this.area = options.area ?? "half";
		this.hideAtRest = this.floating && options.hideAtRest === true;
	}

	/**
	 * whether it is pressed: while a finger is on it, and for at least one
	 * frame however quick the tap
	 */
	get pressed(): boolean {
		return this.down;
	}

	/** the text shown on it */
	get label(): string {
		return this._label;
	}

	set label(value: string) {
		if (value !== this._label) {
			this._label = value;
			this.text?.setText(value);
			this.text?.setFont(LABEL_FONT, this.labelSize());
			this.changed();
		}
	}

	/**
	 * whether it is shown. A hidden button is not drawn and cannot be
	 * pressed, and lets go if it was.
	 */
	get visible(): boolean {
		return this._visible;
	}

	set visible(value: boolean) {
		if (value !== this._visible) {
			this._visible = value;
			if (!value) {
				this.releaseAll();
			}
			this.changed();
		}
	}

	/**
	 * whether it is drawn faded, as a button with nothing to do right now.
	 * It can still be pressed.
	 */
	get dimmed(): boolean {
		return this._dimmed;
	}

	set dimmed(value: boolean) {
		if (value !== this._dimmed) {
			this._dimmed = value;
			this.changed();
		}
	}

	/**
	 * place it in a viewport of this size, above `floor` (the right stick)
	 * @param width - the viewport width, in pixels
	 * @param height - the viewport height, in pixels
	 * @param margin - the space kept from the edges
	 * @param floor - the height taken by a right stick below the buttons
	 */
	layout(width: number, height: number, margin: number, floor: number): void {
		const short = Math.min(width, height);
		this.radius =
			this.options.radius ?? Math.max(18, Math.round(short * 0.075));
		let placement = this.options.position;
		if (placement === undefined) {
			const step = this.radius * 2 + Math.round(short * 0.02);
			const [across, up] = BUTTON_GRID[this.order % BUTTON_GRID.length];
			placement = {
				right: margin + this.radius + across * step,
				bottom: margin + floor + this.radius + up * step,
			};
		}
		const { x, y } = resolve(placement, width, height);
		this.home.x = x;
		this.home.y = y;
		if (!this.pressed || !this.floating) {
			this.center.x = x;
			this.center.y = y;
		}
		this.text?.setFont(LABEL_FONT, this.labelSize());
	}

	/** a short label fills the button, a word is set smaller */
	private labelSize(): number {
		return Math.round(this.radius * (this._label.length > 2 ? 0.55 : 0.8));
	}

	/**
	 * whether a finger landing here presses it
	 * @param x - in viewport pixels
	 * @param y - in viewport pixels
	 * @param width - the viewport width, in pixels, for a floating button
	 * @param height - the viewport height, in pixels, for a floating button
	 */
	hits(x: number, y: number, width = 0, height = 0): boolean {
		if (!this._visible) {
			return false;
		}
		if (this.floating) {
			// one finger at a time: a second one falls through to what is under
			return !this.pressed && this.covers(x, y, width, height);
		}
		return (
			Math.hypot(x - this.center.x, y - this.center.y) <= this.radius * 1.15
		);
	}

	/**
	 * whether a point is in a floating button's area, held or not
	 * @param x - in viewport pixels
	 * @param y - in viewport pixels
	 * @param width - the viewport width, in pixels
	 * @param height - the viewport height, in pixels
	 */
	covers(x: number, y: number, width: number, height: number): boolean {
		return (
			this._visible &&
			inArea(this.area, x, y, width, height, this.home.x < width / 2)
		);
	}

	/**
	 * how far a point is from where the button rests, in viewport pixels
	 * @param x - in viewport pixels
	 * @param y - in viewport pixels
	 */
	restDistance(x: number, y: number): number {
		return Math.hypot(x - this.home.x, y - this.home.y);
	}

	/**
	 * @param pointerId - the pointer
	 * @param x - where it landed, in viewport pixels: a floating button
	 * moves under it
	 * @param y - where it landed, in viewport pixels
	 */
	press(pointerId: number, x?: number, y?: number): void {
		if (this.floating && x !== undefined && y !== undefined) {
			this.center.x = x;
			this.center.y = y;
		}
		this.pointers.add(pointerId);
		this.report();
	}

	/**
	 * @param pointerId - the pointer
	 */
	release(pointerId: number): void {
		if (this.pointers.delete(pointerId)) {
			this.report();
		}
	}

	/** let go at once, without waiting for a frame: hidden, switched off */
	releaseAll(): void {
		this.pointers.clear();
		this.seen = true;
		this.report();
	}

	/** a frame starts: the game sees a press made before it */
	frameStart(): void {
		if (this.down) {
			this.seen = true;
		}
	}

	/** a frame has run: let go of a press its finger already left */
	frameEnd(): void {
		if (this.down && this.pointers.size === 0 && this.seen) {
			this.set(false);
		}
	}

	private report(): void {
		const wanted = this.pointers.size > 0;
		if (wanted && !this.down) {
			this.seen = false;
			this.set(true);
		} else if (!wanted && this.down && this.seen) {
			this.set(false);
		}
		// else let go once a frame has seen the press (frameEnd)
	}

	private set(pressed: boolean): void {
		this.down = pressed;
		if (!pressed) {
			if (this.hideAtRest) {
				this.fade.x = this.center.x;
				this.fade.y = this.center.y;
				this.fade.at = performance.now();
			}
			// a floating button goes back to rest
			this.center.x = this.home.x;
			this.center.y = this.home.y;
		}
		if (this.button !== null) {
			this.pad.setButton(this.button, pressed);
		}
		this.key.set(pressed);
	}

	draw(renderer: Renderer, look: Look): void {
		if (!this._visible) {
			return;
		}
		const r = this.radius;
		if (this.hideAtRest && !this.pressed) {
			// let go: fades where it was, so even the quickest tap shows
			const since = performance.now() - this.fade.at;
			if (since < BUTTON_FADE_MS) {
				const k = since / BUTTON_FADE_MS;
				renderer.setColor(look.color);
				renderer.setGlobalAlpha(math.clamp(look.opacity * 2 * (1 - k), 0, 1));
				renderer.strokeEllipse(
					this.fade.x,
					this.fade.y,
					r * (1 + k * 0.3),
					r * (1 + k * 0.3),
				);
			}
			return;
		}
		const { x, y } = this.center;
		const alpha = math.clamp(
			look.opacity * (this.pressed ? 2 : 1) * (this._dimmed ? 0.4 : 1),
			0,
			1,
		);
		renderer.setColor(look.color);
		const region = this.pressed
			? (this.pressedRegion ?? this.region)
			: this.region;
		if (region) {
			const shrink =
				this.pressed && this.pressedRegion === null ? PRESS_SCALE : 1;
			drawSkin(renderer, region, x, y, r * shrink, alpha);
		} else {
			renderer.setGlobalAlpha(alpha * (this.pressed ? 0.8 : 0.5));
			renderer.fillEllipse(x, y, r, r);
			renderer.setGlobalAlpha(alpha);
			renderer.strokeEllipse(x, y, r, r);
		}
		if (this._label !== "") {
			if (this.text === null) {
				this.text = new Text(x, y, {
					font: LABEL_FONT,
					size: this.labelSize(),
					fillStyle: look.color,
					textAlign: "center",
					textBaseline: "middle",
					bold: true,
					text: this._label,
				});
			}
			renderer.setGlobalAlpha(Math.min(1, alpha * 2));
			if (this.text.pos.x !== x || this.text.pos.y !== y) {
				this.text.pos.set(x, y);
			}
			this.text.draw(renderer);
			// a container clears this after drawing a child, and this label is in
			// none: left set, it is drawn and uploaded again on every frame
			this.text.isDirty = false;
		}
	}

	destroy(): void {
		destroySkin(this.region);
		destroySkin(this.pressedRegion);
		// `Text.destroy()` is internal, as a container normally calls it, but
		// this label is in none
		(this.text as unknown as { destroy(): void } | null)?.destroy();
		this.text = null;
	}
}
