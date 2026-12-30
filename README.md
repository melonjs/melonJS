melonJS 2
=========
![melonJS: fast & light 2D & 3D games for the web, running on WebGPU, WebGL 2 or Canvas](https://github.com/melonjs/melonJS/raw/master/media/readme/hero.webp)

[![Build Status](https://github.com/melonjs/melonJS/actions/workflows/main.yml/badge.svg)](https://github.com/melonjs/melonJS/actions/workflows/main.yml)
[![NPM Package](https://img.shields.io/npm/v/melonjs)](https://www.npmjs.com/package/melonjs)
[![NPM Downloads](https://img.shields.io/npm/dm/melonjs)](https://www.npmjs.com/package/melonjs)
[![Build Size](https://img.shields.io/bundlejs/size/melonjs?label=minzip)](https://bundlejs.com/?q=melonjs)
[![jsDelivr](https://data.jsdelivr.com/v1/package/npm/melonjs/badge?style=rounded)](https://www.jsdelivr.com/package/npm/melonjs)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE.md)
[![Discord](https://img.shields.io/discord/608636676461428758?color=7289da&label=discord)](https://discord.gg/aur7JMk)
[![Contributor Covenant](https://img.shields.io/badge/Contributor%20Covenant-2.1-4baaaa.svg)](CODE_OF_CONDUCT.md)


A modern & fully featured HTML5 game engine
-------------------------------------------------------------------------------
[melonJS](https://melonjs.org/) is an open-source 2D & 3D game engine designed for indie developers — perspective and orthogonal cameras, GPU-accelerated tilemap rendering, 25 stackable shader effects, custom shaders, 3D mesh support with automatic GPU instancing, polygon-accurate physics, modern Tiled workflows, and high performance. Runs on WebGPU, WebGL 2 or Canvas2D with automatic fallback. The whole engine is ~370 KB minzipped of vanilla JS/TS, with no dependencies and no toolchain lock-in. Built with modern class syntax and bundled with [esbuild](https://esbuild.github.io).

[melonJS](https://melonjs.org/) is licensed under the [MIT License](LICENSE.md) and actively maintained by the team at AltByte in Singapore.

Why melonJS
-------------------------------------------------------------------------------

melonJS is designed so you can **focus on making games, not on graphics plumbing**.

- **[Canvas2D-inspired rendering API](https://github.com/melonjs/melonJS/wiki/Rendering-API)** — If you've used the HTML5 Canvas, you already know melonJS. The rendering API (`save`, `restore`, `translate`, `rotate`, `setColor`, `fillRect`, ...) follows the same familiar patterns, with no render graph or pipeline to set up before you can draw. When you want more, the 25 built-in stackable shader effects, or your own in GLSL or WGSL, go on any sprite, camera or mesh with `addPostEffect()`.

- **True renderer abstraction** — Write your game once, run it on WebGPU, WebGL 2 or Canvas2D with zero code changes. The engine handles all GPU complexity behind a unified API: the default `AUTO` mode tries WebGPU first at startup, falls back to WebGL 2 if that is unavailable, and ultimately to Canvas, and the entire feature set renders identically on both GPU backends.

- **Complete engine, minimal footprint** — Physics, tilemaps, audio, input, cameras, tweens, particles, UI — a full game stack in a single tree-shakeable ES module. No dependency sprawl, no library stitching.

- **Scenes, loaded in one call** — `level.load(name)` brings an authored scene straight into your world. [Tiled](https://www.mapeditor.org) is a first-class citizen for **2D** — orthogonal, isometric, hexagonal & staggered maps, all four rendered on the GPU (a whole tile layer in a single draw, on WebGPU and WebGL 2), animated tilesets, collision shapes, object properties, compressed formats — and **glTF / GLB** is the equivalent for **3D scenes**: author in Blender (or any DCC tool), export a `.glb`, and the whole scene — meshes, materials, cameras, lights, and node animation — loads under a `Camera3d`, no per-mesh wiring. Animated models play back through the same animation API as a 2D `Sprite`.

- **Batteries included, hackable by design** — Get started in minutes with minimal setup. When you need to go deeper: modern class-based architecture, a plugin system for engine extensions, and a clean architecture that's easy to extend without fighting the framework.

- **Built for coding assistants** — 28 agent skills ship inside the package and install in one command, and the [inspector plugin](https://github.com/melonjs/melonJS/tree/master/packages/inspector-plugin) pauses a running game into a scene tree and properties view, for you, or for an assistant through its MCP server. See [Building with AI agents](#building-with-ai-agents).

About melonJS
-------------------------------------------------------------------------------

[melonJS](https://melonjs.org/) is a fully featured game engine :

Compatibility
- Standalone library (does not rely on anything else, except a HTML5 capable browser)
- Compatible with all major browsers (Chrome, Safari, Firefox, Opera, Edge) and mobile devices

Graphics
- Fast GPU renderers (WebGPU and WebGL 2) for desktop and mobile devices, with fallback to Canvas rendering
- Since 20.0 the aging WebGL 1 path is retired and WebGL 2 is the baseline; devices offering only WebGL 1 fall back to the Canvas renderer under `AUTO`
- Extensible batcher system for custom rendering pipelines, with backend-neutral vertex formats and draw topologies (declare a layout once, describe it to either GPU backend)
- High DPI resolution & Canvas advanced auto scaling
- Sprite with 9-slice scaling option and frame animation (with per-frame callbacks)
- `Sprite3d` billboards, turning to face a `Camera3d` (cylindrical or spherical), for 2.5D characters and props, Spine characters included
- Tinting, masking, and the full set of CSS-style blend modes (normal, none, additive, multiply, screen, exclusion, darken, lighten, overlay, hard-light, color-dodge, color-burn, soft-light, difference) — supported identically on WebGPU, WebGL 2 and Canvas since 20.2, except `none`, which Canvas cannot do and draws as `normal`
- Standard spritesheet, single and multiple Packed Textures support
- Compressed texture support (DDS, KTX, KTX2, PVR, PKM) with automatic format detection and fallback
- Hardware antialiasing (`antiAlias: true`) on both GPU backends — and it survives post-processing, since the offscreen targets a post-effect chain renders into are multisampled to match
- Procedural noise textures: `Noise` (simplex/perlin/value/cellular, fBm / ridged / ping-pong fractal, domain warp; renderer-free and CPU-samplable for heightmaps, terrain, and spawn jitter) and `NoiseTexture2d` — bake a noise field into a sprite image, a `Gradient` color ramp, or a live-animated tangent-space normal map for lit water and surfaces; unified under a new `Texture2d` base alongside `TextureAtlas`
- 3D mesh rendering with OBJ/MTL model loading, multi-material support, hardware depth testing, and perspective projection via `Camera3d` — retained-mode geometry, uploaded to the GPU once and re-drawn from there, so moving, rotating, scaling or re-tinting a mesh costs no vertex upload and no per-vertex CPU work at all. 3D is built for the GPU backends; the Canvas fallback still draws a mesh under a 2D camera, as a last resort
- Mipmapped and anisotropically-filtered mesh textures on both GPU backends, so distant and grazing-angle geometry stops shimmering (opt out per mesh with `textureFilter: "nearest"` for crisp pixel-art models)
- Crisp or smooth, application-wide: `textureFilter` (`"nearest"`, `"linear"`, or `"linear-mipmap"`, which mipmaps sprites, text and tile layers too), and integer scaling with letterboxing (`scaleRounding: "integer"`) for pixel art
- 3D mesh materials: tangent-space normal maps, specular, emissive, alpha cutout, per-vertex colors, toon (cel) shading and inked outlines, and a back-to-front transparent pass for glass and additive glows; GPU instancing draws one mesh many times in one call (`InstancedMesh`, and glTF `EXT_mesh_gpu_instancing`), and automatic instancing, on by default, draws the opaque meshes that share a model and a material as one instanced draw, with nothing to change in the scene (`autoInstancing`); textures tiled, scrolled, turned or flipped at draw time (`uvScale`, `uvOffset`, `uvRotation`), or projected along the world's axes (`uvMapping: "world"`), so blockouts and terrain need no texture coordinates
- Lighting, in 2D and 3D:
    - **2D** — `Light2d` as a first-class `Renderable` (multiple dynamic lights, radial-gradient falloff, adjustable edge `softness`, illumination-only mode, procedural rendering via `drawLight`), plus optional per-pixel normal-map shading and specular highlights (`shininess`) on sprites for 3D-looking dynamic lights
    - **3D** — `Light3d` directional, point, spot and ambient lights, added to the world like `Light2d` (half-Lambert diffuse + ambient fill, quadratic falloff and cone angles on the punctual types, runtime-manipulable for day/night), auto-loaded from a glTF scene's authored suns and lamps
    - up to **32 simultaneous lights** on either path, with light data travelling in a uniform buffer — a static light rig costs zero GPU state changes per frame
- Ground ("blob") shadows for 3D objects — **on by default** — so characters and props read as standing on the floor instead of hovering. An ellipse matching the caster's own footprint and rotation, shrinking and fading with height above the ground; one extra draw per object, and **one for an entire `InstancedMesh` scatter regardless of instance count**. Shaped by the light rather than always straight down: `shadowLight` points a blob at a `Light3d` and is re-read every draw, so a day/night cycle carries every shadow with it, while `shadowOffset` slides it out from the caster's feet, `shadowStretch` lengthens it for a low sun, `shadowScale` sizes it independently of the object, `shadowGroundNormal` lays it on a floor that is not level, and `shadowGroundPoint` on ground that is not flat at all, such as a planet. All of them work on an `InstancedMesh` too, as one value for the whole set. Controllable per object, per glTF scene (`level.load(name, { castGroundShadow, shadowLight, … })`) or application-wide. Deliberately not shadow mapping: it answers "where is this standing", which is what a 2.5D scene needs
- 25 built-in stackable shader effects for WebGL 2 and WebGPU (Flash, Outline, Glow, Bloom, Blur, Drop Shadow, ToneMapping, Dissolve, Scanline for a CRT look, Hologram, Shine, Vignette, Squish, Sway, Gradient Map for palette swaps, Dither for a retro limited-color look, etc.), chained in multiple passes via `addPostEffect()`, on sprites, cameras and meshes alike, plus custom shader support on both GPU backends: `ShaderEffect` for per-sprite fragment effects (GLSL and/or WGSL bodies) and complete custom mesh shader programs via `mesh.shader` (a dual-language `GLShader`: GLSL pair and/or WGSL module)
- Optional HDR rendering (`hdr: true`) — the camera's render targets become half-float, so additive light stops saturating on every write and `BloomEffect` thresholds on genuinely over-bright pixels instead of merely bright ones, with `ToneMappingEffect` and a `toneMapping` setting to compress the result back into display range when your art calls for it. Off by default and additive: nothing is inserted into your effect chain, so turning it on does not restyle a game whose look is built on clipped whites. On WebGPU it goes one step further — `hdrOutput: true` presents the frame in the display's own dynamic range rather than clamping it to SDR at the last step
- Screen-space effects (refraction, heat haze, water): `renderer.toFrameTexture()` captures the frame for a `ShaderEffect` to sample, through the `screen_texture` / `screen_uv` built-ins
- Shaders preloaded like any other asset, and the built-in shader programs compiled behind the loading screen (`prewarm`), so the first frame of an effect does not stall
- `Trail` and `Trail3d` renderables for fading, tapering ribbons behind moving objects (speed lines, sword slashes, magic trails)
- System & Bitmap Text with built-in typewriter effect, per-glyph wave, shake and color effects on `BitmapText` (`glyphEffect`), gradient fills, and outline order and corner joins
- Vector drawing through `Path2D`, from SVG path strings, with holes and compound fills
- Paths to follow, `Curve2d` and `Curve3d`, measured along their length: patrols, race tracks, camera rails
- Automatic depth sorting by y or x that stays right as things move (`autoSort`), with a per-renderable `sortOffset`
- Video sprite playback

Sound
- Web Audio support with 3D spatial audio and stereo panning, plus a procedural tone/noise API. Sounds can be placed in the world or follow a renderable, heard from a listener that tracks the camera or the player (`audio.play(name, { follow })`, `audio.setListener()`). The playback backend began as [howler.js](https://howlerjs.com) and is now a customized derivative vendored into the engine, so this is **not** a runtime dependency (see `src/audio/backend/LICENSE`)
- Audio sprites: named regions of one file, played as sounds or looped as a track region
- Built-in procedural audio primitives (envelope-shaped oscillators, white/pink/brown noise) for SFX without sample assets
- Direct `AudioContext` / master-gain accessors for custom WebAudio graphs that mix with the engine's master volume / mute

Physics
- Polygon (SAT) based collision algorithm for accurate detection and response
- Fast broad-phase collision detection using a dynamic BVH (bounding volume hierarchy), the same in 2D and 3D
- Raycast, AABB and sphere region queries with precise entry geometry, including 3D raycasts (`raycast3d`)
- Collision lifecycle hooks on every `Renderable`
- Collision filtering for optimized automatic collision detection
- Multiple shapes per body, each with its own collision type, mask and trigger flag, and per-shape contact events (`onShapeCollisionStart`, …): a hitbox and a hurtbox on one body
- Sensor bodies, which report contacts without pushing anything (`isSensor`)
- 3D collision shapes (`Box3d`, `Sphere`, `Capsule3d`) for 2.5D and 3D games, including levels made from a 3D model that a character can walk on and bump into
- Collision shapes exported from PhysicsEditor, named in a `bodyDef` and loaded on every adapter
- Pluggable `PhysicsAdapter` interface, with official rigid-body adapters: [matter](https://github.com/melonjs/melonJS/tree/master/packages/matter-adapter), [planck (Box2D)](https://github.com/melonjs/melonJS/tree/master/packages/planck-adapter) and [Rapier](https://github.com/melonjs/melonJS/tree/master/packages/rapier2d-adapter) in 2D, and [Rapier 3D](https://github.com/melonjs/melonJS/tree/master/packages/rapier3d-adapter) for `Camera3d` games, switchable while the game runs with `world.setAdapter()` (see [Physics Adapters](#physics-adapters))
- Hinge, rope, weld and slider joints with `world.addJoint()`, the same on the planck and Rapier adapters and kept across `world.setAdapter()`

Input
- Mouse and Touch device support (with mouse emulation)
- Gamepad support with button and axes binding, vibration, and active-pad detection
- Keyboard event handling with key binding system
- Device motion & accelerometer support

Camera
- Multi-camera support (split-screen, minimaps, multiple viewports)
- Optional perspective or orthographic camera (`Camera3d`, `projection: "orthographic"` for isometric views) with frustum culling for 2.5D / 3D-projected scenes — drop-in subclass of the default 2D camera — with distance fog (linear or exp2, with height falloff), roll, and `worldToScreen()` to pin HUD elements to 3D points; picking the other way round with `screenToRay()`, `screenToWorld()` and `pick()`, and pointer events on meshes hit-tested against their triangles
- Per-camera visibility layers (`visibilityLayer`, `cullMask`): a minimap without particles, a light shown in one camera only
- Camera follow with configurable deadzone and frame-rate-independent damping, turning with the target if asked (`followRotation`)
- A 2D camera that turns (`roll`) and leans back in perspective (`pitch`), where a picture can stand up with sides and a shadow (`extrusion`), on every renderer
- Built-in camera shake, fade and flash, and screen transitions: a fade, a mask in any shape, and a pixelate (WebGL and WebGPU); custom effects through `CameraEffect`
- Per-camera post-processing pipeline with stackable shader effects and color grading (ColorMatrix)

UI
- `UIBaseElement` / `UISpriteElement` containers for clickable, hoverable and holdable elements with full pointer-event wiring
- `Draggable` / `DropTarget` for drag-and-drop with configurable overlap or contains-check
- `UITextButton` text button with hover, press, key-bind and `onClick` support, a nine-slice `skin`, on a `Text` or `BitmapText` label
- `UIPanel` that lays out its children in a column, a row or a grid, scrolls them, and takes a nine-slice skin, a title and a drop shadow, and can be dragged
- `UICheckbox` (a radio button with a `group`), `UISlider`, and `ProgressBar`
- Keyboard and gamepad navigation between widgets, `enabled` states, and a hover and press bounce

Scenes
- Load a scene in one call with `level.load(name)` — 2D Tiled maps and 3D glTF scenes alike, auto-registered on preload
- [Tiled](https://www.mapeditor.org) map format [up to 1.12](https://doc.mapeditor.org/en/stable/reference/tmx-changelog/) built-in support for easy level design
    - **GPU-accelerated tile rendering** for orthogonal, isometric, staggered and hexagonal maps on the GPU backends (WebGL 2 and WebGPU) — each layer draws as a single quad with no per-tile loop, so its cost on the main thread stays flat however many tiles are in view: 85% to 98% less than the CPU renderer on a dense map. Honors animated and flipped tiles, per-layer opacity and tint, tiles larger than the grid and tileset offsets, and `setTile` at run time; falls back transparently to the CPU renderer for a layer it cannot draw (the console says why), on oblique maps and under the Canvas renderer
    - Uncompressed and [compressed](https://github.com/melonjs/melonJS/tree/master/packages/tiled-inflate-plugin) Plain, Base64, CSV and JSON encoded XML tilemap loading
    - Orthogonal, Isometric, Hexagonal (both normal and staggered) and Oblique maps
    - Multiple layers with per-layer alpha, tinting and blend modes (multiple background/foreground, collision and Image layers)
    - Parallax scrolling via Image layers, with parallax origin support
    - Animated and multiple Tileset support, tile sub-rectangles, embedded base64 images
    - Native `.aseprite` / `.ase` tileset images (Tiled 1.11+ qaseprite plugin workflow), with frame tags auto-mapped to per-tile animations — no PNG export step required
    - Tileset transparency settings
    - Rectangle, Ellipse, Polygon, Polyline and Capsule (round-rect) object shapes
    - Tiled Objects with custom properties (string, number, boolean, color, file, object, list/array and class-typed)
    - Per-object opacity and visibility
    - Concave collision polygons split into convex pieces, exact on every physics backend
    - Flipped & rotated Tiles
    - Dynamic Layer and Object/Group ordering
    - Dynamic Entity loading via an extensible object factory registry — register custom handlers for any Tiled class name without modifying engine code
    - Tile objects take the class set on their tile in the tileset, and inherit its properties
    - Shape based Tile collision support
    - [A* pathfinding](https://github.com/melonjs/melonJS/tree/master/packages/pathfinding-plugin) across a map's tile layer or its collision shapes, on orthogonal and isometric maps
- glTF / GLB 3D scenes — load an authored 3D scene with `level.load(...)`, the same one call as a Tiled map
    - The whole scene loads at once — meshes, materials, cameras and lights — viewed under a `Camera3d`
    - Automatically lit by the scene's authored lights — the sun plus any point/spot lamps set up in the authoring tool, each keeping its authored name so `getChildByName("Sun")` finds it for runtime tuning
    - Textured, solid-colored, and vertex-colored materials
    - Node animation — walk/idle/sprint characters, spinning pickups, doors, lifts — played through the same `setCurrentAnimation` / `play` / `pause` / `stop` API as a 2D `Sprite`
    - Skinned characters (`JOINTS_0` / `WEIGHTS_0`, the format of Mixamo and most rigged character packs) deformed by their skeleton, with `crossfade` blending between clips
    - `.glb` and `.gltf` files, with embedded *or* external buffers & textures
    - Smaller files: quantized models (what [gltfpack](https://github.com/zeux/meshoptimizer/tree/master/gltf) makes by default) load as they are, and Draco, meshopt and KTX2 textures with the [glTF compression plugin](https://github.com/melonjs/melonJS/tree/master/packages/gltf-compression-plugin)
    - Works with any glTF authoring tool (Blender, Maya, 3ds Max, Cinema 4D, …)

Assets
- Asynchronous asset loading with progress tracking, awaitable (`await loader.preload(...)`), and asynchronous `level.load`
- Asset bundles, loaded and freed together: `loader.preload({ common: [...], level1: [...] })`, then `loader.load("level1")` / `loader.unload("level1")`; an asset shared by several bundles is fetched once
- A fully customizable preloader
- Support for images, JSON, TMX/TSX, glTF / GLB 3D scenes, OBJ / MTL models, shaders, `.aseprite` / `.ase` binary, audio, video, JavaScript, binary and fonts, and custom types through `loader.setParser()`

Core
- `Application` class as the modern entry point — construct it, then `await app.init()` (asynchronous since 20.0, so the WebGPU device can be acquired) — with built-in pause, resume, and `freeze()` (hit-stop) primitives
- A state manager (to easily manage loading, menu, options, in-game state)
- Tween effects with multiple easing functions (Quadratic, Cubic, Elastic, Bounce, etc.) and Bezier/Catmull-Rom interpolation
- Screen transitions between states: `state.transition("fade" | "mask" | "pixelate")`
- Steady motion on 60 and 120 Hz displays (`syncToDisplay`), and fullscreen (`app.requestFullscreen()`)
- Pooling support for object recycling, with typed pools (`createPool()`)
- Particle system with `ParticleEmitter` (emission rate, lifetime, velocity, gravity, blend modes, sprite-sheet frames, tint over life, 3D emission in a cone or a volume, removal once finished), and a reference space so particles can be measured from the emitter, from the world, or from any container — a moving emitter leaves a trail instead of dragging its cloud along, and a [Particle Editor](https://melonjs.github.io/melonJS/examples/particle-editor/) to tune effects live and copy the code
- EventEmitter based event system
- Persistent data storage (save/load via localStorage)
- Plugin system for extending engine capabilities

Tools integration
-------------------------------------------------------------------------------
melonJS is supporting the below tools and frameworks natively or through our official plugin(s) :

 [![Free Texture Packer](https://user-images.githubusercontent.com/4033090/136762061-1d3a0dfe-dbe0-4d3d-808d-47a49ecf5309.png "Free Texture Packer")](https://github.com/odrick/free-tex-packer)
 [![TexturePacker](https://github.com/melonjs/melonJS/raw/master/media/icons/texturepacker.svg "TexturePacker")](https://www.codeandweb.com/texturepacker)
 [![SpriteIlluminator](https://github.com/melonjs/melonJS/raw/master/media/icons/spriteilluminator.svg "SpriteIlluminator")](https://www.codeandweb.com/spriteilluminator)
 [![PhysicsEditor](https://github.com/melonjs/melonJS/raw/master/media/icons/physicseditor.svg "PhysicsEditor")](https://www.codeandweb.com/physicseditor)
 [![ShoeBox](https://user-images.githubusercontent.com/4033090/136762705-92027d94-d87c-4a95-b051-26647410248d.png "ShoeBox")](https://renderhjs.net/shoebox/)
 [![SpriteSheet.dev](https://github.com/melonjs/melonJS/raw/master/media/icons/spritesheetdev.svg "SpriteSheet.dev")](https://spritesheet.dev)
 [![Tiled](https://user-images.githubusercontent.com/4033090/136762999-5a7f377b-4136-4205-9fe0-83728c90cb9b.png "Tiled")](https://www.mapeditor.org)
 [![LDtk](https://github.com/melonjs/melonJS/raw/master/media/icons/ldtk.png "LDtk")](https://ldtk.io)
 [![Sprite Fusion](https://github.com/melonjs/melonJS/raw/master/media/icons/spritefusion.png "Sprite Fusion")](https://www.spritefusion.com)
 [![Blender](https://github.com/melonjs/melonJS/raw/master/media/icons/blender.svg "Blender")](https://www.blender.org)
 [![Cordova](https://user-images.githubusercontent.com/4033090/136763147-6d157ce6-6921-437e-bb8f-0287b86109da.png "Cordova")](https://cordova.apache.org)
 [![Capacitor](https://github.com/melonjs/melonJS/raw/master/media/icons/capacitor.svg "Capacitor")](https://capacitorjs.com)
[![Spine](https://github.com/melonjs/melonJS/assets/4033090/7a8d81b8-bc80-47bd-80dc-d9a054c78c96 "Spine")](http://esotericsoftware.com)
[![aseprite](https://github.com/melonjs/melonJS/assets/4033090/65d19fef-2eba-461a-b925-cc2ad3bb270c "aseprite")](https://www.aseprite.org)

Tools integration and usage with melonJS is documented in our [Wiki](https://github.com/melonjs/melonJS/wiki#third-party-tools).

Getting Started
-------------------------------------------------------------------------------

The fastest way to create a new game:

    npm create melonjs@latest my-game
    cd my-game
    npm run dev

![create-melonjs in a terminal: the melonJS logo, four questions, and a new game ready to run](https://github.com/melonjs/melonJS/raw/master/packages/create-melonjs/create-melonjs.gif)

This makes a ready-to-run game, 2D or 3D, with the latest melonJS, TypeScript and Vite, the [inspector](https://github.com/melonjs/melonJS/tree/master/packages/inspector-plugin) in development (press `I` in the game), and an optional desktop build with Electron. Its production build works from any folder, so it goes as it is to itch.io or GitHub Pages. Plugins are one command away: `npm create melonjs@latest add` installs and registers them (see [create-melonjs](https://github.com/melonjs/melonJS/tree/master/packages/create-melonjs)).

You can also follow the step-by-step [Platformer Tutorial](https://melonjs.org/tutorial/).

For more details, check the wiki's [Core Concepts](https://github.com/melonjs/melonJS/wiki#core-concepts).

Examples
-------------------------------------------------------------------------------

* [Platformer](https://melonjs.github.io/melonJS/examples/platformer/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/platformer))
* [Isometric Dungeon](https://melonjs.github.io/melonJS/examples/isometric-dungeon/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/isometricDungeon)) — click to move along paths found by `@melonjs/pathfinding-plugin` on the isometric map
* [LDtk Level Loader](https://melonjs.github.io/melonJS/examples/ldtk-level-loader/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/ldtkLoader)) — the sample projects that come with the [LDtk](https://ldtk.io) level editor, loaded as the editor saves them
* [LDtk Platformer](https://melonjs.github.io/melonJS/examples/ldtk-platformer/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/ldtkPlatformer)) — a platformer in a world made with [LDtk](https://ldtk.io), its rooms loaded and freed around the player
* [SVG Shapes](https://melonjs.github.io/melonJS/examples/svg-shapes/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/svgShapes))
* [Particle Editor](https://melonjs.github.io/melonJS/examples/particle-editor/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/particleEditor)) — tune a `ParticleEmitter` live in 2D or 3D, from presets or a random roll, and copy the matching code or JSON
* [Primitives](https://melonjs.github.io/melonJS/examples/primitives/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/primitives)) — every shape the renderer draws, filled, with a gradient, outlined and dashed
* [Hello World](https://melonjs.github.io/melonJS/examples/hello-world/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/helloWorld))
* [Hello WebGPU](https://melonjs.github.io/melonJS/examples/webgpu/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/webgpu)) — the WebGPU backend in action, with the renderer negotiation surfaced on screen
* [Whac-A-Mole](https://melonjs.github.io/melonJS/examples/whac-a-mole/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/whac-a-mole))
* [Compressed Textures](https://melonjs.github.io/melonJS/examples/compressed-textures/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/compressedTextures))
* [Aquarium](https://melonjs.github.io/melonJS/examples/aquarium/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/aquarium)) — screen-space water refraction with `renderer.toFrameTexture()`: fish swim across a seabed, then a water surface captures the live frame on the GPU and re-samples it through a scrolling `NoiseTexture2d` flow map (the standard screen-texture / opaque-frame-copy pattern)
* [Heat Haze](https://melonjs.github.io/melonJS/examples/heat-haze/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/heatHaze)) — `renderer.toFrameTexture()` over a lit scene: normal-mapped tiles under a moving `Light2d`, distorted by a rising heat-haze that captures and ripples the lit frame
* [3D Mesh](https://melonjs.github.io/melonJS/examples/mesh-3d/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/mesh3d))
* [3D Mesh Material](https://melonjs.github.io/melonJS/examples/mesh-3d-material/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/mesh3dMaterial))
* [AfterBurner Clone](https://melonjs.github.io/melonJS/examples/after-burner/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/afterBurner)) — `Camera3d` + 3D Mesh arcade shooter
* [Earth Defender](https://melonjs.github.io/melonJS/examples/earth-defender/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/earthDefender)) — a Stardust tribute: a `Camera3d` posed from the player's own surface point, blob shadows lying on a sphere through `shadowGroundPoint`, mesh-hosted `ShaderEffect` shields, spatial audio and HDR bloom
* [Ground Shadows](https://melonjs.github.io/melonJS/examples/ground-shadows/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/groundShadows)) — every blob-shadow setting side by side under an orbiting sun, including blobs lying on a slope and a 70-instance scatter that costs one extra draw
* [Jungle Rabbit](https://melonjs.github.io/melonJS/examples/jungle-rabbit/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/jungleRabbit)) — a low-poly river endless runner: Blender-modelled props through `InstancedMesh`, a rigged paddling boat, a procedural valley and shadows laid on its banks
* [glTF Scene](https://melonjs.github.io/melonJS/examples/gltf/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/gltf)) — a Blender-authored, lit 3D scene loaded with `level.load`
* [Automatic Instancing](https://melonjs.github.io/melonJS/examples/automatic-instancing/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/autoInstancing)) — ten thousand models, one draw call for each kind, with nothing set up to get there
* [glTF Animated Model](https://melonjs.github.io/melonJS/examples/gltf-character/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/gltf)) — a rigged character (Kenney Blocky Characters) with node animation, driven by the Sprite-aligned `setCurrentAnimation` / `play` / `pause` / `stop` API
* [Toon Shading](https://melonjs.github.io/melonJS/examples/toon/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/toon)) — cel shading in flat bands and inked outlines, on Kenney's character and Cube Pets
* [Isometric 3D](https://melonjs.github.io/melonJS/examples/isometric-3d/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/isometric3d)) — an isometric tactics board (Kenney assets): an orthographic `Camera3d`, tiles picked from one `InstancedMesh`, a hero walking the path `@melonjs/pathfinding-plugin` finds
* [3D Picking](https://melonjs.github.io/melonJS/examples/picking/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/picking)) — pointer events on Kenney Cube Pets under a perspective camera, `pick` and `screenToWorld`
* [Skinned Character](https://melonjs.github.io/melonJS/examples/skinned-character/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/skinnedCharacter)) — a skinned glTF fox deformed by its skeleton, crossfading between Survey, Walk and Run
* [Trail](https://melonjs.github.io/melonJS/examples/trail/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/trail))
* [Shader Effects](https://melonjs.github.io/melonJS/examples/shader-effects/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/shaderEffects))
* [Spine](https://melonjs.github.io/melonJS/examples/spine/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/spine))
* [Sprite Benchmark](https://melonjs.github.io/melonJS/examples/benchmark/) ([source](https://github.com/melonjs/melonJS/tree/master/packages/examples/src/examples/benchmark)) — thousands of animated sprites, to measure how many a device draws at full speed

Browse all examples [here](https://melonjs.github.io/melonJS/examples/)

-------------------------------------------------------------------------------

### Basic Hello World Example

```JavaScript
import { Application, Text } from "https://cdn.jsdelivr.net/npm/melonjs/+esm";

// create a new melonJS application
const app = new Application(1218, 562, {
    parent: "screen",
    scale: "auto",
    backgroundColor: "#202020",
});

// initialize it (builds the renderer and appends the canvas)
await app.init();

// set a gray background color
app.world.backgroundColor.parseCSS("#202020");

// add a font text display object
app.world.addChild(new Text(609, 281, {
    font: "Arial",
    size: 160,
    fillStyle: "#FFFFFF",
    textBaseline: "middle",
    textAlign: "center",
    text: "Hello World !",
}));
```
> Simple hello world using melonJS

> **Note:** since version 20.0, `await app.init()` is **required** after constructing the `Application`. The WebGPU backend, which `AUTO` tries first on browsers that support it, acquires its GPU device asynchronously, so initialization had to become an async step; it resolves without suspending on the WebGL and Canvas backends. On 19.x the call is optional and this example works without it.

Documentation
-------------------------------------------------------------------------------

* [Online API](https://melonjs.github.io/melonJS/)

Plugins
-------------------------------------------------------------------------------
melonJS provides a plugin system allowing to extend the engine capabilities.

Here is the list of official plugins maintained by the melonJS team:
- [debug-plugin](https://github.com/melonjs/melonJS/tree/master/packages/debug-plugin) - a debug panel for inspecting game objects
- [inspector-plugin](https://github.com/melonjs/melonJS/tree/master/packages/inspector-plugin) - a read-only editor view of a running game: the scene tree, the properties of whatever is clicked, and a view to pan and zoom while the game is paused. It also gives the same as data to a script, and to a coding assistant through an [MCP](https://modelcontextprotocol.io) server that comes with it
- [tiled-inflate-plugin](https://github.com/melonjs/melonJS/tree/master/packages/tiled-inflate-plugin) - enable loading and parsing of zlib, gzip and zstd compressed [Tiled](https://www.mapeditor.org/) maps
- [gltf-compression-plugin](https://github.com/melonjs/melonJS/tree/master/packages/gltf-compression-plugin) - load glTF models compressed with Draco or meshopt, and KTX2 textures in Basis Universal, each decoder downloaded only when a model needs it
- [spine-plugin](https://github.com/melonjs/melonJS/tree/master/packages/spine-plugin) - [Spine](http://esotericsoftware.com) runtime integration to render Spine skeletal animations, with a dedicated batcher on each renderer (WebGPU, WebGL and Canvas)
- [gamepad-plugin](https://github.com/melonjs/melonJS/tree/master/packages/gamepad-plugin) - on-screen touch controls (sticks and buttons) reported as a gamepad, so the same bindings cover a real pad and a touch screen
- [pathfinding-plugin](https://github.com/melonjs/melonJS/tree/master/packages/pathfinding-plugin) - A* pathfinding on a grid built from a Tiled layer or a level's collision shapes, with costs, diagonals, smoothing and a debug overlay
- [capacitor-plugin](https://github.com/melonjs/melonJS/tree/master/packages/capacitor-plugin) - bridges [Capacitor](https://capacitorjs.com/)'s native lifecycle (pause/resume, hardware back-button, orientation lock, splash) for melonJS games wrapped as iOS / Android apps

In a game, one command installs any of them, and the physics adapters below, at the latest version, and registers it where it can be done safely: `npm create melonjs@latest add spine` (`--list` lists them).

If you wish to develop your own plugin, we also provide a [plugin template](https://github.com/melonjs/plugin-template) to help you get started.

Physics Adapters
-------------------------------------------------------------------------------
Since 19.5, melonJS exposes a `PhysicsAdapter` interface so the same game code can run on either the built-in SAT physics (default) or a third-party rigid-body engine, selected via the `physic` option on `Application` (and switched later with `world.setAdapter()`). Every adapter is made the same way, with `await XAdapter.create(options)`. The official adapter packages, maintained by the melonJS team:

- **[@melonjs/matter-adapter](https://github.com/melonjs/melonJS/tree/master/packages/matter-adapter)** — [matter-js](https://brm.io/matter-js/) integration. Rotational dynamics, matter's own constraints (springs / hinges / pins, through `adapter.matter`; `world.addJoint()` needs planck or Rapier), sleeping bodies, raycasts. Showcased by the [Matter Platformer](https://melonjs.github.io/melonJS/examples/platformer-matter/) and [Pool (Matter)](https://melonjs.github.io/melonJS/examples/pool-matter/) examples.
- **[@melonjs/planck-adapter](https://github.com/melonjs/melonJS/tree/master/packages/planck-adapter)** — [planck.js](https://piqnt.com/planck.js/) integration (faithful Box2D 2.3.0 port). Hinge, rope, weld and slider joints with `world.addJoint()` (and the rest of Box2D's through `adapter.planck`), CCD bullet flag, sleeping bodies, native raycasts, per-body gravity scale. Showcased by the [Neon Plinko (Planck)](https://melonjs.github.io/melonJS/examples/plinko-planck/) example.
- **[@melonjs/rapier2d-adapter](https://github.com/melonjs/melonJS/tree/master/packages/rapier2d-adapter)** — [Rapier](https://rapier.rs) 2D integration, compiled to WebAssembly. Many bodies at once, per-body continuous collision detection, hinge, rope, weld and slider joints with `world.addJoint()`, a character controller, native raycasts. Selectable in the [Physics Shapes](https://melonjs.github.io/melonJS/examples/physics-shapes/) and [Line Collision](https://melonjs.github.io/melonJS/examples/line-collision/) examples.
- **[@melonjs/rapier3d-adapter](https://github.com/melonjs/melonJS/tree/master/packages/rapier3d-adapter)** — [Rapier](https://rapier.rs) 3D, for a game drawn with `Camera3d`: bodies that move, tumble and stack in three dimensions, written back onto a `Mesh` or `GLTFModel`. Box, sphere, capsule, convex hull and triangle-mesh colliders, joints in 3D, exact `raycast3d` and `querySphere`. Showcased by the [Slingshot](https://melonjs.github.io/melonJS/examples/slingshot/) example.

Not sure which one fits your game? Stay on the built-in physics for platformers, top-down games, shoot-'em-ups and 2.5D with height; reach for an adapter when the game needs rotation that collides, stacking, joints or real friction. The [physics skill](https://github.com/melonjs/melonJS/blob/master/packages/melonjs/skills/melonjs-physics/SKILL.md#picking-one) has the table, game type by game type.

See the [Migrating to the Physics Adapter API](https://github.com/melonjs/melonJS/wiki/Migrating-to-the-Physics-Adapter-API), [Switching Physics Adapters](https://github.com/melonjs/melonJS/wiki/Switching-Physics-Adapters), and [BuiltinAdapter Quirks](https://github.com/melonjs/melonJS/wiki/BuiltinAdapter-Quirks) wiki pages for migration guides and the per-adapter behaviour table.

Installation
-------------------------------------------------------------------------------

melonJS is distributed as a tree-shakeable ES module with TypeScript declarations included.
The published bundle targets **ES2022** — transpile it if you need to support older browsers.

Install via [npm](https://www.npmjs.com/package/melonjs) :

    npm install melonjs

Then import what you need in your project :

```JavaScript
import { Application, Sprite, loader } from 'melonjs';
```

Or use it directly via [jsDelivr](https://www.jsdelivr.com/package/npm/melonjs) CDN :

```html
<!-- load the ES module bundle of melonJS v20.x -->
<script type="module" src="https://cdn.jsdelivr.net/npm/melonjs@20/+esm"></script>
<!-- omit the version completely to get the latest one -->
<!-- you should NOT use this in production -->
<script type="module" src="https://cdn.jsdelivr.net/npm/melonjs/+esm"></script>
```
> Note: the debug plugin is available separately as [`@melonjs/debug-plugin`](https://www.npmjs.com/package/@melonjs/debug-plugin)

### Supporting older browsers

The published bundle targets ES2022, so it uses private class members and other
modern syntax. A browser that predates those cannot parse the file at all — this
fails at load, not at the point a feature is used.

To support older browsers, transpile melonJS **together with your own code**.
The usual trap is that build setups skip `node_modules` by default, which leaves
melonJS untouched no matter how low you set your target.

With [Vite](https://vite.dev) :

```javascript
// vite.config.js
export default {
    build: {
        // esbuild downlevels dependencies too, melonjs included
        target: "es2020",
    },
};
```

With Babel, make sure melonJS is not excluded :

```javascript
// webpack.config.js
{
    test: /\.js$/,
    // the default `exclude: /node_modules/` would skip melonjs
    exclude: /node_modules\/(?!melonjs)/,
    use: "babel-loader",
}
```

Transpiling costs some size and speed: private class members become `WeakMap`
lookups, which are on hot paths in the renderer. Only reach for it if you have
users on browsers that need it.

### Running without a DOM (experimental)

melonJS also runs where there is no `document` to put a canvas in: on
[nx.js](https://github.com/TooTallNate/nx.js) (the Nintendo Switch homebrew
framework), or rendering in a Web Worker. Hand the Application the canvas to
draw to:

```javascript
const app = new Application(1280, 720, {
    canvas: screen, // nx.js's display; an OffscreenCanvas in a worker
    renderer: video.AUTO,
    scale: 1,
});
await app.init();
```

This is tested against a simulation of nx.js built from its source, not yet on
Switch hardware. Some things differ there: Tiled maps must be JSON, sizing is
fixed rather than fitted to a page, and a worker gets no input or sound of its
own. The [platforms skill](https://github.com/melonjs/melonJS/blob/master/packages/melonjs/skills/melonjs-platforms/SKILL.md#runtimes-with-no-dom-nxjs-web-workers)
lists them.

Building with AI agents
-------------------------------------------------------------------------------

melonJS ships **skills** — guidance files that teach AI coding assistants the
engine's conventions and, more usefully, the mistakes that fail silently rather
than raising an error.

They are versioned with the engine and ship inside the package, at
`node_modules/melonjs/skills/` — so a copy matching the exact release you are
running is always on disk.

Install them into whatever assistant you use, with one command :

```bash
npx skills add https://github.com/melonjs/melonJS/tree/master/packages/melonjs/skills
```

In Claude Code, the same skills install as a plugin instead:

```
/plugin marketplace add melonjs/melonJS
```

The `npx` command detects the assistants in your project and installs one copy
of each skill
under `.agents/skills/<skill-name>`, then symlinks that copy into every
assistant's own directory, so `.claude/skills/melonjs` points back at
`.agents/skills/melonjs` and there is nothing to place by hand. It reports the
assistants it covers as it runs (77 of them at the time of writing). Add
`-a claude-code -a cursor` to target specific ones.

The set includes an `AGENTS.md` for anything following that convention (Codex,
Cursor, Gemini CLI); GitHub Copilot reads the same content from
`.github/copilot-instructions.md`. It names the three rules that produce code
which runs and is wrong, and links the API index below — if you already keep an
`AGENTS.md`, paste its sections into yours.

The command installs from `master`. To pin to the release you are running,
point it at that tag instead of `master` in the URL above.

The skills are plain markdown and can be read by any agent, or by a human.

Beyond one guide per subsystem, the entry skill tells an agent what melonJS is
the right engine for and what it is not, turns a kind of game (a platformer, a
puzzle, a shooter) into the skills to read and the example to start from, and
maps the usual engine vocabulary to the names used here. A last one,
`melonjs-testing`, is how an agent checks its own work: run the game in a
headless browser, read the console, drive the controls, look at a frame.

An MCP server gives an assistant tools of its own. The one in
[create-melonjs](https://github.com/melonjs/melonJS/tree/master/packages/create-melonjs#for-a-coding-assistant-the-mcp-server)
creates a game, 2D or 3D, adds plugins, searches and reads the skills, the
examples and the API of the melonJS version the game installed, and checks the
game for the mistakes melonJS does not report, deprecated calls included. It
runs the game too, with the
[inspector plugin's](https://github.com/melonjs/melonJS/tree/master/packages/inspector-plugin#for-a-coding-assistant-the-mcp-server)
own MCP server, whose tools it then offers: the scene tree, values frame after
frame, collisions, exact pixels, screenshots and the console:

```
claude mcp add melonjs -- npx -y create-melonjs@latest mcp
```

For anything the skills do not cover, the complete API is indexed for agents at
[llms.txt](https://melonjs.github.io/melonJS/llms.txt) — every exported class,
function and type with a one-line summary and a link to its reference page,
regenerated on every docs build.

Community
-------------------------------------------------------------------------------
Join us and get help or share your projects :

- [Discord](https://discord.gg/aur7JMk)
- [Wiki](https://github.com/melonjs/melonJS/wiki)
- [FAQ](https://github.com/melonjs/melonJS/wiki/FAQ)

Contributing
-------------------------------------------------------------------------------
We welcome contributions! Please read our [Contributing Guide](CONTRIBUTING.md) before submitting changes or new features.

<a href = "https://github.com/melonjs/melonJS/graphs/contributors">
  <img src = "https://contrib.rocks/image?repo=melonJS/melonjs"/>
</a>

Sponsors
-------------------------------------------------------------------------------
Support the development of melonJS on [GitHub Sponsors](https://github.com/sponsors/melonjs) or [Open Collective](https://opencollective.com/melonjs). Get your logo in our README with a link to your site, or become a backer and get your name in the [BACKERS](BACKERS.md) list. Any level of support is really appreciated and goes a long way!

[![Sponsor on GitHub](https://img.shields.io/badge/Sponsor-GitHub-EA4AAA?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/melonjs) [![Sponsor on Open Collective](https://img.shields.io/badge/Sponsor-Open%20Collective-7FADF2?logo=opencollective&logoColor=white)](https://opencollective.com/melonjs)

[![Melon Gaming](https://user-images.githubusercontent.com/4033090/136695857-d098c27d-f4b2-4c71-8574-b5f4291779cb.png "Melon Gaming")](https://www.melongaming.com)

[![Altbyte Pte Ltd](https://user-images.githubusercontent.com/4033090/136692693-35dca8aa-5012-4a37-9ea2-51640d2e6d73.png "AltByte")](https://www.altbyte.com)
