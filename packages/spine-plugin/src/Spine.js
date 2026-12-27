import * as spineCanvas from "@esotericsoftware/spine-canvas";
import {
	MeshAttachment,
	Physics,
	Skeleton,
	Vector2,
} from "@esotericsoftware/spine-core";
import * as spineWebGL from "@esotericsoftware/spine-webgl";
import { Camera3d, Matrix3d, plugin, Renderable, Vector3d } from "melonjs";
import { getSpineBatcher } from "./batcher.js";
import { drawDebug } from "./debug.js";
import { drawOutsideTheEngine, getManagedContext } from "./glContext.js";
import SkeletonRenderer from "./SkeletonRenderer.js";
import SpineMeshes from "./SpineMeshes.js";
import { SpinePlugin } from "./SpinePlugin.js";

/**
 * additional import for TypeScript
 * @import { Bone, Slot, TrackEntry } from "@esotericsoftware/spine-core";
 * @import { Bounds, Camera2d, CanvasRenderer, Frustum, Quaternion, WebGLRenderer, WebGPURenderer } from "melonjs";
 */

// the model-view-projection of Spine's debug renderer, reused every frame
const debugMVP = new Matrix3d();

// the axes of a billboard and the transforms that turn it, reused by every
// draw (one runs at a time)
const billboardRight = new Vector3d();
const billboardDown = new Vector3d();
const billboardNormal = new Vector3d();
const billboardTurn = new Matrix3d();
const billboardInverse = new Matrix3d();
const billboardTransform = new Matrix3d();

// the renderer's transform before an object's own, which its ground shadow is
// drawn with, and the one it has as it draws
const parentTransform = new Matrix3d();
const ownTransform = new Matrix3d();

// Spine 4.3 ships an official Y-down switch — every Spine integration that
// targets a Y-down coordinate system does this.
// melonJS is Y-down, so flip Spine globally once and let the runtime handle
// gravity inversion, world-transform Y-direction, and scaleY semantics.
Skeleton.yDown = true;

// a temporary array used for skeleton.getBounds();
const tempArray = [];

/**
 * How far from an object's position a point of its plane is drawn.
 * @param {ArrayLike<number>} m - the values of the object's transform
 * @param {number} x - the point, from the position
 * @param {number} y - the point, from the position
 * @returns {number} the distance
 * @ignore
 */
function reach(m, x, y) {
	return Math.hypot(
		m[0] * x + m[4] * y + m[12],
		m[1] * x + m[5] * y + m[13],
		m[2] * x + m[6] * y + m[14],
	);
}

/**
 * Union of the five concrete constraint classes Spine 4.3 exposes via
 * `skeleton.constraints` — returned by {@link Spine.findConstraint}.
 * Narrow with `instanceof` against the corresponding re-export
 * (`Slider`, `IkConstraint`, etc. from this plugin or
 * `@esotericsoftware/spine-core`).
 * @typedef {import("@esotericsoftware/spine-core").Slider
 *   | import("@esotericsoftware/spine-core").IkConstraint
 *   | import("@esotericsoftware/spine-core").TransformConstraint
 *   | import("@esotericsoftware/spine-core").PathConstraint
 *   | import("@esotericsoftware/spine-core").PhysicsConstraint
 * } SpineConstraint
 */

/**
 * @classdesc
 * A renderable object to render Spine animated skeleton.
 * @augments Renderable
 */
export default class Spine extends Renderable {
	runtime;
	skeleton;
	plugin;
	animationState;
	skeletonRenderer;
	root;
	boneOffset;
	boneSize;
	isSpineFlipped = {
		x: false,
		y: false,
	};

	/**
	 * Stores settings and other state for the playback of the current animation (if any).
	 * @type {TrackEntry}
	 * @see http://en.esotericsoftware.com/spine-api-reference#TrackEntry
	 * @see setAnimation
	 * @default undefined
	 * @example
	 * // set a default animation to "run"
	 * this.setAnimation(0, "run", true);
	 * ...
	 * ...
	 * // pause the animation
	 * this.currentTrack.timeScale = 0;
	 * ...
	 * ...
	 * // resume the animation
	 * this.currentTrack.timeScale = 1;
	 */
	currentTrack;

