---
name: melonjs-3d-assets
description: "Use this skill when loading 3D models into melonJS — glTF and GLB scenes, OBJ/MTL models, materials, imported lights, node animation, skinned characters, crossfades and attachments, ground shadows and GPU instancing. Covers level.load options including the async flag, the rightHanded conversion, and exactly what the loader does and does not support. Triggers on: glTF, gltf, glb, OBJ, MTL, 3D model, getGLTF, getOBJ, getMTL, GLTFModel, GLTFScene, level.load glb, rightHanded, lightIntensityScale, castGroundShadow, shadowGroundY, EXT_mesh_gpu_instancing, KHR_lights_punctual, KHR_texture_transform, KHR_mesh_quantization, gltfpack, quantized, Draco, meshopt, KTX2, Basis, alphaMode, doubleSided, map_d, map_bump, normalTexture, normal map, normalize, animationspeed, skinning, skinned mesh, skin, JOINTS_0, WEIGHTS_0, rigged character, Mixamo, crossfade, blend animations, reverseAnimation, setAnimationTime, play backwards, attach to bone, addChildToNode, getNodeTransform, getNodeNames, setNodePose, turret."
license: MIT
---

# Loading 3D assets

> glTF/GLB is the primary path for 3D content, and it goes through the **level
> director** rather than the world directly: `level.load("scene")`, the same call
> a Tiled map uses. OBJ/MTL is the simpler path for a single static model.

## Loading a glTF/GLB scene

```js
await loader.preload([
    { name: "diorama", type: "glb", src: "data/scenes/diorama.glb" },
]);

level.load("diorama", { scale: 50 });
```

`type: "gltf"` (JSON plus external buffers) and `type: "glb"` (single binary)
are both loader types. A self-contained GLB is the better shipping format — one
request, nothing to resolve relatively.

The scene loads under whatever camera the stage has; view it under a `Camera3d`
or it renders flat. See `melonjs-3d` for the camera.

### `level.load` options for glTF/GLB

| option | default | what it does |
|---|---|---|
| `scale` | `1` | pixels per glTF unit, applied to the whole scene. Blender's metre-scale export usually needs 20–100. |
| `container` | `game.world` | where the nodes are added |
| `onLoaded` | `game.onLevelLoaded` | called with the **level id**, not the scene |
| `async` | `false` | return a promise that settles once the scene is in the world, instead of a boolean |
| `rightHanded` | `true` | see below |
| `lights` | `true` | instantiate authored `KHR_lights_punctual` lights as `Light3d` children of `container`; `false` also builds the meshes unlit |
| `lightIntensityScale` | — | keep authored intensity ratios instead of normalising every light to 1 |
| `castGroundShadow` | inherits the app setting (**on**) | blob shadows for this scene's meshes |
| `shadowGroundY` | each object's own base | world Y of the floor the blobs land on |
| `shadowOpacity` | `0.45` | how dark the blobs are |
| `shadowScale` | `1` | blob footprint multiplier; `0` or less hides them |
| `shadowOffset` | `0` | slide them along the light, in blob radii; needs `shadowGroundY`, which is the only way a scene load can name its floor |
| `shadowStretch` | `1` | lengthen them along it, clamped to 3 |
| `shadowDirectionX` / `shadowDirectionZ` | `0` | the ground direction they are cast along |
| `shadowGroundNormal` | world up | up normal of the floor, for a scene that is not level |
| `shadowLight` | — | a `Light3d` to take the direction from, re-read every draw |
| `toonBands` | `0` | cel-shade every lit mesh into this many bands (see `melonjs-3d`) |
| `outlineWidth` / `outlineColor` | `0` / black | an ink outline round every mesh, in world units (see `melonjs-3d`) |
| `outlineMode` | `"world"` | `"screen"` measures `outlineWidth` in pixels, the same thickness near or far |
| `rimLight` / `rimColor` | `0` / white | a rim light on every lit mesh (see `melonjs-3d`) |
| `pickable` | `true` | `false` has `camera.pick` pass over the scene's meshes (see `melonjs-3d`) |
| `uvScale` / `uvOffset` / `uvRotation` / `uvPivot` | `1` / `0` / `0` / `0` | move every mesh's texture over its surface, a copy for each (see `melonjs-3d`) |
| `uvMapping` / `uvBlendSharpness` | `"uv"` / `1` | project every mesh's texture along its own axes (`"object"`) or the world's (`"world"`) instead of its texture coordinates, and how sharply the projections blend (see `melonjs-3d`) |
| `crossfade` | `0` | an animated or skinned asset's default blend between clips, in ms (see Crossfading below) |

Those `game.` defaults are the engine's, not a recommendation. `game` is
whichever `Application` finished `init()` last, so **pass `container`
explicitly** from a `Stage`, where the right one is in your hand:

```js
onResetEvent(app) {
    level.load("sceneId", { container: app.world, scale: 40 });
}
```

`shadowGroundPoint` is **not** on that list, and a scene load drops it without
a warning. One floor POINT shared by every part of a scene would stack the
whole thing's blobs on a single spot, which is nonsense where one floor
HEIGHT is perfectly sensible. Ground that is not flat is a per-object answer:
set it on the parts you want once the load has finished.

`onLoaded` receives the level id — it is a "done" signal, not a handle on the
scene. You need it, or `async`: with the game loop running, `level.load` stops
the loop and defers the actual load to a timer, so by default it returns
*before* anything is in the world.

```js
await level.load("diorama", { scale: 50, async: true });
// the scene is in the world here
```

Note `await level.load("diorama")` without the flag does not await the load — the
call returns a boolean, and `await true` resolves immediately. To get at what was
loaded, load into a container you own, or look the nodes up by their authored
names:

```js
level.load("diorama", { scale: 50, onLoaded: () => {
    const sun = app.world.getChildByName("Sun")[0];   // note: returns an array
    sun.intensity = 2;
}});
```

### The same options from a Tiled `Trigger`

A `Trigger` authored in Tiled forwards these to `level.load()`, so a trigger that
walks the player into a glTF level carries the scene's settings as Tiled
properties:

```js
world.addChild(new Trigger(x, y, {
    shapes: [new Rect(0, 0, 100, 100)],
    to: "diorama",              // the level id — `to`, not `level`
    scale: 50,
    rightHanded: false,
    castGroundShadow: false,
}));
```

