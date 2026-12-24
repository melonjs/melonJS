/**
 * The two racing games' title screen: the name, a button to race, and one for
 * the credits.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Application, state } from "melonjs";
import { addKenneyCredit } from "../../kenneyCredit";
import { BUTTON_WIDTH, button } from "./button";
import { showCredits } from "./credits";
import { Label } from "./Label";
import { WHITE, YELLOW } from "./theme";

/**
 * Put the title screen over a scene.
 * @param app - the running application
 * @param name - the game's name
 * @param pack - the pack its pictures or models are from
 * @param depth - in front of the scene
 */
export const addTitle = (
	app: Application,
	name: string,
	pack: string,
	depth: number,
) => {
	const { world, viewport } = app;
	const { width, height } = viewport;
	const title = new Label(width / 2, height * 0.3, 120, "center", YELLOW);
	title.show(name);
	world.addChild(title, depth);

	const x = (width - BUTTON_WIDTH) / 2;
	const race = button(x, height * 0.62, {
		text: "RACE!",
		fontSize: 40,
		height: 80,
		hoverOffColor: "#ff7a2f",
		hoverOnColor: "#ff9350",
		pressedColor: "#d95f19",
		onClick: () => {
			state.change(state.PLAY);
		},
	});
	const credits = button(x, height * 0.62 + 100, {
		text: "CREDITS",
		onClick: () => {
			showCredits(app, pack, () => {
				credits.focus();
			});
		},
	});
	for (const item of [race, credits]) {
		item.floating = true;
		world.addChild(item, depth);
	}
	// Enter, or a gamepad's A, presses it, and the arrows go to the other
	race.focus();
	addKenneyCredit(app, WHITE, depth);
};
