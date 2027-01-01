/**
 * melonJS — Solitaire: a dialog in the middle of the table.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { Tween, UIPanel } from "melonjs";
import { BOLD_FONT } from "../constants";
import { createLabel } from "./widgets";

const FADE_TIME = 300;

/** A veil over the table, which keeps the pointer from it, and a box on it. */
export class Dialog extends UIPanel {
	protected readonly box: UIPanel;

	/**
	 * @param title - what the box says at its top
	 * @param titleColor - the color of it
	 */
	constructor(title: string, titleColor: string) {
		super(0, 0, {
			width: 0,
			height: 0,
			fillColor: "#00000070",
			borderColor: null,
			modal: true,
		});
		this.box = new UIPanel(0, 0, {
			width: 0,
			height: 0,
			autoSize: true,
			fillColor: "#1f2b28",
			shadowColor: "#00000080",
			shadowOffsetY: 10,
			radius: 14,
			layout: "column",
			align: "center",
			padding: 28,
			gap: 22,
		});
		this.box.addChild(createLabel(title, 4, titleColor, BOLD_FONT));
		this.addChild(this.box);
	}

	/** Cover the whole table, with the box in the middle. */
	cover(width: number, height: number) {
		this.resize(width, height);
		this.box.setPosition(
			(width - this.box.width) / 2,
			(height - this.box.height) / 2,
		);
	}

	override onActivateEvent() {
		super.onActivateEvent();
		this.alpha = 0;
		new Tween(this).to({ alpha: 1 }, { duration: FADE_TIME }).start();
	}
}
