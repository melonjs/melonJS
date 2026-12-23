import { audio, event, state } from "melonjs";

// both since melonJS 20.24: before, only the game stops
const { pauseAll, resumeAll } = audio as Partial<typeof audio>;

/** so that sounds the game silenced itself stay so when the inspector closes */
const BY = "inspector";

/** whether the game's sounds wait for it to run again */
let holding = false;

// whoever has it run again: Play, closing the inspector, or the game itself
const onResume = (): void => {
	event.off(event.STATE_RESUME, onResume);
	holding = false;
	resumeAll?.(BY);
};

/**
 * Pause the game and its sounds, which go on from where they were once it
 * runs again. A game already paused is left as it is, its menu's music
 * playing; so is one that is loading, which the engine does not pause.
 */
export function pauseGame(): void {
	if (state.isPaused()) {
		return;
	}
	state.pause();
	if (state.isPaused()) {
		holding = true;
		pauseAll?.(BY);
		event.on(event.STATE_RESUME, onResume);
	}
}

/** After a stepped frame: the sounds it started wait with the others. */
export function holdSounds(): void {
	if (holding) {
		pauseAll?.(BY);
	}
}
