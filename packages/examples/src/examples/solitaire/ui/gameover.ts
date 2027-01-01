/**
 * melonJS — Solitaire: the dialog at the end of a game, won or lost.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { BOLD_FONT } from "../constants";
import { Dialog } from "./dialog";
import { createLabel, createNewGameButton, createSmallButton } from "./widgets";

const BUTTON_WIDTH = 260;

export class GameOver extends Dialog {
	/**
	 * @param isWon - whether the player won
	 * @param score - what the player scored
	 * @param isBest - whether it is more than in any game before
	 * @param onUndo - called when a player who lost takes the last move back
	 */
	constructor(
		isWon: boolean,
		score: number,
		isBest: boolean,
		onUndo: () => void,
	) {
		super(isWon ? "YOU WIN!" : "NO MORE MOVES", isWon ? "#8fd14f" : "#ff8a7a");
		this.box.addChild(createLabel(`SCORE ${score}`, 4, "#ffd23f", BOLD_FONT));
		if (isBest) {
			this.box.addChild(createLabel("NEW BEST!", 3, "#8fd14f"));
		}
		this.box.addChild(
			createNewGameButton(isWon ? "PLAY AGAIN" : "TRY AGAIN", BUTTON_WIDTH),
		);
		if (!isWon) {
			this.box.addChild(createSmallButton("UNDO", BUTTON_WIDTH, onUndo));
		}
	}
}