Every `level.load` option above travels, including the whole ground-shadow set,
and so do `container`, `onLoaded`, `flatten` and `setViewportBounds`. The list is
**derived** from the options each level format declares beside the code that
reads them, rather than restated, so an option added to a level format arrives
here for free. It used to be hand-written and had fallen three releases behind
the glTF path (#1649).

**`async` is deliberately excluded.** A trigger with a `color` + `duration`
sets it itself, because it needs the promise to sequence its fade and reveal; a
trigger without one loads fire-and-forget and never sets it. Either way an
authored `async` property is ignored rather than honoured.

## `rightHanded` — and the default that differs between the two APIs

glTF is authored **Y-up, right-handed**; melonJS is **Y-down, +Z forward**.
There are two ways to bridge that, and they are not equivalent:

- a **rotation** — preserves chirality, matches the authoring tool
- a **mirror** (negate Y only) — flips the scene left/right

`level.load` defaults `rightHanded: true`, so a scene loaded through the level
director comes in correctly. **The `Mesh` constructor defaults it to `false`**,
so glTF or OBJ geometry you feed to a `Mesh` yourself comes in mirrored unless
you pass `rightHanded: true`. A model that is subtly wrong — text backwards, a
character's gear on the wrong side — is this and nothing else.

Do not add a flip of your own on top; two corrections cancel back to wrong.

## Materials — what actually arrives

The importer covers a deliberate subset:

- `pbrMetallicRoughness` **base colour texture and factor**
- `COLOR_0` **vertex colours**, multiplied with the factor and the texture
- metallic/roughness **factors** converted to the engine's specular model
- `emissiveFactor`, including `KHR_materials_emissive_strength`
- `KHR_materials_unlit` — honoured, for baked/stylised workflows
- `alphaMode: "MASK"` — the cutout threshold is applied
- `doubleSided`
- the base colour texture's sampler: `wrapS` / `wrapT` (repeat by default, as
  the spec says) and `magFilter`
- the base colour texture's `KHR_texture_transform` (offset, scale, rotation),
  applied to the texture coordinates as the model loads. The meshes' own
  `uvScale` / `uvOffset` / `uvRotation` therefore start at their defaults and
  stay the game's to set: scrolling a loaded model's texture moves it on from
  what the material authored, never erases it (`melonjs-3d` covers the UV
  transform). A texture that asks for a second set of texture coordinates
  (`texCoord` 1 or more) is drawn with the first, and the console says so
- quantized vertex data (`KHR_mesh_quantization`, and the normalized
  accessors core glTF allows): see "Smaller files" below
- `normalTexture`, the material's tangent-space normal map, as the mesh's
  `normalMap` (it needs `lit: true` and a `Camera3d`, see `melonjs-3d`), read
  OpenGL-style as the glTF specification requires. It is
  drawn with the base colour's texture coordinates and transform, or with its
  own transform when the material has no base colour texture; a normal map
  moved differently from its base colour is said so in the console. Its
  `scale` (the strength) is not read: anything but 1 is drawn at full
  strength, and the console says so
- `metallicFactor`, `roughnessFactor` and `metallicRoughnessTexture`, as the
  mesh's `metallic`, `roughness` and `metallicRoughnessMap`: how each part
  reflects a camera's sky (`Camera3d#setSky`, see `melonjs-3d`). A factor the
  material does not state is 1, as the specification has it, so a material
  with neither is a rough metal once a sky is set. They also tint the
  approximated highlight the lights give, with or without a sky

`alphaMode: "BLEND"` is read as opaque: the loader does not set `transparent`,
because one loaded mesh can merge materials and the flag routes the whole mesh.
Set `transparent: true` on the part yourself (see `melonjs-3d`).

Not imported: occlusion maps (the red channel of a `metallicRoughnessTexture`,
where many files keep it, is not read either) and emissive textures. Nothing
errors — the material simply arrives without them, which reads as "flatter
than the preview in my authoring tool". Bake what you need into the base
colour.

**Compression is the exception that does error, until the plugin is
registered.** Draco (`KHR_draco_mesh_compression`), meshopt
(`EXT_meshopt_compression`, `KHR_meshopt_compression`) and KTX2 textures
(`KHR_texture_basisu`) are decoded by `@melonjs/gltf-compression-plugin` (see
"Compressed models" below). Without it, a file that requires Draco or meshopt
warns, naming it and the plugin, and fails to load; one that only uses them
(it also carries its meshes uncompressed) warns and loads the copy. A KTX2
texture with a PNG or JPEG copy shows the copy, with a warning; one without
fails the load.

**Any other extension a file requires but the loader does not read** (a
different material model, material variants…) is named in a console warning,
and the model loads without it, as it would have before the check existed. The
extensions it does read — `KHR_mesh_quantization`, `KHR_texture_transform`,
`KHR_materials_unlit`, `KHR_materials_emissive_strength`,
`KHR_lights_punctual` and `EXT_mesh_gpu_instancing` — load without a word.

`textureFilter` on the Application settings (`"auto"` / `"nearest"` /
`"linear"` / `"linear-mipmap"`) drives sampling; glTF materials that declare
their own sampler carry it through. Pixel-art models want `"nearest"`. A mesh
already samples mipmaps under `"linear"`, so `"linear-mipmap"` changes nothing
for one.

### `baseColorFactor` is LINEAR; a `tint` is sRGB
**Pass the factor as a setting and the encoding is done for you.** `Mesh`
takes `baseColorFactor` — `[r, g, b]` in 0..1, linear, which is the form the
loader hands back. A `Mesh` given the glTF's name has it set already; one built
from a node by hand passes the node's own field straight through:

```js
const node = loader.getGLTF("palm").nodes[0];
const mesh = new Mesh(x, y, {
    vertices: node.vertices, normals: node.normals,
    uvs: node.uvs, indices: node.indices, normalize: false,
    baseColorFactor: node.baseColorFactor,   // encoded, not scaled
});
```

The setting's type admits `undefined`, because the loader declares the field
optional and that line has to compile under `exactOptionalPropertyTypes`.
`Sprite3d` forwards it too, and `mesh.setBaseColorFactor(f)` applies one after
construction. For an ordinary sRGB colour use `setTint` instead — the rest of
this section is why the two are different.


The loader handles this for you. It only bites when you build meshes yourself
from `loader.getGLTF(name).nodes` (typed `loader.GLTFData` and
`loader.GLTFNode`), rather than by name (`new Mesh(x, y, { model, node })`),
and reach for the obvious `* 255`:

```js
// WRONG — every untextured material renders far too dark
mesh.tint.setColor(f[0] * 255, f[1] * 255, f[2] * 255, 1);
```

