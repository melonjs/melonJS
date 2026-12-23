import { afterEach, describe, expect, it } from "vitest";
import { loader, TextureAtlas } from "../src/index.js";
import { ETA } from "../src/math/math.ts";

/**
 * A sprite sheet described in XML, as Kenney's packs and several packing
 * tools write it. The file does not say how large the sheet is.
 */
const XML = `<?xml version="1.0"?>
<TextureAtlas imagePath="vehicles.png">
	<SubTexture name="car.png" x="0" y="70" width="40" height="30"/>
	<SubTexture name="trimmed.png" x="40" y="0" width="20" height="10" frameX="-3" frameY="-5" frameWidth="32" frameHeight="24"/>
	<SubTexture name="turned.png" x="60" y="50" width="30" height="12" rotated="true"/>
</TextureAtlas>`;

const sheet = { width: 200, height: 100, src: "vehicles.png" };

const parse = (text) => {
	return new DOMParser().parseFromString(text, "text/xml");
};
const load = (text, name = "vehicles", type = "xml") => {
	return loader.load({
		name,
		type,
		src: `data:text/xml,${encodeURIComponent(text)}`,
	});
};

describe("a texture atlas described in XML", () => {
	it("holds every frame, at its rectangle", () => {
		const atlas = new TextureAtlas(parse(XML), sheet, false);
		const car = atlas.getRegion("car.png");
		expect([car.offset.x, car.offset.y, car.width, car.height]).toEqual([
			0, 70, 40, 30,
		]);
		expect(car.trimmed).toBe(false);
		expect(car.angle).toBe(0);
		// in the size of the image: the file has none
		[0, 0.7, 0.2, 1].forEach((uv, i) => {
			expect(car.uvs[i]).toBeCloseTo(uv, 5);
		});
	});

	it("knows the empty border a frame was cut out of", () => {
		const region = new TextureAtlas(parse(XML), sheet, false).getRegion(
			"trimmed.png",
		);
		expect(region.trimmed).toBe(true);
		expect(region.trim).toEqual({ x: 3, y: 5, w: 20, h: 10 });
		expect(region.sourceSize).toEqual({ w: 32, h: 24 });
	});

	it("turns back a frame stored turned, whose size is the one in the sheet", () => {
		const region = new TextureAtlas(parse(XML), sheet, false).getRegion(
			"turned.png",
		);
		expect(region.angle).toBe(-ETA);
		expect([region.width, region.height]).toEqual([12, 30]);
	});

	it("says so when the file is no atlas, or its image is not loaded", () => {
		expect(() => {
			return new TextureAtlas(parse("<level/>"), sheet, false);
		}).toThrow("Unknown texture atlas format");
		expect(() => {
			return new TextureAtlas(parse(XML), undefined, false);
		}).toThrow("Atlas texture 'vehicles.png' not found");
	});
});

describe("an xml asset", () => {
	afterEach(() => {
		loader.unload({ name: "vehicles", type: "xml" });
	});

	it("is read back with getXML, and freed", async () => {
		expect(loader.getXML("vehicles")).toBeNull();
		await load(XML);
		const xml = loader.getXML("vehicles");
		expect(xml.getElementsByTagName("SubTexture")).toHaveLength(3);
		expect(new TextureAtlas(xml, sheet, false).getRegion("car.png").width).toBe(
			40,
		);
		expect(loader.getAssetList()).toContainEqual({
			type: "xml",
			name: "vehicles",
		});
		expect(loader.unload({ name: "vehicles", type: "xml" })).toBe(true);
		expect(loader.getXML("vehicles")).toBeNull();
	});

	it("fails to load when it is not valid XML", async () => {
		await expect(load("<open>")).rejects.toThrow();
		expect(loader.getXML("vehicles")).toBeNull();
	});
});
