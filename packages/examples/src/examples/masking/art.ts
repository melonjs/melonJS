/**
 * melonJS — masking example: what is drawn with shapes.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import type { Renderer, RoundRect } from "melonjs";

// each of them is drawn around the origin

const BRASS = "#b5893c";
const BRASS_DARK = "#6b4d1e";
const BRASS_LIGHT = "#e8c67a";

const polygon = (renderer: Renderer, points: [number, number][]) => {
	renderer.beginPath();
	points.forEach(([x, y], i) => {
		if (i === 0) {
			renderer.moveTo(x, y);
		} else {
			renderer.lineTo(x, y);
		}
	});
	renderer.closePath();
	renderer.fill();
};

/** the steel wall of the cabin, in riveted plates */
export const wall = (renderer: Renderer, width: number, height: number) => {
	renderer.setColor("#47606b");
	renderer.fillRect(-width / 2, -height / 2, width, height);
	const plate = 200;
	for (let x = -width / 2; x < width / 2; x += plate) {
		renderer.setColor("#34484f");
		renderer.fillRect(x - 2, -height / 2, 4, height);
		renderer.setColor("#6f8a94");
		for (let y = -height / 2 + 24; y < height / 2; y += 48) {
			renderer.fillEllipse(x + 14, y, 4, 4);
			renderer.fillEllipse(x + plate - 14, y, 4, 4);
		}
	}
};

/** the brass rim of a round window */
export const rim = (renderer: Renderer, radius: number, bolts: number) => {
	const ring = (color: string, r: number, width: number) => {
		renderer.setColor(color);
		renderer.lineWidth = width;
		renderer.strokeEllipse(0, 0, r, r);
	};
	ring(BRASS_DARK, radius + 15, 34);
	ring(BRASS, radius + 15, 26);
	ring(BRASS_LIGHT, radius + 4, 3);
	for (let i = 0; i < bolts; i++) {
		const angle = (i * Math.PI * 2) / bolts;
		const x = (radius + 15) * Math.cos(angle);
		const y = (radius + 15) * Math.sin(angle);
		renderer.setColor(BRASS_DARK);
		renderer.fillEllipse(x, y, 7, 7);
		renderer.setColor(BRASS_LIGHT);
		renderer.fillEllipse(x - 1, y - 1, 4, 4);
	}
};

/** the brass rim of a window of any other shape */
export const frame = (renderer: Renderer, shape: RoundRect) => {
	for (const [color, width] of [
		[BRASS_DARK, 30],
		[BRASS, 22],
		[BRASS_LIGHT, 3],
	] as const) {
		renderer.setColor(color);
		renderer.lineWidth = width;
		renderer.stroke(shape);
	}
};

/** the streaks of light on a pane of glass, around its middle */
export const streaks = (renderer: Renderer, reach: number) => {
	for (const [from, to] of [
		[-0.62, -0.28],
		[-0.2, -0.12],
		[0.5, 0.6],
	]) {
		polygon(renderer, [
			[(from + 0.5) * reach, -reach],
			[(to + 0.5) * reach, -reach],
			[(to - 0.5) * reach, reach],
			[(from - 0.5) * reach, reach],
		]);
	}
};

/** a red wheel to turn, and the pipe it closes */
export const pipe = (renderer: Renderer, length: number) => {
	renderer.setColor("#2c3c42");
	renderer.fillRect(-18, -length, 36, length * 2);
	renderer.setColor("#8aa3ac");
	renderer.fillRect(-10, -length, 8, length * 2);
};

export const wheel = (renderer: Renderer) => {
	renderer.setColor("#c0392b");
	renderer.lineWidth = 12;
	renderer.strokeEllipse(0, 0, 46, 46);
	for (let i = 0; i < 3; i++) {
		const angle = (i * Math.PI) / 3;
		const x = 44 * Math.cos(angle);
		const y = 44 * Math.sin(angle);
		renderer.strokeLine(-x, -y, x, y);
	}
	renderer.fillEllipse(0, 0, 14, 14);
};

/** the face of a cat, looking to one side */
export const cat = (renderer: Renderer, fur: string, look: number) => {
	renderer.setColor(fur);
	polygon(renderer, [
		[-38, -8],
		[-34, -50],
		[-6, -30],
	]);
	polygon(renderer, [
		[38, -8],
		[34, -50],
		[6, -30],
	]);
	renderer.fillEllipse(0, 0, 40, 34);
	renderer.setColor("#ffffff");
	renderer.fillEllipse(-15, -4, 11, 12);
	renderer.fillEllipse(15, -4, 11, 12);
	renderer.fillEllipse(0, 16, 15, 10);
	renderer.setColor("#1d1d1d");
	renderer.fillEllipse(-15 + look * 5, -3, 5, 8);
	renderer.fillEllipse(15 + look * 5, -3, 5, 8);
	renderer.setColor("#e88a9a");
	polygon(renderer, [
		[-5, 9],
		[5, 9],
		[0, 15],
	]);
};