glTF defines `pbrMetallicRoughness.baseColorFactor` in **linear** space (spec
3.9.2), while a melonJS `tint` is 8-bit **sRGB** — the same space as a CSS
colour or a texel out of a PNG. They are not the same number, and the gap is
widest exactly where art tends to live:

| linear | `* 255` | correct | 
|---|---|---|
| 0.05 | 13 | 63 |
| 0.20 | 51 | 124 |
| 0.42 | 107 | 173 |
| 0.72 | 184 | 221 |
| 1.00 | 255 | 255 |

`Color.setLinear` does the encoding for you — it is the linear-space sibling of
`setFloat`, which takes the same `0..1` range but treats it as already-sRGB:

```js
mesh.tint.setLinear(...node.baseColorFactor);   // encodes; what you want
mesh.tint.setFloat(...node.baseColorFactor);    // does NOT encode; too dark
```

It clamps, so the slightly out-of-range factors some exporters emit cannot turn
into `NaN`, and it keeps the encoded value as a float rather than rounding
through 8 bits.

Measured on a scene whose every material went through `* 255`: mean frame luma
85.5 against 147.8 once encoded, with each channel sitting 60 to 73 counts low.

**Fix it early.** It is nearly invisible as a bug, because the scene still
looks coherent — just moody — so lighting and bloom thresholds get tuned
against the wrong values. Correcting the encoding afterwards blows the frame
out and forces a lighting retune, which is a much bigger job than the encode.

This applies only to factors coming out of glTF. Colours **you** author for the
screen, a HUD tint or a glow, are already sRGB: `* 255` is right for those.

## Lights

Authored `KHR_lights_punctual` lights — sun, point, spot — become `Light3d`
children of the container the scene loads into, plus a soft white ambient fill
at intensity 0.3, and each keeps its authored name. A scene carrying any of them
renders through the **lit** path automatically (except `KHR_materials_unlit`
materials); one carrying none renders unlit.

glTF stores physical units — lux for suns, candela for lamps — and a Blender
daylight sun is 1000+, which blows out the engine's stylised shading. So every
light is normalised to intensity 1 by default. To keep the *ratios* the artist
set, scale instead of normalising:

```js
// a 1000-lux sun lands at 1, a 500-lux fill lands at 0.5
level.load("diorama", { scale: 50, lightIntensityScale: 0.001 });
```

A point or spot light reaches as far as its glTF `range`, scaled with the
scene: full strength at the lamp, nothing at `range`. Blender writes it from a
light's **Custom Distance** (Light properties); without one the light falls
back to `Light3d`'s default of 1000 world units, so every lamp lights the
whole level evenly instead of in pools.

Pass `lights: false` to leave the authored lights out. The meshes are then built
**unlit**, so a `Light3d` of your own does not shade them either. To light a
scene your own way, keep the authored lights and retune them by name, or remove
them once the load has finished and add yours: the meshes stay lit.

## Animation

Node-TRS animation **is** supported: translation, rotation and scale channels,
the rigid hierarchical animation used by blocky/low-poly character packs. An
animated asset instantiates as a single `GLTFModel` keeping the node hierarchy
intact, with an API deliberately mirroring `Sprite`. The model carries the asset
name, which is how you get hold of it after loading:

```js
const model = app.world.getChildByName("hero")[0];   // the GLTFModel

model.getAnimationNames();                           // ["idle", "walk", ...]
model.setCurrentAnimation("walk", { loop: true, speed: 1, onComplete });
model.setCurrentAnimation("jump", { next: "idle" }); // chain
model.isCurrentAnimation("walk");
model.play();
model.pause();
model.setAnimationTime(500);                         // like Sprite#setAnimationFrame, in ms
model.getCurrentAnimationTime();                     // like getCurrentAnimationFrame
model.reverseAnimation("open");                      // like Sprite#reverseAnimation
```

`speed` is a playback multiplier (1 = authored speed), not a frame delay. Only
an explicit `loop: false` stops looping. `setCurrentAnimation` **throws** on a
clip name the asset does not define — check `getAnimationNames()` first. Called
with the clip that is already playing it returns at once and ignores its
options, so retime a running clip through `model.animationspeed`, not a second
`setCurrentAnimation(name, { speed })`.

Moving and turning a clip around (20.16):

- **`setAnimationTime(ms)`** moves the current clip to that time and poses it
  at once. A looping clip wraps the time (`setAnimationTime(length)` is its
  first frame); a play-once clip is held between its start and its end and
  plays on from there, even if it had finished. It throws on a time that is
  not a finite number, and does nothing with no clip playing. Use it to start
  a crowd's identical walk cycles out of step.
- **`reverseAnimation(name?)`** plays the clip backwards, as
  `Sprite#reverseAnimation` does: each call turns it around, and it stays
  reversed the next time it is played, starting from its end. A play-once
  clip played backwards ends on its first frame, where `onComplete` and
  `onended` fire. A door's "open" clip reversed is its "close".
- **A negative `speed`** plays the clip backwards as well (both together play
  it forwards). Before 20.16 it froze the clip on its first frame and never
  ended it.

### Placing and moving a model

A `GLTFModel` is placed like any other renderable — `pos`, `depth`, `rotate`
and `scale` move the **whole rig**, and compose with whatever the active clip
is doing, so a walk cycle plays wherever the character stands. They apply just
the same while the clip is paused, finished or was never played, and `scale()`
multiplies the `scale` option the model was built with:

```js
const boat = new me.GLTFModel("boat", { scale: 40, lit: false });
boat.setCurrentAnimation("paddle", { loop: true });
app.world.addChild(boat);

boat.pos.set(steerX, waterLevel);
boat.depth = travelled;
boat.rotate(lean - lastLean, AXIS_Z);   // `rotate` is RELATIVE — feed it the delta
boat.animationspeed = 0.85 + 0.9 * pace; // one authored tempo, many run speeds
```

`yaw` and `lookAt` (20.23) point its front, the file's +Z side: a character
modelled the usual way loads facing the camera, at a `yaw` of `Math.PI`. A model
that goes tail first was made facing -Z: `front: "-z"` (20.24). See
"Making a model face something" in `melonjs-3d`.

Constructing one directly is the way to go when the model is a game object
rather than a scene — `level.load` is for loading a whole scene into the world.
It takes the name since 20.23, and `loader.getGLTF(name)` on any version.

### One prop as a `Mesh`

A tree, a rock, a platform: a model of **one part** can be a plain `Mesh`, by
name (since 20.23):

