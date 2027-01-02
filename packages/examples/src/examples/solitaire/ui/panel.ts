/**
 * melonJS — Solitaire: the panel on the left, with the score and the buttons.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { type Application, device, UIPanel, type UITextButton } from "melonjs";
import { BOLD_FONT, CARD_HEIGHT, GAP, PANEL_WIDTH } from "../constants";
import { Title } from "./title";
import {
	createGroup,
	createLabel,
	createNewGameButton,
	createSmallButton,
} from "./widgets";

const PADDING = 12;
const CONTENT_WIDTH = PANEL_WIDTH - PADDING * 2;
const SCORE_HEIGHT = 134;
/** between two buttons next to each other */
const BUTTONS_GAP = 8;
const HALF_WIDTH = (CONTENT_WIDTH - BUTTONS_GAP) / 2;

/** the stock, the waste under it, and some room over and under them */
const PILES_MARGIN = 8;
const PILES_HEIGHT = CARD_HEIGHT * 2 + GAP + PILES_MARGIN * 2;

/**
 * In fullscreen, a phone is locked on its side where the browser can do it.
 * Elsewhere the player is asked to turn it: see `turnPhone.ts`.
 */
const toggleFullscreen = async (app: Application) => {
	if (app.isFullscreen()) {
		app.exitFullscreen();
	} else if (await app.requestFullscreen()) {
		await device.lockOrientation("landscape");
	}
};

/** A dark box with the score, the number of moves and the best score. */
class ScoreBox extends UIPanel {
	private readonly score = createLabel("0", 4, "#ffd23f", BOLD_FONT);
	private readonly moves = createLabel("MOVES 0", 2, "#dfe8e2");
	private readonly best = createLabel("BEST 0", 2, "#8fd14f");

	constructor() {
		super(0, 0, {
			width: CONTENT_WIDTH,
			height: SCORE_HEIGHT,
			fillColor: "#141d1b",
			radius: 9,
			layout: "column",
			align: "center",
			padding: 8,
			gap: 6,
		});
		this.addChild(createLabel("SCORE", 3, "#dfe8e2"));
		this.addChild(this.score);
		this.addChild(this.moves);
		this.addChild(this.best);
	}

	show(score: number, moves: number, best: number) {
		this.score.setText(String(score));
		this.moves.setText(`MOVES ${moves}`);
		this.best.setText(`BEST ${best}`);
		// their width changed: center them again
		this.relayout();
	}
}

export class Panel extends UIPanel {
	private readonly scoreBox = new ScoreBox();
	private readonly newGameButton = createNewGameButton(
		"NEW GAME",
		CONTENT_WIDTH,
	);
	private readonly undoButton: UITextButton;
	/** left empty for the stock and the waste, which the table puts there */
	private readonly roomForPiles = new UIPanel(0, 0, {
		width: CONTENT_WIDTH,
		height: PILES_HEIGHT,
		blocking: false,
	});

	/**
	 * @param onUndo - called when the player takes a move back
	 * @param onRules - called when the player asks for the rules
	 */
	constructor(onUndo: () => void, onRules: () => void) {
		super(0, 0, {
			width: PANEL_WIDTH,
			height: 0,
			fillColor: "#1f2b28",
			shadowColor: "#00000080",
			shadowOffsetX: 4,
			layout: "column",
			align: "center",
			padding: PADDING,
			gap: 10,
		});
		// the buttons are at the top: on a phone, the bars of the browser may
		// cover the bottom of the page
		this.addChild(new Title(["SOLI", "TAIRE"], 4, CONTENT_WIDTH));
		this.addChild(this.scoreBox);
		this.addChild(this.newGameButton);
		this.undoButton = createSmallButton("UNDO", HALF_WIDTH, onUndo);
		this.addChild(
			createGroup("row", BUTTONS_GAP, [
				this.undoButton,
				createSmallButton("RULES", HALF_WIDTH, onRules),
			]),
		);
		if (device.hasFullscreenSupport) {
			this.addChild(
				createSmallButton("FULLSCREEN", CONTENT_WIDTH, () => {
					void toggleFullscreen(this.parentApp);
				}),
			);
		}
		this.addChild(this.roomForPiles);
	}

	/** Where the stock goes, with the waste under it. */
	get pilesY() {
		return this.roomForPiles.getBounds().top + PILES_MARGIN;
	}

	/** There is nothing to deal again before the first deal. */
	allowNewGame(isAllowed: boolean) {
		this.newGameButton.enabled = isAllowed;
	}

	/** There is nothing to take back before the first move. */
	allowUndo(isAllowed: boolean) {
		this.undoButton.enabled = isAllowed;
	}

	showScore(score: number, moves: number, best: number) {
		this.scoreBox.show(score, moves, best);
	}
}