	/**
	 * @param {number} x - the x coordinates of the Spine object
	 * @param {number} y - the y coordinates of the Spine object
	 * @param {object} settings - Configuration parameters for the Spine object
	 * @param {string} [settings.atlasFile] - the name of the atlasFile to be used to create this spine animation
	 * @param {string} [settings.jsonFile] - the name of the jsonFile to be used to create this spine animation
	 * @param {number} [settings.mixTime = 0.2] - the default mix duration to use when no mix duration has been defined between two animations.
	 * @param {number} [settings.z] - the depth of the object, when it is not given to `addChild`
	 * @param {boolean|string} [settings.billboard=false] - billboard mode under a `Camera3d`: `false` (a flat skeleton in its XY plane), `true` / `"cylindrical"` (faces the camera and stays upright) or `"spherical"` (faces the camera on all axes). See {@link Spine#billboard}.
	 * @param {boolean} [settings.castGroundShadow] - under a `Camera3d`, whether a soft shadow lies on the ground under the skeleton. Omit to follow the application's `castGroundShadow` setting.
	 * @param {number} [settings.shadowGroundY] - the world Y of the floor that shadow lands on. Omit and it is at the lowest point of the skeleton. See {@link Spine#shadowGroundY}.
	 * @param {number} [settings.shadowOpacity=0.45] - the opacity of the ground shadow
	 * @param {number} [settings.shadowScale=1] - how large the ground shadow is
	 * @example
	 * import Spine, { SpinePlugin } from '@melonjs/spine-plugin';
	 * import * as me from 'melonjs';
	 *
	 * // register the plugin
	 * me.plugin.register(SpinePlugin);
	 *
	 * // prepare/declare assets for the preloader
	 * const DataManifest = [
	 *     {
	 *         "name": "alien-ess.json",
	 *         "type": "spine",
	 *         "src": "data/spine/alien-ess.json"
	 *     },
	 *     {
	 *         "name": "alien.atlas",
	 *         "type": "spine",
	 *         "src": "data/spine/alien.atlas"
	 *     },
	 * ]
	 *
	 * // create a new Spine Renderable
	 * let spineAlien = new Spine(100, 100, {atlasFile: "alien.atlas", jsonFile: "alien-ess.json"});
	 *
	 * // set default animation
	 * spineAlien.setAnimation(0, "death", true);
	 *
	 * // add it to the game world
	 * me.game.world.addChild(spineAlien);
	 */
	constructor(x, y, settings) {
		super(x, y, settings.width, settings.height);

		// ensure plugin was properly registered
		this.plugin = plugin.get(SpinePlugin);
		if (typeof this.plugin === "undefined") {
			throw new Error(
				"Spine plugin: plugin needs to be registered first using plugin.register",
			);
		}
		const renderer = this.plugin.app.renderer;

		// Branch on the renderer IDENTITY (`renderer.type`), not a capability
		// flag: each branch consumes that backend's concrete machinery — the
		// WebGL one compiles through `renderer.gl` and a managed context on
		// the canvas, the WebGPU one records through the device and texture
		// store — so "which backend is this" is the true requirement, and
		// what the engine's own backend-detection convention (#1491) names.
		/** @ignore */
		this.isWebGL = renderer.type === "WebGL2";
		/** @ignore */
		this.isWebGPU = renderer.type === "WebGPU";
		/**
		 * whether the debug outlines are drawn, see debugRendering
		 * @ignore
		 */
		this.debugOutlines = false;

		if (this.isWebGL) {
			this.runtime = spineWebGL;
			// the shared canvas-backed managed context, so all spine GL
			// resources self-restore after a WebGL context loss
			const glContext = getManagedContext(renderer.getCanvas());
			this.spineBatcher = getSpineBatcher(renderer);

			// spine skeleton renderer
			this.skeletonRenderer = new this.runtime.SkeletonRenderer(
				glContext,
				true,
			);
		} else if (this.isWebGPU) {
			// the canvas runtime supplies the image-backed asset classes
			// (same identity the AssetManager loads with on this backend);
			// rendering goes through the two-color WebGPU batcher instead
			// of a skeleton renderer
			this.runtime = spineCanvas;
			this.spineBatcher = getSpineBatcher(renderer);
		} else {
			this.runtime = spineCanvas;
			this.skeletonRenderer = new SkeletonRenderer(this.runtime);
		}

		// force anchorPoint to 0,0
		this.anchorPoint.set(0, 0);

		// displaying order
		if (typeof settings.z !== "undefined") {
			this.pos.z = settings.z;
		}

		// used internally when calculating bounds
		this.boneOffset = new Vector2();
		this.boneSize = new Vector2();

		// default mixTime
		this.mixTime = settings.mixTime ?? 0.2;

		/**
		 * Billboard mode: keeps the skeleton facing the `Camera3d` that draws
		 * it, turned around its position (`pos` and `depth`), with the same
		 * values as `Sprite3d#billboard`:
		 * - `false` (default) / `"none"`: a flat skeleton in its XY plane, which a
		 *   camera that orbits or pitches sees edge-on.
		 * - `true` / `"cylindrical"`: faces the camera and stays upright
		 *   (turns around the world's up axis alone). For a character in a
		 *   2.5D scene.
		 * - `"spherical"`: faces the camera on all axes, as does any other
		 *   string.
		 *
		 * Only under a `Camera3d`, on WebGL and WebGPU: a 2D camera has no
		 * orientation to face, and the skeleton is drawn flat, as is one
		 * that is `floating`, or in a floating container. The skeleton is
		 * turned whole, mesh and clipped attachments included, inside the
		 * object's own transform: `scale()` sizes it and `rotate()` rolls it
		 * in the plane that faces the camera (where a `Sprite3d` billboard
		 * ignores `rotate()`). Rotated around another axis than Z, by an angle
		 * or a quaternion, it leans out of that plane instead, by as much
		 * whichever side the camera is on. A container that is itself
		 * rotated turns it away from the camera. The bounds stay those of the
		 * flat skeleton, and a `mask` is not turned with it.
		 * @type {boolean|string}
		 * @default false
		 */
		this.billboard = settings.billboard ?? false;

		/**
		 * Cast a soft dark ellipse on the ground under the skeleton, as
		 * `Mesh#castGroundShadow` does for a mesh. Under a `Camera3d`, on WebGL
		 * and WebGPU. Left unset, it follows the application's
		 * `castGroundShadow` setting.
		 * @type {boolean|undefined}
		 * @default undefined
		 */
		this.castGroundShadow = settings.castGroundShadow;

		/**
		 * The world Y of the floor the ground shadow lands on. Given, the
		 * shadow stays on that floor, and shrinks and fades as the object
		 * rises, such as in a jump. Left unset, it is at the lowest point of the
		 * skeleton.
		 * @type {number|undefined}
		 * @default undefined
		 */
		this.shadowGroundY = settings.shadowGroundY;

		/**
		 * The opacity of the ground shadow right under the skeleton.
		 * @type {number}
		 * @default 0.45
		 */
		this.shadowOpacity = settings.shadowOpacity ?? 0.45;

		/**
		 * How large the ground shadow is, for one as wide as the skeleton at 1.
		 * @type {number}
		 * @default 1
		 */
		this.shadowScale = settings.shadowScale ?? 1;

		if (settings.jsonFile) {
			this.jsonFile = settings.jsonFile;
			this.atlasFile = settings.atlasFile;
			this.setSkeleton(this.atlasFile, this.jsonFile);
		}
	}