```js
new Mesh(x, y, { model: "tree", scale: 40, lit: true });
new Mesh(x, y, { model: "rocks", node: "rock_02", scale: 40, lit: true }); // one of a kit
```

- The texture, the material and the way round come from the file; anything given
  in the settings wins.
- `scale` is world units per unit of the model. Give `width` and `height`
  instead to fit it in a box, as an OBJ.
- The part's own origin is what `x`, `y` and the depth place. Where the file
  puts it is ignored; how the file turns and sizes it is kept.
- A file of several parts throws without `node`. To draw them all, or to play
  its clips, use a `GLTFModel`.

Pick `Mesh` for scenery with many copies (they group into shared draws) and for
a collision shape (`TriangleMesh3d.fromMesh(mesh)`), and `GLTFModel` for
anything that moves its parts.

### Skinned characters

A **skinned** mesh — one bound to a skeleton through `JOINTS_0` / `WEIGHTS_0`
and a glTF `skin`, which is what Mixamo, Quaternius, KayKit and most rigged
character packs export — deforms with its joints (20.16). Nothing to opt in:
an asset with a skin loads as a `GLTFModel` (even with no clips), and its clips
drive the joints like any other node.

```js
await loader.preload([{ name: "fox", type: "glb", src: "models/fox.glb" }]);

const data = loader.getGLTF("fox");
// size it from the asset's own bounds rather than guessing the export unit
const scale = 200 / (data.bounds.max[1] - data.bounds.min[1]);
const fox = new GLTFModel(data, { scale, lit: true });
app.world.addChild(fox, 0);
fox.setCurrentAnimation("Walk");
```

How it behaves, so nothing about it is a surprise:

- **The skin is deformed on the CPU**, from the bind pose, on every frame the
  joints move: identical on WebGPU, WebGL and Canvas, at one pass over the
  vertices per frame. A character of a few thousand vertices costs a fraction
  of a millisecond; a crowd of hundreds of skinned characters is the wrong use
  — the GPU has nothing to share between them. Moving or turning the model
  alone does **not** re-skin it.
- **Up to four joints per vertex** (`JOINTS_0` / `WEIGHTS_0`). `JOINTS_1` /
  `WEIGHTS_1` are ignored, so an export with more influences loses the extra
  ones; limit influences to 4 in the exporter. Weights are renormalised to sum
  to 1, and a weight naming a joint the skin does not have is dropped with a
  warning.
- **The skinned mesh's own node transform is ignored**, as the glTF spec
  requires: the joints alone say where it is. Its part `Mesh` sits at the
  model's origin with a cull sphere covering the rig, so it culls where it is
  drawn.
- `data.bounds` is measured on the **skinned rest pose**, so framing a camera
  on it works for a rigged character.
- Each model deforms its **own copy** of the geometry; the descriptor's arrays
  stay the bind pose, so many models can share one loaded asset.
- **Morph targets are not read** (facial blend shapes): the mesh keeps its base
  shape.

### Crossfading between clips

`setCurrentAnimation(name, { crossfade: ms })` blends into the clip instead of
snapping to it — the difference between a walk turning into a run and a walk
*popping* into one. The clip being faded out keeps playing underneath while its
weight falls to 0 (a looping one round its loop, a play-once one, or one
chained with `next`, on to its last frame, which it then holds); with nothing
playing, the blend starts from the rest pose.

```js
fox.setCurrentAnimation("Run", { crossfade: 250 });
fox.setCurrentAnimation("Jump", { loop: false, next: "Idle", crossfade: 150 });
// `next` is entered with the same crossfade
```

Set it once rather than on every call with **`model.crossfade`** (or the
`crossfade` option of `new GLTFModel`, `GLTFScene#addTo` and `level.load`),
like `animationspeed`: every change that does not give its own blends over it,
`play(name)` and the string and function forms included. A call's own
`crossfade` wins, `0` included, which is how one change snaps on a model that
blends by default.

```js
hero.crossfade = 200;
hero.setCurrentAnimation("Run");                    // blends over 200 ms
hero.setCurrentAnimation("Hit", { crossfade: 0 });  // snaps
```

- Switching again **mid-fade** blends from the pose on screen, so mashing
  buttons never pops.
- `pause()` freezes the fade with the clip; `stop()` cancels it.
- Rotations are slerped, translations and scales lerped, per node. It works on
  rigid (node-TRS) rigs as well as skinned ones.
- `crossfade` is ignored by `Sprite` and other frame animations.

Ground speed has to follow the clip too, or the feet skate: tween the speed
over the same duration (`new Tween(pace).to({ value: runSpeed }, { duration: 250 })`).

### Holding things: nodes and attachments

Every glTF node of a model, a part or a skeleton's joint, is reachable by its
name (20.16). `getNodeNames()` lists them, as `getAnimationNames()` lists the
clips.

```js
hero.getNodeNames();       // ["Armature", "mixamorig:Hips", ..., "mixamorig:RightHand", ...]

// keep a sword in the right hand: it follows the clip, the crossfade and the hero
sword.pos.set(0, -12, 0);  // its offset from the hand, along the hand's own axes
hero.addChildToNode(sword, "mixamorig:RightHand");
hero.removeChild(sword);   // drops it

// or just ask where the hand is this frame
const hand = hero.getNodeTransform("mixamorig:RightHand");
spark.pos.set(hand.val[12], hand.val[13], hand.val[14]);
```

- **`addChildToNode(child, name)`** adds the child to the model like
  `addChild`, and moves it to the node every time the model is posed. Its
  `pos` when added is its **offset** from the node; after that `pos` is where
  it is in the world, overwritten each pose, so set the offset first. Adding a
  child already on a node moves it to the new one with the same offset.
- **What turns with the node**: a `Mesh` (either handedness) or a nested
  `GLTFModel`, from the way it was turned when added. A billboard `Sprite3d`,
  a particle emitter or any other renderable only follows the position.
- **The node's scale is never applied.** Mixamo armatures carry a 0.01 scale;
  the sword keeps its own size instead of shrinking with the bone.
- `getChildByName` finds it and `removeChild` takes it off the node; moved to
  another container or destroyed, it stops following.
- **`getNodeTransform(name, out?)`** returns a `Matrix3d`: the node's origin in
  the translation (x, y and depth, the units of `pos`) and its turn, without
  scale, in the rest. A model moved since its last pose is posed again first.
- Both throw on a name the asset does not have: check `getNodeNames()`.

### Moving a part by hand

