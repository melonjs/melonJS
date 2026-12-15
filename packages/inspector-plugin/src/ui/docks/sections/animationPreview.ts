import type { Renderable } from "melonjs";
import {
	type AnimationFrame,
	animationStamp,
	animationsOf,
	playingOf,
	type SpriteAnimation,
} from "../../../properties/animations.ts";
import { formatNumber, formatSize } from "../../../util/format.ts";
import { button, setPressed } from "../../widgets/button.ts";
import { el } from "../../widgets/dom.ts";
import { prepareSurface } from "../../widgets/surface.ts";
import type { DockWidget } from "./dockWidget.ts";

/** the room the frame is drawn in, in CSS pixels */
const STAGE_HEIGHT = 96;

/** how long a frame held for ever is shown, when the preview plays */
const HELD_FRAME = 1000;

/**
 * The preview of a sprite's animations, in the Inspector dock: each
 * animation by name, and its frames drawn one after the other.
 *
 * By default it follows the sprite: the animation it plays, the frame it is
 * on. Picking an animation, stepping or scrubbing looks at that one instead,
 * on the preview's own clock, also while the game is paused. It draws from
 * the sprite's pictures and never changes the sprite.
 */
export class AnimationPreview implements DockWidget {
	readonly title = "Animation";
	readonly after = "Display";
	readonly element: HTMLElement;
	private readonly canvas: HTMLCanvasElement;
	private readonly chips: HTMLElement;
	private readonly readout: HTMLElement;
	private readonly live: HTMLButtonElement;
	private readonly play: HTMLButtonElement;
	private readonly scrub: HTMLInputElement;
	private target: Renderable | null = null;
	private animations: SpriteAnimation[] = [];
	/** the names shown as chips, to tell when a sprite gained an animation */
	private listed = "";
	/** follow the sprite, or look at an animation picked here */
	private following = true;
	private name = "";
	private index = 0;
	private playing = false;
	private clock = 0;
	private frameRequest = 0;
	private drawn = "";
	/** what the sprite's animations were when they were last read */
	private stamp: string | null = null;

	constructor() {
		this.element = el("div", "mji-anim");
		const stage = el("div", "mji-anim-stage");
		this.canvas = el("canvas", "mji-anim-canvas");
		stage.append(this.canvas);
		this.chips = el("div", "mji-anim-chips");
		this.readout = el("div", "mji-anim-readout");

		const controls = el("div", "mji-anim-controls");
		this.live = button({
			text: "Live",
			title: "Follow the sprite: the animation it plays, the frame it is on",
			onClick: () => {
				this.follow();
			},
		});
		const back = button({
			text: "◀",
			title: "The frame before",
			label: "The frame before",
			onClick: () => {
				this.step(-1);
			},
		});
		this.play = button({
			text: "▶",
			title: "Play the animation here, at its own speed",
			label: "Play the animation",
			onClick: () => {
				this.setPlaying(!this.playing);
			},
		});
		const forward = button({
			text: "▶|",
			title: "The next frame",
			label: "The next frame",
			onClick: () => {
				this.step(1);
			},
		});
		this.scrub = el("input", "mji-anim-scrub");
		this.scrub.type = "range";
		this.scrub.min = "0";
		this.scrub.step = "1";
		this.scrub.setAttribute("aria-label", "Frame");
		this.scrub.addEventListener("input", () => {
			this.look(this.name, Number(this.scrub.value));
		});
		// dragged with the pointer, it gives the keyboard back as a button
		// does: the arrow keys that follow are the view's again
		this.scrub.addEventListener("pointerup", () => {
			this.scrub.blur();
		});
		controls.append(this.live, back, this.play, forward, this.scrub);

		this.chips.addEventListener("click", (event) => {
			const chip =
				event.target instanceof Element
					? event.target.closest<HTMLElement>(".mji-anim-chip")
					: null;
			const name = chip?.dataset.animation;
			if (name !== undefined) {
				this.look(name, 0);
				this.setPlaying(true);
			}
		});
		this.element.append(stage, this.chips, this.readout, controls);
	}

	/**
	 * Show a renderable's animations.
	 * @param target - the selection, or `null`
	 * @returns whether it has animations to show
	 */
	show(target: Renderable | null): boolean {
		if (target !== this.target) {
			this.target = target;
			this.setPlaying(false);
			this.following = true;
			this.listed = "";
			this.drawn = "";
			this.stamp = null;
		}
		// read again only when the sprite's animations changed
		const stamp = target === null ? "" : animationStamp(target);
		if (stamp !== this.stamp) {
			this.stamp = stamp;
			this.animations = target === null ? [] : animationsOf(target);
			this.listed = "";
			this.drawn = "";
		}
		return this.animations.length > 0;
	}

