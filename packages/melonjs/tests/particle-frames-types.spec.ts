import { expect, expectTypeOf, it } from "vitest";
import {
	ParticleEmitterSettings as defaults,
	type ParticleEmitter,
	type ParticleEmitterSettings,
} from "../src/index.js";

type Settings = NonNullable<ConstructorParameters<typeof ParticleEmitter>[2]>;

it("accepts readonly particle frame sequences and optional sheet dimensions", () => {
	expectTypeOf<Settings["frames"]>().toEqualTypeOf<
		readonly number[] | undefined
	>();
	expectTypeOf<Settings["framewidth"]>().toEqualTypeOf<number | undefined>();
	expectTypeOf<Settings["frameheight"]>().toEqualTypeOf<number | undefined>();
	expectTypeOf<Settings["randomFrame"]>().toEqualTypeOf<boolean | undefined>();
});

it("exports the settings' type under the name of their defaults", () => {
	expectTypeOf<Settings>().toEqualTypeOf<Partial<ParticleEmitterSettings>>();
	expectTypeOf(defaults).toEqualTypeOf<ParticleEmitterSettings>();
	expect(defaults.referenceSpace).toBe("local");
});
