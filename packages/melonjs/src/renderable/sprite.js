import { game } from "../application/application.ts";
// `cache.js`, not `loader.js`: the accessor lives with its data, and this
// file must not reach the whole loader. `loader.js` pulls in the glTF parser
// and through it `level.js` and `TileMap.js`, which imports `ImageLayer`,
// which `extends Sprite` — and reading `Sprite` while THIS file is still
// loading is a `Cannot access 'Sprite' before initialization` at startup.
import { getImage } from "./../loader/cache.js";
import { Color } from "../math/color.ts";
import { vector2dPool } from "../math/vector2d.ts";
import { on, STATE_PAUSE } from "../system/event.ts";
import Texture2d from "./../video/texture/texture2d.ts";
import { resolveAnchorPoint } from "./anchorPoint.ts";
import Extrusion from "./extrusion.ts";
import FrameAnimation from "./frameAnimation.js";
import Renderable from "./renderable.js";

// flicker interval in ms (~15 flashes per second)
const FLICKER_INTERVAL_MS = 33;

// the gestures a browser counts as the user allowing playback, the same set
// the audio backend listens for to unlock sound
const VIDEO_GESTURES = ["touchstart", "touchend", "click", "keydown"];

/**
 * additional import for TypeScript
 * @import {TextureAtlas} from "./../video/texture/atlas.js";
 * @import {Vector2d} from "../math/vector2d.ts";
 * @import Renderer from "./../video/renderer.js";
 * @import Camera2d from "./../camera/camera2d.ts";
 * @import {ExtrusionSettings} from "./extrusion.ts";
 * @import {CompressedImage} from "../loader/parsers/compressed_textures/compressed_image.js";
 */

/**
 * An object to display a fixed or animated sprite on screen.
 * @category Game Objects
 */
