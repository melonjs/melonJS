import { Vector2d } from "melonjs";
import type { CanvasSpace } from "../geometry/canvasSpace.ts";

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

const PRESSES = new Set(["pointerdown", "mousedown", "touchstart"]);
const RELEASES = new Set([
	"pointerup",
	"pointercancel",
	"mouseup",
	"touchend",
	"touchcancel",
]);

// What a press or a release is about: a pointer, a finger, or the mouse. The
// browser tells of the same one through several events, each on its own.
function pressKeys(event: Event): string[] {
	if (event instanceof PointerEvent) {
		return [`pointer ${String(event.pointerId)}`];
	}
	// no TouchEvent in a browser without a touch screen
	if (typeof TouchEvent !== "undefined" && event instanceof TouchEvent) {
		return Array.from(
			event.changedTouches,
			(touch) => `touch ${String(touch.identifier)}`,
		);
	}
	return ["mouse"];
}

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
	/** the fingers on the canvas, for a pinch: where each was last */
	private readonly touches = new Map<number, { x: number; y: number }>();
	/**
	 * What was pressed on the canvas since the pointer was taken. A press from
	 * before (a stick held while the game is paused) is the game's to its end:
	 * it is told of the release, or it would think it held for ever.
	 */
	private readonly pressed = new Set<string>();
	/** how far apart two fingers were, and the middle between them */
	private pinch: { distance: number; x: number; y: number } | null = null;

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
		this.touches.clear();
		this.pressed.clear();
		this.pinch = null;
		for (const type of BLOCKED) {
			globalThis.removeEventListener(type, this.onEvent, { capture: true });
		}
	}

	private readonly onEvent = (event: Event): void => {
		const onCanvas = event.target === this.space.canvas;
		const following =
			event instanceof PointerEvent &&
			((this.pointerId !== null && event.pointerId === this.pointerId) ||
				this.touches.has(event.pointerId));
		if (!onCanvas && !following) {
			return;
		}
		if (this.endsEarlierPress(event)) {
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

	// Whether an event is the release of what was pressed before the pointer
	// was taken. Notes the presses made since, too.
	private endsEarlierPress(event: Event): boolean {
		const keys = pressKeys(event);
		if (PRESSES.has(event.type)) {
			for (const key of keys) {
				this.pressed.add(key);
			}
			return false;
		}
		if (!RELEASES.has(event.type)) {
			return false;
		}
		// each one is deleted, whatever the ones before it were
		const ours = keys.filter((key) => this.pressed.delete(key));
		return ours.length < keys.length;
	}

	private onPointer(event: PointerEvent): void {
		if (event.pointerType === "touch" && this.onTouch(event)) {
			return;
		}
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

	// Two fingers: spreading them goes closer, moving them together slides
	// the view. Returns whether the event was part of that, and so is not
	// also one finger's drag or tap.
	private onTouch(event: PointerEvent): boolean {
		const at = { x: event.clientX, y: event.clientY };
		if (event.type === "pointerdown") {
			this.touches.set(event.pointerId, at);
			if (this.touches.size === 2) {
				this.pinch = this.measure();
				// the first finger's press is no longer a tap, nor a drag
				this.dragged = true;
				this.pointerId = null;
				return true;
			}
			return this.touches.size > 2;
		}
		if (event.type === "pointerup" || event.type === "pointercancel") {
			const wasPinching = this.pinch !== null;
			this.touches.delete(event.pointerId);
			if (this.touches.size < 2) {
				this.pinch = null;
			}
			return wasPinching;
		}
		if (event.type !== "pointermove" || !this.touches.has(event.pointerId)) {
			return false;
		}
		this.touches.set(event.pointerId, at);
		if (this.pinch === null) {
			return false;
		}
		const now = this.measure();
		const scale = this.space.scale();
		const middle = this.space.toScreen(now.x, now.y, this.point);
		if (this.pinch.distance > 0 && now.distance > 0) {
			this.handlers.onZoom(
				now.distance / this.pinch.distance,
				middle.x,
				middle.y,
			);
		}
		this.handlers.onDrag(
			(now.x - this.pinch.x) / scale.x,
			(now.y - this.pinch.y) / scale.y,
			true,
		);
		this.pinch = now;
		return true;
	}

	// how far apart the two fingers are, and the middle between them
	private measure(): { distance: number; x: number; y: number } {
		const [a, b] = Array.from(this.touches.values());
		return {
			distance: Math.hypot(a.x - b.x, a.y - b.y),
			x: (a.x + b.x) / 2,
			y: (a.y + b.y) / 2,
		};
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
