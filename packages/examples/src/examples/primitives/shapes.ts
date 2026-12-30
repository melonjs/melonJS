/**
 * melonJS — drawing primitives example: the shapes.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	type CanvasRenderer,
	Polygon,
	Rect,
	RoundRect,
	Tween,
	type WebGLRenderer,
} from "melonjs";

export type Renderer = WebGLRenderer | CanvasRenderer;
export type Paint = "fill" | "stroke";

export interface Primitive {
	name: string;
	color: string;
	/** the color its gradient goes to */
	accent: string;
	/** a line has no inside to fill */
	open?: boolean;
	/** draw it around 0,0, about 70 pixels wide; `time` is in seconds */
	draw: (renderer: Renderer, paint: Paint, time: number) => void;
}

const rect = new Rect(-34, -25, 68, 50);
const roundRect = new RoundRect(-34, -25, 68, 50, 4);
const hexagon = new Polygon(0, 0, [
	{ x: 34, y: 0 },
	{ x: 17, y: 30 },
	{ x: -17, y: 30 },
	{ x: -34, y: 0 },
	{ x: -17, y: -30 },
	{ x: 17, y: -30 },
]);
const star = new Polygon(0, 0, [
	{ x: 0, y: -34 },
	{ x: 9, y: -11 },
	{ x: 33, y: -10 },
	{ x: 14, y: 5 },
	{ x: 20, y: 28 },
	{ x: 0, y: 15 },
	{ x: -20, y: 28 },
	{ x: -14, y: 5 },
	{ x: -33, y: -10 },
	{ x: -9, y: -11 },
]);

function drawEllipse(renderer: Renderer, paint: Paint, w: number, h = w) {
	if (paint === "fill") {
		renderer.fillEllipse(0, 0, w, h);
	} else {
		renderer.strokeEllipse(0, 0, w, h);
	}
}

/** Bring the rounded rectangle to life: from sharp corners to a pill. */
export function animateCorners() {
	new Tween(roundRect)
		.to({ radius: 25 }, { duration: 1500 })
		.easing(Tween.Easing.Sinusoidal.InOut)
		.yoyo(true)
		.repeat(Number.POSITIVE_INFINITY)
		.start();
}

export const PRIMITIVES: Primitive[] = [
	{
		name: "Rectangle",
		color: "#ef4444",
		accent: "#fde047",
		draw: (renderer, paint, time) => {
			renderer.rotate(0.2 * Math.sin(time * 1.5));
			renderer[paint](rect);
		},
	},
	{
		name: "Rounded",
		color: "#f97316",
		accent: "#f9a8d4",
		draw: (renderer, paint) => {
			renderer[paint](roundRect);
		},
	},
	{
		name: "Circle",
		color: "#f59e0b",
		accent: "#dc2626",
		draw: (renderer, paint, time) => {
			drawEllipse(renderer, paint, 28 + 5 * Math.sin(time * 3));
		},
	},
	{
		name: "Ellipse",
		color: "#eab308",
		accent: "#16a34a",
		draw: (renderer, paint, time) => {
			// it stretches one way, then the other, as it turns
			renderer.rotate(time);
			drawEllipse(
				renderer,
				paint,
				26 + 9 * Math.sin(time * 1.25),
				26 + 9 * Math.cos(time * 1.65),
			);
		},
	},
	{
		name: "Arc",
		color: "#84cc16",
		accent: "#0ea5e9",
		draw: (renderer, paint, time) => {
			if (paint === "fill") {
				renderer.fillArc(0, 0, 32, time, time + Math.PI);
			} else {
				renderer.strokeArc(0, 0, 32, time, time + Math.PI * 1.5);
			}
		},
	},
	{
		name: "Pie",
		color: "#22c55e",
		accent: "#fef08a",
		draw: (renderer, paint, time) => {
			// a path: from the centre, round, and back to it
			// (never quite shut: the sharper a corner, the longer its miter)
			const mouth = 0.55 + 0.25 * Math.sin(time * 4);
			renderer.beginPath();
			renderer.path2D.moveTo(0, 0);
			renderer.path2D.arc(0, 0, 32, mouth, Math.PI * 2 - mouth);
			renderer.closePath();
			renderer[paint]();
		},
	},
	{
		name: "Polygon",
		color: "#14b8a6",
		accent: "#a78bfa",
		draw: (renderer, paint, time) => {
			renderer.rotate(time);
			renderer[paint](hexagon);
		},
	},
	{
		name: "Concave",
		color: "#06b6d4",
		accent: "#f472b6",
		draw: (renderer, paint, time) => {
			renderer.rotate(0.5 * Math.sin(time * 2));
			renderer[paint](star);
		},
	},
	{
		name: "Hole",
		color: "#0ea5e9",
		accent: "#c084fc",
		draw: (renderer, paint, time) => {
			// a second part is a hole, drawn the other way round
			const hole = 16 + 7 * Math.sin(time * 2);
			renderer.beginPath();
			renderer.path2D.arc(0, 0, 33, 0, Math.PI * 2);
			renderer.path2D.moveTo(hole, 0);
			renderer.path2D.arc(0, 0, hole, 0, Math.PI * 2, true);
			renderer[paint]();
		},
	},
	{
		name: "Line",
		color: "#3b82f6",
		accent: "#3b82f6",
		open: true,
		draw: (renderer, _paint, time) => {
			const x = 34 * Math.cos(time);
			const y = 34 * Math.sin(time);
			renderer.strokeLine(-x, -y, x, y);
		},
	},
	{
		name: "Zigzag",
		color: "#8b5cf6",
		accent: "#8b5cf6",
		open: true,
		draw: (renderer, _paint, time) => {
			const height = 20 * Math.cos(time * 2);
			renderer.beginPath();
			renderer.moveTo(-34, height);
			renderer.lineTo(-17, -height);
			renderer.lineTo(0, height);
			renderer.lineTo(17, -height);
			renderer.lineTo(34, height);
			renderer.stroke();
		},
	},
	{
		name: "Quadratic",
		color: "#d946ef",
		accent: "#d946ef",
		open: true,
		draw: (renderer, _paint, time) => {
			renderer.beginPath();
			renderer.moveTo(-34, 0);
			renderer.quadraticCurveTo(0, 60 * Math.sin(time * 2), 34, 0);
			renderer.stroke();
		},
	},
	{
		name: "Bezier",
		color: "#ec4899",
		accent: "#ec4899",
		open: true,
		draw: (renderer, _paint, time) => {
			const wave = 70 * Math.sin(time * 1.5);
			renderer.beginPath();
			renderer.moveTo(-34, 0);
			renderer.bezierCurveTo(-12, -wave, 12, wave, 34, 0);
			renderer.stroke();
		},
	},
];
