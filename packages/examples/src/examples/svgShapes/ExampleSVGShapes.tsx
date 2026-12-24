/**
 * melonJS — SVG shape parsing + rendering example.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	Application,
	type CanvasRenderer,
	Renderable,
	video,
	type WebGLRenderer,
} from "melonjs";
import { createExampleComponent } from "../utils";
import { SHAPES, type Shape } from "./shapes";

const COLUMNS = 8;
const ROWS = SHAPES.length / COLUMNS;

type Renderer = WebGLRenderer | CanvasRenderer;

/** All the shapes, each in the middle of its cell. */
class SVGShapes extends Renderable {
	constructor(width: number, height: number) {
		super(0, 0, width, height);
		this.anchorPoint.set(0, 0);
	}

	override draw(renderer: Renderer) {
		const cellWidth = this.width / COLUMNS;
		const cellHeight = this.height / ROWS;
		renderer.lineWidth = 4;
		SHAPES.forEach((shape, i) => {
			const [x, y] = shape.middle;
			renderer.save();
			renderer.translate(
				((i % COLUMNS) + 0.5) * cellWidth - x,
				(Math.floor(i / COLUMNS) + 0.5) * cellHeight - y,
			);
			this.drawShape(renderer, shape);
			renderer.restore();
		});
		this.drawDividers(renderer, cellHeight);
	}

	private drawShape(renderer: Renderer, { path, stroke, fill }: Shape) {
		renderer.beginPath();
		if (typeof path === "string") {
			renderer.path2D.parseSVGPath(path);
		} else {
			path(renderer.path2D);
		}
		if (fill) {
			renderer.setColor(fill);
			renderer.fill();
		}
		renderer.setColor(stroke);
		renderer.stroke();
	}

	/** A line between two rows. */
	private drawDividers(renderer: Renderer, cellHeight: number) {
		renderer.setColor("#333355");
		renderer.beginPath();
		for (let row = 1; row < ROWS; row++) {
			renderer.moveTo(20, row * cellHeight);
			renderer.lineTo(this.width - 20, row * cellHeight);
		}
		renderer.stroke();
	}
}

const createGame = async () => {
	let app: Application;
	try {
		app = new Application(1280, 720, {
			parent: "screen",
			renderer: video.AUTO,
			// fit the window, whatever its size
			scale: "auto",
		});
		await app.init();
	} catch {
		alert("Your browser does not support HTML5 canvas.");
		return;
	}

	app.world.backgroundColor.parseCSS("#1a1a2e");
	app.world.addChild(new SVGShapes(app.viewport.width, app.viewport.height));
};

export const ExampleSVGShapes = createExampleComponent(createGame);