Turn a turret, a head or a wheel, open a door (20.24):

```js
const start = tank.getNodePose("turret"); // in the model, wherever it stands
const pose = new Matrix3d();

// in update(): turned to `angle` from the way it was modelled
pose.copy(start).rotate(angle, new Vector3d(0, 1, 0));
tank.setNodePose("turret", pose);

tank.resetNodePose("turret"); // back to the clip, or as it was modelled
```

- **The pose is in the model**: its place and turn from the model's origin, in
  the engine's axes (y down, z forward) and at its `scale`. The model moves and
  turns as a whole on its own. `getNodeTransform` is the same in the world.
- **What is under the node follows**: the gun on the turret, and what
  `addChildToNode` put there.
- **It holds over a clip** until it is set again or reset, so a character can
  look at something while it walks. The rest of the model stays animated.
- Take the start from `getNodePose` **once**, before the first `setNodePose`:
  read back each frame, the turns add up.
- The wheels of a car on the Rapier 3D adapter are moved by the adapter
  (`melonjs-physics`).

## Instancing

A node using `EXT_mesh_gpu_instancing` loads as an `InstancedMesh` — one draw
call for every copy, which is the difference between a hundred trees and a
hundred thousand. Export with instancing enabled where your tool supports it.
Sparse accessors on the instancing attributes are rejected with a clear error
rather than silently misplacing every instance.

Face culling is decided once per mesh, so instances with a **negative scale**
(mirrored linked duplicates) render inside-out. Building the scene or model
warns when it meets them; mark the material `doubleSided`, which turns culling
off for the set.

## Ground shadows

```js
level.load("diorama", { scale: 50, castGroundShadow: true, shadowGroundY: 0 });
```

`castGroundShadow` is tri-state: set it and it overrides the application setting
for this scene in both directions; omit it and the scene inherits — and that
setting is `true` by default, so shadows are already on. As a scene-wide opt-in
it skips nodes with no vertical extent — a ground plane is exactly that, and
shadowing it with itself smears a blob across the whole floor. Blob shadows need
a GPU backend and a `Camera3d`; nothing is drawn on the 2D-camera or Canvas
paths.

Omit `shadowGroundY` and each blob sits at its own object's base at full
strength, which is right for props already resting on the ground. Set it when
things jump or fly, so the shadow stays on the floor and shrinks with height.

A blob sits on its caster's x/z by default, so a wide flat-bottomed prop hides
its own shadow under itself. The knob for that is `shadowScale`, which widens
the blob until its edge shows past the prop, or `shadowOffset` plus a direction,
which slides it clear. **Not** `shadowGroundY`: raising that floats the blob up
over the object as a dark ring instead of sliding it out, because it is for
things that leave the ground, not a visibility control.

For a light that is not overhead, name one: `shadowLight` takes the direction
from a `Light3d` and is re-read every draw, so a day or night cycle carries
every shadow in the scene with it. Nothing is inferred — a scene with no named
light and no `shadowDirectionX`/`Z` gets no direction, because a scene with
several lights has no non-arbitrary answer. `shadowStretch` lengthens the blob
along that direction and fades it as it pulls; `shadowGroundNormal` lays it on
a floor that is not level. All of these apply to an `InstancedMesh` too, as one
value for the whole set.

## OBJ/MTL

A different shape entirely: OBJ produces raw geometry you hand to a `Mesh`,
not a scene. Preload the two files and name them in the `Mesh` settings — the
`model` and `material` names are independent, the same name for both is just a
convention:

```js
await loader.preload([
    { name: "fox", type: "obj", src: "models/fox.obj" },
    { name: "fox", type: "mtl", src: "models/fox.mtl" },
]);

const mesh = new Mesh(400, 300, {
    model: "fox",
    material: "fox",        // texture resolved from the material's map_Kd
    width: 200,
    height: 200,
    rightHanded: true,      // the Mesh default is false — see above
});
world.addChild(mesh);
```

**The MTL loader fetches the textures it references itself** — `map_Kd`,
`map_d` and the normal map are resolved relative to the `.mtl` and preloaded for
you, so there is no image entry in the manifest above. Passing `texture:`
explicitly overrides that and pins *one* binding over the whole model, which on
a multi-material model suppresses the per-material texture split; leave it out
unless you mean that.

MTL contributes `Kd` (diffuse tint), `d` / `Tr` (opacity), `Ke` (emissive),
`Ks` + `Ns` (specular highlight), `map_Kd` (diffuse texture), `map_d`
(per-texel opacity) and `map_bump` / `map_Bump` / `bump` / `norm`
(tangent-space normal map — needs `lit: true`, and the tangent frame is derived
per fragment, so the model needs no tangent attribute). The map is read
OpenGL-style, green toward the top of the image, which is what Blender bakes;
for a DirectX-style one set `normalMapInvertY: true` on the `Mesh` (see
`melonjs-3d`). Every normal-map
spelling is read as a normal map even though the format specifies `bump` and
`map_bump` as height maps, because a normal map is what exporters actually
write there. Specular *maps* (`map_Ks`) and the PBR extension's `map_Pr` /
`map_Pm` are not supported and warn — the `Pr` / `Pm` *scalars* are read and
approximated onto the specular terms, the maps would need a real PBR model.

`map_d` cuts out only against a non-zero `alphaCutoff`, and the loader sets
none: pass one in the `Mesh` settings (`alphaCutoff: 0.5`), or nothing is cut
out.

`Ka` (ambient) and `illum` (illumination model) are read onto the material and
readable from `loader.getMTL(name)`, but take no part in shading. That is
deliberate rather than pending: `Ka` predates scene-wide ambient light and would
fight an `"ambient"` `Light3d`, and `illum` enumerates fixed-function
behaviours this renderer has no equivalent for. In particular an `illum` of 0 or
1 nominally means "no specular", and the engine does **not** honour that — `Ns`
stays the only gate, so a model that renders correctly today is not restyled by
a field its exporter wrote inconsistently.

`loader.getOBJ(name)` and `loader.getMTL(name)` return the parsed data if you
want it directly. OBJ has no scene graph, no lights, no animation — use glTF for
anything beyond a single static model.

## Authoring assets for the engine

Notes from modelling props and a rigged character against this loader. They are
Blender-specific in the API details, general in the traps.

### One clip means one action

glTF names an animation after the **action** it came from, so three objects
each carrying their own action export as three separate clips — and a game can
only play one clip at a time, so the other two never move. Put every animated
object in **one action**, using slots (Blender 4.4+):

