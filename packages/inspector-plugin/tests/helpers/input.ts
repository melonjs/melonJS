import { type Application, event } from "melonjs";

/**
 * Real pointer and wheel events on a game's canvas, at a point of the game's
 * screen: what the inspector listens to.
 */

// a point of the game's screen, in the page
function toPage(app: Application, x: number, y: number) {
	const rect = app.renderer.getCanvas().getBoundingClientRect();
	return {
		clientX: rect.left + (x * rect.width) / app.renderer.width,
		clientY: rect.top + (y * rect.height) / app.renderer.height,
	};
}

/**
 * @param app - the game
 * @param type - `pointerdown`, `pointermove`, `pointerup`...
 * @param x - the point, in renderer pixels
 * @param y - the point, in renderer pixels
 * @param init - what else the event says: a button, Shift, another pointer
 */
export function pointerAt(
	app: Application,
	type: string,
	x: number,
	y: number,
	init: PointerEventInit = {},
): void {
	app.renderer.getCanvas().dispatchEvent(
		new PointerEvent(type, {
			pointerId: 1,
			pointerType: "mouse",
			button: 0,
			bubbles: true,
			cancelable: true,
			...toPage(app, x, y),
			...init,
		}),
	);
}

/**
 * A click: a press and a release at the same point.
 * @param app - the game
 * @param x - the point, in renderer pixels
 * @param y - the point, in renderer pixels
 */
export function clickAt(app: Application, x: number, y: number): void {
	pointerAt(app, "pointerdown", x, y);
	pointerAt(app, "pointerup", x, y);
}

/**
 * A press, a move and a release.
 * @param app - the game
 * @param from - where the press lands, in renderer pixels
 * @param from.x - across
 * @param from.y - down
 * @param by - how far it moves before the release
 * @param by.x - across
 * @param by.y - down
 * @param init - what else the events say: a button, Shift
 */
export function dragAt(
	app: Application,
	from: { x: number; y: number },
	by: { x: number; y: number },
	init: PointerEventInit = {},
): void {
	pointerAt(app, "pointerdown", from.x, from.y, init);
	pointerAt(app, "pointermove", from.x + by.x, from.y + by.y, init);
	pointerAt(app, "pointerup", from.x + by.x, from.y + by.y, init);
}

/**
 * The wheel, over a point of the game's screen.
 * @param app - the game
 * @param deltaY - how far it turned: negative is away from the user
 * @param x - the point, in renderer pixels
 * @param y - the point, in renderer pixels
 */
export function wheelAt(app: Application, deltaY: number, x = 0, y = 0): void {
	app.renderer.getCanvas().dispatchEvent(
		new WheelEvent("wheel", {
			deltaY,
			bubbles: true,
			cancelable: true,
			...toPage(app, x, y),
		}),
	);
}

/**
 * A key going down, as the engine publishes it.
 * @param keyCode - an `input.KEY` code
 * @param edge - false for the repeat of a key that is held
 */
export function keyDown(keyCode: number, edge = true): void {
	event.emit(event.KEYDOWN, undefined, keyCode, edge);
}

/**
 * A key coming up, as the engine publishes it.
 * @param keyCode - an `input.KEY` code
 */
export function keyUp(keyCode: number): void {
	event.emit(event.KEYUP, undefined, keyCode);
}
