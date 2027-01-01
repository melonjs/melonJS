/**
 * melonJS — Solitaire: a card game played with drag and drop.
 *
 * - `createGame.ts`: starts the engine and loads everything
 * - `scenes/table.ts`: the stage, which deals the cards and keeps the score
 * - `entities/`: a card, a `DraggableSprite`, and the piles, `DropTarget`s with the
 *   rules of the game
 * - `lib/`: what can still be played, and the moves to take back
 * - `ui/`: the panel on the left, its title, and the dialogs
 * - `fx/`: the sounds, the particles and the points that pop up
 * - `shaders/swirl.ts`: the paint under the cards
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { createExampleComponent } from "../utils";
import { createGame } from "./createGame";

export const ExampleSolitaire = createExampleComponent(createGame);