```python
shared = bpy.data.actions.new("paddle")
for ob in (pivot, shoulder_l, shoulder_r, body):
    ad = ob.animation_data_create()
    ad.action = shared
    ad.action_slot = shared.slots.new('OBJECT', ob.name)
```

Exporting with the scene/whole-timeline mode does **not** merge per-object
actions into one clip — it still emits one per action. Slots are the fix.

In Blender 5.x, `action.fcurves` no longer exists; curves live under
`action.layers[].strips[].channelbags[].fcurves`, and a channelbag identifies
its slot as `cb.slot.identifier` (there is no `slot_identifier`).

### Never re-parent or join a rig that is mid-pose

Both parenting and joining bake the objects' **current world transforms**.
Parenting a child while the parent sits in an animated pose writes the inverse
of that pose into `matrix_parent_inverse`, which silently cancels the animation
— the part renders rigid while the curves still exist. Detach the action, zero
the rig, do the surgery, then reattach:

```python
saved = [(o, o.animation_data.action_slot) for o in animated]
for ob, _ in saved:
    ob.animation_data.action = None
    ob.rotation_euler = (0, 0, 0)
# ...re-parent / join here...
for ob, slot in saved:
    ob.animation_data.action = act
    ob.animation_data.action_slot = slot
```

A joined mesh also inherits the **active** object's scale, so joining into a
box that was scaled to `(0.8, 2.0, 0.1)` leaves a node with that non-uniform
scale and geometry divided back through it. It renders in the right place but
skews flat-shaded normals — apply transforms (`rotation=True, scale=True`)
after joining. Watch for a related trap: setting `ob.scale.x` on a mesh whose
size was already applied *multiplies* rather than replaces it.

### A model only needs to stay split where something animates it

Every glTF primitive is a draw call. Merge everything static into one mesh and
keep separate nodes only for the parts a clip actually drives — a boat with a
rabbit and a paddle went from 28 primitives to 5 that way, with no visible
change.

### One palette strip beats one material per colour

An `InstancedMesh` is **one geometry and one material**, so a prop that wants
five colours cannot use five materials. Give the whole model a single material
whose image is an *N*×1 strip, one pixel per shade, and point each face's UVs
at a cell centre (`u = (cell + 0.5) / N`, `v = 0.5`) with the sampler set to
nearest. A whole scene's palette then costs one tiny texture, a merged mesh can
be twenty colours, and there is nothing to bleed between cells.

Colour-space trap when generating that strip programmatically: Blender's
`image.pixels` are scene-linear floats, but this export path writes them out
**verbatim**, so pre-converting sRGB→linear darkens every colour. White is the
tell — it is the one value identical in both spaces, so if white survives and
everything else came out dark, that is the bug. Verify by decoding the PNG back
out of the GLB and comparing bytes to the source palette.

### Feeding an authored mesh into an `InstancedMesh`

`EXT_mesh_gpu_instancing` covers instances authored *in the file*. When the
game places them itself, give it the model's name (since 20.23):

```js
const trees = new me.InstancedMesh(0, groundY, {
    model: "palm", scale: 40, lit: true, instanceCount: count,
});
```

Before 20.23, take the geometry off the parsed descriptor
(`const node = loader.getGLTF("palm").nodes[0]`, then its `vertices`, `uvs`,
`normals`, `indices` and `image`), with `rightHanded: true`.

**Pass `normalize: false` whenever the geometry comes off a descriptor.** The
default fits the geometry into a unit cube, centred, which throws away the
authored size and the base-on-the-floor origin. Before 20.14 it was worse: the
default normalized the loader's own array in place, so every later mesh built
from that node, and a `level.load` of the same asset, got the shrunken
geometry. A normalized mesh works on a copy now.

`nodes` is one entry **per primitive**, each in its own local space with a
separate `world` matrix — so this only works cleanly when the asset is a single
merged primitive exported with an identity node transform. Model it at the
origin, base on the floor, and apply transforms before exporting.

One geometry stamped out hundreds of times reads as one object *copied*
hundreds of times, so vary each instance in its transform. Rotate **after**
translating, or the instance swings around the group origin instead of turning
where it stands:

```js
// in the model's space: its units, Y up, and a glTF's Z the other way too
placement.identity().translate(x / s, -y / s, -z / s)
         .rotate(math.randomFloat(0, Math.PI * 2), AXIS_Y);
const j = math.randomFloat(0.82, 1.18);
placement.scale(j, j, j);
```

Sizing every prop against **one** scale constant, rather than giving each its
own, keeps "this looks wrong" a modelling question instead of a scaling one.

## Smaller files: quantized models

A model's vertex data is mostly 32-bit floats. **Quantizing** stores positions,
normals and texture coordinates as 8- or 16-bit integers instead
(`KHR_mesh_quantization`), which the loader reads back to floats as it loads.
Everything downstream sees the floats: picking, bounds, skinning, physics
(`TriangleMesh3d.fromMesh`) and the shaders work as with the original.

