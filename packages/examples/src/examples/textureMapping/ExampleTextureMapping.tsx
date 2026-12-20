/**
 * melonJS — Texture mapping: a town whose ground, pavements, parks and
 * building site are boxes with textures projected onto them, and whose
 * buildings are a compressed glTF scene.
 *
 * - **World mapping**: the ground, the pavements, the lawns and the building
 *   site are boxes with `uvMapping: "world"`. Each texture tiles at one
 *   density on every face, whatever the box's size, with no texture
 *   coordinates to compute. The checkbox puts the boxes' own coordinates
 *   back, and every texture stretches over its box.
 * - **Object mapping**: the site's hoist carries its stripes as it rises.
 * - **uvOffset**: the screen over the building site steps through a 4 × 4
 *   flipbook (`uvScale` shows one frame of it), and the ticker under it
 *   scrolls.
 * - **uvRotation**: the fountain's water swirls about `uvPivot`, the middle
 *   of the basin. Nothing turns but the texture.
 * - **Compressed glTF**: the town is Kenney's city kits in one glTF file,
 *   quantized and compressed with meshopt, a fifth of its size; with
 *   `@melonjs/gltf-compression-plugin` registered it loads like any other,
 *   and only the meshopt decoder is downloaded. The panel shows what was.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { DebugPanelPlugin } from "@melonjs/debug-plugin";
import { GLTFCompressionPlugin } from "@melonjs/gltf-compression-plugin";
import {
	Application,
	Camera3d,
	event,
	input,
	Light3d,
	level,
	loader,
	Mesh,
	type MeshSettings,
	math,
	type Pointer,
	plugin,
	Stage,
	state,
	video,
} from "melonjs";
import { addKenneyCredit, KENNEY_LOGO } from "../kenneyCredit";
import { createExampleComponent } from "../utils";

const TOWN = `${import.meta.env.BASE_URL}assets/textureMapping/town/`;

/** world units per road tile: the kits are authored one tile to the unit */
const S = 200;
/** the sky, which the fog fades the ground into */
const SKY = "#a9c4dc";
/** how high the pavements stand over the road */
const KERB = 12;

// ─── canvas textures ──────────────────────────────────────────────

/**
 * A canvas of the given size, drawn by `paint`.
 * @param width - its width
 * @param height - its height
 * @param paint - draws into it
 * @returns the canvas
 */
function bake(
	width: number,
	height: number,
	paint: (ctx: CanvasRenderingContext2D) => void,
) {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext("2d");
	if (ctx) {
		paint(ctx);
	}
	return canvas;
}

/**
 * A repeatable random number, so the textures are the same on every visit.
 * @param seed - where the sequence starts
 * @returns the next number in [0, 1)
 */
function random(seed: number) {
	let s = seed;
	return () => {
		s = (s * 16807) % 2147483647;
		return s / 2147483647;
	};
}

/**
 * Speckle a canvas with small marks in the given colours.
 * @param ctx - the canvas
 * @param size - its side
 * @param colours - the marks' colours
 * @param count - how many marks
 * @param mark - the largest mark
 * @param seed - the random sequence
 */
function speckle(
	ctx: CanvasRenderingContext2D,
	size: number,
	colours: string[],
	count: number,
	mark: number,
	seed: number,
) {
	const rnd = random(seed);
	for (let i = 0; i < count; i++) {
		ctx.fillStyle = colours[i % colours.length];
		const w = 1 + rnd() * mark;
		ctx.fillRect(rnd() * size, rnd() * size, w, w * (0.4 + rnd() * 0.6));
	}
}

/** the earth under the town: strata of soil and stone, and a few pebbles */
const earthTexture = () => {
	return bake(256, 256, (ctx) => {
		const strata = [
			["#7a5a48", 40],
			["#8a6a52", 56],
			["#6c5143", 36],
			["#93765c", 64],
			["#75584a", 60],
		] as const;
		let y = 0;
		for (const [colour, height] of strata) {
			ctx.fillStyle = colour;
			ctx.fillRect(0, y, 256, height);
			y += height;
		}
		speckle(ctx, 256, ["#5f473b", "#a3876c", "#6a6a78"], 220, 7, 9);
	});
};

