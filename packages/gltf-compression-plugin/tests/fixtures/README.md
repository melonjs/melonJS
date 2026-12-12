# Test fixtures

| file | how it was made |
| --- | --- |
| `rock.glb` | the Jungle Rabbit example's rock (MIT, made for melonJS) |
| `rock-quantized.glb` | `gltfpack -i rock.glb -o rock-quantized.glb -kn` (gltfpack 1.3.0) |
| `rock-meshopt.glb` | the same with `-c` (`EXT_meshopt_compression`) |
| `rock-meshopt-khr.glb` | the same with `-c -ce khr` (`KHR_meshopt_compression`) |
| `rock-draco.glb` | `gltf-transform draco rock.glb rock-draco.glb` (glTF Transform 4.5.1) |
| `rock-draco-quantized.glb` | `rock-quantized.glb`'s integers compressed with Draco, lossless (see below) |
| `character-quantized.glb` | the 3D Platformer example's `character.glb` (Kenney, CC0), `gltfpack -kn` |
| `character-meshopt.glb` | the same with `-cc`: meshopt with its octahedral, quaternion and exponential filters |
| `quadrants-etc1s.ktx2`, `quadrants-uastc.ktx2` | a 16 × 16 image, red, green, blue and white quarters, ETC1S and UASTC (zstd), with mip levels |
| `quadrants-alpha-etc1s.ktx2` | the same, its right half transparent, ETC1S, no mip levels |
| `quadrants-6x6-etc1s.ktx2` | a 6 × 6 version, ETC1S |
| `palette-uastc.ktx2` | `rock.glb`'s 20 × 1 palette texture, UASTC |
| `rock-ktx2.glb` | `rock.glb` with `palette-uastc.ktx2` added as a `KHR_texture_basisu` image, its PNG kept as the texture's copy |
| `rock-ktx2-only.glb` | the same without the copy, `KHR_texture_basisu` required |

The `.ktx2` files were encoded with Binomial's WebAssembly encoder, Basis
Universal 1.50.0.2 (`webgl/encoder/build/` at tag `v1_50_0_2`), the release
the plugin's transcoder comes from: `BasisEncoder` with `setCreateKTX2File`,
`setKTX2UASTCSupercompression`, `setKTX2SRGBTransferFunc`, `setPerceptual`,
`setMipSRGB` and `setQualityLevel(255)`, `setUASTC` for UASTC and `setMipGen`
for mip levels. The two `rock-ktx2` models add the palette to `rock.glb` as a
buffer view, an image (`image/ktx2`) and the texture's `KHR_texture_basisu`
source.

`rock-draco-quantized.glb` was made with Google's encoder from `draco3dgltf`
1.5.9 (the plugin's decoder package): `MeshBuilder` with
`AddInt16Attribute`, `AddInt8Attribute` and `AddUInt16Attribute`, no
quantization, `MESH_SEQUENTIAL_ENCODING` (edgebreaker drops the model's 8
triangles of no area). It holds integer attributes, as `gltfpack -kn` makes
them, for the decoder to read as such: the positions as `int16` (shifted by
8192, the node's translation moved back by as much), the normals as
normalized `int8`, the texture coordinates as normalized `uint16` spread over
their whole range (16 times `rock-quantized.glb`'s, its texture transform
16 times smaller), and the indices as `uint8`.
