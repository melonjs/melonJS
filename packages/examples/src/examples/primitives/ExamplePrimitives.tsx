/**
 * melonJS — drawing primitives example.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	Application,
	type Gradient,
	Renderable,
	type Renderer,
	Text,
	timer,
	video,
} from "melonjs";
import { createExampleComponent } from "../utils";
import {
	animateCorners,
	type Paint,
	PRIMITIVES,
	type Primitive,
} from "./shapes";

interface Style {
	name: string;
	paint: Paint;
	gradient?: boolean;
	lineWidth?: number;
	/** the shape of its corners */
	lineJoin?: "miter" | "round" | "bevel";
	dash?: number[];
}

/** a row of the sheet each */
const STYLES: Style[] = [
	{ name: "Fill", paint: "fill" },
	{ name: "Gradient", paint: "fill", gradient: true },
	{ name: "Outline", paint: "stroke", lineWidth: 2 },
	{ name: "Miter", paint: "stroke", lineWidth: 9, lineJoin: "miter" },
	{ name: "Round", paint: "stroke", lineWidth: 9, lineJoin: "round" },
	{ name: "Bevel", paint: "stroke", lineWidth: 9, lineJoin: "bevel" },
	{ name: "Dashed", paint: "stroke", lineWidth: 3, dash: [10, 6] },
];

// where the sheet starts, below and beside the names
const LEFT = 90;
const TOP = 60;

/** Every primitive in every style: a column and a row each. */
class Sheet extends Renderable {
	private gradients: Gradient[] = [];

	constructor(width: number, height: number) {
		super(LEFT, TOP, width - LEFT, height - TOP);
		this.anchorPoint.set(0, 0);
	}

	get cellWidth() {
		return this.width / PRIMITIVES.length;
	}

	get cellHeight() {
		return this.height / STYLES.length;
	}

	override onActivateEvent() {
		const { renderer } = this.parentApp;
		this.gradients = PRIMITIVES.map(({ color, accent }) => {
			const gradient = renderer.createLinearGradient(-30, -30, 30, 30);
			gradient.addColorStop(0, color);
			gradient.addColorStop(1, accent);
			return gradient;
		});
	}

	/** in seconds */
	private get time() {
		return timer.getTime() / 1000;
	}

	override update() {
		return true;
	}

	override draw(renderer: Renderer) {
		STYLES.forEach((style, row) => {
			PRIMITIVES.forEach((primitive, column) => {
				if (primitive.open && style.paint === "fill") {
					return;
				}
				renderer.save();
				renderer.translate(
					this.pos.x + (column + 0.5) * this.cellWidth,
					this.pos.y + (row + 0.5) * this.cellHeight,
				);
				this.drawPrimitive(renderer, primitive, style, column);
				renderer.restore();
			});
		});
		this.drawPoints(renderer);
	}

	private drawPrimitive(
		renderer: Renderer,
		primitive: Primitive,
		style: Style,
		column: number,
	) {
		renderer.setColor(
			style.gradient ? this.gradients[column] : primitive.color,
		);
		renderer.lineWidth = style.lineWidth ?? 1;
		renderer.lineJoin = style.lineJoin ?? "miter";
		renderer.setLineDash(style.dash ?? []);
		primitive.draw(renderer, style.paint, this.time);
	}

	/** Lines have no inside to fill: points take that corner of the sheet. */
	private drawPoints(renderer: Renderer) {
		const columns = PRIMITIVES.filter((primitive) => primitive.open).length;
		const width = columns * this.cellWidth - 40;
		const left = this.pos.x + this.width - width - 20;
		const middle = this.pos.y + this.cellHeight;
		renderer.setColor("#e2e8f0");
		renderer.lineWidth = 2;
		for (let x = 0; x <= width; x += 8) {
			for (let line = -3; line <= 3; line++) {
				const wave = Math.sin(x / 45 + line / 2 + this.time * 2);
				renderer.strokePoint(left + x, middle + line * 16 + wave * 24);
			}
		}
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
			antiAlias: true,
		});
		await app.init();
	} catch {
		alert("Your browser does not support HTML5 canvas.");
		return;
	}

	app.world.backgroundColor.parseCSS("#1a1a2e");
	const { width, height } = app.viewport;
	const sheet = new Sheet(width, height);
	app.world.addChild(sheet);

	const addName = (text: string, x: number, y: number) => {
		app.world.addChild(
			new Text(x, y, {
				font: "Arial",
				size: 14,
				fillStyle: "#cbd5e1",
				textAlign: "center",
				textBaseline: "middle",
				text,
			}),
		);
	};
	PRIMITIVES.forEach(({ name }, column) => {
		addName(name, LEFT + (column + 0.5) * sheet.cellWidth, TOP / 2);
	});
	STYLES.forEach(({ name }, row) => {
		addName(name, LEFT / 2, TOP + (row + 0.5) * sheet.cellHeight);
	});

	animateCorners();
};

export const ExamplePrimitives = createExampleComponent(createGame);