/** pavement: square slabs, two by two */
const pavementTexture = () => {
	return bake(256, 256, (ctx) => {
		ctx.fillStyle = "#9796aa";
		ctx.fillRect(0, 0, 256, 256);
		const shades = ["#bcbbcb", "#b5b4c5", "#c1c0cf", "#b8b7c8"];
		for (let i = 0; i < 4; i++) {
			ctx.fillStyle = shades[i];
			ctx.fillRect((i % 2) * 128 + 3, Math.floor(i / 2) * 128 + 3, 122, 122);
		}
		speckle(ctx, 256, ["#adacbe", "#c8c7d5"], 300, 3, 11);
	});
};

/** grass: short strokes in a few greens */
const lawnTexture = () => {
	return bake(256, 256, (ctx) => {
		ctx.fillStyle = "#62ad72";
		ctx.fillRect(0, 0, 256, 256);
		const rnd = random(5);
		const greens = ["#58a268", "#6cb87b", "#4f9860", "#75c084"];
		for (let i = 0; i < 1400; i++) {
			ctx.strokeStyle = greens[i % greens.length];
			ctx.lineWidth = 2;
			const x = rnd() * 256;
			const y = rnd() * 256;
			ctx.beginPath();
			ctx.moveTo(x, y);
			ctx.lineTo(x + (rnd() - 0.5) * 4, y - 3 - rnd() * 4);
			ctx.stroke();
		}
	});
};

/** water: short, scattered ripples, which minify into a shimmer */
const waterTexture = () => {
	return bake(256, 256, (ctx) => {
		ctx.fillStyle = "#4b93d6";
		ctx.fillRect(0, 0, 256, 256);
		ctx.strokeStyle = "rgba(225, 242, 255, 0.6)";
		ctx.lineWidth = 3;
		for (let row = 0; row < 8; row++) {
			for (let col = 0; col < 4; col++) {
				const x = col * 64 + (row % 2) * 32;
				const y = row * 32 + 16;
				ctx.beginPath();
				ctx.moveTo(x + 8, y);
				ctx.quadraticCurveTo(x + 22, y - 6, x + 36, y);
				ctx.stroke();
			}
		}
	});
};

/** fresh concrete: formwork panels with their tie holes */
const concreteTexture = () => {
	return bake(256, 256, (ctx) => {
		ctx.fillStyle = "#bdbac8";
		ctx.fillRect(0, 0, 256, 256);
		speckle(ctx, 256, ["#b2afbe", "#c6c3d0"], 500, 3, 3);
		ctx.strokeStyle = "#a3a0b0";
		ctx.lineWidth = 3;
		ctx.strokeRect(1.5, 1.5, 253, 125);
		ctx.strokeRect(1.5, 128.5, 253, 126);
		ctx.fillStyle = "#8f8c9e";
		for (const y of [32, 96, 160, 224]) {
			for (const x of [32, 128, 224]) {
				ctx.beginPath();
				ctx.arc(x, y, 4, 0, Math.PI * 2);
				ctx.fill();
			}
		}
	});
};

/** bricks: eight courses, every other one offset by half a brick */
const brickTexture = () => {
	return bake(256, 256, (ctx) => {
		ctx.fillStyle = "#e6ddd8";
		ctx.fillRect(0, 0, 256, 256);
		const colours = ["#c8644f", "#d06e57", "#bd5b48", "#cb6852"];
		for (let row = 0; row < 8; row++) {
			const shift = row % 2 === 0 ? 0 : -32;
			for (let col = -1; col < 5; col++) {
				ctx.fillStyle = colours[(row * 3 + col + 8) % colours.length];
				ctx.fillRect(shift + col * 64 + 3, row * 32 + 3, 58, 26);
			}
		}
	});
};

/** yellow and dark hazard stripes */
const hazardTexture = () => {
	return bake(128, 128, (ctx) => {
		ctx.fillStyle = "#3b3b4b";
		ctx.fillRect(0, 0, 128, 128);
		ctx.fillStyle = "#f6c445";
		for (let i = -2; i < 4; i++) {
			ctx.beginPath();
			ctx.moveTo(i * 64, 0);
			ctx.lineTo(i * 64 + 32, 0);
			ctx.lineTo(i * 64 + 160, 128);
			ctx.lineTo(i * 64 + 128, 128);
			ctx.fill();
		}
	});
};

