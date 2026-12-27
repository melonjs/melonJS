/**
 * melonJS — billboard showcase, for a Sprite3d and a Spine skeleton.
 * The same two characters, a frame-animated Sprite3d and Spine's spineboy, are
 * shown three times side by side, once per billboard mode, under a Camera3d that
 * continuously orbits, pitches and dollies — so the difference is obvious in
 * motion, and that both turn the same way:
 *  - FIXED      → a flat quad; goes edge-on as the camera orbits.
 *  - UPRIGHT    → cylindrical: turns to face the camera but stays vertical.
 *  - FACE       → spherical: always fully faces the camera.
 * A spherical name tag floats above each pair so its mode always reads. The sprite
 * uses the shared cityscene atlas (CC0, also used by the TexturePacker example),
 * whose walk frames are rotated AND trimmed — so this also shows Sprite3d
 * mapping rotated/trimmed atlas regions onto the quad.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { DebugPanelPlugin } from "@melonjs/debug-plugin";
import Spine, { SpinePlugin } from "@melonjs/spine-plugin";
import {
	Application,
	Camera3d as Camera3dClass,
	CanvasRenderTarget,
	loader,
	Mesh,
	plugin,
	Renderable,
	Sprite3d,
	TextureAtlas,
	video,
} from "melonjs";
import { createExampleComponent } from "../utils";

// the cityscene atlas (shared with the TexturePacker example) — its capguy/walk
// frames are packer-rotated AND trimmed, so the animated character also exercises
// Sprite3d's rotated/trimmed atlas-region mapping
const ATLAS_BASE = `${import.meta.env.BASE_URL}assets/texturePacker/img/`;
const SPINE_BASE = `${import.meta.env.BASE_URL}assets/spine/data/`;
const WALK_FRAMES = [
	"capguy/walk/0001",
	"capguy/walk/0002",
	"capguy/walk/0003",
	"capguy/walk/0004",
	"capguy/walk/0005",
	"capguy/walk/0006",
	"capguy/walk/0007",
	"capguy/walk/0008",
];

// a small label "tag" texture (rounded dark pill + accent border + title) shown
// floating above each pair to name its billboard mode
function bakeLabel(title: string, accent: string) {
	const w = 256;
	const h = 72;
	const c = document.createElement("canvas");
	c.width = w;
	c.height = h;
	const ctx = c.getContext("2d");
	if (ctx) {
		const r = 16;
		ctx.beginPath();
		ctx.moveTo(r, 2);
		ctx.arcTo(w - 2, 2, w - 2, h - 2, r);
		ctx.arcTo(w - 2, h - 2, 2, h - 2, r);
		ctx.arcTo(2, h - 2, 2, 2, r);
		ctx.arcTo(2, 2, w - 2, 2, r);
		ctx.closePath();
		ctx.fillStyle = "#12141d";
		ctx.fill();
		ctx.lineWidth = 6;
		ctx.strokeStyle = accent;
		ctx.stroke();
		ctx.fillStyle = "#ffffff";
		ctx.font = "bold 38px sans-serif";
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		ctx.fillText(title, w / 2, h / 2 + 2);
	}
	return c;
}

// a power-of-two grid texture for the floor (so REPEAT tiling reads the motion)
function bakeGrid() {
	const c = document.createElement("canvas");
	c.width = 64;
	c.height = 64;
	const ctx = c.getContext("2d");
	if (ctx) {
		// light enough for a ground shadow to have something to darken: a blob
		// is a subtraction, and on the near-black this used to be there was
		// nothing to subtract from
		ctx.fillStyle = "#4a5372";
		ctx.fillRect(0, 0, 64, 64);
		ctx.strokeStyle = "#6f7ba3";
		ctx.lineWidth = 2;
		ctx.strokeRect(0, 0, 64, 64);
	}
	return c;
}

/**
 * A night sky, darkest overhead.
 * As a panorama for `Camera3d#setSky`: its top row straight up, its middle
 * the horizon, its bottom straight down. A gradient changes only from top to
 * bottom, so it needs no more detail across than that.
 * @returns the panorama
 */
function bakeSky() {
	const sky = new CanvasRenderTarget(256, 128, { context: "2d" });
	const ctx = sky.context as CanvasRenderingContext2D;
	const g = ctx.createLinearGradient(0, 0, 0, 128);
	g.addColorStop(0, "#10131f");
	g.addColorStop(0.5, "#1b2235"); // the horizon
	g.addColorStop(1, "#27314a");
	ctx.fillStyle = g;
	ctx.fillRect(0, 0, 256, 128);
	return sky.canvas;
}