	/** draw what the sprite shows now, or the frame the preview is on */
	refresh(): void {
		const target = this.target;
		if (target === null || this.animations.length === 0) {
			return;
		}
		const sprite = playingOf(target);
		if (this.following && sprite !== null) {
			this.name = sprite.name;
			this.index = sprite.index;
		}
		const animation =
			this.animations.find((entry) => entry.name === this.name) ??
			this.animations[0];
		this.name = animation.name;
		this.index = Math.min(this.index, animation.frames.length - 1);

		const names = this.animations
			.map((entry) => `${entry.name}:${String(entry.frames.length)}`)
			.join("\n");
		const state = `${names}\n${this.name}\n${sprite?.name ?? ""}`;
		if (state !== this.listed) {
			this.listed = state;
			this.chips.replaceChildren(
				...this.animations.map((entry) => {
					const chip = el("button", "mji-anim-chip");
					chip.type = "button";
					chip.dataset.animation = entry.name;
					chip.append(
						el("span", "", entry.name),
						el("span", "mji-anim-chip-count", String(entry.frames.length)),
					);
					chip.classList.toggle("mji-selected", entry.name === this.name);
					chip.classList.toggle("mji-playing", entry.name === sprite?.name);
					chip.title =
						entry.name === sprite?.name
							? `${entry.name}: what the sprite plays now`
							: `${entry.name}: ${String(entry.frames.length)} frames`;
					return chip;
				}),
			);
		}

		const frame = animation.frames[this.index];
		const signature = `${this.name}\n${String(this.index)}\n${String(this.following)}\n${String(this.playing)}`;
		if (signature === this.drawn) {
			return;
		}
		this.drawn = signature;
		this.draw(frame);
		const delay = Number.isFinite(frame.delay)
			? `${formatNumber(frame.delay)} ms`
			: "held";
		this.readout.textContent = `${this.name} · frame ${String(this.index + 1)} of ${String(animation.frames.length)} · ${delay} · ${formatSize(frame.width, frame.height) ?? ""}`;
		this.readout.title =
			frame.name === "" ? "" : `Frame "${frame.name}" of its picture`;
		this.scrub.max = String(animation.frames.length - 1);
		this.scrub.value = String(this.index);
		this.scrub.disabled = animation.frames.length < 2;
		setPressed(this.live, this.following);
		this.play.textContent = this.playing ? "⏸" : "▶";
		setPressed(this.play, this.playing);
	}

	/** stop the preview's clock */
	destroy(): void {
		this.setPlaying(false);
		this.target = null;
		this.element.remove();
	}

	// look at a frame of an animation, whatever the sprite plays
	private look(name: string, index: number): void {
		this.following = false;
		this.name = name;
		const animation = this.animations.find((entry) => entry.name === name);
		const length = animation?.frames.length ?? 1;
		this.index = ((index % length) + length) % length;
		this.refresh();
	}

	private step(by: number): void {
		this.setPlaying(false);
		this.look(this.name, this.index + by);
	}

	private follow(): void {
		this.setPlaying(false);
		this.following = true;
		this.drawn = "";
		this.refresh();
	}

	private setPlaying(playing: boolean): void {
		if (playing === this.playing) {
			return;
		}
		this.playing = playing;
		cancelAnimationFrame(this.frameRequest);
		if (playing) {
			this.following = false;
			this.clock = performance.now();
			this.frameRequest = requestAnimationFrame(this.tick);
		}
		this.drawn = "";
		this.refresh();
	}

	// the preview's own clock: on to the next frame when this one's time is up
	private readonly tick = (now: number): void => {
		// not shown any more (its section closed, the inspector closed): the
		// clock stops, rather than run on behind
		if (!this.playing || this.element.getClientRects().length === 0) {
			this.playing = false;
			return;
		}
		const animation = this.animations.find((entry) => entry.name === this.name);
		if (animation !== undefined && animation.frames.length > 1) {
			const delay = animation.frames[this.index].delay;
			const wait = Number.isFinite(delay) ? Math.max(delay, 16) : HELD_FRAME;
			if (now - this.clock >= wait) {
				this.clock = now;
				this.index = (this.index + 1) % animation.frames.length;
				this.refresh();
			}
		}
		this.frameRequest = requestAnimationFrame(this.tick);
	};

	// the frame, as large as the room allows without blurring a small one
	private draw(frame: AnimationFrame): void {
		const room = this.canvas.parentElement?.clientWidth ?? 0;
		const width = Math.max(room > 0 ? room - 16 : 200, 32);
		const fit = Math.min(width / frame.width, STAGE_HEIGHT / frame.height);
		// whole steps when enlarging, so that pixel art stays sharp
		const scale = fit >= 1 ? Math.min(Math.floor(fit), 4) : fit;
		const shownWidth = Math.max(Math.round(frame.width * scale), 1);
		const shownHeight = Math.max(Math.round(frame.height * scale), 1);
		const surface = prepareSurface(this.canvas, {
			width: shownWidth,
			height: shownHeight,
		});
		if (surface === null) {
			return;
		}
		const { context } = surface;
		context.imageSmoothingEnabled = scale < 1;
		// drawn in the frame's own pixels from here
		context.scale(scale, scale);
		try {
			if (frame.angle !== 0) {
				// a frame packed turned: turned back about its corner, as the
				// sprite draws it
				context.rotate(frame.angle);
				context.drawImage(
					frame.image,
					frame.x,
					frame.y,
					frame.height,
					frame.width,
					-frame.height,
					0,
					frame.height,
					frame.width,
				);
			} else {
				context.drawImage(
					frame.image,
					frame.x,
					frame.y,
					frame.width,
					frame.height,
					0,
					0,
					frame.width,
					frame.height,
				);
			}
		} catch {
			// a picture that cannot be drawn (a compressed texture): left empty
		}
	}
}