	/**
	 * Whether to enable the debug mode when rendering the spine object
	 * @default false
	 * @type {boolean}
	 */
	get debugRendering() {
		return this.debugOutlines;
	}

	set debugRendering(value) {
		this.debugOutlines = value;
	}

	/**
	 * Set and load the given skeleton atlas and json definition files.
	 * (use this if you did not specify any json or atlas through the constructor)
	 * @param {string} atlasFile - the name of the atlasFile to be used to create this spine animation
	 * @param {string} jsonFile - the name of the jsonFile to be used to create this spine animation
	 * @example
	 * // create a new Spine Renderable
	 * let spineAlien = new Spine(100, 100);
	 *
	 * // set the skeleton
	 * spineAlien.setSkeleton("alien.atlas", "alien-ess.json");
	 *
	 * // set default animation
	 * spineAlien.setAnimation(0, "death", true);
	 *
	 * // add it to the game world
	 * me.game.world.addChild(spineAlien);
	 */
	setSkeleton(atlasFile, jsonFile) {
		// Create the texture atlas and skeleton data.
		const atlas = this.plugin.assetManager.require(atlasFile);
		const atlasLoader = new this.runtime.AtlasAttachmentLoader(atlas);
		// pick the binary or json reader based on file extension — the asset
		// manager already loads .skel as a Uint8Array and .json as text, so
		// we just need to dispatch to the matching SkeletonReader
		const isBinary = jsonFile.endsWith(".skel");
		const skeletonReader = isBinary
			? new this.runtime.SkeletonBinary(atlasLoader)
			: new this.runtime.SkeletonJson(atlasLoader);
		const skeletonData = skeletonReader.readSkeletonData(
			this.plugin.assetManager.require(jsonFile),
		);

		// detect premultiplied alpha from atlas pages
		this.premultipliedAlpha = atlas.pages.some((page) => {
			return page.pma;
		});
		if (typeof this.skeletonRenderer !== "undefined") {
			this.skeletonRenderer.premultipliedAlpha = this.premultipliedAlpha;
		}

		// Instantiate a new skeleton based on the atlas and skeleton data.
		this.skeleton = new this.runtime.Skeleton(skeletonData);

		// auto-detect if the skeleton uses mesh attachments for canvas renderer
		// (the batched WebGL/WebGPU paths always render triangles)
		if (!this.isWebGL && !this.isWebGPU) {
			this.skeletonRenderer.triangleRendering = skeletonData.skins.some(
				(skin) => {
					return skin.getAttachments().some((entry) => {
						return entry.attachment instanceof MeshAttachment;
					});
				},
			);
		}

		this.setToSetupPose();

		// Setup an animation state with a default mix of 0.2 seconds.
		const animationStateData = new this.runtime.AnimationStateData(
			this.skeleton.data,
		);
		animationStateData.defaultMix = this.mixTime;
		this.animationState = new this.runtime.AnimationState(animationStateData);

		// get a reference to the root bone
		this.root = this.skeleton.getRootBone();
	}

	/**
	 * Flip the Spine skeleton on the horizontal axis (around its root bone).
	 * @param {boolean} [flip=true] - `true` to flip this Spine object.
	 * @returns {Spine} Reference to this object for method chaining
	 */
	flipX(flip = true) {
		if (this.isSpineFlipped.x !== flip) {
			this.isSpineFlipped.x = flip;
			// The skeleton's own scale, and not the root bone's: a bone set
			// not to inherit reflection ignores its parents', and was left
			// unmirrored.
			this.skeleton.scaleX = flip ? -1 : 1;
			this.isDirty = true;
		}
		return this;
	}

