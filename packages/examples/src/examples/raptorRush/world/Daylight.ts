/**
 * Raptor Rush: the times of the day. Each has its sky, with a sun or a moon in
 * the picture, and the light and the haze that go with it.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Camera3d, Color, type Container, Light3d } from "melonjs";

interface TimeOfDay {
	/** the panorama's name */
	sky: string;
	/** what the distance fades to: the panorama's color at the horizon */
	haze: string;
	sun: string;
	sunIntensity: number;
	ambient: string;
	/** the Spine characters, which no light reaches, are tinted with this */
	characters: string;
}

const DAY: TimeOfDay[] = [
	{
		sky: "day",
		haze: "#ffe6b0",
		sun: "#fff1dc",
		sunIntensity: 0.92,
		ambient: "#a9c6ff",
		characters: "#ffffff",
	},
	{
		sky: "sunset",
		haze: "#ff9256",
		sun: "#ff9a5a",
		sunIntensity: 0.95,
		ambient: "#a07ac4",
		characters: "#ffd9bd",
	},
	{
		sky: "night",
		haze: "#4a3a94",
		sun: "#8fa8ff",
		sunIntensity: 0.5,
		ambient: "#5f66bb",
		characters: "#9ba4ea",
	},
	{
		sky: "dawn",
		haze: "#ffb09c",
		sun: "#ffc3a0",
		sunIntensity: 0.8,
		ambient: "#b3a3dc",
		characters: "#ffe2dc",
	},
];

export class Daylight {
	/** what to tint a character with */
	readonly characters = new Color();
	private readonly haze = new Color();
	private readonly sun = new Light3d({
		type: "directional",
		direction: [0.45, 0.8, 0.5],
	});
	private readonly ambient = new Light3d({ type: "ambient", intensity: 0.5 });
	private hour = 0;

	constructor(
		world: Container,
		private readonly camera: Camera3d,
	) {
		world.addChild(this.sun);
		world.addChild(this.ambient);
		// it keeps the color it is given, and changes with it
		camera.setFog({ near: 1800, far: 9500, color: this.haze });
		this.show(DAY[this.hour]);
	}

	/** On to the next time of the day, at once: something has to hide it. */
	advance() {
		this.hour = (this.hour + 1) % DAY.length;
		this.show(DAY[this.hour]);
	}

	private show(time: TimeOfDay) {
		this.camera.setSky({ panorama: time.sky });
		this.haze.parseCSS(time.haze);
		this.sun.color.parseCSS(time.sun);
		this.sun.intensity = time.sunIntensity;
		this.ambient.color.parseCSS(time.ambient);
		this.characters.parseCSS(time.characters);
	}
}