export default class Sprite extends Renderable {
	/**
	 * @param {number} x - the x coordinates of the sprite object
	 * @param {number} y - the y coordinates of the sprite object
	 * @param {object} settings - Configuration parameters for the Sprite object
	 * @param {HTMLImageElement|HTMLCanvasElement|OffscreenCanvas|ImageBitmap|HTMLVideoElement|Texture2d|TextureAtlas|CompressedImage|string} settings.image - reference to a spritesheet image, a canvas (an `OffscreenCanvas` too, such as {@link Renderer.getWhitePixel}), a {@link Texture2d} asset (e.g. a {@link TextureAtlas}), a video element, a compressed texture, or a loader key
	 * @param {string} [settings.name=""] - name of this object
	 * @param {string} [settings.region] - region name of a specific region to use when using a texture atlas, see {@link TextureAtlas}
	 * @param {number} [settings.framewidth] - Width of a single frame within the spritesheet
	 * @param {number} [settings.frameheight] - Height of a single frame within the spritesheet
	 * @param {string|Color} [settings.tint] - a tint to be applied to this sprite
	 * @param {number} [settings.flipX] - flip the sprite on the horizontal axis
	 * @param {number} [settings.flipY] - flip the sprite on the vertical axis
	 * @param {string|Vector2d|{x:number,y:number}} [settings.anchorPoint={x:0.5, y:0.5}] - Anchor point to draw the frame at (defaults to the center of the frame). Also accepts the named presets `"center"`, `"top"`, `"bottom"`, `"left"`, `"right"`, `"top-left"`, `"top-right"`, `"bottom-left"`, `"bottom-right"`. For spritesheet atlases the anchor also becomes the cached atlas's per-frame pivot (see {@link TextureAtlas}).
	 * @param {HTMLImageElement|HTMLCanvasElement|OffscreenCanvas|ImageBitmap|Texture2d|string} [settings.normalMap] - optional normal-map texture used for per-pixel lighting (SpriteIlluminator-style). Same layout/UVs as `settings.image`. When omitted (default), the sprite renders unlit and pays no extra cost. Lit on the GPU renderers, WebGL and WebGPU. The Canvas renderer cannot light a sprite per pixel: it draws the sprite unlit, and logs one console warning when lights are on (see {@link Sprite#normalMap}). An `HTMLVideoElement` is refused with a `TypeError`: a normal map is uploaded to the GPU once, so a video would stay on its first frame. For animated artwork, use one static normal atlas laid out like the color atlas (see {@link TextureAtlas}).
	 * @param {ExtrusionSettings} [settings.extrusion] - gives it a height, sides and a shadow, for a view seen from above that leans back (see {@link Sprite#extrusion})
	 * @param {object} [settings.bodyDef] - declarative, adapter-portable body definition, applied when this sprite is added to a container. Its `shapes` may name a collision shape file preloaded as JSON, paired with `id`. See {@link Renderable#bodyDef} and {@link BodyDefinitionInit}
	 * @param {number} [settings.shininess=0] - specular exponent: how tight this sprite's highlight is, or 0 for none. Needs a `normalMap` — see {@link Sprite#shininess}
	 * @example
	 * // create a single sprite from a standalone image, with anchor in the center
	 * let sprite = new me.Sprite(0, 0, {
	 *     image : "PlayerTexture",
	 *     framewidth : 64,
	 *     frameheight : 64,
	 *     anchorPoint : new me.Vector2d(0.5, 0.5)
	 * });
	 *
	 * // create a single sprite from a packed texture
	 * mytexture = new me.TextureAtlas(
	 *     me.loader.getJSON("texture"),
	 *     me.loader.getImage("texture")
	 * );
	 * let sprite = new me.Sprite(0, 0, {
	 *     image : mytexture,
	 *     region : "npc2.png",
	 * });
	 *
	 * // create a video sprite
	 * let videoSprite = new me.Sprite(0, 0, {
	 *     image : me.loader.getVideo("bigbunny"),
	 *     anchorPoint : new me.Vector2d(0.5, 0.5)
	 * });
	 * // scale the video sprite
	 * videoSprite.scale(2);
	 * // start playing the video (if video is preloaded with `autoplay` set to false)
	 * videoSprite.play();
	 */
	constructor(x, y, settings) {
		// call the super constructor
		super(x, y, 0, 0);

		// Resolve the anchor once, up front (preset name or {x, y} object;
		// invalid values warn + keep the historical silent (0, 0) outcome —
		// see resolveAnchorPoint). The resolved pair also rides into the
		// texture-cache descriptor below: spritesheet atlases store it as the
		// cached per-frame pivot, so presets and {x, y} objects behave
		// identically on both paths.
		const resolvedAnchor = settings.anchorPoint
			? resolveAnchorPoint(settings.anchorPoint, "Sprite", { x: 0, y: 0 })
			: null;

		// the shared frame-animation engine — owns this sprite's animation state
		// (exposed via the `anim` / `current` / `animationspeed` / `animationpause`
		// accessors below) and calls back into `_applyFrame` on each frame change.
		// Created up front, before the texture is resolved, so the setup code can
		// use the accessors.
		/**
		 * @ignore
		 * @internal
		 */
		this._frameAnim = new FrameAnimation(this, (region) => {
			this._applyFrame(region);
		});

		/**
		 * global offset for the position to draw from on the source image.
		 * @type {Vector2d}
		 * @default <0.0,0.0>
		 */
		this.offset = vector2dPool.get(0, 0);

		/**
		 * true if this is a video sprite (e.g. a HTMLVideoElement was passed as as source)
		 * @type {boolean}
		 * @default false
		 */
		this.isVideo = false;

		// (left alone when a subclass defines `onended()` as a method: an own
		// `undefined` would hide it)
		if (typeof this.onended !== "function") {
			/**
			 * A callback for the end of what the sprite plays: called when
			 * its video reaches the end (a video that does not loop is left
			 * paused there), and at the end of each cycle of its animation.
			 * @type {Function | undefined}
			 * @default undefined
			 * @example
			 * // a video: on to the menu when it ends
			 * intro.onended = () => {
			 *     state.change(state.MENU);
			 * };
			 * // an animation: gone once it has played
			 * explosion.onended = () => {
			 *     explosion.ancestor.removeChild(explosion);
			 * };
			 */
			this.onended = undefined;
		}

		/**
		 * The source texture object this sprite object is using
		 * @type {TextureAtlas}
		 */
		this.source = null;

		/**
		 * backing field for the `normalMap` accessor — see the getter/setter
		 * defined on the class for the public API and validation rules.
		 * @ignore
		 * @internal
		 */
		this._normalMap = null;

		/**
		 * backing field for the `extrusion` accessor
		 * @type {Extrusion | null}
		 * @ignore
		 * @internal
		 */
		this._extrusion = null;

		/**
		 * How tight this sprite's specular highlight is, or `0` (the default)
		 * for none.
		 *
		 * A normal map tells the light which way each texel FACES, which gives
		 * a sprite shape; this decides whether it also SHINES. The highlight
		 * only appears where a texel happens to reflect a light toward the
		 * screen, so it slides across the surface as the light moves, rather
		 * than the whole sprite merely brightening — the difference between
		 * armour that glints as you walk past and armour that is just lit.
		 *
		 * Low values give a broad sheen (worn metal, wet stone), high values a
		 * tight glint (polished steel, glass). Gated on the exponent exactly
		 * as MTL `Ns` and {@link Mesh#shininess} are, so `0` means "matte"
		 * however bright the scene is, and every existing sprite is unchanged.
		 *
		 * **Needs a `normalMap`**: with no surface directions there is nothing
		 * to reflect, and the sprite stays matte whatever this is set to. The
		 * normal map's ALPHA channel masks it per texel, so one sprite can
		 * have a shiny blade and a matte leather grip; a normal map with no
		 * alpha detail (the usual case) shines uniformly.
		 *
		 * That alpha is a material, not coverage: a matte texel (alpha 0) is
		 * still shaded by the direction in its RGB, which has to reach the
		 * GPU. It does from an image file, and from an `ImageBitmap` made
		 * with `premultiplyAlpha: "none"`. It does not from a canvas (which
		 * stores nothing under an alpha of 0) nor from an `ImageBitmap` made
		 * with the default options (whose directions arrive multiplied by the
		 * mask), nor from a file whose transparent pixels a tool has cleared.
		 *
		 * Needs a GPU renderer (WebGL or WebGPU), as the normal map does: the
		 * Canvas renderer draws the sprite unlit (see {@link Sprite#normalMap}).
		 * @type {number}
		 * @default 0
		 * @see [Normal Map example](https://melonjs.github.io/melonJS/examples/normal-map/) — three orbs across the
		 * exponent's range, on a normal-mapped wall, lit by two moving lights
		 * @example
		 * // a polished blade: the highlight slides across it as a torch
		 * // moves past, instead of the sprite merely brightening
		 * const sword = new Sprite(x, y, {
		 *     image: "sword",
		 *     normalMap: "sword_n",
		 *     shininess: 64,       // a tight, metallic glint
		 * });
		 * @example
		 * // masked per texel: the normal map's ALPHA channel decides where
		 * // the sprite is glossy, so one sprite can be a shiny blade with a
		 * // matte leather grip. 255 = fully reflective, 0 = dead matte.
		 * const nm = document.createElement("canvas");
		 * // ...draw the normals into RGB, the gloss mask into A...
		 * const axe = new Sprite(x, y, {
		 *     image: "axe",
		 *     normalMap: nm,
		 *     shininess: 96,
		 * });
		 * @example
		 * // matte again at runtime
		 * axe.shininess = 0;
		 */
		this.shininess = 0;

		/**
		 * flicker settings
		 * @ignore
		 * @internal
		 */
		this._flicker = {
			isFlickering: false,
			duration: 0,
			callback: null,
			elapsed: 0,
		};

		// set the proper image/texture to use
		if (settings.image instanceof Texture2d && settings.image.isAtlas) {
			this.source = settings.image;
			this.image = this.source.getTexture();
			this.textureAtlas = settings.image;
			// check for defined region
			if (typeof settings.region !== "undefined") {
				// use a texture atlas
				const region = this.source.getRegion(settings.region);
				if (region) {
					// set the sprite region within the texture
					this.setRegion(region);
				} else {
					// throw an error
					throw new Error(
						"Texture - region for " + settings.region + " not found",
					);
				}
			}
		} else {
			// a non-atlas Texture2d (e.g. a procedural NoiseTexture2d) resolves
			// to its baked canvas; an HTMLImageElement/HTMLVideoElement/canvas
			// flows through as-is; a {string} is resolved as a loader key.
			if (settings.image instanceof Texture2d) {
				this.image = settings.image.getTexture();
			} else if (typeof settings.image === "object") {
				this.image = settings.image;
			} else {
				this.image = getImage(settings.image);
			}
			// throw an error if image ends up being null/undefined
			if (!this.image) {
				throw new Error(
					"me.Sprite: '" + settings.image + "' image/texture not found!",
				);
			}

			this.isVideo =
				globalThis.HTMLVideoElement &&
				this.image instanceof globalThis.HTMLVideoElement;

			if (this.isVideo) {
				/** @type {number} */
				const videoW = settings.framewidth || this.image.videoWidth;
				/** @type {number} */
				const videoH = settings.frameheight || this.image.videoHeight;
				settings.framewidth = videoW;
				settings.frameheight = videoH;
				this.current.width = videoW;
				this.current.height = videoH;
				this.width = videoW;
				this.height = videoH;
				// video specific parameter
				this.animationpause = this.image.autoplay !== true;
				if (this.animationpause) {
					this.image.pause();
				}

				/**
				 * pause the video when losing focus
				 * @ignore
				 * @internal
				 */
				this.removeStatePauseListener = on(STATE_PAUSE, () => {
					this.image.pause();
					// a paused game starts nothing: update() asks again once
					// it runs, as it always has
					this._cancelVideoPlay();
				});

				// Keep a video-frame callback pending while this sprite is
				// alive: Chromium parks detached (never-in-DOM) videos on a
				// ~250ms background timer when the page compositor idles
				// (e.g. fullscreen direct scanout) — a pending rVFC forces
				// full-rate frame delivery. The callback also stamps a
				// monotonic frame counter on the element (the same
				// duck-typed `version` convention as NoiseTexture2d) so
				// update()/drawImage only repaint/re-upload when a frame
				// actually arrived. Browsers without rVFC never get the
				// stamp and stay on the legacy repaint-while-playing path.
				/**
				 * @ignore
				 * @internal
				 */
				this._lastVideoFrameVersion = -1;
				/**
				 * a `play()` is in flight, or was refused until a user gesture
				 * @ignore
				 * @internal
				 */
				this._videoPlayPending = false;
				/**
				 * bumped to orphan an in-flight `play()` request
				 * @ignore
				 * @internal
				 */
				this._videoPlayRequest = 0;
				/**
				 * the document listener waiting for that gesture, while armed
				 * @ignore
				 * @internal
				 */
				this._videoGestureListener = undefined;
				if (typeof this.image.requestVideoFrameCallback === "function") {
					this.image.version ??= 0;
					const tick = () => {
						// self-healing bump (never a bare `++`): a sharing
						// sprite's destroy() deletes the stamp, and
						// `undefined++` would poison the counter with NaN
						// (NaN !== NaN → permanently dirty + re-uploading)
						this.image.version = (this.image.version ?? -1) + 1;
						/**
						 * @ignore
						 * @internal
						 */
						this._videoFrameHandle = this.image.requestVideoFrameCallback(tick);
					};
					this._videoFrameHandle = this.image.requestVideoFrameCallback(tick);
				}

				// call the onended when the video has ended
				this.image.onended = () => {
					if (typeof this.onended === "function") {
						// prevent the video from restarting if video.loop is false
						if (!this.image.loop) {
							this.animationpause = true;
						}
						this.onended();
					}
				};
			} else {
				// update the default "current" frame size
				/** @type {number} */
				const frameW = settings.framewidth || this.image.width;
				/** @type {number} */
				const frameH = settings.frameheight || this.image.height;
				settings.framewidth = frameW;
				settings.frameheight = frameH;
				this.current.width = frameW;
				this.current.height = frameH;
				this.width = frameW;
				this.height = frameH;
				this.source = game.renderer.cache.get(
					this.image,
					// forward the RESOLVED anchor into the atlas descriptor —
					// never the caller's raw value (a preset string, or an
					// aliased Vector2d, must not land in the shared cache)
					resolvedAnchor
						? Object.assign({}, settings, { anchorPoint: resolvedAnchor })
						: settings,
				);
				this.textureAtlas = this.source.getAtlas();
			}
		}

		// resolve the optional normal-map paired with this sprite (used by
		// the GPU backends' lit pipeline; Canvas draws the sprite unlit, and
		// says so once when lights are on).
		// When the source is a TextureAtlas, prefer its paired normal-map
		// over an explicit `settings.normalMap` (the atlas drove the layout).
		if (
			settings.image instanceof Texture2d &&
			settings.image.isAtlas &&
			typeof settings.image.getNormalTexture === "function"
		) {
			const fromAtlas = settings.image.getNormalTexture();
			if (fromAtlas) {
				this.normalMap = fromAtlas;
			}
		}
		if (
			this.normalMap === null &&
			typeof settings.normalMap !== "undefined" &&
			settings.normalMap !== null
		) {
			// strings are loader keys — resolve through getImage first.
			// Anything else flows straight to the setter, which validates
			// image-like shape and throws TypeError for invalid types
			// (boolean, number, function, etc.).
			if (typeof settings.normalMap === "string") {
				const resolved = getImage(settings.normalMap);
				if (!resolved) {
					throw new Error(
						"me.Sprite: '" +
							settings.normalMap +
							"' normal map image not found!",
					);
				}
				this.normalMap = resolved;
			} else {
				this.normalMap = settings.normalMap;
			}
		}

		/**
		 * Declarative, adapter-portable body definition. Assigned here so the
		 * portable path is reachable from the constructor like everything else;
		 * it is consumed when this renderable is added to a container, which is
		 * also where a `shapes` naming a loaded JSON asset is resolved.
		 * @see Renderable#bodyDef
		 */
		if (typeof settings.bodyDef !== "undefined") {
			this.bodyDef = settings.bodyDef;
		}

		// the specular exponent belongs with the map it depends on — it does
		// nothing without one (see Sprite#shininess)
		if (typeof settings.shininess === "number") {
			this.shininess = settings.shininess;
		}

		if (typeof settings.extrusion === "object") {
			this.extrusion = settings.extrusion;
		}

		// store/reset the current atlas information if specified
		if (typeof settings.atlas !== "undefined") {
			this.textureAtlas = settings.atlas;
			this.atlasIndices = settings.atlasIndices;
		}

		// apply flip flags if specified
		if (typeof settings.flipX !== "undefined") {
			this.flipX(!!settings.flipX);
		}
		if (typeof settings.flipY !== "undefined") {
			this.flipY(!!settings.flipY);
		}

		// set the default rotation angle is defined in the settings
		// * WARNING: rotating sprites decreases performance with Canvas Renderer
		if (typeof settings.rotation !== "undefined") {
			this.rotate(settings.rotation);
		}

		// update anchorPoint (resolved once at the top of the constructor)
		if (resolvedAnchor) {
			this.anchorPoint.set(resolvedAnchor.x, resolvedAnchor.y);
		}

		if (typeof settings.tint !== "undefined") {
			if (settings.tint instanceof Color) {
				this.tint.copy(settings.tint);
			} else {
				// string (#RGB, #ARGB, #RRGGBB, #AARRGGBB)
				this.tint.parseCSS(settings.tint);
			}
		}

		// set the sprite name if specified
		if (typeof settings.name === "string") {
			this.name = settings.name;
		}

		// displaying order
		if (typeof settings.z !== "undefined") {
			this.pos.z = settings.z;
		}

		// add predefined animations if defined (e.g. aseprite)
		if (typeof settings.anims !== "undefined") {
			for (const anim in settings.anims) {
				this.addAnimation(
					settings.anims[anim].name,
					settings.anims[anim].index,
					settings.anims[anim].speed,
				);
			}
		}

		// addAnimation will return 0 if no texture atlas is defined
		if (!this.isVideo && this.addAnimation("default", null) !== 0) {
			// set as default
			this.setCurrentAnimation("default");
		}
	}