	/**
	 * Flip the Spine skeleton on the vertical axis (around its root bone).
	 * @param {boolean} [flip=true] - `true` to flip this Spine object.
	 * @returns {Spine} Reference to this object for method chaining
	 */
	flipY(flip = true) {
		if (this.isSpineFlipped.y !== flip) {
			this.isSpineFlipped.y = flip;
			// (set, not multiplied: read back, the skeleton's vertical
			// scale comes with the sign of its y axis, which points down)
			this.skeleton.scaleY = flip ? -1 : 1;
			this.isDirty = true;
		}
		return this;
	}

	/**
	 * Rotate this Spine object around its position, by the specified angle
	 * (in radians) or by the rotation a quaternion holds. A billboard is
	 * rotated as it faces the camera, see {@link Spine#billboard}.
	 * @param {number|Quaternion} angle - The angle to rotate (in radians), or a quaternion
	 * @param {Vector3d} [v] - the axis to rotate around (defaults to the Z axis, for a 2D rotation); not used with a quaternion
	 * @returns {this} Reference to this object for method chaining
	 */
	rotate(angle, v) {
		// Through the object's transform, which every renderer draws through,
		// and not through the root bone: a bone set not to inherit rotation
		// ignores its parents', so what hung from one moved with the rest
		// and did not turn.
		return super.rotate(angle, v);
	}

	/**
	 * Scale the Spine object around its anchor point.
	 * @param {number} x - a number representing the abscissa of the scaling vector.
	 * @param {number} [y=x] - a number representing the ordinate of the scaling vector.
	 * @returns {this} Reference to this object for method chaining
	 */
	scale(x, y = x) {
		// Through the object's transform, which every renderer draws through,
		// and not through the root bone: a bone set not to inherit scale
		// ignores its parents', so what hung from one kept its size while
		// the rest of the skeleton changed (the GPU renderers scaled the
		// root bone, until 4.1.0).
		return super.scale(x, y);
	}

	/**
	 * Update the bounding box for this spine object.
	 * (this will automatically update the bounds of the entire skeleton animation)
	 * @param {boolean} [absolute=true] - update the bounds size and position in (world) absolute coordinates
	 * @returns {Bounds} this shape bounding box Rectangle object
	 */
	updateBounds(absolute = true) {
		if (this.isRenderable) {
			const bounds = this.getBounds();
			const isIdentity =
				this.autoTransform === true && this.currentTransform.isIdentity();

			bounds.clear();

			if (typeof this.skeleton !== "undefined") {
				this.skeleton.getBounds(this.boneOffset, this.boneSize, tempArray);

				// getBounds returns world-space coords; convert back to local
				// space by subtracting the skeleton position we set in update().
				const minX = this.boneOffset.x - this.skeleton.x;
				const minY = this.boneOffset.y - this.skeleton.y;

				bounds.addFrame(
					minX,
					minY,
					minX + this.boneSize.x,
					minY + this.boneSize.y,
					!isIdentity ? this.currentTransform : undefined,
				);
			} else {
				bounds.addFrame(
					0,
					0,
					this.width,
					this.height,
					!isIdentity ? this.currentTransform : undefined,
				);
			}

			if (absolute === true) {
				const absPos = this.getAbsolutePosition();
				bounds.centerOn(absPos.x + bounds.centerX, absPos.y + bounds.centerY);
			}
			return bounds;
		} else {
			// manage the case where updateBounds is called
			// before the object being yet properly initialized
			return super.updateBounds(absolute);
		}
	}

	/**
	 * The skeleton's box from its position, as `updateBounds` read it, before
	 * the object's own transform.
	 * @returns {{left: number, top: number, right: number, bottom: number}} the box
	 * @ignore
	 */
	_skeletonBox() {
		const left = this.boneOffset.x - this.skeleton.x;
		const top = this.boneOffset.y - this.skeleton.y;
		return {
			left,
			top,
			right: left + this.boneSize.x,
			bottom: top + this.boneSize.y,
		};
	}

	/**
	 * Whether any of the skeleton may be in a frustum: a sphere round its
	 * position that reaches the farthest corner of its box, once through the
	 * object's transform, which holds it however a billboard is turned and
	 * however `rotate()` turns it in depth. The one a `Camera3d` tries first
	 * is as large as the bounds, which are flat, and round the position too,
	 * and a skeleton is laid out from its root: all of a character is above
	 * its feet, and it was culled, and no longer animated, with half of it
	 * still in view.
	 * @param {Frustum} frustum - the frustum
	 * @returns {boolean} false when none of it is
	 * @ignore
	 */
	_isInFrustum(frustum) {
		if (typeof this.skeleton === "undefined") {
			return false;
		}
		const m = this.currentTransform.val;
		const { left, top, right, bottom } = this._skeletonBox();
		const at = this.getAbsolutePosition();
		return frustum.intersectsSphere(
			at.x,
			at.y,
			at.z,
			Math.max(
				reach(m, left, top),
				reach(m, right, top),
				reach(m, left, bottom),
				reach(m, right, bottom),
			),
		);
	}

