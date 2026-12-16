import { useLayoutEffect, useRef } from "react";
import type { AnimationFrame } from "../../../properties/animations.ts";
import { Button } from "../../widgets/button.tsx";
import { classes } from "../../widgets/classes.ts";
import { useStore } from "../../widgets/hooks.ts";
import { prepareSurface } from "../../widgets/surface.ts";
import type { AnimationModel } from "./animationModel.ts";

/** the room the frame is drawn in, in CSS pixels */
const STAGE_HEIGHT = 96;

// the frame, as large as the room allows without blurring a small one
function draw(canvas: HTMLCanvasElement, frame: AnimationFrame): void {
	const room = canvas.parentElement?.clientWidth ?? 0;
	const width = Math.max(room > 0 ? room - 16 : 200, 32);
	const fit = Math.min(width / frame.width, STAGE_HEIGHT / frame.height);
	// whole steps when enlarging, so that pixel art stays sharp
	const scale = fit >= 1 ? Math.min(Math.floor(fit), 4) : fit;
	const shownWidth = Math.max(Math.round(frame.width * scale), 1);
	const shownHeight = Math.max(Math.round(frame.height * scale), 1);
	const surface = prepareSurface(canvas, {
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

/**
 * The preview of a sprite's animations, in the Inspector dock: each
 * animation by name, and its frames drawn one after the other, with the
 * controls to follow the sprite, play, step and scrub.
 * @param props - what it draws
 * @param props.model - the animations, and the frame the preview is on
 * @param props.hidden - true while the dock's filter leaves the section out
 */
export function AnimationPreview(props: {
	model: AnimationModel;
	hidden: boolean;
}) {
	const model = useStore(props.model);
	const root = useRef<HTMLDivElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	const scrub = useRef<HTMLInputElement>(null);
	const animation = model.animation;
	const frame = model.frame;
	const index = model.frameIndex;

	// the model's clock runs while this is in sight
	useLayoutEffect(() => {
		model.isVisible = () =>
			root.current !== null && root.current.getClientRects().length > 0;
		// by the frames of the window it is drawn in
		const view = root.current?.ownerDocument.defaultView ?? null;
		if (view !== null && model.view !== view) {
			model.setPlaying(false);
			model.view = view;
		}
		return () => {
			model.isVisible = () => false;
		};
	}, [model]);

	// the picture: drawn by hand, when the frame is another
	useLayoutEffect(() => {
		if (canvas.current !== null && frame !== undefined) {
			draw(canvas.current, frame);
		}
	}, [frame]);

	// The slider is the page's own, not React's: it is heard on the element,
	// as a filter box is, and told where the preview is.
	useLayoutEffect(() => {
		const input = scrub.current;
		if (input === null) {
			return undefined;
		}
		const scrubbed = (): void => {
			model.look(undefined, Number(input.value));
		};
		// dragged with the pointer, it gives the keyboard back as a button
		// does: the arrow keys that follow are the view's again
		const released = (): void => {
			input.blur();
		};
		input.addEventListener("input", scrubbed);
		input.addEventListener("pointerup", released);
		return () => {
			input.removeEventListener("input", scrubbed);
			input.removeEventListener("pointerup", released);
		};
	}, [model]);
	const frames = animation?.frames.length ?? 0;
	useLayoutEffect(() => {
		if (scrub.current !== null) {
			scrub.current.max = String(Math.max(frames - 1, 0));
			scrub.current.value = String(index);
		}
	}, [frames, index]);

	return (
		<div className="mji-anim" ref={root} hidden={props.hidden}>
			<div className="mji-anim-stage">
				<canvas className="mji-anim-canvas" ref={canvas} />
			</div>
			<div className="mji-anim-chips">
				{model.chips.map((chip) => (
					<button
						key={chip.name}
						type="button"
						className={classes(
							"mji-anim-chip",
							chip.selected && "mji-selected",
							chip.playing && "mji-playing",
						)}
						data-animation={chip.name}
						title={
							chip.playing
								? `${chip.name}: what the sprite plays now`
								: `${chip.name}: ${String(chip.frames)} frames`
						}
						onClick={() => {
							model.pick(chip.name);
						}}
					>
						<span>{chip.name}</span>
						<span className="mji-anim-chip-count">{chip.frames}</span>
					</button>
				))}
			</div>
			<div
				className="mji-anim-readout"
				title={
					frame === undefined || frame.name === ""
						? ""
						: `Frame "${frame.name}" of its picture`
				}
			>
				{model.readout}
			</div>
			<div className="mji-anim-controls">
				<Button
					title="Follow the sprite: the animation it plays, the frame it is on"
					pressed={model.isFollowing}
					onClick={() => {
						model.follow();
					}}
				>
					Live
				</Button>
				<Button
					title="The frame before"
					label="The frame before"
					onClick={() => {
						model.step(-1);
					}}
				>
					◀
				</Button>
				<Button
					title="Play the animation here, at its own speed"
					label="Play the animation"
					pressed={model.isPlaying}
					onClick={() => {
						model.setPlaying(!model.isPlaying);
					}}
				>
					{model.isPlaying ? "⏸" : "▶"}
				</Button>
				<Button
					title="The next frame"
					label="The next frame"
					onClick={() => {
						model.step(1);
					}}
				>
					▶|
				</Button>
				<input
					ref={scrub}
					className="mji-anim-scrub"
					type="range"
					min="0"
					step="1"
					aria-label="Frame"
					disabled={frames < 2}
				/>
			</div>
		</div>
	);
}
