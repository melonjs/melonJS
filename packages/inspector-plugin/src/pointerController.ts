import { Vector2d } from "melonjs";
import type { CanvasSpace } from "./canvasSpace.ts";

/** how far a press may move, in CSS pixels, and still be a click */
const CLICK_SLOP = 4;
/** how fast the wheel zooms */
const WHEEL_SPEED = 0.0015;

/** what the pointer asks for, in the game's screen pixels */
export interface PointerHandlers {
	/** a click on the canvas, at a point of the screen */
	onClick: (screenX: number, screenY: number) => void;
	/**
	 * a drag, by so many screen pixels since the last call; `secondary` when
	 * it is made with the right or middle button, or with Shift held
	 */
	onDrag: (dx: number, dy: number, secondary: boolean) => void;
	/** the wheel, at a point of the screen: above 1 zooms in */
	onZoom: (factor: number, screenX: number, screenY: number) => void;
}

/** the events of the canvas kept from the game while the inspector is open */
const BLOCKED = [
	"pointerdown",
	"pointermove",
	"pointerup",
	"pointercancel",
	"pointerover",
	"pointerout",
	"pointerenter",
	"pointerleave",
	"mousedown",
	"mousemove",
	"mouseup",
	"click",
	"dblclick",
	"contextmenu",
	"touchstart",
	"touchmove",
	"touchend",
	"touchcancel",
	"wheel",
] as const;

/**
 * Reads the pointer on the game's canvas while the inspector is open, and
 * keeps it from the game: a click selects instead of firing, a drag moves
 * the view instead of the hero.
 * A drag with the right or middle button, or with Shift, is told apart: a 3D
 * view turns on one and slides on the other.
 *
 * It listens on the window, in the capture phase, which comes before the
 * engine's own listeners on the canvas, and stops each event there. It knows
 * nothing of cameras or selections: it reports clicks, drags and the wheel.
 */
export class PointerController {
	private readonly space: CanvasSpace;
	private readonly handlers: PointerHandlers;
	private readonly point = new Vector2d();
	private enabled = false;
	/** the pointer being followed, from its press to its release */
	private pointerId: number | null = null;
	private startX = 0;
	private startY = 0;
	private lastX = 0;
	private lastY = 0;
	private dragged = false;
	private secondary = false;

	/**
	 * @param space - the canvas, and its conversion to screen pixels
	 * @param handlers - what to do with a click, a drag and the wheel
	 */
	constructor(space: CanvasSpace, handlers: PointerHandlers) {
		this.space = space;
		this.handlers = handlers;
	}

	/** start reading the pointer, and keeping it from the game */
	enable(): void {
		if (this.enabled) {
			return;
		}
		this.enabled = true;
		for (const type of BLOCKED) {
			globalThis.addEventListener(type, this.onEvent, {
				capture: true,
				passive: false,
			});
		}
	}

	/** give the pointer back to the game */
	disable(): void {
		if (!this.enabled) {
			return;
		}
		this.enabled = false;
		this.pointerId = null;
		for (const type of BLOCKED) {
			globalThis.removeEventListener(type, this.onEvent, { capture: true });
		}
	}

	private readonly onEvent = (event: Event): void => {
		const onCanvas = event.target === this.space.canvas;
		const following =
			this.pointerId !== null &&
			event instanceof PointerEvent &&
			event.pointerId === this.pointerId;
		if (!onCanvas && !following) {
			return;
		}
		event.stopPropagation();
		if (event instanceof WheelEvent) {
			event.preventDefault();
			this.onWheel(event);
		} else if (event instanceof PointerEvent) {
			this.onPointer(event);
		} else if (event.type === "contextmenu") {
			event.preventDefault();
		}
	};

	private onPointer(event: PointerEvent): void {
		switch (event.type) {
			case "pointerdown":
				if (this.pointerId === null) {
					this.pointerId = event.pointerId;
					this.startX = this.lastX = event.clientX;
					this.startY = this.lastY = event.clientY;
					this.dragged = false;
					this.secondary = event.button !== 0 || event.shiftKey;
				}
				break;
			case "pointermove":
				if (event.pointerId === this.pointerId) {
					this.onMove(event);
				}
				break;
			case "pointerup":
				if (event.pointerId === this.pointerId) {
					this.pointerId = null;
					if (!this.dragged && event.button === 0) {
						const at = this.space.toScreen(
							event.clientX,
							event.clientY,
							this.point,
						);
						this.handlers.onClick(at.x, at.y);
					}
				}
				break;
			case "pointercancel":
				if (event.pointerId === this.pointerId) {
					this.pointerId = null;
				}
				break;
			default:
				break;
		}
	}

	private onMove(event: PointerEvent): void {
		if (
			!this.dragged &&
			Math.hypot(event.clientX - this.startX, event.clientY - this.startY) <
				CLICK_SLOP
		) {
			return;
		}
		this.dragged = true;
		const scale = this.space.scale();
		this.handlers.onDrag(
			(event.clientX - this.lastX) / scale.x,
			(event.clientY - this.lastY) / scale.y,
			this.secondary,
		);
		this.lastX = event.clientX;
		this.lastY = event.clientY;
	}

	private onWheel(event: WheelEvent): void {
		// lines and pages, as some mice and browsers report, in pixels
		const unit =
			event.deltaMode === WheelEvent.DOM_DELTA_LINE
				? 16
				: event.deltaMode === WheelEvent.DOM_DELTA_PAGE
					? 400
					: 1;
		const at = this.space.toScreen(event.clientX, event.clientY, this.point);
		this.handlers.onZoom(
			Math.exp(-event.deltaY * unit * WHEEL_SPEED),
			at.x,
			at.y,
		);
	}
}