[gltfpack](https://github.com/zeux/meshoptimizer/tree/master/gltf) quantizes
by default:

```sh
npx gltfpack -i rock.glb -o rock-small.glb -kn
```

- **What it saves** is mostly vertex and animation data, so it shows most on
  models whose geometry and clips outweigh their textures: the skinned Fox of
  the examples drops from 163 kB to 84 kB, a 5 kB rock to 3.8 kB. A model that
  is mostly texture saves little; shrink the image instead.
- **`-kn` keeps the named nodes.** gltfpack otherwise merges the nodes it
  considers static, and their names go with them: a game that finds a node by
  name (`addChildToNode`, `getNodeTransform`, `getNodeNames`) no longer finds
  it.
  Animated nodes and a skin's joints are kept either way.
- **It resamples clips at 30 frames a second**, which can lengthen one by up to
  a frame (the Fox's Walk goes from 0.708 to 0.733 s). A game that times
  something to a clip's exact length reads it again from
  `loader.getGLTF(name).animations`, or keeps the keys with `-af 0`.
- **Its texture coordinates rely on `KHR_texture_transform`**, which maps the
  integers back onto the texture; the loader applies it as it loads.
- **Precision:** the defaults (14-bit positions, 8-bit normals, 12-bit texture
  coordinates) are invisible on game models. A very large single mesh, such as
  a whole terrain, can show steps at 14 bits: raise it with `-vp 16`.
- A file quantized this way is still a plain `.glb`: preload it as one, no
  plugin needed.

## Compressed models: meshopt, Draco and KTX2

Compression makes a file smaller again, and needs a decoder at load time:
register `@melonjs/gltf-compression-plugin` once, before loading, and
compressed models then preload and load as any other.

```js
import { GLTFCompressionPlugin } from "@melonjs/gltf-compression-plugin";

await app.init();
plugin.register(GLTFCompressionPlugin);
await loader.preload([{ name: "fox", type: "glb", src: "models/fox-small.glb" }]);
```

| compression | made with | compresses | the decoder a game downloads, the first time a model needs it |
|---|---|---|---|
| meshopt | `npx gltfpack -i fox.glb -o fox-small.glb -c -kn` (`-cc` smaller still) | geometry and animation, on top of quantization | about 8 kB |
| Draco | Blender's glTF export, *Compression*; `gltf-transform draco` | geometry | about 100 kB |
| KTX2 (Basis Universal) | `gltfpack -tc` (its native build: the npm one has no texture encoder); `gltf-transform etc1s` / `uastc` | textures, which also stay compressed on the GPU | about 350 kB |

(Sizes gzipped. Each decoder is WebAssembly embedded in a chunk of its own,
so there is no `.wasm` file to host and no bundler setting.)

- **Pick meshopt** for models from gltfpack: the smallest decoder, and it
  compresses animation too. **Draco** when the model comes straight from
  Blender's exporter. **KTX2** when textures are what weighs: big or many of
  them, or GPU memory on phones.
- **Compressed data is not bit-for-bit.** `gltfpack -cc` filters normals and
  rotations, and Draco quantizes and reorders vertices and triangles: a game
  that reads `getGLTF(name).nodes` sees the same shape, not the same arrays.
- **KTX2: ETC1S or UASTC.** ETC1S (`gltfpack -tc`) is the smallest, and suits
  most textures: a 512 × 512 Kenney colormap comes out smaller than its PNG,
  within 7 levels of 255. It shares colours across each 4 × 4 block, so a
  palette whose colours are a pixel or two wide smears: use UASTC for that
  (`gltfpack -tc -tu`, about four times the size), or keep it PNG.
- **Which KTX2 textures stay compressed on the GPU:** opaque ones whose sides
  are whole numbers of 4 × 4 blocks, on a GPU renderer that reads ASTC, BC7,
  ETC or BC1 (every current device reads one). The others become plain pixels:
  a texture with **alpha** (melonJS blends premultiplied colours, which
  compressed blocks cannot hold), on the **Canvas** renderer, or of an odd
  size. HDR KTX2, texture arrays and cube maps are not supported.
- **A `.ktx2` image loads on its own** too, with the plugin: `{ type: "image",
  src: "rock.ktx2" }`, transcoded for the renderer in use. A `src` list with a
  PNG after it loads the PNG where the plugin is missing.
- **After `app.init()`**, like every compressed texture: which GPU formats it
  can be transcoded to is only known once the renderer exists, and a load
  before fails naming `app.init()`.
- **Draco and Basis are let go a second after their last decode**: each keeps
  about 17 MB of memory while loaded. A later load compiles them again, which
  takes milliseconds.

`GLTFUtils.setDecoder(extension, decoder)` is what the plugin calls: a game
can set its own decoder for one extension the same way, or remove one with
`undefined`.

## Packaging

A self-contained GLB is one file with nothing to resolve — the safest thing to
ship. External references still work in both formats: `.bin` buffers and image
`uri`s are resolved **relative to the asset's own URL** (a GLB with an external
texture loads as-shipped). But an external file that 404s rejects the parse, so
the whole asset fails to load rather than arriving partially — no untextured
fallback. Note that `loader.setBaseURL("*", …)` deliberately skips `gltf`,
`glb`, `obj` and `mtl` for this reason; set those types individually if you
need a prefix.

## Symptom → cause

| symptom | cause |
|---|---|
| model mirrored — text backwards, gear on the wrong side | `Mesh` defaults `rightHanded` to `false`; pass `true` |
| model upside down | a manual axis flip on top of the loader's conversion |
| scene is enormous or invisibly small | `scale` left at 1 against a metre-scale export |
| the asset fails to load entirely | an external buffer/image `uri` that 404s, or compression with no decoder (Draco, meshopt, KTX2 textures): the console names it and the plugin |
| `register @melonjs/gltf-compression-plugin to decode it` (or `them`) | the model, its KTX2 textures or a `.ktx2` image are compressed: `plugin.register(GLTFCompressionPlugin)` before loading |
| `… is a compressed texture, made for the renderer: load it after app.init()` | a model with KTX2 textures, or a `.ktx2` (`.dds`, `.ktx`…) image, was loaded before `await app.init()` |
| a model with KTX2 textures warns and shows PNG or JPEG ones | the plugin is not registered: the model's copies are shown |
| a palette-coloured model's colours bleed into each other after `gltfpack -tc` | its colours are narrower than ETC1S's 4 × 4 blocks: `-tc -tu` (UASTC), or keep the palette PNG |
| a KTX2 texture with alpha takes as much GPU memory as a PNG | it is transcoded to plain pixels: compressed blocks cannot be premultiplied |
| `Basis: …` when a texture loads | a damaged KTX2, or an HDR one, a texture array or a cube map |
| `Draco: …` or `Malformed buffer data` when a model loads | its Draco or meshopt data is damaged, or does not match its accessors: export or compress it again |
| `Draco: the primitive does not decode` | the model's Draco data is damaged: export it again |
| everything is blown out white | authored lux/candela intensities; use `lightIntensityScale` |
| authored lamps light the whole level evenly, with no pools of light | they carry no `range`: set each light's Custom Distance in Blender before exporting |
| materials flatter than the authoring-tool preview | occlusion and emissive *textures* are not imported; normal and metallic-roughness maps are, but only show on a `lit` mesh under a `Camera3d` (the second with a `setSky` sky) |
| metals look like flat paint, with no shine (before 20.22) | glTF metallic and roughness were not read and there was no sky to reflect: update, and give the camera a `setSky` |
| a glTF model's normal-mapped surfaces come out flat (before 20.22) | its `normalTexture` was not read: update |
| the console says a model draws a normal map "at a strength of" something | `normalTexture.scale` is not read: the map is drawn at full strength; bake the strength into the map in the authoring tool |
| a model run through gltfpack loads with no error, but its texture is smeared into streaks or its lighting is wrong (before 20.20) | its quantized vertex data and the texture transform mapping it back were not read: update |
| after gltfpack, `addChildToNode` or `getNodeTransform` cannot find a node | gltfpack merged the static nodes, and their names with them: run it with `-kn` |
| a tiled or offset texture authored in Blender draws untiled (before 20.20) | its `KHR_texture_transform` was not read: update |
| the console says a model "requires" an extension "the loader does not read" | it loaded without that extension, which may change how it looks; export it again without it if it matters |
| a texture shows the wrong part of the image, and the console mentions `texCoord` | the material draws it with a second set of texture coordinates, which is not read: give it the first in the exporter |
| a glTF `alphaMode: "BLEND"` material draws opaque | the loader does not set `transparent`; set it on that part yourself |
| an MTL `map_d` cuts nothing out | it needs a non-zero `alphaCutoff`, which the loader does not set |
| a mesh built from `getGLTF(name).nodes` comes out unit-sized | `normalize` defaults to `true`; pass `normalize: false` to keep the authored units |
| after one normalized mesh of a model, the scene or other meshes of that model load shrunken (before 20.14) | the default normalized the loader's cached array in place; update, or pass `normalize: false` |
| some copies in an imported scatter render inside-out | negative-scale (mirrored) instances under per-mesh face culling; make the material `doubleSided` |
| a character does not deform (before 20.16) | vertex skinning was not supported: update |
| a skinned character is a crumpled ball or a spike at the origin | weights all zero or exported for more than 4 influences — limit influences to 4 per vertex in the exporter |
| a skinned character's face does not change expression | morph targets (blend shapes) are not read |
| a skinned character is tiny or enormous | its export unit (often centimetres): size it from `data.bounds` rather than a fixed `scale` |
| switching clips pops from one pose to the next | no `crossfade`: `setCurrentAnimation(name, { crossfade: 200 })`, or `model.crossfade = 200` for every change |
| one change should snap on a model that blends by default | give that call `{ crossfade: 0 }` |
| a clip at a negative `speed` freezes on its first frame and never ends (before 20.16) | update; `reverseAnimation()` says the same thing more plainly |
| `setAnimationTime(length)` shows the first frame | the clip loops, so the time wraps; play it with `loop: false` to hold the end |
| a reversed clip starts from its end the next time it plays | a clip stays reversed until reversed again, as on a `Sprite` |
| `addChildToNode` / `getNodeTransform` throws "node … not defined" | a name the asset does not have; check `getNodeNames()` (Mixamo prefixes `mixamorig:`) |
| a part turned with `setNodePose` spins faster and faster | the pose was read back with `getNodePose` and turned again: turn a copy of the one read at the start |
| a part keeps still while the clip should move it | `setNodePose` holds it: `resetNodePose(name)` |
| an attached child jumps back to the node after setting its `pos` | `pos` is overwritten each pose; set the offset before `addChildToNode` |
| an attached sword points the wrong way | it keeps the turn it had when added; turn it (`currentTransform.rotate`) before adding |
| a billboard attached to a hand does not turn with it | billboards keep facing the camera and only follow the position |
| the feet skate during a crossfade | the ground speed changes instantly while the legs blend; tween the speed over the same duration |
| animation names come back empty | the asset has no animation clips (a rig exported without its actions) |
| `setCurrentAnimation(name, { speed })` changes nothing | that clip is already playing, so the call returns at once; set `animationspeed` |
| `model.scale(2)` throws "not a function" on a `GLTFModel` (before 20.14) | the `scale` option hid the method: update |
| a `GLTFModel` ignores `pos` / `rotate` once its clip is paused or finished (before 20.14) | it was only re-posed while a clip played: update |
| parts of a `GLTFModel` are drawn at the origin, or where they were last seen, when the camera is turned in a paused game (before 20.26) | it was only placed by its update, which is skipped out of view and while paused: update |
| a hundred copies tank the frame rate | exported without `EXT_mesh_gpu_instancing` |
| a whole scatter looks like one object repeated | every instance shares the group transform — vary yaw/scale per instance, rotating *after* the translate |
| three clips where you authored one | one action per object; use a single action with a slot each |
| one part of a rig renders rigid while its curves exist | it was re-parented mid-pose, baking the inverse into `matrix_parent_inverse` |
| a merged mesh lights wrong along one axis | it inherited the active object's non-uniform scale on join — apply transforms |
| an authored palette comes out uniformly dark, but white is correct | linear values written to a strip that is saved verbatim |
| every untextured glTF material renders too dark, white unaffected | `baseColorFactor` is linear and a `tint` is sRGB — `tint.setLinear(...)`, not `* 255` or `setFloat` |
| `Mesh: '…' is a glTF model of N parts` | a `Mesh` is one part: pass `node` with one of the names the error lists, or use a `GLTFModel` |
| `getGLTF(name).nodes[0]` geometry lands in the wrong place | `nodes` is per primitive, each with its own `world`; merge to one primitive and export at the origin |
| a prop casts no visible shadow | wide and flat-bottomed — the blob is under it; `shadowGroundY` haloes it rather than revealing it |
| shadows only show on casters near the camera | `shadowGroundY` is on the wrong side — Y-down means the floor is a **greater** y, so a `pos.y - lift` puts the blob inside the caster and the depth test leaves only a hairline ring |
| a shadow smeared across the whole floor | a ground plane cast its own blob — use the scene-wide opt-in |
| an indoor level's floor (or water) is dark in big soft patches, whatever lights it | its walls, vault and other architecture each cast a blob the size of their footprint (ground shadows are on by default): `level.load(id, { castGroundShadow: false })` for a level, and blobs only for props |
| `onLoaded` gets a string, not the scene | it is called with the level id; load into your own container instead |
| scene renders flat and unlit | no `Camera3d` — the 2D-camera path is CPU-projected and unlit (with a `Camera3d` on Canvas you get a black canvas instead) |
| scene renders in perspective but unlit | the asset carries no sun, point or spot light (or was loaded with `lights: false`), so its meshes are built unlit; author one in the asset and tune it at runtime by name |

## Related skills

- `melonjs-3d` — conventions, `Camera3d`, meshes, `Light3d`, instancing, and
  `camera.setFog` (an outdoor scene almost always wants it; it is set on the
  camera, so a loaded scene needs no per-node work)
- `melonjs-lighting` — the 2D `Light2d` system; imported lights are `Light3d`,
  covered in `melonjs-3d`
- `melonjs-loading-assets` — the loader, asset types and base URLs
- `melonjs-plugins` — the Spine plugin, for skeletal characters, and the glTF
  compression plugin
