import { beforeAll, describe, expect, it } from "vitest";
import { Application, boot, UISlider, video } from "../src/index.js";

describe("UISlider with a max that is not on a step", () => {
	beforeAll(async () => {
		boot();
		const app = new Application(64, 64, {
			parent: "screen",
			renderer: video.CANVAS,
			consoleHeader: false,
		});
		await app.init();
	});

	it("takes a value past max to the last step, as it does max itself", () => {
		const slider = new UISlider(0, 0, { min: 0, max: 10, step: 3 });
		slider.value = 10;
		expect(slider.value).toBe(9);
		slider.value = 100;
		expect(slider.value).toBe(9);
	});

	it("stays on a step when max is lowered under the value", () => {
		const slider = new UISlider(0, 0, {
			min: 0,
			max: 9,
			step: 3,
			value: 9,
		});
		slider.max = 5;
		expect(slider.value).toBe(3);
	});
});
