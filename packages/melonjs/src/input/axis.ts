import { clamp } from "../math/math.ts";
import { Vector2d } from "../math/vector2d.ts";
import {
	buttonPush,
	gamepadBindings,
	type SlotBindings,
	stickPush,
} from "./gamepad.ts";
import { isHeldByKey } from "./keyboard.ts";

/** how far two opposite actions are pushed, each from 0 to 1 */
interface Pushes {
	negative: number;
	positive: number;
}

// what the keys and the mouse say: all or nothing
const readKeys = (negative: string, positive: string): Pushes => {
	return {
		negative: isHeldByKey(negative) ? 1 : 0,
		positive: isHeldByKey(positive) ? 1 : 0,
	};
};

// count a push from another source: the furthest one holds
const add = (pushes: Pushes, push: number) => {
	if (push < 0) {
		pushes.negative = Math.max(pushes.negative, -push);
	} else {
		pushes.positive = Math.max(pushes.positive, push);
	}
};

// count what the buttons of a gamepad say
const addButtons = (
	pushes: Pushes,
	slot: SlotBindings,
	negative: string,
	positive: string,
	touchMoved: boolean,
) => {
	add(pushes, -buttonPush(slot, negative, touchMoved));
	add(pushes, buttonPush(slot, positive, touchMoved));
};

// How far a stick is past the point its binding presses at, over what is left
// of its travel: 0 there, 1 fully pushed.
const pastDeadzone = (push: number, deadzone: number) => {
	return deadzone < 1
		? clamp((push - deadzone) / (1 - deadzone), 0, 1)
		: push >= deadzone
			? 1
			: 0;
};

/**
 * How far two opposite actions are pushed, as one number: `positive` less
 * `negative`.
 *
 * A key, a mouse button or a D-pad counts for all or nothing. A stick or an
 * analog trigger bound with {@link input.bindGamepad} counts for as far as it is
 * pushed, from 0 where its binding presses (the deadzone plus its `threshold`)
 * to 1 at the end of its travel: a small threshold, or none, leaves the most
 * room to walk slowly. When several push the same way, the furthest one holds.
 *
 * For a direction, use {@link input.getVector}: two axes on their own go
 * faster diagonally.
 * @param negative - the action that counts for -1, such as `"left"`
 * @param positive - the action that counts for 1, such as `"right"`
 * @returns from -1 to 1; 0 when neither is pushed, or both the same
 * @example
 * // in update(dt): steer with the arrows, or as far as the stick leans
 * this.rotate(input.getAxis("left", "right") * this.turnSpeed * (dt / 1000));
 * @see {@link input.getVector}
 * @category Input
 */
export function getAxis(negative: string, positive: string): number {
	const pushes = readKeys(negative, positive);
	for (const slot of gamepadBindings()) {
		const stick = stickPush(slot, negative, positive);
		const past = stick ? pastDeadzone(Math.abs(stick.push), stick.deadzone) : 0;
		if (past > 0) {
			add(pushes, Math.sign(stick!.push) * past);
		} else {
			addButtons(pushes, slot, negative, positive, stick?.touch === true);
		}
	}
	return pushes.positive - pushes.negative;
}

/**
 * How far four actions are pushed, as a direction: `negativeX` and `positiveX`
 * across, `negativeY` and `positiveY` along.
 *
 * It is never longer than 1, so a hero walks no faster diagonally, and a stick
 * gives its own direction and how far it leans, as {@link input.getAxis} does for
 * one axis. Its deadzone is a circle here: a stick pushed mostly one way still
 * gives the little it leans the other.
 * @param negativeX - the action that counts for -1 across, such as `"left"`
 * @param positiveX - the action that counts for 1 across, such as `"right"`
 * @param negativeY - the action that counts for -1 along, such as `"up"`
 * @param positiveY - the action that counts for 1 along, such as `"down"`
 * @param [out] - the vector to write into, to create none; a new one by default
 * @returns the direction, of length 0 to 1
 * @example
 * // in update(dt), a top-down game: y grows downward, so "down" is positive
 * const move = input.getVector("left", "right", "up", "down", this.move);
 * this.pos.x += move.x * this.speed * (dt / 1000);
 * this.pos.y += move.y * this.speed * (dt / 1000);
 * @example
 * // on the ground of a 3D scene, where depth grows away from the camera
 * const move = input.getVector("left", "right", "back", "forward", this.move);
 * this.body.setVelocity(move.x * SPEED, velocity.y, move.y * SPEED);
 * @see {@link input.getAxis}
 * @category Input
 */
export function getVector(
	negativeX: string,
	positiveX: string,
	negativeY: string,
	positiveY: string,
	out: Vector2d = new Vector2d(),
): Vector2d {
	const across = readKeys(negativeX, positiveX);
	const along = readKeys(negativeY, positiveY);
	for (const slot of gamepadBindings()) {
		const x = stickPush(slot, negativeX, positiveX);
		const y = stickPush(slot, negativeY, positiveY);
		const lean = Math.hypot(x?.push ?? 0, y?.push ?? 0);
		const deadzone =
			x && y
				? (x.deadzone + y.deadzone) / 2
				: (x?.deadzone ?? y?.deadzone ?? 0);
		const past = lean > 0 ? pastDeadzone(lean, deadzone) : 0;
		// each axis from the stick when it is pushed, from the buttons when it
		// is not, or when no stick is bound to it
		if (x && past > 0) {
			add(across, (x.push / lean) * past);
		} else {
			addButtons(across, slot, negativeX, positiveX, x?.touch === true);
		}
		if (y && past > 0) {
			add(along, (y.push / lean) * past);
		} else {
			addButtons(along, slot, negativeY, positiveY, y?.touch === true);
		}
	}
	out.set(across.positive - across.negative, along.positive - along.negative);
	const length = out.length();
	return length > 1 ? out.div(length) : out;
}
