/**
 * Pocket Racers: the examples site's React wrapper. The game is `createGame.ts`.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { createExampleComponent } from "../utils";
import { createGame } from "./createGame";

export const ExamplePocketRacers = createExampleComponent(createGame);