	/**
	 * defined animations, keyed by id (see {@link Sprite#addAnimation}).
	 * @type {object}
	 */
	get anim() {
		return this._frameAnim.anim;
	}

	/**
	 * current frame information (name / index / texture offset & size / trim).
	 * @type {object}
	 */
	get current() {
		return this._frameAnim.current;
	}

	/**
	 * elapsed time within the current animation frame, in milliseconds.
	 * @type {number}
	 */
	get dt() {
		return this._frameAnim.dt;
	}
	set dt(value) {
		this._frameAnim.dt = value;
	}

	/**
	 * animation cycling speed (delay between frames in ms).
	 * @type {number}
	 * @default 100
	 */
	get animationspeed() {
		return this._frameAnim.animationspeed;
	}
	set animationspeed(value) {
		this._frameAnim.animationspeed = value;
	}

	/**
	 * pause the frame animation, freezing the current frame.
	 * @type {boolean}
	 * @default false
	 */
	get animationpause() {
		return this._frameAnim.animationpause;
	}
	set animationpause(value) {
		this._frameAnim.animationpause = value;
	}

	/**
	 * The optional normal-map image paired with this sprite's color
	 * texture (SpriteIlluminator workflow). When set, the GPU backends'
	 * lit pipeline samples this texture for per-pixel lighting using
	 * `Stage._activeLights`. `null` when unlit.
	 * Setting any non-image value (or anything without numeric
	 * `width`/`height`) throws — assign `null` to clear. So does a video
	 * element: a normal map is uploaded to the GPU once, and a video would
	 * stay on its first frame. A sprite whose animation changes pose takes
	 * its normals from one static atlas laid out like the color one.
	 *
	 * The alpha of a normal map is the mask of the sprite's
	 * {@link Sprite#shininess}, and the RGB under a low alpha still shades
	 * the sprite: see there for the sources that keep it.
	 *
	 * Lit on the GPU renderers, WebGL and WebGPU. The Canvas renderer cannot
	 * light a sprite per pixel: the sprite is drawn there as it would be
	 * with no normal map, and the first one drawn while lights are on logs
	 * a console warning, once. `Light2d` glows and the stage's ambient light
	 * still draw. For a presentation of your own on Canvas, test
	 * `renderer.shaderLanguage === null`.
	 * @type {HTMLImageElement|HTMLCanvasElement|OffscreenCanvas|ImageBitmap|null}
	 * @see {@link Sprite#shininess} to add a specular highlight on top
	 * @see [Normal Map example](https://melonjs.github.io/melonJS/examples/normal-map/)
	 * @see [SpriteIlluminator example](https://melonjs.github.io/melonJS/examples/sprite-illuminator/)
	 * @example
	 * // the sidecar pattern: one `_n` image beside each diffuse image
	 * await loader.preload([
	 *     { name: "hero",   type: "image", src: "data/img/hero.png" },
	 *     { name: "hero_n", type: "image", src: "data/img/hero_n.png" },
	 * ]);
	 * const hero = new Sprite(x, y, { image: "hero", normalMap: "hero_n" });
	 *
	 * // ...or assigned later, from any image-like source
	 * hero.normalMap = loader.getImage("hero_n");
	 *
	 * // an atlas can carry one for every region it packs, which a Sprite
	 * // built from that atlas picks up in preference to its own setting
	 * const atlas = new TextureAtlas(json, image, { normalMap });
	 */
	get normalMap() {
		return this._normalMap;
	}
	set normalMap(value) {
		if (value === null || value === undefined) {
			this._normalMap = null;
			return;
		}
		// a Texture2d asset (e.g. a procedural NoiseTexture2d) resolves to its
		// baked canvas, so it can be assigned directly like the `image` slot.
		if (value instanceof Texture2d) {
			value = value.getTexture();
		}
		if (
			typeof value !== "object" ||
			typeof value.width !== "number" ||
			typeof value.height !== "number"
		) {
			throw new TypeError(
				"Sprite.normalMap must be null or an image-like object with numeric width/height " +
					"(HTMLImageElement, HTMLCanvasElement, OffscreenCanvas, ImageBitmap)",
			);
		}
		// Explicitly reject HTMLVideoElement — it duck-types past the
		// width/height check, but the lit pipeline caches the GL texture
		// per image reference and never re-uploads. A video as a normal
		// map would silently freeze on frame 0; better a loud TypeError
		// at assignment time than a confusing visual bug at runtime.
		if (typeof value.videoWidth === "number") {
			throw new TypeError(
				"Sprite.normalMap does not support HTMLVideoElement (the lit pipeline caches the texture per image reference and would freeze on frame 0)",
			);
		}
		this._normalMap = value;
	}