	/**
	 * Update function (automatically called by melonJS).
	 * @param {number} dt - time since the last update in milliseconds.
	 * @returns {boolean} true if the renderable is dirty
	 */
	update(dt) {
		if (typeof this.skeleton !== "undefined") {
			const deltaSeconds = dt / 1000;

			// advance skeleton time for physics simulation
			this.skeleton.update(deltaSeconds);

			// update and apply the animation state
			this.animationState.update(deltaSeconds);
			this.animationState.apply(this.skeleton);

			// position the skeleton (added directly to root worldX/worldY,
			// bypassing Skeleton.yDir scaling that would flip a rootBone.pose.y)
			this.skeleton.x = this.pos.x;
			this.skeleton.y = this.pos.y;

			// world transforms
			this.skeleton.updateWorldTransform(Physics.update);

			// update Bounds
			this.updateBounds();
		}
		return true;
	}

	/**
	 * Turn what is drawn next to face the given camera, around this object's
	 * position, as its billboard mode asks.
	 * @param {WebGLRenderer|WebGPURenderer} renderer - A renderer instance.
	 * @param {Camera3d} camera - the camera drawing this object
	 * @ignore
	 */
	_faceCamera(renderer, camera) {
		// The camera's axes in the world. Its "up" is +Y, which is down the
		// screen in the engine's Y-down space, as the y of a skeleton is: a
		// skeleton laid on its right and its down faces the camera unmirrored.
		const right = billboardRight;
		const down = billboardDown;
		const normal = billboardNormal;
		camera.getBasis(right, down, normal);

		if (this.billboard === true || this.billboard === "cylindrical") {
			// upright: down is the world's, and right is level, across the
			// way the camera looks (as `Sprite3d`: forward × up). Looking
			// straight up or down, the camera's own right is kept.
			const level = Math.hypot(normal.x, normal.z);
			if (level >= 1e-4) {
				right.set(normal.z / level, 0, -normal.x / level);
			}
			down.set(0, 1, 0);
			// right × down
			normal.set(-right.z, 0, right.x);
		}

		const turn = billboardTurn.setTransform(
			right.x,
			right.y,
			right.z,
			0,
			down.x,
			down.y,
			down.z,
			0,
			normal.x,
			normal.y,
			normal.z,
			0,
			0,
			0,
			0,
			1,
		);

		// Around the object's position, and before its own transform, which
		// `preDraw` has already put on the renderer: undone, turned, put
		// back. Turned after it, a `scale()` would stretch the skeleton
		// along the world's axes and not its own.
		const depth = renderer.currentDepth;
		const transform = billboardTransform
			.identity()
			.translate(this.pos.x, this.pos.y, depth);
		const transformed =
			this.autoTransform === true && !this.currentTransform.isIdentity();
		if (transformed) {
			transform.multiply(billboardInverse.copy(this.currentTransform).invert());
		}
		transform.multiply(turn);
		if (transformed) {
			transform.multiply(this.currentTransform);
		}
		renderer.transform(transform.translate(-this.pos.x, -this.pos.y, -depth));
	}

	/**
	 * Prepare the renderer to draw this object.
	 * @param {CanvasRenderer|WebGLRenderer|WebGPURenderer} renderer - A renderer instance.
	 * @ignore
	 */
	preDraw(renderer) {
		if (this.isWebGL || this.isWebGPU) {
			parentTransform.copy(renderer.currentTransform);
		}
		super.preDraw(renderer);
	}

	/**
	 * Draw this Spine object using the appropriate renderer.
	 * On the GPU backends it uses the melonJS spine batcher for two-color
	 * tinted rendering (`WebGLSpineBatcher` / `WebGPUSpineBatcher`);
	 * otherwise it falls back to the canvas skeleton renderer.
	 *
	 * @param {CanvasRenderer|WebGLRenderer|WebGPURenderer} renderer - A renderer instance.
	 * @param {Camera2d} [viewport] - the camera drawing this object, which a billboard faces
	 */
	draw(renderer, viewport) {
		if (typeof this.skeleton === "undefined") {
			return;
		}

		// a billboard faces the camera that draws it (given for each draw, so
		// with several cameras it faces each in turn)
		if (
			this.billboard !== false &&
			this.billboard !== "none" &&
			(this.isWebGL || this.isWebGPU) &&
			viewport instanceof Camera3d &&
			this.isFloating !== true
		) {
			this._faceCamera(renderer, viewport);
		}

		// In 3D it is drawn as meshes: hidden by what is in front of it, sorted
		// with the other see-through objects, and in the fog. Not a HUD, which
		// has no depth, nor what is masked: see-through meshes are drawn at the
		// end, once the mask is gone.
		if (
			(this.isWebGL || this.isWebGPU) &&
			viewport instanceof Camera3d &&
			this.isFloating !== true &&
			renderer.maskLevel === 0
		) {
			this._drawMeshes(renderer, viewport);
		} else {
			this._drawFlat(renderer);
		}

		if (this.debugOutlines) {
			this._drawOutlines(renderer);
		}
	}

