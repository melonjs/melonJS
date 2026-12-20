import { useLayoutEffect, useRef } from "react";
import type { SelectionOverlay } from "./selectionOverlay.ts";

/**
 * The layer over the game's canvas: the outline around the selection, the
 * frame of the game's own view, and the lines drawn in the game's own
 * pixels (bounding boxes, collision shapes, velocities, the game's camera,
 * the lights).
 *
 * It only lays the elements out. What they show changes at each frame of
 * the game, and is written into them by hand by the `SelectionOverlay` it
 * hands them to: nothing here is drawn again by React.
 * @param props - the layer
 * @param props.overlay - what draws into it
 */
export function ViewportOverlay(props: { overlay: SelectionOverlay }) {
	const { overlay } = props;
	const element = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		overlay.attach(element.current);
		return () => {
			overlay.attach(null);
		};
	}, [overlay]);
	return (
		<div className="mji-viewport" ref={element}>
			<div className="mji-gameframe" hidden>
				<div className="mji-gameframe-label">Game view</div>
			</div>
			<svg className="mji-lines" preserveAspectRatio="none">
				<g className="mji-bounds">
					<path />
				</g>
				<g className="mji-allshapes">
					<path />
				</g>
				<g className="mji-velocity">
					<path />
				</g>
				<g className="mji-gamecamera" />
				<g className="mji-shapes">
					<path />
				</g>
				<g className="mji-lightreach">
					<path />
				</g>
				<g className="mji-lights" />
			</svg>
			<div className="mji-outline" hidden>
				<div className="mji-outline-label" />
			</div>
		</div>
	);
}