/** a diver's face, looking to one side */
export const face = (renderer: Renderer, look: number) => {
	renderer.setColor("#f2b98c");
	renderer.fillEllipse(0, 0, 11, 11);
	renderer.setColor("#1d1d1d");
	renderer.fillEllipse(-4 + look * 2, -2, 2, 2.5);
	renderer.fillEllipse(4 + look * 2, -2, 2, 2.5);
	renderer.fillEllipse(look * 2, 5, 4, 1.5);
};

/** a diver, whose helmet has a window of 9 around the origin */
export const diver = (renderer: Renderer) => {
	renderer.setColor("#8a9aa3");
	renderer.fillRoundRect(-12, 8, 24, 24, 8);
	renderer.setColor(BRASS);
	renderer.fillEllipse(0, 0, 14, 14);
};

/** the yellow submarine, without its windows */
export const submarine = (renderer: Renderer) => {
	// the tower and its periscope
	renderer.setColor("#8a6a12");
	renderer.fillRect(18, -196, 12, 70);
	renderer.fillRect(18, -196, 36, 12);
	renderer.setColor("#e0aa1e");
	renderer.fillRoundRect(-62, -146, 124, 90, 22);
	// the rudder
	polygon(renderer, [
		[-180, 0],
		[-262, -84],
		[-236, 0],
		[-262, 84],
	]);
	renderer.setColor("#f7c62f");
	renderer.fillRoundRect(-230, -95, 460, 190, 95);
	renderer.setColor("#d99d17");
	renderer.fillRoundRect(-190, 56, 380, 22, 11);
};

/** the blades of a propeller seen from the side, as it turns */
export const propeller = (renderer: Renderer, time: number) => {
	const reach = 46 * Math.cos(time * 9);
	renderer.setColor("#8a6a12");
	renderer.fillRect(-14, -7, 28, 14);
	renderer.fillEllipse(-12, -reach / 2, 7, Math.abs(reach / 2) + 2);
	renderer.fillEllipse(-12, reach / 2, 7, Math.abs(reach / 2) + 2);
};

/** seaweed, swaying from its foot */
export const seaweed = (renderer: Renderer, height: number, time: number) => {
	renderer.setColor("#1f7a4d");
	renderer.lineWidth = 12;
	renderer.lineJoin = "round";
	renderer.beginPath();
	renderer.moveTo(0, 0);
	for (let y = 0; y <= height; y += 12) {
		const bend = (y / height) * 26;
		renderer.lineTo(bend * Math.sin(time * 1.4 + y * 0.04), -y);
	}
	renderer.stroke();
};

/** beams of light from the surface */
export const beams = (renderer: Renderer, time: number) => {
	renderer.setColor("#9fe8ff");
	for (let i = -2; i <= 2; i++) {
		const x = i * 170 + 30 * Math.sin(time * 0.4 + i);
		renderer.setGlobalAlpha(0.16 + 0.08 * Math.sin(time * 0.9 + i * 2));
		polygon(renderer, [
			[x - 14, -410],
			[x + 14, -410],
			[x + 20 - 90, 410],
			[x - 50 - 90, 410],
		]);
	}
};

/** the screen of a radar, with the echoes its beam has just met */
export const radar = (renderer: Renderer, radius: number, time: number) => {
	renderer.setColor("#06281c");
	renderer.fillRect(-radius, -radius, radius * 2, radius * 2);
	renderer.setColor("#1f8f5c");
	renderer.lineWidth = 2;
	for (const r of [0.33, 0.66, 0.98]) {
		renderer.strokeEllipse(0, 0, radius * r, radius * r);
	}
	renderer.strokeLine(-radius, 0, radius, 0);
	renderer.strokeLine(0, -radius, 0, radius);

	// longer than the screen, whose edge is the one of the mask
	const beam = (time * 1.6) % (Math.PI * 2);
	renderer.setColor("#4dff9e");
	for (let i = 0; i < 12; i++) {
		renderer.setGlobalAlpha(0.45 * (1 - i / 12));
		renderer.beginPath();
		renderer.moveTo(0, 0);
		renderer.arc(0, 0, radius * 1.5, beam - (i + 1) * 0.07, beam - i * 0.07);
		renderer.closePath();
		renderer.fill();
	}
	for (const [angle, distance] of [
		[0.7, 0.55],
		[2.5, 0.8],
		[4.4, 0.4],
		[5.3, 0.95],
	]) {
		const age = (beam - angle + Math.PI * 2) % (Math.PI * 2);
		renderer.setGlobalAlpha(Math.max(0, 1 - age / 4));
		renderer.fillEllipse(
			radius * distance * Math.cos(angle),
			radius * distance * Math.sin(angle),
			8,
			8,
		);
	}
};
