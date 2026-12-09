/**
 * melonJS — built-in WebGL shader-effect showcase example.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	Application,
	BloomEffect,
	BlurEffect,
	ChromaticAberrationEffect,
	ColorMatrixEffect,
	DesaturateEffect,
	DissolveEffect,
	DitherEffect,
	DropShadowEffect,
	event,
	FlashEffect,
	GlowEffect,
	GradientMapEffect,
	HologramEffect,
	InvertEffect,
	loader,
	OutlineEffect,
	PixelateEffect,
	ScanlineEffect,
	SepiaEffect,
	ShineEffect,
	Sprite,
	SquishEffect,
	Stage,
	state,
	Text,
	TintPulseEffect,
	VignetteEffect,
	WaveEffect,
	type WebGLRenderer,
} from "melonjs";
import { createExampleComponent } from "../utils";
import monsterImg from "./assets/monster.png?url";

// six rows of four
const WIDTH = 1218;
const HEIGHT = 842;
const SPRITE_SCALE = 0.25;

const createGame = async () => {
	const app = new Application(WIDTH, HEIGHT, {
		parent: "screen",
		scale: "auto",
		backgroundColor: "#202020",
	});
	await app.init();

	// apply subtle vignette post-process effect on the camera
	app.viewport.addPostEffect(new VignetteEffect(app.renderer as WebGLRenderer));

	await loader.preload([{ name: "monster", type: "image", src: monsterImg }]);

	// The scene lives in a Stage of its own, and the example switches to it
	// once the assets are in. Building it in the preload callback and staying
	// put would leave the game running inside `state.LOADING` — a transitional
	// stage nothing ever destroys, so the loading screen's logo and progress
	// bar would sit on top of the scene for good.
	class EffectsScene extends Stage {
		override onResetEvent() {
			const r = app.renderer;
			if (!loader.getImage("monster")) return;

			const names = [
				"Original",
				"Flash",
				"Outline",
				"Glow",
				"Desaturate",
				"Pixelate",
				"Blur",
				"Chromatic",
				"Dissolve",
				"Drop Shadow",
				"CRT",
				"Tint Pulse",
				"Wave",
				"Invert",
				"Sepia",
				"Hologram",
				"Shine",
				"Squish",
				"Color Matrix",
				"Bloom",
				"Gradient Map",
				"Dither",
			];

			const cols = 4;
			const rows = Math.ceil(names.length / cols);
			const cellW = WIDTH / cols;
			const cellH = HEIGHT / rows;
			let flashEffect: FlashEffect | null = null;
			let glowEffect: GlowEffect | null = null;
			let dissolveEffect: DissolveEffect | null = null;
			let pulseEffect: TintPulseEffect | null = null;
			let waveEffect: WaveEffect | null = null;
			let hologramEffect: HologramEffect | null = null;
			let shineEffect: ShineEffect | null = null;
			let squishEffect: SquishEffect | null = null;
			let squishSprite: Sprite | null = null;
			let matrixEffect: ColorMatrixEffect | null = null;

			for (let i = 0; i < names.length; i++) {
				const col = i % cols;
				const row = Math.floor(i / cols);
				const cx = cellW * col + cellW / 2;
				const cy = cellH * row + cellH / 2;

				const sprite = new Sprite(cx, cy - 10, { image: "monster" });
				sprite.scale(SPRITE_SCALE);
				app.world.addChild(sprite);

				// apply effect based on index
				switch (i) {
					case 1:
						flashEffect = new FlashEffect(r, { intensity: 0 });
						sprite.addPostEffect(flashEffect);
						break;
					case 2:
						sprite.addPostEffect(
							new OutlineEffect(r, {
								color: [1, 1, 0],
								width: 2,
							}),
						);
						break;
					case 3:
						glowEffect = new GlowEffect(r, {
							color: [0.3, 0.6, 1],
							width: 10,
							intensity: 2.5,
						});
						sprite.addPostEffect(glowEffect);
						break;
					case 4:
						sprite.addPostEffect(new DesaturateEffect(r));
						break;
					case 5:
						sprite.addPostEffect(
							new PixelateEffect(r, {
								size: 6,
							}),
						);
						break;
					case 6:
						sprite.addPostEffect(
							new BlurEffect(r, {
								strength: 5,
							}),
						);
						break;
					case 7:
						sprite.addPostEffect(
							new ChromaticAberrationEffect(r, {
								offset: 5,
							}),
						);
						break;
					case 8:
						dissolveEffect = new DissolveEffect(r, { progress: 0 });
						sprite.addPostEffect(dissolveEffect);
						break;
					case 9:
						sprite.addPostEffect(
							new DropShadowEffect(r, {
								offsetX: 6,
								offsetY: 6,
								opacity: 0.7,
							}),
						);
						break;
					case 10:
						sprite.addPostEffect(
							new ScanlineEffect(r, {
								opacity: 0.4,
								curvature: 0.03,
								vignetteStrength: 0.3,
							}),
						);
						break;
					case 11:
						pulseEffect = new TintPulseEffect(r, {
							color: [0, 1, 0],
							speed: 2,
							intensity: 0.4,
						});
						sprite.addPostEffect(pulseEffect);
						break;
					case 12:
						waveEffect = new WaveEffect(r, {
							amplitude: 0.008,
							frequency: 15.0,
							speed: 3.0,
						});
						sprite.addPostEffect(waveEffect);
						break;
					case 13:
						sprite.addPostEffect(new InvertEffect(r));
						break;
					case 14:
						sprite.addPostEffect(new SepiaEffect(r));
						break;
					case 15:
						hologramEffect = new HologramEffect(r);
						sprite.addPostEffect(hologramEffect);
						break;
					case 16:
						shineEffect = new ShineEffect(r, {
							color: [1.0, 0.95, 0.7],
							width: 0.18,
							intensity: 0.7,
						});
						sprite.addPostEffect(shineEffect);
						break;
					case 17:
						squishEffect = new SquishEffect(r);
						squishSprite = sprite;
						sprite.addPostEffect(squishEffect);
						break;
					case 18:
						matrixEffect = new ColorMatrixEffect(r);
						sprite.addPostEffect(matrixEffect);
						break;
					case 19:
						sprite.addPostEffect(
							new BloomEffect(r, {
								threshold: 0.3,
								intensity: 2.2,
								radius: 6,
							}),
						);
						break;
					case 20:
						// recolored from its brightness: dusk, from the darkest
						// shade to the brightest
						sprite.addPostEffect(
							new GradientMapEffect(r, {
								colors: [
									[0.1, 0.05, 0.3],
									[0.55, 0.1, 0.5],
									[0.98, 0.5, 0.3],
									[1.0, 0.93, 0.7],
								],
							}),
						);
						break;
					case 21:
						// its own colors in three levels of each channel, with a dither
						// between two, in pixels twelve texels wide
						sprite.addPostEffect(new DitherEffect(r, { levels: 3, size: 12 }));
						break;
				}

				app.world.addChild(
					new Text(cx, cy + 45, {
						font: "Arial",
						size: 14,
						fillStyle: "#aaaaaa",
						textAlign: "center",
						textBaseline: "top",
						text: names[i],
					}),
				);
			}

			// animate effects
			event.on(event.GAME_UPDATE, () => {
				const t = globalThis.performance.now() / 1000;
				if (flashEffect) {
					// periodic flash: quick burst every 2 seconds
					const cycle = t % 2;
					flashEffect.setIntensity(cycle < 0.15 ? 1.0 - cycle / 0.15 : 0);
				}
				if (glowEffect) {
					// pulsing glow intensity
					glowEffect.setIntensity(2.0 + Math.sin(t * 3) * 1.5);
				}
				if (dissolveEffect) {
					// hold at 0 (1s), 0→1 (2s), 1→0 (2s) = 5s cycle
					const cycle = t % 5;
					if (cycle < 1) {
						dissolveEffect.setProgress(0);
					} else if (cycle < 3) {
						dissolveEffect.setProgress((cycle - 1) / 2);
					} else {
						dissolveEffect.setProgress(1 - (cycle - 3) / 2);
					}
				}
				if (pulseEffect) {
					pulseEffect.setTime(t);
				}
				if (waveEffect) {
					waveEffect.setTime(t);
				}
				if (hologramEffect) {
					hologramEffect.setTime(t);
				}
				if (shineEffect) {
					shineEffect.setTime(t);
				}
				if (squishEffect && squishSprite) {
					// squash and stretch about the feet, keeping the volume: a
					// taller sprite pinches in, a shorter one bulges out
					const scaleY = 1 + 0.2 * Math.sin(t * 4);
					const feet = squishSprite.height * (1 - squishSprite.anchorPoint.y);
					squishSprite.currentTransform
						.identity()
						.scale(SPRITE_SCALE)
						.translate(0, feet)
						.scale(1, scaleY)
						.translate(0, -feet);
					squishEffect.setBulge(1 - scaleY);
				}
				if (matrixEffect) {
					// the hue turns around the color wheel
					matrixEffect.reset().hueRotate(t);
				}
			});
		}
	}

	state.set(state.PLAY, new EffectsScene());
	state.change(state.PLAY);
};

export const ExampleShaderEffects = createExampleComponent(createGame);