/** sixteen frames, 4 × 4: a melon slice bouncing over the town's name */
const screenTexture = () => {
	return bake(1024, 512, (ctx) => {
		for (let frame = 0; frame < 16; frame++) {
			const x = (frame % 4) * 256;
			const y = Math.floor(frame / 4) * 128;
			const t = frame / 16;
			ctx.fillStyle = "#1d2b4a";
			ctx.fillRect(x, y, 256, 128);
			ctx.fillStyle = `hsl(${200 + Math.sin(t * Math.PI * 2) * 30}, 60%, 30%)`;
			ctx.fillRect(x + 4, y + 4, 248, 120);
			// the slice, bouncing
			const lift = Math.abs(Math.sin(t * Math.PI * 2)) * 30;
			const cx = x + 56;
			const cy = y + 92 - lift;
			ctx.fillStyle = "#6ba831";
			ctx.beginPath();
			ctx.arc(cx, cy, 30, 0, Math.PI);
			ctx.fill();
			ctx.fillStyle = "#d1655b";
			ctx.beginPath();
			ctx.arc(cx, cy, 24, 0, Math.PI);
			ctx.fill();
			ctx.fillStyle = "#202020";
			for (const sx of [-10, 0, 10]) {
				ctx.beginPath();
				ctx.ellipse(cx + sx, cy + 10, 2, 3.5, 0, 0, Math.PI * 2);
				ctx.fill();
			}
			ctx.fillStyle = "#ffffff";
			ctx.font = "bold 34px system-ui, sans-serif";
			ctx.fillText("melonJS", x + 100, y + 60);
			ctx.fillStyle = frame % 4 < 2 ? "#ffd35a" : "#9fd3ff";
			ctx.font = "600 18px system-ui, sans-serif";
			ctx.fillText("now in 3D", x + 104, y + 92);
		}
	});
};

/** one line of lit text, repeating along u, for a scrolling ticker */
const tickerTexture = () => {
	return bake(1024, 64, (ctx) => {
		ctx.fillStyle = "#14161f";
		ctx.fillRect(0, 0, 1024, 64);
		ctx.fillStyle = "#ffd35a";
		ctx.font = "bold 36px ui-monospace, monospace";
		ctx.textBaseline = "middle";
		ctx.fillText(
			"melonJS ✦ texture mapping ✦ compressed glTF ✦ fog ✦",
			16,
			34,
			992,
		);
	});
};

// ─── geometry ─────────────────────────────────────────────────────

/** a face of a box: its normal, and the axes right and up seen from outside */
const FACES = [
	{ n: [1, 0, 0], r: [0, 0, -1], u: [0, 1, 0] },
	{ n: [-1, 0, 0], r: [0, 0, 1], u: [0, 1, 0] },
	{ n: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] },
	{ n: [0, 0, -1], r: [-1, 0, 0], u: [0, 1, 0] },
	// the top reads with the image's top away from the camera
	{ n: [0, 1, 0], r: [1, 0, 0], u: [0, 0, -1] },
	{ n: [0, -1, 0], r: [1, 0, 0], u: [0, 0, 1] },
];

/**
 * A box, authored like a glTF model (Y-up, right-handed, faces wound
 * counter-clockwise from outside), for a Mesh with `rightHanded: true`.
 * Each face has vertices of its own: world mapping blends its three
 * projections by the normals, and normals shared at the corners would blur
 * the faces into each other. Each face maps the whole texture once, which is
 * what a box shows with world mapping off.
 * @param w - width (x)
 * @param h - height (y)
 * @param d - depth (z)
 * @param [faces] - which faces, all six by default
 * @returns the box's geometry, centred on its origin
 */
function boxGeometry(w: number, h: number, d: number, faces = FACES) {
	const half = [w / 2, h / 2, d / 2];
	const vertices: number[] = [];
	const normals: number[] = [];
	const uvs: number[] = [];
	const indices: number[] = [];
	for (const { n, r, u } of faces) {
		const first = vertices.length / 3;
		// bottom-left, bottom-right, top-right, top-left
		for (const [sr, su] of [
			[-1, -1],
			[1, -1],
			[1, 1],
			[-1, 1],
		]) {
			for (let k = 0; k < 3; k++) {
				vertices.push((n[k] + r[k] * sr + u[k] * su) * half[k]);
			}
			normals.push(...n);
		}
		uvs.push(0, 1, 1, 1, 1, 0, 0, 0);
		indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
	}
	return {
		vertices: new Float32Array(vertices),
		normals: new Float32Array(normals),
		uvs: new Float32Array(uvs),
		indices: new Uint16Array(indices),
	};
}