	/**
	 * Draw the skeleton as meshes, for a 3D camera.
	 * @param {WebGLRenderer|WebGPURenderer} renderer - A renderer instance.
	 * @param {Camera3d} camera - the camera drawing this object
	 * @ignore
	 */
	_drawMeshes(renderer, camera) {
		// the tint and the opacity are the renderer's, applied to the meshes;
		// an alpha set on the skeleton itself is its own
		const { r, g, b, a } = this.skeleton.color;
		this.skeleton.color.set(1, 1, 1, a);
		this.meshes ??= new SpineMeshes();
		const box = this._skeletonBox();
		// the shadow lies on the ground, however the skeleton is turned
		ownTransform.copy(renderer.currentTransform);
		renderer.currentTransform.copy(parentTransform);
		this.meshes.drawShadow(renderer, camera, this, box);
		renderer.currentTransform.copy(ownTransform);
		this.meshes.draw(
			renderer,
			camera,
			this.skeleton,
			renderer.currentDepth,
			box,
			this.premultipliedAlpha,
		);
		this.skeleton.color.set(r, g, b, a);
		if (this.debugOutlines) {
			// see-through objects are drawn at the end: now, or they would
			// cover the outlines
			renderer.flushTransparent();
		}
	}

	/**
	 * Draw the skeleton as it lies, in the order of the scene.
	 * @param {CanvasRenderer|WebGLRenderer|WebGPURenderer} renderer - A renderer instance.
	 * @ignore
	 */
	_drawFlat(renderer) {
		// apply melonJS tint and opacity to the Spine skeleton color. The
		// renderer's global alpha is this object's opacity, cascaded from
		// its ancestors by `preDraw`; every backend's skeleton renderer
		// reads the skeleton color and none read the renderer's alpha (the
		// canvas one even overwrites it per slot), so `setOpacity()` and a
		// faded container did nothing. Multiplied into the skeleton's own
		// alpha for this draw only, so an alpha set on `skeleton.color`
		// is kept rather than compounded frame after frame.
		const color = this.skeleton.color;
		const alpha = color.a;
		const t = this.tint.toArray();
		color.set(t[0], t[1], t[2], alpha * renderer.globalAlpha());

		if (this.isWebGPU) {
			// switch to the Spine batcher via melonJS batcher system, then
			// run spine-core's neutral geometry pass straight into it —
			// full two-color tinting, one indexed draw per batch.
			renderer.setBatcher("spine");
			this.spineBatcher.drawSkeleton(this.skeleton, this.premultipliedAlpha);
			this.spineBatcher.flush();
		} else if (this.isWebGL) {
			// switch to the Spine batcher via melonJS batcher system
			renderer.setBatcher("spine");

			// draw the skeleton — SkeletonRenderer calls spineBatcher.draw()
			this.skeletonRenderer.draw(
				this.spineBatcher,
				this.skeleton,
				-1,
				-1,
				null,
			);

			// flush remaining spine vertices
			this.spineBatcher.flush();
		} else {
			this.skeletonRenderer.draw(renderer, this.skeleton);
		}

		color.a = alpha;
	}

	/**
	 * Draw the outlines of `debugRendering`.
	 * @param {CanvasRenderer|WebGLRenderer|WebGPURenderer} renderer - A renderer instance.
	 * @ignore
	 */
	_drawOutlines(renderer) {
		if (this.isWebGL) {
			// Spine's own debug renderer, with its WebGL pipeline: made for the
			// first outlines, as it compiles a shader
			if (typeof this.shapes === "undefined") {
				const glContext = getManagedContext(renderer.getCanvas());
				this.shapesShader = this.runtime.Shader.newColored(glContext);
				this.shapes = new this.runtime.ShapeRenderer(glContext);
				this.skeletonDebugRenderer = new this.runtime.SkeletonDebugRenderer(
					glContext,
				);
			}
			// through the current transform, as the skeleton itself is drawn, so
			// that it follows the camera and the parents
			drawOutsideTheEngine(renderer.gl, () => {
				this.shapesShader.bind();
				this.shapesShader.setUniform4x4f(
					this.runtime.Shader.MVP_MATRIX,
					// (its vertices have no z: at the object's depth, as
					// the skeleton is)
					debugMVP
						.copy(renderer.projectionMatrix)
						.multiply(renderer.currentTransform)
						.translate(0, 0, renderer.currentDepth)
						.toArray(),
				);
				this.shapes.begin(this.shapesShader);
				this.skeletonDebugRenderer.draw(this.shapes, this.skeleton);
				this.shapes.end();
			});
		} else {
			// the same outlines, with the renderer's own lines
			drawDebug(renderer, this.skeleton);
		}
	}

