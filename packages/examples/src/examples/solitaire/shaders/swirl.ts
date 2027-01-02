/**
 * melonJS — Solitaire: the table, paint that never stops flowing.
 *
 * The shader pushes each pixel around with a few waves, each one bending the
 * next, and takes the color of the place it ends up in. The paint swirls and
 * lights up around the cards in the player's hands: two at most, one a hand.
 *
 * It is written twice, in GLSL for WebGL and in WGSL for WebGPU. There are no
 * shaders on Canvas, where the table is a plain green.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	loader,
	math,
	type Renderable,
	Renderer,
	ShaderEffect,
	Sprite,
	timer,
} from "melonjs";
import { CARD_HEIGHT } from "../constants";

const glsl = `
uniform float uTime;
uniform float uWarmth; // 0 is green, 1 is red
uniform vec2 uSize;    // of the table, in pixels
uniform vec4 uStirA;   // where the paint is stirred, how far down, and how much
uniform vec4 uStirB;   // the same, for the other hand
uniform vec2 uVortex;  // how far it has turned, and how strong it is, up to 1

const float PIXEL = 6.0;
const float SHADES = 6.0;

// 1 under the middle of the hand, fading to 0 around it
float stirAt(vec2 pixel, vec4 stir) {
	vec2 away = (pixel - stir.xy) / uSize.y;
	away.y /= stir.z;
	return exp(-dot(away, away) * 22.0) * stir.w;
}

vec4 apply(vec4 color, vec2 uv) {
	// large pixels, as the cards have
	vec2 pixel = floor(uv * uSize / PIXEL) * PIXEL;
	vec2 p = (pixel - uSize * 0.5) / uSize.y * 3.2;

	float stir = max(stirAt(pixel, uStirA), stirAt(pixel, uStirB));

	// turn it all around the middle, the more so the closer
	float turn = 1.6 / (1.0 + length(p)) + uTime * 0.02;
	// the vortex of the opening screen winds the paint up around the middle
	turn += uVortex.x / (0.6 + length(p)) + uVortex.y * 5.0 / (0.3 + length(p));
	p = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * p;
	p += stir * 0.5 * vec2(sin(uTime * 2.0), cos(uTime * 1.7));

	// each wave bends the next one
	for (float i = 1.0; i < 5.0; i += 1.0) {
		p.x += 0.75 / i * sin(i * 1.7 * p.y + uTime * 0.13 + i * 2.1);
		p.y += 0.75 / i * cos(i * 1.4 * p.x - uTime * 0.11 + i * 4.3);
	}

	// a few flat shades, from dark to light
	float light = 0.5 + 0.5 * sin(p.x * 1.3 + p.y + stir * 9.0) + stir * 0.7;
	float shade = floor(light * SHADES) / (SHADES - 1.0);
	vec3 green = mix(vec3(0.14, 0.31, 0.22), vec3(0.25, 0.49, 0.33), shade);
	vec3 red = mix(vec3(0.42, 0.14, 0.16), vec3(0.78, 0.34, 0.27), shade);
	vec3 table = mix(green, red, uWarmth);

	// there, it is red and blue paint that do not mix
	float other = min(floor((0.5 + 0.5 * sin(p.y * 1.5 - p.x * 0.8)) * SHADES) / (SHADES - 1.0), 1.0);
	vec3 vortex = mix(vec3(0.09, 0.13, 0.17), vec3(0.05, 0.43, 0.70), other);
	vortex = mix(vortex, vec3(0.85, 0.25, 0.23), min(shade * shade, 1.0));
	return vec4(mix(table, vortex, uVortex.y), 1.0);
}
`;

// the same, line by line
const wgsl = `
struct SwirlUniforms {
	uTime : f32,
	uWarmth : f32,
	uSize : vec2f,
	uStirA : vec4f,
	uStirB : vec4f,
	uVortex : vec2f,
};
@group(3) @binding(0) var<uniform> fx : SwirlUniforms;

const PIXEL : f32 = 6.0;
const SHADES : f32 = 6.0;

fn stirAt(pixel : vec2f, stir : vec4f) -> f32 {
	var away = (pixel - stir.xy) / fx.uSize.y;
	away.y /= stir.z;
	return exp(-dot(away, away) * 22.0) * stir.w;
}

fn apply(color : vec4f, uv : vec2f) -> vec4f {
	let pixel = floor(uv * fx.uSize / PIXEL) * PIXEL;
	var p = (pixel - fx.uSize * 0.5) / fx.uSize.y * 3.2;

	let stir = max(stirAt(pixel, fx.uStirA), stirAt(pixel, fx.uStirB));

	var turn = 1.6 / (1.0 + length(p)) + fx.uTime * 0.02;
	turn += fx.uVortex.x / (0.6 + length(p)) + fx.uVortex.y * 5.0 / (0.3 + length(p));
	p = mat2x2f(cos(turn), sin(turn), -sin(turn), cos(turn)) * p;
	p += stir * 0.5 * vec2f(sin(fx.uTime * 2.0), cos(fx.uTime * 1.7));

	for (var i = 1.0; i < 5.0; i += 1.0) {
		p.x += 0.75 / i * sin(i * 1.7 * p.y + fx.uTime * 0.13 + i * 2.1);
		p.y += 0.75 / i * cos(i * 1.4 * p.x - fx.uTime * 0.11 + i * 4.3);
	}

	let light = 0.5 + 0.5 * sin(p.x * 1.3 + p.y + stir * 9.0) + stir * 0.7;
	let shade = floor(light * SHADES) / (SHADES - 1.0);
	let green = mix(vec3f(0.14, 0.31, 0.22), vec3f(0.25, 0.49, 0.33), shade);
	let red = mix(vec3f(0.42, 0.14, 0.16), vec3f(0.78, 0.34, 0.27), shade);
	let table = mix(green, red, fx.uWarmth);

	let other = min(floor((0.5 + 0.5 * sin(p.y * 1.5 - p.x * 0.8)) * SHADES) / (SHADES - 1.0), 1.0);
	var vortex = mix(vec3f(0.09, 0.13, 0.17), vec3f(0.05, 0.43, 0.70), other);
	vortex = mix(vortex, vec3f(0.85, 0.25, 0.23), min(shade * shade, 1.0));
	return vec4f(mix(table, vortex, fx.uVortex.y), 1.0);
}
`;

/** The name it is loaded by, and its source: see `createGame()`. */
export const SWIRL_SHADER = "swirl";
export const swirlSource = { glsl, wgsl };