/**
 * A rectangle: upright, its front to the camera, or lying flat facing up.
 * @param halfWidth - half its width
 * @param halfHeight - half its height (its depth, lying flat)
 * @param [flat] - lying flat rather than upright
 * @returns its geometry
 */
function quadGeometry(halfWidth: number, halfHeight: number, flat = false) {
	// a box flattened to its one face, the front one or the top one
	return flat
		? boxGeometry(halfWidth * 2, 0, halfHeight * 2, [FACES[4]])
		: boxGeometry(halfWidth * 2, halfHeight * 2, 0, [FACES[2]]);
}

// ─── the decoders ─────────────────────────────────────────────────

/** the plugin's decoders, by a name their downloaded chunk carries */
const DECODERS = [
	{ name: "meshopt", chunk: "meshopt_decoder" },
	{ name: "Draco", chunk: "draco_module" },
	{ name: "Basis", chunk: "basis_module" },
];

/**
 * Whether the page has downloaded a module whose address names `chunk`.
 * @param chunk - part of the chunk's name
 * @returns whether it was downloaded
 */
function fetched(chunk: string) {
	return performance.getEntriesByType("resource").some((entry) => {
		return entry.name.includes(chunk);
	});
}

// ─── the scene ────────────────────────────────────────────────────

/**
 * A position in road tiles (the kits' units, x east and z south), in world
 * units. The scene's Y-up glTF space turns half a turn about x into render
 * space, so south (+z) comes out nearer the camera (-z).
 * @param x - tiles east
 * @param z - tiles south
 * @returns the world x and z
 */
const tile = (x: number, z: number) => {
	return { x: x * S, z: -z * S };
};

/**
 * Build the scene round the loaded town.
 * @param app - the application
 * @returns what the stage ticks and tears down
 */
