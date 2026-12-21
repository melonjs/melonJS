# melonJS Game

A 3D game made with [melonJS](https://melonjs.org), TypeScript and [Vite](https://vite.dev).

## Commands

- `npm run dev`: the game in the browser, reloaded on each change, with the inspector
- `npm run build`: the production build, in `dist/`
- `npm run preview`: the production build, served locally
- `npm run electron:dev`: the game in a desktop window
- `npm run electron:dist`: a desktop app, in `release/` (set `build.appId` in `package.json` first)

The production build works from any folder: `dist/` can go as it is to itch.io, GitHub Pages or any web server.

## In 3D

The game draws with a `Camera3d` (`cameraClass` in `src/index.ts`), on WebGPU or WebGL 2. In melonJS, y goes down and z goes away from the camera, so what stands above the floor has a smaller y than the floor. A model made y up, as glTF models are, is turned the right way up when it loads.

The play screen (`src/scripts/stage/play.ts`) has a sun and a soft light everywhere (`Light3d`), a floor made in code, a cube loaded from `src/data/model/cube.glb` (`src/scripts/renderables/cube.ts`) and the camera looking down at it. Put your own models (`.glb`, `.gltf`, `.obj`) in `src/data/model/`, and list them in `src/manifest.ts`. See [the 3D guide](https://github.com/melonjs/melonJS/blob/master/packages/melonjs/skills/melonjs-3d/SKILL.md) and [loading 3D models](https://github.com/melonjs/melonJS/blob/master/packages/melonjs/skills/melonjs-3d-assets/SKILL.md).

## The inspector

In development, press `I` (or click the **Inspector** button in the game's corner) to pause the game and look inside it: the scene tree, the properties of what is selected, the camera, the lights, the profiler. It is left out of the production build. See [the inspector's guide](https://github.com/melonjs/melonJS/tree/master/packages/inspector-plugin#readme).

## Folders

```
src/
├── data/                  the game's assets, copied to data/ in the build
│   ├── bgm/               music
│   ├── fnt/               fonts
│   ├── img/               images and textures
│   ├── map/               Tiled or LDtk maps
│   ├── model/             3D models (glTF, OBJ)
│   └── sfx/               sound effects
├── scripts/
│   ├── renderables/       the game's objects (player, enemies...)
│   └── stage/             the game's screens (title, play...)
├── electron/              the desktop app's window
├── index.ts               where the game starts
├── index.css              the page's style
└── manifest.ts            the assets to load
```

## More

- add a plugin (3D physics, compressed models, touch controls...): `npm create melonjs@latest add`
- [Documentation](https://melonjs.github.io/melonJS/) and [examples](https://melonjs.github.io/melonJS/examples/)
- [Discord](https://discord.gg/aur7JMk)