	/**
	 * return the flickering state of the object
	 * @returns {boolean}
	 */
	isFlickering() {
		return this._flicker.isFlickering;
	}

	/**
	 * Play an animation, or resume the current animation / video. A shorthand:
	 * call with an animation id to switch to (and start) it, or with no argument
	 * to resume after {@link Sprite#pause}. Always clears the paused state. The
	 * options mirror {@link Sprite#setCurrentAnimation} and the 3D
	 * {@link GLTFModel#play}, so 2D and 3D animation share one API.
	 * @param {string} [name] - animation id to play; omit to just resume
	 * @param {string|Function|object} [options] - loop / chain / completion behavior (see {@link Sprite#setCurrentAnimation})
	 * @returns {Sprite} Reference to this object for method chaining
	 * @example
	 * sprite.play("walk");                  // switch to + play "walk"
	 * sprite.play("die", { loop: false });  // play once, hold the last frame
	 * sprite.pause();
	 * sprite.play();                        // resume
	 */
	play(name, options) {
		this.animationpause = false;
		// `name` only applies to frame animations; a video sprite just resumes
		if (name !== undefined && !this.isVideo) {
			this.setCurrentAnimation(name, options);
		}
		return this;
	}

	/**
	 * Pause the current animation or video, freezing the current frame. Resume
	 * with {@link Sprite#play}.
	 * @returns {Sprite} Reference to this object for method chaining
	 */
	pause() {
		this.animationpause = true;
		return this;
	}