function buildScene(app: Application) {
	const world = app.world;
	world.backgroundColor.parseCSS(SKY);
	addKenneyCredit(app, "#1f2a3a");

	world.addChild(
		new Light3d({
			type: "directional",
			direction: [-0.45, 0.8, 0.35],
			color: "#fff1dc",
			intensity: 0.75,
		}),
	);
	world.addChild(new Light3d({ type: "ambient", color: "#5a6279" }));

	/** the boxes the checkbox switches, and the size of a repeat on each */
	const mapped: { mesh: Mesh; repeat: number }[] = [];

	/**
	 * Add a mesh to the world.
	 * @param geometry - its vertices, normals, uvs and indices
	 * @param x - world x
	 * @param y - world y
	 * @param z - world z
	 * @param settings - more Mesh settings
	 * @returns the mesh
	 */
	const place = (
		geometry: ReturnType<typeof boxGeometry>,
		x: number,
		y: number,
		z: number,
		settings: MeshSettings,
	) => {
		const mesh = new Mesh(x, y, {
			...geometry,
			// authored like the glTF town: Y-up and right-handed
			rightHanded: true,
			// the geometry is in world units already
			normalize: false,
			scale: 1,
			castGroundShadow: false,
			lit: true,
			textureFilter: "linear",
			...settings,
		});
		world.addChild(mesh, z);
		return mesh;
	};

	/**
	 * A world-mapped box between two corners, given in tiles.
	 * @param texture - its texture
	 * @param repeat - world units one repeat covers
	 * @param x0 - one side, in tiles east
	 * @param z0 - one side, in tiles south
	 * @param x1 - the other side, in tiles east
	 * @param z1 - the other side, in tiles south
	 * @param top - how high its top stands over the road, in world units
	 * @param [height] - how tall it is, down from its top
	 * @param [switchable] - whether the checkbox switches its mapping
	 * @returns the mesh
	 */
	const slab = (
		texture: HTMLCanvasElement,
		repeat: number,
		x0: number,
		z0: number,
		x1: number,
		z1: number,
		top: number,
		height = top + 20,
		switchable = true,
	) => {
		const a = tile(x0, z0);
		const b = tile(x1, z1);
		const mesh = place(
			boxGeometry(Math.abs(b.x - a.x), height, Math.abs(b.z - a.z)),
			(a.x + b.x) / 2,
			-top + height / 2,
			(a.z + b.z) / 2,
			{ texture, uvMapping: "world", uvScale: 1 / repeat },
		);
		if (switchable) {
			mapped.push({ mesh, repeat });
		}
		return mesh;
	};

	const pavement = pavementTexture();
	const lawn = lawnTexture();
	const concrete = concreteTexture();
	const bricks = brickTexture();

	// ── the plinth the town stands on, and the blocks' pavements ──
	// roads run every 5 tiles, so the town is 4 × 4 blocks of 4 × 4 tiles;
	// a block is named by its lowest tile, as in the layout the town.glb
	// was composed from
	slab(earthTexture(), 160, -10.5, -10.5, 10.5, 10.5, 0, 160);
	const corners = [-9, -4, 1, 6];
	// a block's pavement, reaching the plinth's edge on the outside, so the
	// blobs under the outer buildings land on it
	const side = (low: number) => {
		return [low === -9 ? -10.5 : low - 0.5, low === 6 ? 10.5 : low + 3.5];
	};
	for (const x0 of corners) {
		for (const z0 of corners) {
			const [x1, x2] = side(x0);
			const [z1, z2] = side(z0);
			slab(pavement, 100, x1, z1, x2, z2, KERB);
		}
	}

	// ── the houses and the parks stand on lawns ───────────────────
	for (const [x0, z0] of [
		[-9, -9],
		[-9, -4],
		[-4, -9],
		[-4, -4],
		[-9, 1],
		[-9, 6],
		[-4, 1],
	]) {
		slab(lawn, 160, x0 - 0.25, z0 - 0.25, x0 + 3.25, z0 + 3.25, KERB + 3);
	}

	// ── a fountain in the park at (-4, 1) ─────────────────────────
	const rim = (x0: number, z0: number, x1: number, z1: number) => {
		slab(pavement, 100, x0, z0, x1, z1, KERB + 22, 22);
	};
	rim(-3.25, 1.75, -1.75, 1.85);
	rim(-3.25, 3.15, -1.75, 3.25);
	rim(-3.25, 1.85, -3.15, 3.15);
	rim(-1.85, 1.85, -1.75, 3.15);
	// the water swirls: its texture turns about the middle of the basin
	// (`uvPivot`), the quad stays put
	const pool = tile(-2.5, 2.5);
	const water = place(
		quadGeometry(130, 130, true),
		pool.x,
		-KERB - 15,
		pool.z,
		{
			texture: waterTexture(),
			uvScale: 2,
			uvPivot: [0.5, 0.5],
		},
	);

	// ── south-east: a building blocked out with world-mapped boxes ─
	// ground slab, columns, the first floor and two walls going up, on the
	// sides away from the camera's starting place
	slab(concrete, 120, 1.3, 1.3, 3.9, 3.9, KERB + 14, 14);
	for (const [x, z] of [
		[1.4, 1.4],
		[3.8, 1.4],
		[1.4, 3.8],
		[3.8, 3.8],
		[2.6, 1.4],
	]) {
		slab(
			concrete,
			120,
			x - 0.12,
			z - 0.12,
			x + 0.12,
			z + 0.12,
			KERB + 300,
			290,
		);
	}
	// the first floor, poured as far as the middle so far
	slab(concrete, 120, 1.3, 1.3, 3.9, 2.55, KERB + 312, 16);
	slab(bricks, 80, 1.3, 1.3, 3.9, 1.45, KERB + 296, 282);
	slab(bricks, 80, 3.75, 1.45, 3.9, 3.0, KERB + 180, 166);
	// a stack of blocks and a pallet of bricks waiting by the gate
	slab(concrete, 120, 1.0, 1.9, 1.35, 2.25, KERB + 40, 40);
	slab(bricks, 80, 1.05, 2.5, 1.3, 2.8, KERB + 30, 30);

	// the hoist: its stripes ride up and down with it ("object")
	const shaft = tile(4.15, 2.6);
	place(boxGeometry(10, 330, 10), shaft.x + 30, -KERB - 165, shaft.z, {
		texture: concrete,
		uvMapping: "world",
		uvScale: 1 / 120,
	});
	const hoist = place(boxGeometry(46, 10, 60), shaft.x, -KERB - 10, shaft.z, {
		texture: hazardTexture(),
		uvMapping: "object",
		uvScale: 1 / 24,
	});

	// ── a screen over the site's hoarding, and a ticker under it ──
	const board = tile(2.6, 0.8);
	const high = KERB + 560;
	for (const dx of [-190, 190]) {
		place(boxGeometry(10, high, 10), board.x + dx, -high / 2, board.z + 4, {
			texture: concrete,
			uvMapping: "world",
			uvScale: 1 / 120,
		});
	}
	const screen = place(quadGeometry(220, 110), board.x, -high, board.z, {
		texture: screenTexture(),
		uvScale: 1 / 4,
		// frames along the sheet's edges would blend in the opposite edge's
		textureRepeat: "no-repeat",
		lit: false,
	});
	// the ticker shows half its text at a time, scrolled along u
	const ticker = place(quadGeometry(220, 16), board.x, -high + 136, board.z, {
		texture: tickerTexture(),
		uvScale: [1 / 2, 1],
		lit: false,
	});

	// ── camera: drag to orbit, wheel to zoom ──────────────────────
	const camera = app.viewport as Camera3d;
	camera.setClipPlanes(20, 40000);
	// the far side of the town fades a little into the sky. The fog's colour
	// defaults to the renderer's background, not the world's, so it is named
	camera.setFog({ near: 4500, far: 13000, color: SKY });
	const target = { x: 0, y: -40, z: 0 };
	const view = { yaw: 0.65, pitch: -0.55, distance: 5200 };
	const want = { ...view };
	let dragging = false;
	let lastX = 0;
	let lastY = 0;
	input.registerPointerEvent("pointerdown", camera, (ev: Pointer) => {
		dragging = true;
		lastX = ev.gameScreenX;
		lastY = ev.gameScreenY;
	});
	const release = () => {
		dragging = false;
	};
	event.on(event.POINTERUP, release);
	input.registerPointerEvent("pointermove", camera, (ev: Pointer) => {
		if (!dragging) {
			return;
		}
		want.yaw += (ev.gameScreenX - lastX) * 0.005;
		want.pitch = math.clamp(
			want.pitch - (ev.gameScreenY - lastY) * 0.004,
			-1.2,
			-0.12,
		);
		lastX = ev.gameScreenX;
		lastY = ev.gameScreenY;
	});
	input.registerPointerEvent("wheel", camera, (ev: Pointer) => {
		want.distance = math.clamp(
			want.distance * (1 + ev.deltaY * 0.001),
			1400,
			7500,
		);
	});

	// ── the panel ─────────────────────────────────────────────────
	const panel = document.createElement("div");
	panel.style.cssText =
		"position:absolute;left:12px;top:12px;z-index:1000;padding:10px 12px;" +
		"background:rgba(20,26,40,0.8);color:#e6e9ef;border-radius:8px;" +
		"font:12px ui-monospace,monospace;line-height:1.6;";
	const row = (
		text: string,
		checked: boolean,
		change: (on: boolean) => void,
	) => {
		const line = document.createElement("label");
		line.style.display = "block";
		const box = document.createElement("input");
		box.type = "checkbox";
		box.checked = checked;
		box.oninput = () => {
			change(box.checked);
		};
		line.append(box, document.createTextNode(` ${text}`));
		return line;
	};
	let animate = true;
	panel.append(
		row('ground, lawns and site: uvMapping "world"', true, (on) => {
			for (const { mesh, repeat } of mapped) {
				mesh.uvMapping = on ? "world" : "uv";
				const scale = on ? 1 / repeat : 1;
				mesh.uvScale.set(scale, scale);
			}
		}),
		row("animate the textures", true, (on) => {
			animate = on;
		}),
	);
	// what the compressed town cost to download, and which decoders the
	// plugin fetched for it: each is a chunk of its own, downloaded the
	// first time a model needs it
	const status = document.createElement("div");
	status.style.cssText = "white-space:pre;margin-top:6px;";
	const hint = document.createElement("div");
	hint.style.cssText = "opacity:0.65;margin-top:4px;";
	hint.textContent = "drag to orbit, wheel to zoom";
	panel.append(status, hint);
	const showStatus = () => {
		const town = performance
			.getEntriesByType("resource")
			.find((entry) => entry.name.split("?")[0].endsWith("town/town.glb")) as
			| PerformanceResourceTiming
			| undefined;
		const size = town ? `${(town.decodedBodySize / 1e6).toFixed(2)} MB` : "?";
		status.textContent = [
			`town.glb, meshopt: ${size}`,
			"decoders downloaded:",
			...DECODERS.map((d) => {
				return `  ${d.name.padEnd(8)} ${fetched(d.chunk) ? "yes" : "no, not needed"}`;
			}),
		].join("\n");
	};
	const parent = app.renderer.getCanvas().parentElement ?? document.body;
	parent.style.position = "relative";
	parent.appendChild(panel);

	// ── per frame ─────────────────────────────────────────────────
	let time = 0;
	let sinceStatus = Infinity;
	const tick = (dt: number) => {
		sinceStatus += dt;
		if (sinceStatus > 500) {
			sinceStatus = 0;
			showStatus();
		}
		for (const k of ["yaw", "pitch", "distance"] as const) {
			view[k] = math.damp(view[k], want[k], 8, dt / 1000);
		}
		camera.orbit(target, view.yaw, view.pitch, view.distance);
		if (!animate) {
			return;
		}
		time += dt;
		// turned and scrolled, wrapped to stay small (they are 32-bit floats
		// on the GPU)
		water.uvRotation = (water.uvRotation + dt * 0.0004) % (Math.PI * 2);
		ticker.uvOffset.x = (ticker.uvOffset.x + dt * 0.00006) % 1;
		const frame = Math.floor(time / 90) % 16;
		screen.uvOffset.set((frame % 4) / 4, Math.floor(frame / 4) / 4);
		// the hoist rises to the first floor and comes back down
		hoist.pos.y = -KERB - 10 - (0.5 - 0.5 * Math.cos(time * 0.0006)) * 290;
	};

	return {
		tick,
		teardown: () => {
			input.releasePointerEvent("pointerdown", camera);
			input.releasePointerEvent("pointermove", camera);
			input.releasePointerEvent("wheel", camera);
			event.off(event.POINTERUP, release);
			panel.remove();
		},
	};
}

