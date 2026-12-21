# melonJS Game

A game made with [melonJS](https://melonjs.org), TypeScript and [Vite](https://vite.dev).

## Commands

- `npm run dev`: the game in the browser, reloaded on each change, with the inspector
- `npm run build`: the production build, in `dist/`
- `npm run preview`: the production build, served locally
- `npm run electron:dev`: the game in a desktop window
- `npm run electron:dist`: a desktop app, in `release/` (set `build.appId` in `package.json` first)

The production build works from any folder: `dist/` can go as it is to itch.io, GitHub Pages or any web server.

## The inspector

In development, press `I` (or click the **Inspector** button in the game's corner) to pause the game and look inside it: the scene tree, the properties of what is selected, the camera, the profiler. It is left out of the production build. See [the inspector's guide](https://github.com/melonjs/melonJS/tree/master/packages/inspector-plugin#readme).

## Folders

```
src/
├── data/                  the game's assets, copied to data/ in the build
│   ├── bgm/               music
│   ├── fnt/               fonts
│   ├── img/               images and sprite sheets
│   ├── map/               Tiled or LDtk maps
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

- add a plugin (physics, Spine, touch controls...): `npm create melonjs@latest add`
- [Documentation](https://melonjs.github.io/melonJS/) and [examples](https://melonjs.github.io/melonJS/examples/)
- [Discord](https://discord.gg/aur7JMk)