	/**
	 * Stop the current animation or video and reset it to the first frame
	 * (paused). (Use {@link Sprite#pause} instead to freeze in place.)
	 * @returns {Sprite} Reference to this object for method chaining
	 */
	stop() {
		this.animationpause = true;
		if (this.isVideo) {
			// clear the frame-anim timer/hold flags too (parity with the legacy
			// unconditional reset), then rewind the video
			this._frameAnim.resetTimer();
			this.image.pause();
			this.image.currentTime = 0;
		} else {
			// rewind the frame animation to its first frame
			this._frameAnim.rewind();
		}
		return this;
	}

	/**
	 * make the object flicker
	 * @param {number} duration - expressed in milliseconds
	 * @param {Function} [callback] - Function to call when flickering ends,
	 * with `this` set to the sprite. The flicker has already stopped when it
	 * runs, so the callback can start another one.
	 * @returns {Sprite} Reference to this object for method chaining
	 * @example
	 * // make the object flicker for 1 second
	 * // and then remove it
	 * this.flicker(1000, function () {
	 *     this.ancestor.removeChild(this);
	 * });
	 */
	flicker(duration, callback = undefined) {
		this._flicker.duration = duration;
		if (this._flicker.duration <= 0) {
			this._flicker.isFlickering = false;
			this._flicker.callback = undefined;
			this._flicker.elapsed = 0;
		} else {
			this._flicker.callback = callback;
			this._flicker.elapsed = 0;
			this._flicker.isFlickering = true;
		}
		return this;
	}

	/**
	 * add an animation <br>
	 * For fixed-sized cell sprite sheet, the index list must follow the
	 * logic as per the following example :<br>
	 * <img src="images/spritesheet_grid.png"/>
	 * @param {string} name - animation id
	 * @param {number[]|string[]|object[]} index - list of sprite index or name defining the animation. Can also use objects to specify delay for each frame, see below
	 * @param {number} [animationspeed] - cycling speed for animation in ms
	 * @returns {number} frame amount of frame added to the animation (delay between each frame).
	 * @see Sprite#animationspeed
	 * @example
	 * // walking animation
	 * this.addAnimation("walk", [ 0, 1, 2, 3, 4, 5 ]);
	 * // standing animation
	 * this.addAnimation("stand", [ 11, 12 ]);
	 * // eating animation
	 * this.addAnimation("eat", [ 6, 6 ]);
	 * // rolling animation
	 * this.addAnimation("roll", [ 7, 8, 9, 10 ]);
	 * // slower animation
	 * this.addAnimation("roll", [ 7, 8, 9, 10 ], 200);
	 * // or get more specific with delay for each frame. Good solution instead of repeating:
	 * this.addAnimation("turn", [{ name: 0, delay: 200 }, { name: 1, delay: 100 }])
	 * // can do this with atlas values as well:
	 * this.addAnimation("turn", [{ name: "turnone", delay: 200 }, { name: "turntwo", delay: 100 }])
	 * // define a dying animation that stop on the last frame
	 * this.addAnimation("die", [{ name: 3, delay: 200 }, { name: 4, delay: 100 }, { name: 5, delay: Infinity }])
	 * // set the standing animation as default
	 * this.setCurrentAnimation("stand");
	 */
	addAnimation(name, index, animationspeed) {
		return this._frameAnim.addAnimation(name, index, animationspeed);
	}

