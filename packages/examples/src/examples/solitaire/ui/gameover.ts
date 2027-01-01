/**
 * melonJS — Solitaire: the dialog at the end of a game, won or lost.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { BOLD_FONT } from "../constants";
import { Dialog } from "./dialog";
import { createLabel, createNewGameButton } from "./widgets";

export class GameOver extends Dialog {
	/**
	 * @param isWon - whether the player won
	 * @param score - what the player scored
	 */
	constructor(isWon: boolean, score: number) {
		super(isWon ? "YOU WIN!" : "NO MORE MOVES", isWon ? "#8fd14f" : "#ff8a7a");
		this.box.addChild(createLabel(`SCORE ${score}`, 4, "#ffd23f", BOLD_FONT));
		this.box.addChild(
			createNewGameButton(isWon ? "PLAY AGAIN" : "TRY AGAIN", 260),
		);
	}
}
