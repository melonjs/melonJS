import { describe, expect, it } from "vitest";
import {
	Renderable,
	type Renderer,
	ShaderEffect,
	TintPulseEffect,
} from "../src/index.js";

/**
 * A `TintPulseEffect` is a `ShaderEffect`, for the type check as well: it goes
 * where one is expected, `Renderable#addPostEffect` first of all.
 *
 * This is a `.ts` file on purpose: the type check reads it. Nothing here
 * needs a GPU, an effect built without one keeps its settings and draws
 * nothing.
 */
describe("TintPulseEffect is a ShaderEffect", () => {
	// a renderer with no GPU behind it: the effect is then disabled
	const renderer = {} as Renderer;

	it("is accepted where a ShaderEffect is", () => {
		const effect: ShaderEffect = new TintPulseEffect(renderer, {
			color: [0, 1, 0],
		});
		expect(effect).toBeInstanceOf(ShaderEffect);
	});

	it("is accepted by addPostEffect(), and its setTime() chains", () => {
		const pulse = new TintPulseEffect(renderer, { color: [0, 1, 0] });
		const renderable = new Renderable(0, 0, 8, 8);
		renderable.addPostEffect(pulse);
		expect(renderable.getPostEffect(TintPulseEffect)).toBe(pulse);
		// the type of what comes back is the pulse itself, not the base class
		const back: TintPulseEffect = pulse.setTime(1);
		expect(back).toBe(pulse);
	});
});