	/**
	 * set the current animation, and reset the frame to zero. Selecting the
	 * animation that is already current is a no-op unless it had completed.
	 * A one-frame animation played once (`loop: false`, `next`, or a callback
	 * returning `false`) completes after its frame delay, like any other; a
	 * looping one-frame animation does not step and never fires its per-cycle
	 * `onComplete`.
	 * @param {string} name - animation id
	 * @param {string|Function|object} [resetAnim] - animation id to switch to when complete, a callback, or an options object (`{ loop, next, speed, onComplete, onFrame }`)
	 * @param {boolean} [preserve_dt=false] - if false will reset the elapsed time counter since last frame
	 * @returns {Sprite} Reference to this object for method chaining
	 * @example
	 * // set "walk" animation
	 * this.setCurrentAnimation("walk");
	 *
	 * // calling it every frame is fine: selecting the animation that is
	 * // already playing does nothing, so it is never restarted
	 * this.setCurrentAnimation(moving ? "walk" : "stand");
	 *
	 * // a footstep on the frames where a foot touches the ground
	 * this.setCurrentAnimation("walk", {
	 *     onFrame: (frame) => {
	 *         if (frame === 3 || frame === 8) {
	 *             audio.play("step");
	 *         }
	 *     },
	 * });
	 *
	 * // pick something up, then stand still
	 * this.setCurrentAnimation("pickup", { next: "stand", onComplete: () => this.take() });
	 *
	 * // set "eat" animation, and switch to "walk" when complete
	 * this.setCurrentAnimation("eat", "walk");
	 *
	 * // set "die" animation, and remove the object when finished
	 * this.setCurrentAnimation("die", () => {
	 *    world.removeChild(this);
	 *    return false; // do not reset to first frame
	 * });
	 *
	 * // set "attack" animation, and pause for a short duration
	 * this.setCurrentAnimation("attack", () => {
	 *    this.animationpause = true;
	 *
	 *    // back to "standing" animation after 1 second
	 *    setTimeout(() => {
	 *        this.animationpause = false;
	 *        this.setCurrentAnimation("standing");
	 *    }, 1000);
	 *
	 *    return false; // do not reset to first frame
	 * });
	 */
	setCurrentAnimation(name, resetAnim, preserve_dt = false) {
		this._frameAnim.setCurrentAnimation(name, resetAnim, preserve_dt);
		return this;
	}

	/**
	 * reverse the given or current animation if none is specified
	 * @param {string} [name] - animation id
	 * @returns {Sprite} Reference to this object for method chaining
	 * @see Sprite#animationspeed
	 */
	reverseAnimation(name) {
		this._frameAnim.reverseAnimation(name);
		// reversing doesn't re-apply a frame, so mark dirty here (the host owns
		// its dirty flag)
		this.isDirty = true;
		return this;
	}

	/**
	 * return true if the specified animation is the current one.
	 * @param {string} name - animation id
	 * @returns {boolean}
	 * @example
	 * if (!this.isCurrentAnimation("walk")) {
	 *     // do something funny...
	 * }
	 */
	isCurrentAnimation(name) {
		return this._frameAnim.isCurrentAnimation(name);
	}

	/**
	 * the names of every animation defined on this sprite (via
	 * {@link Sprite#addAnimation}).
	 * @returns {string[]} the defined animation names
	 * @example
	 * sprite.addAnimation("walk", [0, 1, 2, 3]);
	 * sprite.addAnimation("idle", [4, 5]);
	 * sprite.getAnimationNames(); // ["walk", "idle"]
	 */
	getAnimationNames() {
		return this._frameAnim.getAnimationNames();
	}

	/**
	 * change the current texture atlas region for this sprite
	 * @see Texture.getRegion
	 * @param {object} region - typically returned through me.Texture.getRegion()
	 * @returns {Sprite} Reference to this object for method chaining
	 * @example
	 * // change the sprite to "shadedDark13.png";
	 * mySprite.setRegion(mytexture.getRegion("shadedDark13.png"));
	 */
	setRegion(region) {
		this._frameAnim.setRegion(region);
		return this;
	}

	/**
	 * Apply the current frame's texture region to this sprite's geometry: swap
	 * the source sub-texture, then resolve size / anchor (honoring trimming).
	 * Invoked by the shared {@link FrameAnimation} engine via `setRegion`.
	 * @param {object} region - the texture region object
	 * @ignore
	 * @internal
	 */
	_applyFrame(region) {
		// set the source texture for the given region
		this.image = this.source.getTexture(region);

		if (region.trimmed && region.sourceSize) {
			// use the original untrimmed size for stable bounds across trimmed frames
			this.width = region.sourceSize.w;
			this.height = region.sourceSize.h;
			// recover the original pivot relative to sourceSize for stable anchor
			if (region.anchorPoint) {
				const pivotX =
					(region.trim.x + region.width * region.anchorPoint.x) / this.width;
				const pivotY =
					(region.trim.y + region.height * region.anchorPoint.y) / this.height;
				this.anchorPoint.setMuted(
					this._flip.x ? 1 - pivotX : pivotX,
					this._flip.y ? 1 - pivotY : pivotY,
				);
			}
		} else {
			this.width = region.width;
			this.height = region.height;
			if (region.anchorPoint) {
				this.anchorPoint.setMuted(
					this._flip.x && region.trimmed === true
						? 1 - region.anchorPoint.x
						: region.anchorPoint.x,
					this._flip.y && region.trimmed === true
						? 1 - region.anchorPoint.y
						: region.anchorPoint.y,
				);
			}
		}

		// update the sprite bounding box
		this.updateBounds();
		// the frame changed → this sprite needs a redraw (the host owns its
		// dirty flag; the FrameAnimation engine never sets it)
		this.isDirty = true;
	}

	/**
	 * force the current animation frame index.
	 * @param {number} [index=0] - animation frame index
	 * @returns {Sprite} Reference to this object for method chaining
	 * @example
	 * // reset the current animation to the first frame
	 * this.setAnimationFrame();
	 */
	setAnimationFrame(index = 0) {
		this._frameAnim.setAnimationFrame(index);
		return this;
	}