/** in radians a second */
const VORTEX_SPEED = 0.9;

/** A place where the paint is stirred. */
interface Stir {
	/** the cards that stir it, one under the other, until they are let go */
	cards?: Renderable[] | undefined;
	/**
	 * the middle of them, how many times taller than one card they are, then how
	 * much they stir it, from 0 to 1
	 */
	readonly uniform: [number, number, number, number];
}

export class Swirl extends Sprite {
	/** the color of the paint, from 0, green, to 1, red */
	warmth = 0;

	/** the vortex of the opening screen, from 0, none, to 1 */
	vortex = 0;
	/** how far the vortex has turned the paint, in radians */
	private vortexTurn = 0;

	private effect?: ShaderEffect;
	private readonly stirs: [Stir, Stir] = [
		{ uniform: [0, 0, 1, 0] },
		{ uniform: [0, 0, 1, 0] },
	];

	constructor() {
		// one white pixel, for the shader to paint on once as large as the table
		super(0, 0, { image: Renderer.getWhitePixel() });
		this.anchorPoint.set(0, 0);
		// on the screen rather than in the world: the camera's shake leaves it still,
		// where it would uncover the edges
		this.floating = true;
		this.tint.parseCSS("#33694a");
	}

	override onActivateEvent() {
		super.onActivateEvent();
		// compiled behind the loading screen, and kept from one game to the next
		const effect = loader.getShader(SWIRL_SHADER);
		if (effect instanceof ShaderEffect) {
			this.effect = effect;
			this.addPostEffect(effect);
		}
	}

	/** Cover the whole table. */
	cover(width: number, height: number) {
		this.currentTransform.identity();
		this.scale(width, height);
		this.effect?.setUniform("uSize", [width, height]);
	}

	/** Swirl around the cards of a hand, until they are let go. */
	stirWith(cards: Renderable[]) {
		// where the paint is the calmest: the last card let go may still show
		const free = this.stirs
			.filter((stir) => {
				return !stir.cards;
			})
			.sort((a, b) => {
				return a.uniform[3] - b.uniform[3];
			})[0];
		if (free) {
			free.cards = cards;
		}
	}

	/** Calm down around the hand that starts with this card, and only this one. */
	letGoOf(card: Renderable) {
		for (const stir of this.stirs) {
			if (stir.cards?.[0] === card) {
				stir.cards = undefined;
			}
		}
	}

	private updateStir({ cards, uniform }: Stir, dt: number) {
		const first = cards?.at(0);
		const last = cards?.at(-1);
		if (first && last) {
			uniform[0] = (first.pos.x + last.pos.x) / 2;
			uniform[1] = (first.pos.y + last.pos.y) / 2;
			uniform[2] = 1 + Math.abs(last.pos.y - first.pos.y) / CARD_HEIGHT;
		}
		uniform[3] = math.damp(uniform[3], cards ? 1 : 0, 6, dt / 1000);
	}

	override update(dt: number) {
		super.update(dt);
		for (const stir of this.stirs) {
			this.updateStir(stir, dt);
		}

		this.vortexTurn += this.vortex * VORTEX_SPEED * (dt / 1000);
		this.effect?.setUniform("uVortex", [this.vortexTurn, this.vortex]);

		this.effect?.setTime(timer.getTime() / 1000);
		this.effect?.setUniform("uWarmth", this.warmth);
		this.effect?.setUniform("uStirA", this.stirs[0].uniform);
		this.effect?.setUniform("uStirB", this.stirs[1].uniform);
		return true;
	}
}
