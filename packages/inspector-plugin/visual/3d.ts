import { createGame } from "../../examples/src/examples/platformer3d/createGame.ts";
import { attachInspector } from "./attach.ts";

// the 3D platformer example: a Camera3d, glTF models, lights, Rapier physics
await createGame();
attachInspector();