	/**
	 * return the current animation frame index.
	 * @returns {number} current animation frame index
	 */
	getCurrentAnimationFrame() {
		return this._frameAnim.getCurrentAnimationFrame();
	}

	/**
	 * Returns the frame object by the index.
	 * @ignore
	 * @internal
	 * @param {number} id - the frame id
	 * @returns {number} if using number indices. Returns {object} containing frame data if using texture atlas
	 */
	getAnimationFrameObjectByIndex(id) {
		return this._frameAnim.getAnimationFrameObjectByIndex(id);
	}

	/**
	 * update function. <br>
	 * automatically called by the game manager {@link game}
	 * @param {number} dt - time since the last update in milliseconds.
	 * @returns {boolean} true if the Sprite is dirty
	 */
	update(dt) {
		// play/pause video if necessary
		if (this.isVideo) {
			if (this.animationpause) {
				this.image.pause();
			} else if (this.image.paused && this._videoPlayPending !== true) {
				this._playVideo();
			}
			// set-only (never assign false — that would stomp a dirty flag
			// set earlier in the tick, e.g. by a tween on a paused sprite)
			if (this.image.version === undefined) {
				// no rVFC tracking (old browsers): repaint while playing
				if (!this.image.paused) {
					this.isDirty = true;
				}
			} else if (this.image.version !== this._lastVideoFrameVersion) {
				// a new frame was presented since we last looked; deliberately
				// not gated on `paused` so a seek while paused (stop() rewind)
				// still repaints with the presented frame
				this._lastVideoFrameVersion = this.image.version;
				this.isDirty = true;
			}
		} else {
			// advance the shared frame-animation engine; a frame change marks this
			// sprite dirty via `_applyFrame` (the engine owns no dirty flag)
			this._frameAnim.update(dt);
		}

		//update the "flickering" state if necessary
		if (this._flicker.isFlickering) {
			this._flicker.elapsed += dt;
			if (this._flicker.elapsed >= this._flicker.duration) {
				// stop first, then call back: a callback that starts a new
				// flicker must not be cancelled the moment it returns, and it
				// runs as a method of this sprite (as `flicker` documents),
				// not of the internal settings object it is stored on
				const callback = this._flicker.callback;
				this.flicker(-1);
				if (typeof callback === "function") {
					callback.call(this);
				}
			}
			this.isDirty = true;
		}

		// `isDirty` is the single source of truth — sub-updates above set it,
		// `Renderable.update` returns it
		return super.update(dt);
	}

	/**
	 * Prepare the rendering context before drawing this sprite (automatically called by melonJS).
	 * Extends `Renderable.preDraw` to publish this sprite's `normalMap` (if any)
	 * on the renderer so the WebGL lit pipeline can pair it with the next
	 * `drawImage` call. Cleared back in `postDraw`.
	 * @param {Renderer} renderer - a renderer instance
	 */
	preDraw(renderer) {
		super.preDraw(renderer);
		// Route through the renderer's normal-map state slot — kept off
		// the public `drawImage` signature so material features can be
		// added without disturbing the API. The WebGL batcher reads
		// `currentNormalMap` from the renderer; Canvas ignores it.
		if (this._normalMap !== null) {
			renderer.currentNormalMap = this._normalMap;
			// travels with the map, because it is meaningless without one:
			// no surface directions, nothing to reflect
			renderer.currentShininess = this.shininess;
		}
	}

	/**
	 * restore the rendering context after drawing this sprite (automatically called by melonJS).
	 * @param {Renderer} renderer - a renderer instance
	 */
	postDraw(renderer) {
		// Clear the slot so a subsequent un-lit sprite isn't accidentally lit.
		if (this._normalMap !== null) {
			renderer.currentNormalMap = null;
			renderer.currentShininess = 0;
		}
		super.postDraw(renderer);
	}

	/**
	 * Gives the sprite a height, for a game seen from above under a camera
	 * that leans back ({@link Camera2d#pitch}): a picture taken from above
	 * then has sides, a top that stands over the ground, and a shadow, and
	 * leans the right way as the view moves and turns. A tree, a wall, a
	 * tent, a car. `null`, the default, leaves it lying on the ground.
	 *
	 * The picture is drawn a few times, each a little higher than the one
	 * before, so its sides take the colours of its edges ("sprite
	 * stacking"). `height` is how tall it is, in world units, and
	 * `elevation` how far above the ground its bottom is; `taper` narrows it
	 * toward the top, 1 to a point, `shade` darkens its sides, and `layers`
	 * says how many times it is drawn, one every 3 units by default. Its
	 * shadow falls by `shadowOffset` for each unit of height, the same way
	 * whichever way the sprite or the view turns; `shadowOpacity: 0` for
	 * none.
	 *
	 * Set it to an object of settings; read back, it has them all, and each
	 * can be changed or tweened on its own. The sprite's bounds, its body and
	 * the pointer stay with its picture on the ground, and so does its place
	 * in the drawing order: what stands nearer the bottom of the screen
	 * should be drawn after what is behind it, which a world sorted on `"y"`
	 * does ({@link Container#sortOn}). Under a camera that does not lean, it
	 * stands away from the middle of the view. A floating sprite, or one under
	 * a `Camera3d`, is drawn flat.
	 * @type {Extrusion | null}
	 * @default null
	 * @since 20.24.0
	 * @example
	 * const tent = new Sprite(x, y, {
	 *     image: "tent",
	 *     extrusion: { height: 40, taper: 0.8 },
	 * });
	 * // a car that jumps: its shadow stays on the ground
	 * car.extrusion = { height: 14 };
	 * new Tween(car.extrusion).to({ elevation: 60 }).yoyo(true).repeat(1).start();
	 */
	get extrusion() {
		return this._extrusion;
	}

