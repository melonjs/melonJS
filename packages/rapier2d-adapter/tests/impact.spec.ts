import { Application, boot, video } from "melonjs";
import { beforeAll, describe, expect, it } from "vitest";
import { impactChecks } from "../../adapter-utils/tests/impact-checks.js";
import { RapierAdapter } from "../src/index";

describe("RapierAdapter: how hard a hit was, in response.impulse", () => {
	beforeAll(async () => {
		await RapierAdapter.load();
		boot();
		const app = new Application(800, 600, {
			parent: "screen",
			renderer: video.CANVAS,
		});
		await app.init();
	});

	impactChecks(
		{ it, expect },
		{
			create: (options: ConstructorParameters<typeof RapierAdapter>[0]) => {
				return new RapierAdapter(options);
			},
			massOf: (body: RapierAdapter.Body) => {
				return body.mass();
			},
			// pixels, and radians, a second
			fast: 300,
			spin: 4,
		},
	);
});
