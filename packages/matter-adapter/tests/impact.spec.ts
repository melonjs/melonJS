import { Application, boot, video } from "melonjs";
import { beforeAll, describe, expect, it } from "vitest";
import { impactChecks } from "../../adapter-utils/tests/impact-checks.js";
import { MatterAdapter } from "../src/index";

describe("MatterAdapter: how hard a hit was, in response.impulse", () => {
	beforeAll(async () => {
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
			create: (options: ConstructorParameters<typeof MatterAdapter>[0]) => {
				return new MatterAdapter(options);
			},
			massOf: (body: MatterAdapter.Body) => {
				return body.mass;
			},
			// pixels, and radians, a step
			fast: 5,
			spin: 0.07,
		},
	);
});
