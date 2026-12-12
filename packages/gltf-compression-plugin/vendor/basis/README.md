# Basis Universal transcoder

The prebuilt WebAssembly transcoder from
[Basis Universal](https://github.com/BinomialLLC/basis_universal), by Binomial
LLC, under the Apache License 2.0 (`LICENSE`). Copied unchanged from
the repository's `webgl/transcoder/build/` folder at tag `v1_50_0_2` (commit
`b76a431c6a39c07fe8bb2edf1cbf44781150ed6b`):

| file | sha-256 |
| --- | --- |
| `basis_transcoder.js` | `8478b5b6d6b74e7d3082b89f6417321d8d1dc0307f2b30d4484bb11b441696a1` |
| `basis_transcoder.wasm` | `6cf17dc889352c42e9acf8897107978d127005fe3386c36a0e3845e27967630a` |

Basis Universal publishes no official npm package, so the files are kept here.
The build embeds both in the chunk that decodes KTX2 textures.

Why 1.50 rather than a 2.x release: glTF's `KHR_texture_basisu` allows ETC1S
and UASTC (LDR), which 1.50 transcodes to every GPU format melonJS reads. The
2.x transcoders add HDR and new ASTC formats, which glTF does not use, and
double the download (618 kB gzipped once embedded, against 339 kB).
