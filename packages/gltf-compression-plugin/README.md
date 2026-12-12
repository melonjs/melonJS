# melonJS glTF Compression Plugin
![melonJS Logo](https://github.com/melonjs/melonJS/raw/master/media/Banner/Banner%20-%20Billboard%20-%20Original%20Logo%20-%20horizontal.png)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/melonjs/melonJS/blob/master/LICENSE)
[![NPM Package](https://img.shields.io/npm/v/@melonjs/gltf-compression-plugin)](https://www.npmjs.com/package/@melonjs/gltf-compression-plugin)
[![jsDeliver](https://data.jsdelivr.com/v1/package/npm/@melonjs/gltf-compression-plugin/badge?style=rounded)](https://www.jsdelivr.com/package/npm/@melonjs/gltf-compression-plugin)

Compressed glTF models for [melonJS](https://melonjs.org/) games.

melonJS loads glTF models (`.glb`, `.gltf`) on its own, quantized ones included. This plugin adds the three compressions glTF tools offer:

| compression | glTF extension | what it makes smaller | made by |
| --- | --- | --- | --- |
| meshopt | `EXT_meshopt_compression`, `KHR_meshopt_compression` | geometry and animation | `gltfpack -c` |
| Draco | `KHR_draco_mesh_compression` | geometry | Blender's glTF export (*Compression*), `gltf-transform draco` |
| KTX2 in Basis Universal | `KHR_texture_basisu` | textures, on the GPU as well as in the file | `gltfpack -tc`, `gltf-transform etc1s` / `uastc` |

- **Each decoder downloads when a model first needs it.** They are WebAssembly, embedded in chunks of their own: a game whose models use meshopt never downloads Draco or Basis, and there is no `.wasm` file to host or bundler setting to make.
- **KTX2 textures stay compressed on the GPU**, transcoded to the best format the device reads (ASTC, BC7, ETC or BC1). `.ktx2` images in Basis Universal also load on their own, through `loader.preload` like any image.
- **Draco and Basis are let go when they are done**: each keeps about 17 MB of memory while loaded, which a game does not need once its models are.

## Install

```sh
npm install melonjs @melonjs/gltf-compression-plugin
```

It needs melonJS 20.20 or later.

## Quick start

```js
import { loader, plugin } from "melonjs";
import { GLTFCompressionPlugin } from "@melonjs/gltf-compression-plugin";

// register the plugin before loading compressed models
plugin.register(GLTFCompressionPlugin);

loader.preload([
    { name: "fox", type: "gltf", src: "models/fox-compressed.glb" },
    { name: "rock", type: "image", src: "textures/rock.ktx2" },
], onload);
```

Compressed models then load as any other; nothing else in the game changes.

## Making compressed models

[gltfpack](https://github.com/zeux/meshoptimizer/tree/master/gltf) makes a model smaller in one step: quantization (which melonJS reads without the plugin) plus meshopt compression.

```sh
npx gltfpack -i fox.glb -o fox-small.glb -c -kn      # meshopt
npx gltfpack -i fox.glb -o fox-small.glb -cc -kn     # meshopt, smaller still
```

`-kn` keeps the names of the model's nodes, which a game finds them by. gltfpack resamples animations at 30 frames a second; `-af 0` keeps the keyframes as they are.

**Textures.** ETC1S is the smallest kind of KTX2 and suits most textures: Kenney's 512 × 512 colormap comes out smaller than its PNG, within 7 levels of 255. It shares its colours across each 4 × 4 block, so a palette whose colours are a pixel or two wide smears: use UASTC for that (`-tu`, about four times the size), or keep it PNG. gltfpack's texture compression needs its native build (from the [meshoptimizer releases](https://github.com/zeux/meshoptimizer/releases)): the npm one has no Basis encoder.

## What a game sees

| situation | without the plugin | with it |
| --- | --- | --- |
| a model that requires Draco or meshopt | fails to load, naming the plugin | loads |
| a model that only uses them, with an uncompressed copy | loads the copy, with a warning | decodes the compressed data, and skips downloading meshopt's copy |
| a KTX2 texture with a PNG or JPEG copy | shows the copy, with a warning | shows the KTX2 texture |
| a KTX2 texture without a copy | fails to load, naming the plugin | shows it |
| a `.ktx2` image in Basis Universal | fails to load, naming the plugin (or the next `src` in its list loads) | loads |

A KTX2 texture becomes plain pixels, rather than a compressed GPU format, on the Canvas renderer, on a device that reads none of the formats, when its size is not a whole number of 4 × 4 blocks, and when it has an alpha channel: melonJS blends premultiplied colours, which compressed blocks cannot hold. HDR KTX2 textures, texture arrays and cube maps are not supported.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| `register @melonjs/gltf-compression-plugin to decode it` (or `to decode them`, for a model's KTX2 textures) | The model or texture is compressed and the plugin is not registered: register it before loading |
| `Plugin version mismatch` when registering it | The game's melonJS is older than 20.20, which the plugin needs |
| `Draco: the primitive does not decode` | The model's Draco data is damaged: export it again |
| `Draco: cannot read … as …`, or `Draco: … has … values a vertex` | The model's accessors do not match its Draco data: export it again |
| `Malformed buffer data` | The model's meshopt data is damaged: compress it again |
| `Basis: …` when a texture loads | The KTX2 file is damaged, HDR, a texture array or a cube map |
| A palette texture looks smeared | Its colours are narrower than ETC1S's 4 × 4 blocks: use UASTC (`gltfpack -tu`), or keep it PNG |
| A model's animation runs a little longer than before | gltfpack resampled it at 30 frames a second: `-af 0` keeps the keyframes |

## Developing

`pnpm -F @melonjs/gltf-compression-plugin test` runs the tests: models compressed by gltfpack, glTF Transform and Draco's own encoder, loaded and compared with their uncompressed copies, damaged ones that must fail saying why, and KTX2 textures transcoded for each set of GPU formats and drawn. `tests/fixtures/README.md` says how each fixture was made.

## License

[MIT](LICENSE). The decoders it embeds keep their own licenses: meshoptimizer (MIT), Draco and Basis Universal (Apache 2.0). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
