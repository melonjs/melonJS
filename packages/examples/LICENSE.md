# Examples — License & Credits

## Source code

The MIT License

Copyright (C) 2011 - 2026 AltByte Pte Ltd

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies
of the Software, and to permit persons to whom the Software is furnished to do
so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Third-party assets

### `aquarium` and `masking` examples

The texture atlas in `public/assets/aquarium/aquarium.webp` was contributed by
a melonJS user with their aquarium demo (adapted here to the `toFrameTexture`
API). It packs a top-down seabed background ("Free Top-Down Seabed Objects
Pixel Art"), a fish animation sheet, and a water-surface texture. Provided by
the contributor for use in the melonJS examples; refer to the original asset
packs for any upstream attribution terms.
The `masking` example uses its fish.

### `pool-matter` example

Pool table backdrop and 16 numbered-ball sprites in
`public/assets/pool-matter/img/` are derived from **"8-ball Pool Assets"**
published by Casino RPG on OpenGameArt.org:

<https://opengameart.org/content/8-ball-pool-assets?destination=node/68636>

These assets are released under **CC0 1.0 Universal (Public Domain
Dedication)** — no attribution legally required, but provided here as a
courtesy to the original creator.

### `isometricDungeon` example

The dungeon tileset (`public/assets/isometricDungeon/dungeon.png`) and the hero
atlas (`hero.png` / `hero.json`) are built from **"Isometric Miniature
Dungeon"** published by Kenney:

<https://www.kenney.nl/assets/isometric-miniature-dungeon>

The pieces and the character frames are scaled to half size and packed into
one tileset image and one trimmed atlas; the map (`dungeon.tmx`) was generated
for this example and can be edited in Tiled. Released under **CC0 1.0
Universal (Public Domain Dedication)** — no attribution legally required,
credited here as a courtesy.

The wall torch (the last two pieces of the tileset) is not Kenney's: it was
modelled and rendered for this example in the same projection and light as
the pack, and is released under the same CC0 terms. Its flame is particles,
drawn by the example.

The sound effects in `public/assets/isometricDungeon/sfx/` (footsteps, the
door, the chest's latch and coins, the gate) are from Kenney's **"RPG
Audio"** and **"Impact Sounds"** packs, also CC0:

<https://www.kenney.nl/assets/rpg-audio> ·
<https://www.kenney.nl/assets/impact-sounds>

The dungeon's ambience (`sfx/dungeonAmbience`, the draught and the water
drips) was synthesised for this example rather than recorded, and is released
under the same CC0 terms.

The Kenney logo (`kenney-logo.png`), shown in the corner of the game to credit
the assets, is Kenney's own (<https://www.kenney.nl>) and is not covered by
the CC0 terms above.

### `multiMaterialMesh` example

Spacecraft 3D models (`craft_speederA`, `craft_speederB`, `craft_racer`,
`craft_miner`) in `public/assets/multiMaterialMesh/` are taken from
**"Space Kit (2.0)"** published by Kenney:

<https://www.kenney.nl/assets/space-kit>

Released under **CC0 1.0 Universal (Public Domain Dedication)** — no
attribution legally required, credited here as a courtesy.

### `waterOverworld` example

The Water Overworld example (`waterOverworld/`) uses the
**"Free Pixel Art Side Scroller Asset Pack (32x32) Overworld"** published by
**GandalfHardcore**, free to use:

<https://gandalfhardcore.itch.io/free-pixel-art-sidescroller-asset-pack-32x32-overworld>

### `materialTextures` example

The models (`crate.obj`, `panel.obj`), their material files and every
texture in `public/assets/materialTextures/` were authored for this
repository — hand-written geometry and procedurally generated maps. No
third-party assets, no attribution required. The ball re-uses the shared
`assets/mesh3d/sphere.obj` primitive from the mesh3d example.

### `skyReflections` example

`public/assets/skyReflections/voxel_sunset.jpg` (the panorama the sphere
reflects) was made for this example by
`src/examples/skyReflections/build_voxel_world.py`, in Blender, from no outside
asset, and falls under the MIT License above.

### `floodedSewer` example

`public/assets/floodedSewer/` (the level and the panorama it reflects) was made
for this example by `src/examples/floodedSewer/build_sewer.py`, in Blender,
from no outside asset, and falls under the MIT License above. Its lettering is
shaped from Blender's built-in font, **Inter** (SIL Open Font License 1.1).

### `gltf` examples

The 3D scenes in `public/assets/gltf/` are authored/assembled from CC0 kits
published by Kenney:

- `platformer-diorama.glb` (**glTF Scene**; its blocks and props build the
  **Isometric 3D** board) — **"Platformer Kit"**
  (<https://www.kenney.nl/assets/platformer-kit>)
- `character.glb` (**glTF Animated Model**, **Isometric 3D**, **Toon Shading**) — **"Blocky Characters"**
  (<https://www.kenney.nl/assets/blocky-characters>)

All released under **CC0 1.0 Universal (Public Domain Dedication)** — no
attribution legally required, credited here as a courtesy.

The **Night City Flythrough** example uses no external assets — its city is
generated procedurally from raw mesh data at runtime.

### `skinnedCharacter` example

`public/assets/skinnedCharacter/fox.glb` is the **"Fox"** model from the
Khronos glTF Sample Assets
(<https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Fox>),
unchanged:

- model © 2014 **PixelMannen** — **CC0 1.0 Universal**
- rigging and animation © 2014 **tomkranis** — **CC BY 4.0**
  (<https://creativecommons.org/licenses/by/4.0/>)
- conversion to glTF © 2017 **@AsoboStudio** and **@scurest** — **CC BY 4.0**

### `autoInstancing`, `mesh3dMaterial`, `picking`, `slingshot` and `toon` examples

The animal models and `Textures/colormap.png` in `public/assets/mesh3d/kenney/`
are **"Cube Pets (2.0)"** published by Kenney
(<https://www.kenney.nl/assets/cube-pets>), released under **CC0 1.0
Universal**.

The Kenney logo (`public/assets/mesh3d/kenney/kenney_logo.png`), shown in the
bottom-right corner of every example built on Kenney's assets to credit them,
is Kenney's own (<https://www.kenney.nl>) and is not covered by the CC0 terms.

### `platformer3d` example

The character, platforms, blocks, coin, flag, cloud and grass models with their
`Textures/colormap.png`, the sound effects in `sfx/`, and the sprites
`particle.png` and `coin.png` in `public/assets/platformer3d/` are from the
**"Starter Kit 3D Platformer"** published by Kenney:

<https://github.com/KenneyNL/Starter-Kit-3D-Platformer>

The kit's assets (3D models, sprites and sound effects) are released under
**CC0 1.0 Universal (Public Domain Dedication)** — no attribution legally
required, credited here as a courtesy. Only the assets are used: the kit's
Godot project and scripts (MIT) are not. The files are unchanged, apart from an
`.mp3` copy of each `.ogg` sound, encoded for the browsers that do not play
Ogg Vorbis.

### `textureMapping` example

`public/assets/textureMapping/town/town.glb` is built from models of four kits
published by Kenney: **"City Kit (Commercial)"**, **"City Kit (Suburban)"**,
**"City Kit (Roads)"** and **"City Kit (Industrial)"**
(<https://www.kenney.nl/assets/city-kit-commercial>,
<https://www.kenney.nl/assets/city-kit-suburban>,
<https://www.kenney.nl/assets/city-kit-roads>,
<https://www.kenney.nl/assets/city-kit-industrial>), released under **CC0 1.0
Universal**. The models and their `colormap.png` textures are placed into one
glTF file, unchanged apart from their tangents (removed); the file is then
quantized and compressed with meshopt. Every other texture in the example is
drawn at run time.

### `solitaire` example

The cards (`public/assets/solitaire/cards.png`) are from **"Playing Cards
Pack"** published by Kenney:

<https://kenney.nl/assets/playing-cards-pack>

Released under **CC0 1.0 Universal (Public Domain Dedication)** — no attribution
legally required, credited here as a courtesy.

### `text` example

Pixel bitmap fonts `minogram` and `thick` in `public/assets/text/` are from
**"Pixel Bitmap Fonts (PNG + XML)"** by frostyfreeze:

<https://frostyfreeze.itch.io/pixel-bitmap-fonts-png-xml>

Credited here to the author; refer to the pack page for its license terms. The
originals are AngelCode BMFont **XML** (`minogram_6x10` / `thick_8x8`); they were
converted to the `.fnt` text format for this example (in the PNG
atlases, only the room between the letters was changed).
The `aseprite` example uses `minogram` too, and the `solitaire` example both.

The dialogue panel `panel.png` and the web font `kenvector_future.woff2` in the
same folder are from UI packs published by **Kenney** (<https://www.kenney.nl>),
released under **CC0 1.0 Universal (Public Domain Dedication)** — no attribution
legally required, credited here as a courtesy.

### `earthDefender` example

The Earth, the hexagonal glass dome and the five asteroid shapes in
`public/assets/earthDefender/` were modelled for this example and are covered
by the MIT license above, as are the rock colour and normal maps, the nebula,
and everything else the example generates at run time. The saucer, the bomb
and the drone sound come from elsewhere and are credited below.

The flying saucer `ufo.glb` is derived from a model by **RayB2**, released
into the public domain under **CC0 1.0**
(<https://creativecommons.org/publicdomain/zero/1.0/>). It was re-exported for
this example: the open edges filled, and its materials rebuilt as Principled
BSDF so they survive the glTF round trip.

The bomb `bomb.glb` is derived from the **KayKit Mini-Game Variety Pack** by
**Kay Lousberg** (<https://kaylousberg.com>), released under **CC0 1.0**. It was
cut below the band and re-exported so that it stands flat where it lands.

The sound effects in `sfx/` are from the **Sci-Fi Sounds** pack by **Kenney**
(<https://www.kenney.nl>), released under **CC0 1.0**: the saucer's engine note
`earthDefenderUfoDrone.*` is `spaceEngine_003`, and the gun's five takes
`earthDefenderLaser0-4.*` are `laserLarge_000` to `laserLarge_004`, played at
random so the same shot is never heard twice running. Crediting Kenney is explicitly not mandatory and
it is done anyway, as with the other CC0 work here.

It is not the published file: the saucer's drone loops for as long as it is in
the sky, and the original is a one-shot with an attack at the front and a fade
at the back, so looping it pumped. The sustained body was taken, its tail
folded back over its head with an EQUAL-POWER crossfade, and the result
normalised. Equal power rather than linear because the two ends are
uncorrelated noise and a linear fade leaves an audible dip exactly at the loop
point.

The title screen's music `bgm/earthDefenderMenu.*` is the "menu/industry"
track from **"Atmospheric puzzles"** by **legoluft**, the music of the Krank
game, submitted to OpenGameArt by qubodup and released under **CC0 1.0**:

<https://opengameart.org/content/atmospheric-puzzles>

CC0 asks for nothing and it is named anyway. Converted from the pack's OGG to
an additional MP3 for the browsers without Vorbis; neither was otherwise
edited.

The game's music `bgm/earthDefenderBattle.*` is **"Space Boss Battle Theme"**
(Orbital Colossus) by **Matthew Pablo** (<https://www.matthewpablo.com>),
licensed under **Creative Commons Attribution 3.0**
(<https://creativecommons.org/licenses/by/3.0/>):

<https://opengameart.org/content/space-boss-battle-theme>

That license REQUIRES attribution, and the author asks to be credited as
"Music by Matthew Pablo, www.matthewpablo.com", which is why he is named in
the example's Credits panel as well as here. The source MP3 was re-encoded
to a lower bit rate and transcoded to OGG; it was not otherwise edited. Note
the author states the track does not loop seamlessly as published and offers
a loopable version on request.

The display face `font/future-earth.ttf` is the FontStruction **"Future
Earth"** by **V. Sarela**:

<https://fontstruct.com/fontstructions/show/477551>

licensed under **Creative Commons Attribution-NoDerivatives 3.0**
(<http://creativecommons.org/licenses/by-nd/3.0/>). The archive's own
`license.txt` and `readme.txt` ship alongside it, as that license requires.

### `spine` example

The characters in `public/assets/spine/data/` are the example projects of the
Spine Runtimes, by Esoteric Software:

<https://github.com/EsotericSoftware/spine-runtimes/tree/4.3/examples>

They are shown here to demonstrate the Spine plugin, and are not covered by
the license of the source code above. Each keeps its own license, as it comes
with the character, in `public/assets/spine/licenses/`:

- **Alien, Celestial Circus, Cloud Pot, Coin, Diamond, Goblins, Mix and Match,
  Owl, Powerup, Raptor, Snowglobe, Speedy, Spineboy, Stretchyman, Tank, Vine
  and Windmill**: Copyright (c) Esoteric Software LLC. The images may be
  redistributed with their license file, and not used commercially.
- **Dragon**: Copyright (c) 2013, Thiago Brayner
  (<http://www.thiagobrayner.com>). Provided for demonstration purposes only:
  not to be redistributed, nor used as the basis for derivative work.
- **Hero**: Copyright (c) 2014, XDTech. Provided for demonstration purposes
  only: not to be redistributed, nor used as the basis for derivative work.

For a game of your own, use characters of your own.

### `toyCarRace` example

The 3D models in `public/assets/toyCarRace/` (the cars, the pieces of road, the
gates, trees, supports and items) with their `Textures/colormap.png` are from
the **"Toy Car Kit"** published by Kenney:

<https://www.kenney.nl/assets/toy-car-kit>

The sounds in `sfx/` and `smoke.png` are from Kenney's **"Starter Kit Racing"**
(<https://github.com/KenneyNL/Starter-Kit-Racing>), which credits the skid
sound to **Landeplage**. Both are released under **CC0 1.0 Universal (Public
Domain Dedication)**: no attribution legally required, credited here and on the
title screen as a courtesy. The files are unchanged, apart from an `.mp3` copy
of each `.ogg` sound. Only the kit's assets are used, not its code.

`floor.png` was made for this example. The typeface is **Fredoka**, see
`petParade` below.

### `pocketRacers` example

The pictures in `public/assets/pocketRacers/` (`tiles.png`, `objects.png` and
`vehicles.png`, with `vehicles.xml`) are from the **"Racing Pack"** published by
Kenney:

<https://www.kenney.nl/assets/racing-pack>

It is released under **CC0 1.0 Universal (Public Domain Dedication)**: no
attribution legally required, credited here and on the title screen as a
courtesy. The files are renamed, and `vehicles.xml` gives the new name of its
picture; they are otherwise unchanged. The circuit, `circuit.tmj`, was made for
this example. The sounds, `smoke.png` and the typeface are those of
`toyCarRace` above.
The `cacheAsTexture` example uses `vehicles.png` and `vehicles.xml` too, with a
font of `raptorRush` below.

### `petParade` example

The typeface `font/Fredoka.woff2` is **Fredoka**, by The Fredoka Project Authors
(<https://github.com/hafontia/Fredoka-One>), under the **SIL Open Font License
1.1**: its text ships alongside as `font/OFL.txt`. The models are Kenney's, see
below.

### `compressedTextures` example

The photo, `shannon-*`, comes from
[toji/texture-tester](https://github.com/toji/texture-tester) and
[toji/web-texture-tool](https://github.com/toji/web-texture-tool) by Brandon
Jones, the latter under the **MIT License**. The formats they do not have are
made from it.

### `gradients` example

The bitmap fonts in `public/assets/gradients/font/` (`fredoka-title` and
`fredoka-small`) are made from **Fredoka**, see `petParade` above, under the
same **SIL Open Font License 1.1**: its text ships alongside as `font/OFL.txt`.

### `jungleRabbit` example

The 3D models in `public/assets/jungleRabbit/` — boat, carrot, log, rock, palm,
fern, leaves, flowers and bird — were modelled for this example and are covered
by the MIT license above, as is the procedurally generated terrain and water.
The `groundShadows` example borrows the same models rather than shipping its
own, so this covers both.

The music track `bgm/jungle-theme.mp3` is by **Vlad Krotov**, published on
Pixabay:

<https://pixabay.com/users/vladkrotov/>

Released under the **Pixabay Content License** — free for commercial and
non-commercial use, no attribution required. Credited on the example's title
screen and here as a courtesy, unlike the display face below, whose credit is
a condition of using it.

The display face `font/Crang.woff2` was created by **Caveras** with FontStruct:

<https://fontstruct.com/fontstructors/caveras>

⚠️ Released under **CC BY-NC-SA 4.0** — attribution, share-alike, and
**non-commercial use only**. This is the one asset in the examples that is not
free for commercial reuse: if you copy this example into a commercial game, you
must replace this font or obtain a commercial license from the author
(cava@caveras.net). The full license text ships alongside the font as
`font/Crang-LICENSE.txt`, and the attribution the license calls for is on the
example's own title screen, not only here.

The bitmap atlases beside it — `font/Crang.{fnt,png}`, `font/CrangHot.png`,
`font/CrangTitle.{fnt,png}` and `font/CrangSmall.{fnt,png}` — are **adaptations
of that face**, rendered from `Crang.woff2` at 30, 15 and 9 pixels with the
glyph coverage thresholded to hard edges and the game's own ramp and outline
baked in. CC BY-NC-SA 4.0 permits the adaptation and requires it to carry the
same license, which it does: the same attribution, share-alike and
non-commercial terms apply to them as to the face they come from.

### `raptorRush` example

The 3D models in `public/assets/raptorRush/` (volcano, mountain, ribs, monolith,
crystals, fence, trunk, saucer, beam, meteor, bolt, ground, lane, grass, horsetail
and treefern), the sky panoramas in `sky/` and the pictures in `img/` were made for
this example and are covered by the MIT license above. The palms, ferns, leaves,
flowers and rocks are those of the `jungleRabbit` example.

The music track `bgm/jungle-confusion.mp3` is "jungle confusion" by
**madmakingmistery**, released under **CC0 1.0** (no attribution required,
credited as a courtesy) and encoded here from the original `.wav`:

<https://madmakingmistery.itch.io/jungle-confusion>

The sprite `particle.png` is that of the `platformer3d` example.

The raptor, the alien and the coin are **Esoteric Software**'s Spine example
projects: see the `spine` example above for their licenses.

The bitmap fonts in `font/` were made from the display face
`kenvector_future.woff2` by **Kenney** (<https://kenney.nl>), released under
**CC0 1.0**.

### `ldtkLoader` example

The twelve project files in `public/assets/ldtk/` (`*.ldtk`, and the level
files in `SeparateLevelFiles/`) are the sample projects that come with
**LDtk**, the level editor by Sébastien Benard (Deepnight Games), saved with
the editor's own "minify JSON" setting and otherwise unchanged:

<https://github.com/deepnight/ldtk/tree/master/app/extraFiles/samples>

LDtk and its samples are released under the **MIT License**, Copyright (c)
2020 Sébastien Benard - Deepnight Games.

The tileset images in `public/assets/ldtk/atlas/` come with those samples,
whose own readme credits them as follows:

- **"Cavernas"**, a free texture pack by Adam Saltsman
  (<https://adamatomic.itch.io/cavernas>): `Cavernas_by_Adam_Saltsman.png`
- **"SunnyLand"**, a texture pack by Ansimuz
  (<https://ansimuz.itch.io/sunny-land-pixel-game-art>):
  `SunnyLand_by_Ansimuz-extended.png`
- **"Inca"** by Kronbits (<https://kronbits.itch.io/inca-game-assets>):
  `Inca_front_by_Kronbits-extended.png`, `Inca_back2_by_Kronbits.png`
- **"Nuclear Blaze"** by Sébastien Benard (<https://deepnight.net>), under
  **Creative Commons Attribution-ShareAlike 4.0**
  (<https://creativecommons.org/licenses/by-sa/4.0/>):
  `NuclearBlaze_by_deepnight.aseprite`
- `TopDown_by_deepnight.png` and `Beach by deepnight.png`, by Sébastien
  Benard, distributed with the samples.

Refer to each pack's page for its own terms. The icons LDtk shows entities
with in the editor are not part of the samples' files and are not used here.

### `ldtkPlatformer` example

The world is LDtk's "GridVania" sample project and its "SunnyLand" tileset,
from the `ldtkLoader` example above (same files, same terms). The HUD font is
the `platformer` example's.

`public/assets/ldtkPlatformer/sprites.aseprite` (the player and the items) was
drawn for this example and is released under the **MIT License** with it.
LDtk shows this world's entities with its built-in icon set, which LDtk states
is "only meant to be used inside LDtk and cannot be redistributed in any way":
it is not used here.