/** The scene's own stage: it loads the town, then builds round it. */
class TextureMappingStage extends Stage {
	#scene: ReturnType<typeof buildScene> | null = null;
	#gone = false;

	override onResetEvent(app: Application) {
		this.#gone = false;
		void (async () => {
			await level.load("town", {
				container: app.world,
				scale: S,
				castGroundShadow: true,
				shadowGroundY: -KERB,
				shadowOpacity: 0.3,
				// a blob as wide as the building it is under would spill
				// over the plinth's edge, onto the sky
				shadowScale: 0.7,
				async: true,
			});
			if (!this.#gone) {
				this.#scene = buildScene(app);
			}
		})();
	}

	override update(dt: number) {
		// a stage's own update runs through a pause (a lost focus, or the
		// inspector, whose view would snap back to this camera every frame):
		// only the world's children stop by themselves
		if (!state.isPaused()) {
			this.#scene?.tick(dt);
		}
		return super.update(dt);
	}

	override onDestroyEvent() {
		this.#gone = true;
		this.#scene?.teardown();
		this.#scene = null;
	}
}

// ─── entry point ──────────────────────────────────────────────────

const createGame = async () => {
	let app: Application;
	try {
		app = new Application(1280, 720, {
			parent: "screen",
			renderer: video.AUTO,
			scale: "auto",
			cameraClass: Camera3d,
			antiAlias: true,
		});
		await app.init();
		if (!app.renderer.supportsDepthBuffer) {
			throw new Error("no GPU backend available (Canvas fallback)");
		}
	} catch (err) {
		const reason = err instanceof Error ? err.message : String(err);
		globalThis.alert(
			"This example couldn't start: no GPU rendering is available in this browser.\n\n" +
				"Moving and projecting textures needs a WebGPU- or WebGL-capable " +
				"browser/GPU. Try enabling hardware acceleration in your browser " +
				"settings, or open this example in a different browser.\n\n" +
				`Details: ${reason}`,
		);
		throw err;
	}

	plugin.register(DebugPanelPlugin, "debugPanel");
	// before any compressed model loads
	plugin.register(GLTFCompressionPlugin);

	loader.preload(
		[{ name: "town", type: "glb", src: `${TOWN}town.glb` }, KENNEY_LOGO],
		() => {
			state.set(state.PLAY, new TextureMappingStage());
			state.change(state.PLAY);
		},
	);
};

export const ExampleTextureMapping = createExampleComponent(createGame);
