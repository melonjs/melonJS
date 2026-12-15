import type { Renderable } from "melonjs";
import {
	type AnimationFrame,
	animationsOf,
	playingOf,
	type SpriteAnimation,
} from "../animations.ts";
import { formatNumber } from "../format.ts";
import type { DockWidget } from "./dockWidget.ts";
import { el } from "./dom.ts";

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
	/** how many animations the sprite had when they were last read */
	private counted = -1;

	constructor() {
		this.element = el("div", "mji-anim");
		const stage = el("div", "mji-anim-stage");
		this.canvas = el("canvas", "mji-anim-canvas");
		stage.append(this.canvas);
		this.chips = el("div", "mji-anim-chips");
		this.readout = el("div", "mji-anim-readout");

		const controls = el("div", "mji-anim-controls");
		const button = (
			text: string,
			title: string,
			act: () => void,
		): HTMLButtonElement => {
			const node = el("button", "mji-button", text);
			node.type = "button";
			node.title = title;
			node.addEventListener("click", () => {
				act();
				node.blur();
			});
			return node;
		};
		this.live = button(
			"Live",
			"Follow the sprite: the animation it plays, the frame it is on",
			() => {
				this.follow();
			},
		);
		const back = button("◀", "The frame before", () => {
			this.step(-1);
		});
		this.play = button("▶", "Play the animation here, at its own speed", () => {
			this.setPlaying(!this.playing);
		});
		const forward = button("▶|", "The next frame", () => {
			this.step(1);
		});
		this.scrub = el("input", "mji-anim-scrub");
		this.scrub.type = "range";
		this.scrub.min = "0";
		this.scrub.step = "1";
		this.scrub.setAttribute("aria-label", "Frame");
		this.scrub.addEventListener("input", () => {
			this.look(this.name, Number(this.scrub.value));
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
			this.counted = -1;
		}
		// read again only when the sprite gained or lost an animation
		const saved: unknown =
			target === null ? undefined : (target as { anim?: unknown }).anim;
		const count =
			typeof saved === "object" && saved !== null
				? Object.keys(saved).length
				: 0;
		if (count !== this.counted || target === null) {
			this.counted = count;
			this.animations = target === null ? [] : animationsOf(target);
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
		this.readout.textContent = `${this.name} · frame ${String(this.index + 1)} of ${String(animation.frames.length)} · ${delay} · ${String(frame.width)} × ${String(frame.height)}`;
		this.readout.title =
			frame.name === "" ? "" : `Frame "${frame.name}" of its picture`;
		this.scrub.max = String(animation.frames.length - 1);
		this.scrub.value = String(this.index);
		this.scrub.disabled = animation.frames.length < 2;
		this.live.setAttribute("aria-pressed", String(this.following));
		this.play.textContent = this.playing ? "⏸" : "▶";
		this.play.setAttribute("aria-pressed", String(this.playing));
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
		if (!this.playing || !this.element.isConnected) {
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
		const density = globalThis.devicePixelRatio || 1;
		const room = this.canvas.parentElement?.clientWidth ?? 0;
		const width = Math.max(room > 0 ? room - 16 : 200, 32);
		const fit = Math.min(width / frame.width, STAGE_HEIGHT / frame.height);
		// whole steps when enlarging, so that pixel art stays sharp
		const scale = fit >= 1 ? Math.min(Math.floor(fit), 4) : fit;
		const shownWidth = Math.max(Math.round(frame.width * scale), 1);
		const shownHeight = Math.max(Math.round(frame.height * scale), 1);
		this.canvas.width = Math.round(shownWidth * density);
		this.canvas.height = Math.round(shownHeight * density);
		this.canvas.style.width = `${String(shownWidth)}px`;
		this.canvas.style.height = `${String(shownHeight)}px`;
		const context = this.canvas.getContext("2d");
		if (context === null) {
			return;
		}
		context.imageSmoothingEnabled = scale < 1;
		context.setTransform(scale * density, 0, 0, scale * density, 0, 0);
		context.clearRect(0, 0, frame.width, frame.height);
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
