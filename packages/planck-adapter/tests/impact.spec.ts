import { Application, boot, video } from "melonjs";
import { beforeAll, describe, expect, it } from "vitest";
import { impactChecks } from "../../adapter-utils/tests/impact-checks.js";
import { PlanckAdapter } from "../src/index";

describe("PlanckAdapter: how hard a hit was, in response.impulse", () => {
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
			create: (options: ConstructorParameters<typeof PlanckAdapter>[0]) => {
				return new PlanckAdapter(options);
			},
			massOf: (body: PlanckAdapter.Body) => {
				return body.getMass();
			},
			// pixels, and radians, a second
			fast: 300,
			spin: 4,
		},
	);
});