	/** @param {Extrusion | ExtrusionSettings | null} value */
	set extrusion(value) {
		this._extrusion = value === null ? null : new Extrusion(value);
		this.isDirty = true;
	}

	/**
	 * draw this sprite (automatically called by melonJS)
	 * @param {Renderer} renderer - a renderer instance
	 * @param {Camera2d} [viewport] - the camera it is drawn for
	 */
	draw(renderer, viewport) {
		// do nothing if we are flickering (time-based, frame-rate independent)
		if (
			this._flicker.isFlickering &&
			Math.floor(this._flicker.elapsed / FLICKER_INTERVAL_MS) % 2 !== 0
		) {
			return;
		}
		if (this._extrusion !== null) {
			const eye = viewport?._eye;
			if (eye != null && !this.isFloating) {
				this._extrusion.draw(this, renderer, eye);
				return;
			}
		}
		this.drawFrame(renderer, this.pos.x, this.pos.y);
	}

	/**
	 * Draw the current frame with its top left corner at (`x`, `y`): the
	 * atlas region, trimmed or stored turned, put back as the frame is meant
	 * to look. `target` is the renderer, or anything with the same
	 * `translate`, `rotate` and `drawImage`, such as a 2D canvas context (a
	 * mask transition draws the frame into one to take its silhouette).
	 * @ignore
	 * @param {Renderer|CanvasRenderingContext2D} target - where to draw
	 * @param {number} x - the left of the frame
	 * @param {number} y - the top of the frame
	 */
	drawFrame(target, x, y) {
		// the frame to draw
		const frame = this.current;

		let xpos = x;
		let ypos = y;

		let w = frame.width;
		let h = frame.height;

		// frame offset in the texture/atlas
		const frame_offset = frame.offset;
		const g_offset = this.offset;

		// remove image's TexturePacker/ShoeBox rotation
		if (frame.angle !== 0) {
			// turned back about the frame's own corner, wherever that is: the
			// rest is then laid out from (0, 0)
			target.translate(xpos, ypos);
			target.rotate(frame.angle);
			xpos = -h;
			ypos = 0;
			w = frame.height;
			h = frame.width;
			// apply trim in rotated space: (tx, ty) → (-ty, tx) for -π/2
			if (frame.trim) {
				xpos -= frame.trim.y;
				ypos += frame.trim.x;
			}
		} else if (frame.trim) {
			// apply trim offset for non-rotated trimmed sprites
			xpos += frame.trim.x;
			ypos += frame.trim.y;
		}

		target.drawImage(
			this.image,
			g_offset.x + frame_offset.x, // sx
			g_offset.y + frame_offset.y, // sy
			w,
			h, // sw,sh
			xpos,
			ypos, // dx,dy
			w,
			h, // dw,dh
		);
	}

	/**
	 * Start the video and handle the browser's answer. Before the user has
	 * interacted with the page, browsers refuse playback: calling `play()`
	 * again on every frame only logged an uncaught error per frame, so a
	 * refusal now waits for the next gesture instead. Any other failure
	 * (e.g. a `pause()` interrupting the request) retries on the next frame.
	 * @ignore
	 * @internal
	 */
	_playVideo() {
		const request = ++this._videoPlayRequest;
		this._videoPlayPending = true;
		// `Promise.resolve`: browsers before the promise-returning `play()`
		// return undefined
		Promise.resolve(this.image.play()).then(
			() => {
				this._videoPlayPending = false;
			},
			(error) => {
				if (request !== this._videoPlayRequest) {
					// orphaned by a pause or destroy() while it was pending
					return;
				}
				if (error?.name === "NotAllowedError") {
					this._awaitVideoGesture();
				} else {
					this._videoPlayPending = false;
				}
			},
		);
	}

	/**
	 * Wait for the next user gesture and start the video from inside its
	 * handler, the moment a browser that refused playback allows it.
	 * @ignore
	 * @internal
	 */
	_awaitVideoGesture() {
		if (this._videoGestureListener !== undefined) {
			return;
		}
		this._videoGestureListener = () => {
			this._removeVideoGestureListener();
			this._videoPlayPending = false;
			if (this.animationpause !== true && this.image.paused) {
				this._playVideo();
			}
		};
		for (const type of VIDEO_GESTURES) {
			globalThis.document.addEventListener(
				type,
				this._videoGestureListener,
				true,
			);
		}
	}

	/**
	 * Drop a pending `play()` request and stop waiting for a gesture.
	 * @ignore
	 * @internal
	 */
	_cancelVideoPlay() {
		this._videoPlayRequest++;
		this._videoPlayPending = false;
		this._removeVideoGestureListener();
	}

	/**
	 * @ignore
	 * @internal
	 */
	_removeVideoGestureListener() {
		if (this._videoGestureListener === undefined) {
			return;
		}
		for (const type of VIDEO_GESTURES) {
			globalThis.document.removeEventListener(
				type,
				this._videoGestureListener,
				true,
			);
		}
		this._videoGestureListener = undefined;
	}

	/**
	 * Destroy function<br>
	 * @ignore
	 * @internal
	 */
	destroy() {
		// release the engine's pooled `current.offset`
		this._frameAnim.destroy();
		vector2dPool.release(this.offset);
		this.offset = undefined;
		if (this.isVideo) {
			this.removeStatePauseListener();
			this._cancelVideoPlay();
			if (typeof this._videoFrameHandle !== "undefined") {
				this.image.cancelVideoFrameCallback(this._videoFrameHandle);
				// drop the frame-counter stamp so a later non-Sprite consumer
				// (manual renderer.drawImage) gets the legacy per-frame upload
				// path back; a still-alive sprite sharing this element simply
				// re-stamps on its next presented frame
				delete this.image.version;
			}
			this.image.onended = undefined;
			this.image.pause();
			this.image.currentTime = 0;
		}
		this.image = undefined;
		// drop the normal-map reference too — same precedent as `image`,
		// avoids holding a (possibly large) paired image alive after the
		// sprite is gone
		this._normalMap = null;
		super.destroy();
	}
}
