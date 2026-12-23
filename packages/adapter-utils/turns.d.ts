import type { Renderable } from "melonjs";

export class Turns {
	begin(renderable: Renderable): void;
	end(renderable: Renderable): void;
	draw(renderable: Renderable, angle: number, x: number, y: number): void;
	clear(): void;
}
