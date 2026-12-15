import { createGame } from "../../examples/src/examples/platformer/createGame.ts";
import { attachInspector } from "./attach.ts";

// the platformer example: a Tiled map, sprites with animations, post effects
await createGame();
attachInspector();