const createGame = async () => {
	let app: Application;
	try {
		app = new Application(1280, 720, {
			parent: "screen",
			renderer: video.AUTO,
			scale: "auto",
			cameraClass: Camera3dClass,
			antiAlias: true,
		});
		await app.init();
		// Camera3d needs a depth buffer, which the Canvas fallback lacks
		if (!app.renderer.supportsDepthBuffer) {
			throw new Error("no GPU backend available (Canvas fallback)");
		}
	} catch (err) {
		const reason = err instanceof Error ? err.message : String(err);
		globalThis.alert(
			"This example needs WebGL.\n\n" +
				"Sprite3d / Camera3d rendering requires a WebGL-capable browser/GPU.\n\n" +
				`Details: ${reason}`,
		);
		throw err;
	}
	plugin.register(DebugPanelPlugin, "debugPanel");
	// it loads the Spine files, so before the preload
	plugin.register(SpinePlugin, "spine");

	let domCleanup: (() => void) | null = null;

	// ── floor grid (a horizontal quad, for spatial reference) ───────────────
	const G = 800; // floor half-size
	const T = 16; // grid tiles across
	const floor = new Mesh(0, 0, {
		// quad in the XZ plane (y = 0)
		vertices: new Float32Array([-G, 0, -G, G, 0, -G, G, 0, G, -G, 0, G]),
		uvs: new Float32Array([0, 0, T, 0, T, T, 0, T]),
		indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
		normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
		texture: bakeGrid(),
		width: G * 2 * Math.SQRT2,
		height: G * 2 * Math.SQRT2,
		scale: 1,
		normalize: false,
		rightHanded: true,
		textureRepeat: "repeat",
		cullBackFaces: false,
	});
	floor.pos.set(0, 0);
	floor.depth = 0;
	app.world.addChild(floor);

	// ── the SAME two characters, shown in all three billboard modes ──────────
	// a Sprite3d and a Spine skeleton, with a name tag floating above each pair —
	// so the difference is obvious: as the camera orbits, FIXED goes edge-on while
	// UPRIGHT/FACE keep turning toward you. The sprite is loaded from a packed
	// atlas whose walk frames are rotated + trimmed (also exercising that
	// mapping). `preload`'s
	// third arg is `false` so it does NOT switch to the built-in loading state
	// (this example builds its scene manually rather than through a Stage).
	const GY = 0; // the characters' FEET baseline (anchored on the floor plane, render space Y-down)
	const HERO_H = 225;
	const SPINE_SCALE = 0.33; // spineboy, brought to about the same height
	const APART = 75; // each of a pair, from the middle of it
	const TAG_GAP = 60; // gap between head-top and tag bottom, seen from above too
	const modes: Array<
		[number, boolean | "cylindrical" | "spherical", string, string]
	> = [
		[-380, false, "FIXED", "#c061d6"],
		[0, "cylindrical", "UPRIGHT", "#5fd0ff"],
		[380, "spherical", "FACE", "#8fe060"],
	];
	loader.preload(
		[
			{ name: "cityscene", type: "json", src: `${ATLAS_BASE}cityscene.json` },
			{ name: "cityscene", type: "image", src: `${ATLAS_BASE}cityscene.png` },
			...["spineboy-pma.atlas", "spineboy-pro.skel"].map((name) => {
				return { name, type: "spine", src: `${SPINE_BASE}${name}` };
			}),
		],
		() => {
			const atlas = new TextureAtlas(
				loader.getJSON("cityscene"),
				// (the image by the name it was loaded under)
				"cityscene",
			);
			for (const [x, mode, label, accent] of modes) {
				const guy = new Sprite3d(x - APART, GY, {
					...atlas.getAnimationSettings(WALK_FRAMES),
					width: 130,
					height: HERO_H,
					z: 0,
					billboard: mode,
					anchorPoint: "bottom", // feet at pos — character only
					castGroundShadow: true,
					// the floor plane, which the game knows and the engine does
					// not: left unset the blob falls back to the sprite's own
					// base, and a billboard's base moves with the camera
					shadowGroundY: GY,
				});
				guy.addAnimation("walk", WALK_FRAMES, 90);
				guy.setCurrentAnimation("walk");
				app.world.addChild(guy);

				// the same settings, on a skeleton: its position is at its feet
				const spineboy = new Spine(x + APART, GY, {
					atlasFile: "spineboy-pma.atlas",
					jsonFile: "spineboy-pro.skel",
					billboard: mode,
					castGroundShadow: true,
					shadowGroundY: GY,
				});
				spineboy.scale(SPINE_SCALE);
				spineboy.setAnimation(0, "walk", true);
				app.world.addChild(spineboy, 0);

				// tag stays centered (default origin) — floats above the heads,
				// positioned relative to the character's new head-top position
				const tagHeight = 42;
				const tagY = GY - HERO_H - TAG_GAP - tagHeight / 2;
				const tag = new Sprite3d(x, tagY, {
					image: bakeLabel(label, accent),
					width: 150,
					height: tagHeight,
					z: 0,
					billboard: "spherical",
					// no anchorPoint — the default center is correct here
					// a floating label has no ground beneath it to make contact
					// with, so it opts out of the application-wide default. Its
					// blob happens to be edge-on and invisible at this camera
					// height — saying so explicitly keeps that from depending on
					// where the camera happens to sit
					castGroundShadow: false,
				});
				app.world.addChild(tag);
			}
		},
		false,
	);

	// ── auto-orbiting / pitching / dollying camera ──────────────────────────
	const camera = app.viewport as InstanceType<typeof Camera3dClass>;
	// the sky all round, which turns and tilts with the orbit
	camera.setSky({ panorama: bakeSky() });
	camera.fov = (55 * Math.PI) / 180;
	camera.setClipPlanes(8, 6000);
	// frame mid-body — ≈ the pre-anchoring framing (was GY * 0.6 with
	// GY = -112 → -67.2, before GY became the feet baseline at 0)
	const TARGET = { x: 0, y: -HERO_H * 0.3, z: 0 };

	let t = 0;
	let paused = false;
	const place = () => {
		const yaw = t * 0.55; // continuous orbit
		// elevation sweep — kept positive so the camera always stays above the
		// floor plane (y = 0) and never clips below it
		const pitch = 0.35 + 0.3 * Math.sin(t * 0.5);
		const dist = 760 + 200 * Math.sin(t * 0.37); // dolly in/out
		// `orbit` counts a pitch that looks down as negative, and a yaw of 0
		// from in front of the target: this circle starts behind it
		camera.orbit(TARGET, yaw + Math.PI, -pitch, dist);
	};
	place();

	class FlyDriver extends Renderable {
		constructor() {
			super(0, 0, 1, 1);
			this.alwaysUpdate = true;
		}
		override update(dt: number) {
			if (!paused) {
				t += dt / 1000;
				place();
			}
			return true;
		}
		override draw() {}
	}
	app.world.addChild(new FlyDriver());

	// ── on-screen controls ──────────────────────────────────────────────────
	const parent = app.renderer.getCanvas().parentElement;
	const btn = document.createElement("button");
	btn.textContent = "⏸ Pause";
	btn.style.cssText =
		"position:absolute;top:16px;left:16px;z-index:1000;padding:8px 14px;" +
		"background:#11131c;color:#cfe0ff;border:1px solid #38406a;border-radius:6px;" +
		"cursor:pointer;font-family:sans-serif;font-size:14px;font-weight:600;";
	btn.addEventListener("click", () => {
		paused = !paused;
		btn.textContent = paused ? "▶ Resume" : "⏸ Pause";
	});
	const hint = document.createElement("div");
	hint.textContent =
		"A Sprite3d and a Spine character in the three billboard modes — FIXED (flat, goes edge-on) · UPRIGHT (cylindrical) · FACE (spherical). Tags always face you. Camera auto-orbits / pitches / zooms.";
	hint.style.cssText =
		"position:absolute;top:58px;left:16px;right:16px;color:#9fb6e8;" +
		"font-family:sans-serif;font-size:12px;z-index:1000;" +
		"text-shadow:0 1px 2px rgba(0,0,0,0.7);";
	if (parent) {
		parent.style.position = "relative";
		parent.appendChild(btn);
		parent.appendChild(hint);
	}
	domCleanup = () => {
		btn.remove();
		hint.remove();
	};

	return () => {
		if (domCleanup) {
			domCleanup();
		}
	};
};

export const ExampleBillboard = createExampleComponent(createGame);
