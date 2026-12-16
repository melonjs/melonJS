import type { Renderable } from "melonjs";
import {
	type AnimationFrame,
	animationStamp,
	animationsOf,
	playingOf,
	type SpriteAnimation,
} from "../../../properties/animations.ts";
import { formatNumber, formatSize } from "../../../util/format.ts";
import { Store } from "../../../util/store.ts";

/** how long a frame held for ever is shown, when the preview plays */
const HELD_FRAME = 1000;

/** an animation as its chip shows it */
export interface AnimationChip {
	name: string;
	frames: number;
	/** whether it is the one the preview is on */
	selected: boolean;
	/** whether it is the one the sprite plays now */
	playing: boolean;
}

/**
 * What the preview of a sprite's animations shows: each animation by name,
 * and the frame it is on.
 *
 * By default it follows the sprite: the animation it plays, the frame it is
 * on. Picking an animation, stepping or scrubbing looks at that one instead,
 * on the preview's own clock, also while the game is paused. It reads the
 * sprite and never changes it; a component draws it.
 */
export class AnimationModel extends Store {
	/**
	 * Whether what draws the preview is in sight. Set by what draws it: the
	 * preview's clock stops when it is not, rather than run on behind.
	 */
	isVisible: () => boolean = () => false;
	/**
	 * The window whose frames the preview's clock goes by: the one the
	 * preview is drawn in, which is another once its pane was moved out.
	 */
	view: Pick<Window, "requestAnimationFrame" | "cancelAnimationFrame"> =
		globalThis;
	private target: Renderable | null = null;
	private animations: SpriteAnimation[] = [];
	/** follow the sprite, or look at an animation picked here */
	private following = true;
	private name = "";
	private index = 0;
	private playing = false;
	private clock = 0;
	private frameRequest = 0;
	/** what was told of last: nobody is told twice of the same */
	private told = "";
	/** what the sprite's animations were when they were last read */
	private stamp: string | null = null;
	private shownChips: AnimationChip[] = [];

	/** the animations, as chips to pick one by */
	get chips(): readonly AnimationChip[] {
		return this.shownChips;
	}

	/** whether the preview follows the sprite */
	get isFollowing(): boolean {
		return this.following;
	}

	/** whether the preview plays, on its own clock */
	get isPlaying(): boolean {
		return this.playing;
	}

	/** the animation the preview is on, or `undefined` while there is none */
	get animation(): SpriteAnimation | undefined {
		return (
			this.animations.find((entry) => entry.name === this.name) ??
			this.animations.at(0)
		);
	}

	/** which of its frames the preview is on */
	get frameIndex(): number {
		return this.index;
	}

	/** the frame the preview is on, or `undefined` while there is none */
	get frame(): AnimationFrame | undefined {
		return this.animation?.frames.at(this.index);
	}

	/** the line under the picture: the animation, the frame, how long it stays */
	get readout(): string {
		const animation = this.animation;
		const frame = this.frame;
		if (animation === undefined || frame === undefined) {
			return "";
		}
		const delay = Number.isFinite(frame.delay)
			? `${formatNumber(frame.delay)} ms`
			: "held";
		return `${animation.name} · frame ${String(this.index + 1)} of ${String(animation.frames.length)} · ${delay} · ${formatSize(frame.width, frame.height) ?? ""}`;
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
			this.told = "";
			this.stamp = null;
		}
		// read again only when the sprite's animations changed
		const stamp = target === null ? "" : animationStamp(target);
		if (stamp !== this.stamp) {
			this.stamp = stamp;
			this.animations = target === null ? [] : animationsOf(target);
			this.told = "";
		}
		return this.animations.length > 0;
	}

	/** read what the sprite shows now, or the frame the preview is on */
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
		const state = [
			names,
			this.name,
			sprite?.name ?? "",
			this.index,
			this.following,
			this.playing,
		].join("\n");
		if (state === this.told) {
			return;
		}
		this.told = state;
		this.shownChips = this.animations.map((entry) => ({
			name: entry.name,
			frames: entry.frames.length,
			selected: entry.name === this.name,
			playing: entry.name === sprite?.name,
		}));
		this.changed();
	}

	/**
	 * Look at a frame of an animation, whatever the sprite plays.
	 * @param name - the animation; the one the preview is on when left out
	 * @param index - the frame; past the last is the first again
	 */
	look(name: string | undefined, index: number): void {
		this.following = false;
		this.name = name ?? this.name;
		const length = this.animation?.frames.length ?? 1;
		this.index = ((index % length) + length) % length;
		this.refresh();
	}

	/**
	 * Play an animation from its first frame.
	 * @param name - the animation
	 */
	pick(name: string): void {
		this.look(name, 0);
		this.setPlaying(true);
	}

	/**
	 * On to another frame of the animation, and stop there.
	 * @param by - how many frames on; negative for back
	 */
	step(by: number): void {
		this.setPlaying(false);
		this.look(this.name, this.index + by);
	}

	/** follow the sprite again */
	follow(): void {
		this.setPlaying(false);
		this.following = true;
		this.told = "";
		this.refresh();
	}

	/**
	 * Play the animation on the preview's own clock, or stop.
	 * @param playing - true to play
	 */
	setPlaying(playing: boolean): void {
		if (playing === this.playing) {
			return;
		}
		this.playing = playing;
		this.view.cancelAnimationFrame(this.frameRequest);
		if (playing) {
			this.following = false;
			this.clock = performance.now();
			this.frameRequest = this.view.requestAnimationFrame(this.tick);
		}
		this.told = "";
		this.refresh();
	}

	/** stop the preview's clock */
	destroy(): void {
		this.setPlaying(false);
		this.target = null;
		this.forgetListeners();
	}

	// the preview's own clock: on to the next frame when this one's time is up
	private readonly tick = (now: number): void => {
		// not shown any more (its section closed, the inspector closed): the
		// clock stops, rather than run on behind
		if (!this.playing || !this.isVisible()) {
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
		this.frameRequest = this.view.requestAnimationFrame(this.tick);
	};
}
