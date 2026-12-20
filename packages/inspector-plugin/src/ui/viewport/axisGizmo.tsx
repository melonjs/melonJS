import { useLayoutEffect, useRef } from "react";
import type { Sun } from "../../geometry/lightGizmos.ts";
import type { Axis, Orientation } from "../../geometry/orientation.ts";
import type { Cell } from "../../util/store.ts";
import type { CameraHold } from "../../view/cameraHold.ts";
import { drawGizmo, GIZMO_SIZE } from "./gizmoDrawing.ts";

/** how far a press may move and still be a click */
const CLICK_SLOP = 3;
/** how much further a drag on the gizmo turns the view: it is small */
const DRAG = 2;

/**
 * The orientation gizmo of a 3D view, as editors have in a corner of their
 * viewport: the three world axes, turning with the camera. A click on the
 * end of an axis asks for the view from that side, and a drag turns the
 * view. It draws the orientation it is given, and moves the view through
 * the camera's hold.
 *
 * The axes are drawn by hand, and the pointer is followed on the element
 * itself: a drag turns the view many times a second, and none of it goes
 * through React.
 * @param props - the gizmo
 * @param props.orientation - where the world's axes point in the view;
 * `null` for a view that has none (2D), which hides the gizmo
 * @param props.suns - the directional lights, drawn where they shine from
 * @param props.camera - the view, which a click and a drag move
 */
export function AxisGizmo(props: {
	orientation: Cell<Orientation | null>;
	suns: Cell<Sun[]>;
	camera: CameraHold;
}) {
	const { orientation, suns, camera } = props;
	const element = useRef<HTMLDivElement>(null);
	const drawing = useRef<SVGSVGElement>(null);

	useLayoutEffect(() => {
		const draw = (): void => {
			const now = orientation.value;
			if (element.current !== null) {
				element.current.hidden = now === null;
			}
			if (now !== null && drawing.current !== null) {
				drawGizmo(drawing.current, now, suns.value);
			}
		};
		draw();
		const stopOrientation = orientation.subscribe(draw);
		const stopSuns = suns.subscribe(draw);
		return () => {
			stopOrientation();
			stopSuns();
		};
	}, [orientation, suns]);

	useLayoutEffect(() => {
		const node = element.current;
		if (node === null) {
			return undefined;
		}
		// the press being followed, and whether it has become a drag
		let pointerId: number | null = null;
		let lastX = 0;
		let lastY = 0;
		let moved = 0;
		let pressed: { axis: Axis; positive: boolean } | null = null;
		const onDown = (event: PointerEvent): void => {
			if (pointerId !== null) {
				return;
			}
			pointerId = event.pointerId;
			lastX = event.clientX;
			lastY = event.clientY;
			moved = 0;
			const end =
				event.target instanceof Element
					? event.target.closest<SVGElement>(".mji-gizmo-end")
					: null;
			const axis = end?.dataset.axis;
			pressed =
				axis === "x" || axis === "y" || axis === "z"
					? { axis, positive: end?.dataset.positive === "true" }
					: null;
			try {
				// the drag goes on when the pointer leaves the gizmo
				node.setPointerCapture(event.pointerId);
			} catch {
				// not a pointer the browser can capture: the drag ends at the edge
			}
			event.preventDefault();
		};
		const onMove = (event: PointerEvent): void => {
			if (event.pointerId !== pointerId) {
				return;
			}
			const dx = event.clientX - lastX;
			const dy = event.clientY - lastY;
			moved += Math.hypot(dx, dy);
			if (moved < CLICK_SLOP) {
				return;
			}
			lastX = event.clientX;
			lastY = event.clientY;
			camera.move((view) => {
				view.drag(dx * DRAG, dy * DRAG, false);
			});
		};
		const onUp = (event: PointerEvent): void => {
			if (event.pointerId !== pointerId) {
				return;
			}
			pointerId = null;
			if (moved < CLICK_SLOP && pressed !== null) {
				const { axis, positive } = pressed;
				camera.move((view) => {
					view.lookAlong(axis, positive);
				});
			}
			pressed = null;
		};
		const onCancel = (event: PointerEvent): void => {
			if (event.pointerId === pointerId) {
				pointerId = null;
				pressed = null;
			}
		};
		node.addEventListener("pointerdown", onDown);
		node.addEventListener("pointermove", onMove);
		node.addEventListener("pointerup", onUp);
		node.addEventListener("pointercancel", onCancel);
		return () => {
			node.removeEventListener("pointerdown", onDown);
			node.removeEventListener("pointermove", onMove);
			node.removeEventListener("pointerup", onUp);
			node.removeEventListener("pointercancel", onCancel);
		};
	}, [camera]);

	return (
		<div
			className="mji-gizmo"
			ref={element}
			title="Click the end of an axis to look from that side; drag to turn the view"
			hidden
		>
			<svg
				ref={drawing}
				width={GIZMO_SIZE}
				height={GIZMO_SIZE}
				viewBox={`${String(-GIZMO_SIZE / 2)} ${String(-GIZMO_SIZE / 2)} ${String(GIZMO_SIZE)} ${String(GIZMO_SIZE)}`}
			/>
		</div>
	);
}