	/**
	 * Disposes of all rendering-related resources to free GPU memory.
	 * Called automatically when the renderable is removed from the world.
	 */
	dispose() {
		this.meshes?.destroy();
		if (typeof this.shapes !== "undefined") {
			this.shapes.dispose();
			this.shapesShader.dispose();
			this.skeletonDebugRenderer.dispose();
			this.shapes = undefined;
		}
	}

	/**
	 * Called when the renderable is destroyed (removed from the world).
	 * Cleans up GPU resources automatically.
	 * @ignore
	 */
	onDestroyEvent() {
		this.dispose();
	}

	/**
	 * Sets the current animation for a track by animation index, discarding any queued animations.
	 * @param {number} trackIndex - the track index
	 * @param {number} index - the animation index
	 * @param {boolean} [loop=false] - If true, the animation will repeat.
	 * @returns {TrackEntry} A track entry to allow further customization of animation playback.
	 */
	setAnimationByIndex(trackIndex, index, loop = false) {
		if (index < 0 || index >= this.skeleton.data.animations.length) {
			console.warn("Spine plugin: animation index out of range:", index);
			return undefined;
		}
		return this.setAnimation(
			trackIndex,
			this.skeleton.data.animations[index].name,
			loop,
		);
	}

	/**
	 * Sets the current animation for a track, discarding any queued animations.
	 * @param {number} trackIndex - the track index
	 * @param {string} name - the animation name
	 * @param {boolean} [loop=false] - If true, the animation will repeat.
	 * @returns {TrackEntry} A track entry to allow further customization of animation playback.
	 * @example
	 * // set the current animation
	 * spineAlien.setAnimation(0, "death", true);
	 */
	setAnimation(trackIndex, name, loop = false) {
		this.currentTrack = this.animationState.setAnimation(
			trackIndex,
			name,
			loop,
		);
		return this.currentTrack;
	}

	/**
	 * Return true if the given animation name is the current running animation for the current track.
	 * @param {string} name - animation name
	 * @returns {boolean}
	 * @example
	 * if (!this.isCurrentAnimation("death")) {
	 *     // do something funny...
	 * }
	 */
	isCurrentAnimation(name) {
		return (
			typeof this.currentTrack !== "undefined" &&
			this.currentTrack.animation.name === name
		);
	}

	/**
	 * Adds an animation to be played after the current or last queued animation for a track, by index.
	 * @param {number} trackIndex - the track index
	 * @param {number} index - the animation index
	 * @param {boolean} [loop=false] - If true, the animation will repeat.
	 * @param {number} [delay=0] - delay in seconds before playing the animation
	 * @returns {TrackEntry} A track entry to allow further customization of animation playback.
	 */
	addAnimationByIndex(trackIndex, index, loop = false, delay = 0) {
		if (index < 0 || index >= this.skeleton.data.animations.length) {
			console.warn("Spine plugin: animation index out of range:", index);
			return undefined;
		}
		return this.addAnimation(
			trackIndex,
			this.skeleton.data.animations[index].name,
			loop,
			delay,
		);
	}

	/**
	 * Adds an animation to be played after the current or last queued animation for a track, by name.
	 * @param {number} trackIndex - the track index
	 * @param {string} name - the animation name
	 * @param {boolean} [loop=false] - If true, the animation will repeat.
	 * @param {number} [delay=0] - delay in seconds before playing the animation
	 * @returns {TrackEntry} A track entry to allow further customization of animation playback.
	 */
	addAnimation(trackIndex, name, loop = false, delay = 0) {
		return this.animationState.addAnimation(trackIndex, name, loop, delay);
	}

	/**
	 * Set the default mix duration to use when no mix duration has been defined between two animations.
	 * @param {number} mixTime
	 */
	setDefaultMixTime(mixTime) {
		this.animationState.data.defaultMix = this.mixTime = mixTime;
	}

	/**
	 * Sets a mix duration between two animations by name.
	 * @param {string} firstAnimation - the name of the first animation
	 * @param {string} secondAnimation - the name of the second animation
	 * @param {number} mixTime - the mix duration in seconds
	 */
	setTransitionMixTime(firstAnimation, secondAnimation, mixTime) {
		this.animationState.setMix(firstAnimation, secondAnimation, mixTime);
	}

	/**
	 * Sets a skin by name.
	 * @param {string} skinName
	 * @example
	 * // create a new Spine Renderable
	 * let spineChar = new Spine(100, 100, {atlasFile: "mix-and-match-pma.atlas", jsonFile: "mix-and-match-pro.json"});
	 *
	 * // set default animation
	 * spineChar.setAnimation(0, "dance", true);
	 *
	 * // set skin
	 * spineChar.setSkinByName("full-skins/girl");
	 *
	 * // add it to the game world
	 * me.game.world.addChild(spineChar);
	 */
	setSkinByName(skinName) {
		this.skeleton.setSkin(skinName);
	}

