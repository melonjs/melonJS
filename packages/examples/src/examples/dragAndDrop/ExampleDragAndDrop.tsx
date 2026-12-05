/**
 * melonJS — drag-and-drop draggable entities example.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	Application,
	ColorLayer,
	Draggable,
	DropTarget,
	game,
	type Renderer,
	Text,
	timer,
	video,
} from "melonjs";
import { createExampleComponent } from "../utils";

/** the size a square or a drop target is built with */
interface BoxSettings {
	width: number;
	height: number;
}

class Square extends Draggable {
	color: string;
	font: Text;
	text: string;

	constructor(x: number, y: number, settings: BoxSettings) {
		// call the super constructor
		super(x, y, settings.width, settings.height);
		// set the color to white
		this.color = "white";
		// set the font we want to use
		this.font = new Text(0, 0, {
			font: "Verdana",
			size: 15,
			fillStyle: "black",
		});
		this.font.bold();
		// set the text
		this.text = "Drag me";
		this.font.setText(this.text);
	}
	/**
	 * update function
	 */
	override update(dt: number) {
		super.update(dt);
		return true;
	}
	/**
	 * draw the square
	 */
	override draw(renderer: Renderer) {
		renderer.setColor(this.color);
		renderer.fillRect(this.pos.x, this.pos.y, this.width, this.height);
		// the label is a Text of its own, drawn at its own position: move it
		// to the square's corner first
		this.font.pos.set(this.pos.x, this.pos.y);
		this.font.draw(renderer);
	}
	/**
	 * dragStart overwrite function
	 */
	override dragStart(e: object) {
		// set the color to blue
		this.color = "blue";
		// call the super function
		return super.dragStart(e);
	}
	override dragEnd() {
		// set the color to white
		this.color = "white";
		// call the super function
		return super.dragEnd();
	}
}

class DropTarget1 extends DropTarget {
	color: string;
	font: Text;
	text: string;

	/**
	 * constructor
	 */
	constructor(x: number, y: number, settings: BoxSettings) {
		// call the parent constructor
		super(x, y, settings.width, settings.height);
		// set the color to white
		this.color = "red";
		// set the font we want to use
		this.font = new Text(0, 0, {
			font: "Verdana",
			size: 15,
			fillStyle: "black",
		});

		this.font.bold();
		// set the text
		this.text = 'Drop on me\n\nAnd I"ll turn green\n\ncheckmethod: overlap';
		this.font.setText(this.text);
	}
	/**
	 * update function
	 */
	override update(dt: number) {
		super.update(dt);
		return true;
	}
	/**
	 * draw the square
	 */
	override draw(renderer: Renderer) {
		renderer.setColor(this.color);
		renderer.fillRect(this.pos.x, this.pos.y, this.width, this.height);
		// the label is a Text of its own, drawn at its own position: move it
		// to the square's corner first
		this.font.pos.set(this.pos.x, this.pos.y);
		this.font.draw(renderer);
	}
	/**
	 * drop overwrite function
	 */
	override drop(draggable: Draggable) {
		// call the super function
		super.drop(draggable);

		// indicate a succesful drop
		this.color = "green";
		// set the color back to red after a second. `timer.setTimeout`, not the
		// window one: the third argument makes it respect the engine's pause
		// state, so a paused game does not quietly finish the countdown
		timer.setTimeout(
			() => {
				this.color = "red";
			},
			1000,
			true,
		);
	}
}

class DropTarget2 extends DropTarget1 {
	/**
	 * constructor
	 */
	constructor(x: number, y: number, settings: BoxSettings) {
		// call the super constructor
		super(x, y, settings);
		// set the color to white
		this.color = "red";
		// set the font we want to use
		this.font = new Text(0, 0, {
			font: "Verdana",
			size: 15,
			fillStyle: "black",
		});
		this.font.bold();
		// set the text
		this.text = 'Drop on me\n\nAnd I"ll turn green\n\ncheckmethod: contains';
		this.font.setText(this.text);
		// set the check method to "contains" (default is "overlap")
		this.setCheckMethod(this.CHECKMETHOD_CONTAINS);
	}
}

const createGame = async () => {
	// Initialize the video.
	// `parent: "screen"` — see ExampleBenchmark for the rationale.
	try {
		const app = new Application(1024, 768, {
			parent: "screen",
			scale: "auto",
			renderer: video.AUTO,
		});
		await app.init();
	} catch {
		alert("Your browser does not support HTML5 canvas.");
		return;
	}

	// clear the background
	game.world.addChild(new ColorLayer("background", "#000000", 0), 0);

	// add a few squares
	game.world.addChild(new Square(200, 230, { width: 100, height: 100 }), 1);

	// add a droptarget entity
	game.world.addChild(
		new DropTarget1(400, 200, { width: 200, height: 150 }),
		1,
	);

	// add another droptarget entity
	game.world.addChild(
		new DropTarget2(400, 400, { width: 200, height: 150 }),
		1,
	);
};

export const ExampleDragAndDrop = createExampleComponent(createGame);
