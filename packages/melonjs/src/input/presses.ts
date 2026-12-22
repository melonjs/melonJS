/**
 * New presses, for `isKeyJustPressed`.
 *
 * A press is numbered as it happens. It counts as new for the length of one
 * update: the first one to start after it, so every object of the game sees
 * the same presses, none is missed when the key is let go before the update
 * runs, and none is seen twice when a frame runs several updates, or none.
 */

/** the number of the last press */
let count = 0;

/** the last press of each action */
const pressedAt = new Map<string, number>();

/** the presses the current update is the first to see: after `from`, up to `to` */
let from = 0;
let to = 0;

/** the last press made before the game started, or resumed */
let dropped = 0;

/**
 * Number a press, before anyone is told of it: what a listener does with it,
 * such as resuming the game, then comes after it.
 * @returns the press's number
 */
export const numberPress = () => {
	return ++count;
};

/**
 * An action was up, and is now pressed.
 * @param action - the action
 * @param press - the press's number, from {@link numberPress}
 */
export const notePress = (action: string, press: number) => {
	pressedAt.set(action, press);
};

/**
 * Forget an action's last press: its keys changed.
 * @param action - the action
 */
export const forgetPress = (action: string) => {
	pressedAt.delete(action);
};

/** Forget every press so far: they were not meant for what comes next. */
export const dropPresses = () => {
	dropped = count;
};

/** The last press so far, for an application that has run no update yet. */
export const lastPress = () => {
	return count;
};

/**
 * An update starts.
 * @param seen - the last press its application's previous update could see
 * @returns the last one this update can
 */
export const startUpdate = (seen: number) => {
	from = seen;
	to = count;
	return to;
};

/**
 * Whether an action's last press is new to the current update.
 * @param action - the action
 * @returns true for a press this update is the first to see
 */
export const isNewPress = (action: string) => {
	const press = pressedAt.get(action);
	return press !== undefined && press > Math.max(from, dropped) && press <= to;
};