	/**
	 * Create a combined skin from multiple skin names (mix-and-match).
	 * @param {string} combinedName - name for the new combined skin
	 * @param {...string} skinNames - names of skins to combine
	 * @example
	 * // combine multiple skins for mix-and-match
	 * spineChar.setCombinedSkin("custom", "skin-base", "nose/short", "eyelids/girly");
	 */
	setCombinedSkin(combinedName, ...skinNames) {
		const Skin = this.runtime.Skin;
		const combined = new Skin(combinedName);
		for (const name of skinNames) {
			const skin = this.skeleton.data.findSkin(name);
			if (skin) {
				combined.addSkin(skin);
			} else {
				console.warn(`Spine plugin: skin "${name}" not found`);
			}
		}
		this.skeleton.setSkin(combined);
		this.skeleton.setupPose();
	}

	/**
	 * Sets an empty animation for a track, allowing the track entry to be mixed from.
	 * @param {number} trackIndex - the track index
	 * @param {number} [mixDuration=0] - mix duration in seconds
	 * @returns {TrackEntry} A track entry to allow further customization.
	 */
	setEmptyAnimation(trackIndex, mixDuration = 0) {
		return this.animationState.setEmptyAnimation(trackIndex, mixDuration);
	}

	/**
	 * Find a bone by name.
	 * @param {string} boneName - the bone name
	 * @returns {Bone|null} the bone, or null if not found
	 */
	findBone(boneName) {
		return this.skeleton.findBone(boneName);
	}

	/**
	 * Find a slot by name.
	 * @param {string} slotName - the slot name
	 * @returns {Slot|null} the slot, or null if not found
	 */
	findSlot(slotName) {
		return this.skeleton.findSlot(slotName);
	}

	/**
	 * Find a constraint (Slider, IK, transform, path, or physics) by name.
	 * Convenience wrapper around the 4.3 unified constraints list — like
	 * {@link findBone}/{@link findSlot} but for any constraint type.
	 *
	 * Returns the constraint instance whose `data.name` matches; use
	 * `instanceof Slider` (etc., re-exported by this plugin) to narrow
	 * the type if you need the constraint's specific pose API.
	 * @param {string} constraintName - the constraint name
	 * @returns {SpineConstraint|null} the constraint, or null if not found
	 * @example
	 * // drive a Slider constraint manually (4.3+)
	 * const rot = spine.findConstraint("rotation");
	 * rot.pose.time = 1.5;   // animation seconds; loops if `loop: true`
	 * rot.pose.mix = 1.0;    // 0..1+ — blend toward the constrained pose
	 */
	findConstraint(constraintName) {
		const constraints = this.skeleton.constraints;
		for (let i = 0, n = constraints.length; i < n; i++) {
			if (constraints[i].data.name === constraintName) {
				return constraints[i];
			}
		}
		return null;
	}

	/**
	 * Get the list of constraint names available in this skeleton
	 * (Slider, IK, transform, path, physics — 4.3 unified list).
	 * @returns {string[]} array of constraint names
	 */
	getConstraintNames() {
		return this.skeleton.constraints.map((c) => {
			return c.data.name;
		});
	}

	/**
	 * Register a listener for animation state events.
	 * @param {object} listener - an object with event handler methods
	 * @param {Function} [listener.start] - called when an animation starts
	 * @param {Function} [listener.interrupt] - called when an animation is interrupted
	 * @param {Function} [listener.end] - called when an animation ends
	 * @param {Function} [listener.dispose] - called when a track entry is disposed
	 * @param {Function} [listener.complete] - called when an animation completes a loop
	 * @param {Function} [listener.event] - called when a user-defined event fires
	 * @example
	 * spineObj.addAnimationListener({
	 *     complete: (entry) => {
	 *         console.log("Animation complete:", entry.animation.name);
	 *     },
	 *     event: (entry, event) => {
	 *         console.log("Event:", event.data.name);
	 *     }
	 * });
	 */
	addAnimationListener(listener) {
		this.animationState.addListener(listener);
	}

	/**
	 * Remove a previously registered animation state listener.
	 * @param {object} listener - the listener to remove
	 */
	removeAnimationListener(listener) {
		this.animationState.removeListener(listener);
	}

	/**
	 * Get the list of animation names available in this skeleton.
	 * @returns {string[]} array of animation names
	 */
	getAnimationNames() {
		return this.skeleton.data.animations.map((a) => {
			return a.name;
		});
	}

	/**
	 * Get the list of skin names available in this skeleton.
	 * @returns {string[]} array of skin names
	 */
	getSkinNames() {
		return this.skeleton.data.skins.map((s) => {
			return s.name;
		});
	}

	/**
	 * Reset this skeleton to the setup pose.
	 */
	setToSetupPose() {
		this.skeleton.setupPose();
		this.skeleton.updateWorldTransform(Physics.reset);
		// reset the flips: they are the skeleton's, not a bone's, and the
		// setup pose leaves them
		this.skeleton.scaleX = 1;
		this.skeleton.scaleY = 1;
		this.isSpineFlipped.y = false;
		this.isSpineFlipped.x = false;
		// reset reference to current track entry
		this.currentTrack = undefined;
		// mark the object as dirty
		this.isDirty = true;
	}
}
