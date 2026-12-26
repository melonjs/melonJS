import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	loader,
	state,
	TileMap,
	video,
} from "../src/index.js";
import * as TMXUtils from "../src/level/tiled/TMXUtils.js";

/**
 * The same map in both of the formats Tiled saves: a TMX file, whose
 * attributes are all strings ("0" is not false), and JSON, whose values are
 * typed. What is built from one must be what is built from the other.
 */

const RED_HALF = "#ff000080";

// every kind of layer and an object, shown, hidden, and not said
const SEEN = [
	["Shown", ' visible="1"', { visible: true }, 1],
	["Hidden", ' visible="0"', { visible: false }, 0],
	["Default", "", {}, 1],
	["Faded", ' visible="1" opacity="0.5"', { visible: true, opacity: 0.5 }, 0.5],
	[
		"HiddenFaded",
		' visible="0" opacity="0.5"',
		{ visible: false, opacity: 0.5 },
		0,
	],
	["Clear", ' opacity="0"', { opacity: 0 }, 0],
];

const TMX = `<?xml version="1.0" encoding="UTF-8"?>
<map version="1.10" tiledversion="1.12.1" orientation="orthogonal" renderorder="right-down" width="2" height="1" tilewidth="16" tileheight="16" infinite="0">
 <properties>
  <property name="mapColor" type="color" value="#80ff0000"/>
 </properties>
 <tileset firstgid="1" name="tiles" tilewidth="16" tileheight="16" tilecount="2" columns="2">
  <image source="both-tiles.png" width="32" height="16"/>
  <tile id="0">
   <properties>
    <property name="count" type="int" value="0"/>
    <property name="glow" type="color" value="#80ff0000"/>
    <property name="label" value="oak"/>
    <property name="open" type="bool" value="false"/>
   </properties>
  </tile>
 </tileset>
${SEEN.map(([name, attributes]) => {
	return `
 <layer name="tile${name}" width="2" height="1"${attributes}><data encoding="csv">1,2</data></layer>
 <imagelayer name="image${name}"${attributes}><image source="both-tiles.png" width="32" height="16"/></imagelayer>
 <objectgroup name="objects${name}"${attributes}><object id="1" name="in objects${name}" x="1" y="2" width="3" height="4"/></objectgroup>
 <objectgroup name="one${name}"><object id="2" name="object${name}" x="1" y="2" width="3" height="4"${attributes}/></objectgroup>
 <group name="group${name}"${attributes}><objectgroup name="deep"><object id="3" name="in group${name}" x="1" y="2" width="3" height="4"/></objectgroup></group>`;
}).join("")}
 <imagelayer name="repeated" offsetx="7" offsety="9" parallaxx="0.5" repeatx="1" repeaty="1"><image source="both-tiles.png" width="32" height="16"/></imagelayer>
 <layer name="colored" width="2" height="1"><properties><property name="glow" type="color" value="#80ff0000"/></properties><data encoding="csv">1,2</data></layer>
 <objectgroup name="custom">
  <object id="4" name="chest" x="1" y="2" width="3" height="4">
   <properties>
    <property name="count" type="int" value="0"/>
    <property name="glow" type="color" value="#80ff0000"/>
    <property name="glows" type="list"><item type="color" value="#80ff0000"/><item type="int" value="2"/></property>
    <property name="label" value="hi"/>
    <property name="noColor" type="color" value=""/>
    <property name="noFile" type="file" value=""/>
    <property name="numbered" type="file" value="12"/>
    <property name="opaque" type="color" value="#ff8040"/>
    <property name="open" type="bool" value="false"/>
    <property name="stats" type="class" propertytype="Stats"><properties><property name="alive" type="bool" value="false"/><property name="hp" type="int" value="3"/></properties></property>
    <property name="written" value="#80ff0000"/>
   </properties>
  </object>
 </objectgroup>
</map>`;

const object = (id, name, more) => {
	return { id, name, type: "", x: 1, y: 2, width: 3, height: 4, ...more };
};
const image = { image: "both-tiles.png", imagewidth: 32, imageheight: 16 };

/** as Tiled writes it: `visible` and `opacity` are always there in JSON */
const JSON_MAP = {
	version: "1.10",
	tiledversion: "1.12.1",
	orientation: "orthogonal",
	renderorder: "right-down",
	width: 2,
	height: 1,
	tilewidth: 16,
	tileheight: 16,
	infinite: false,
	properties: [{ name: "mapColor", type: "color", value: "#80ff0000" }],
	tilesets: [
		{
			firstgid: 1,
			name: "tiles",
			tilewidth: 16,
			tileheight: 16,
			tilecount: 2,
			columns: 2,
			...image,
			tiles: [
				{
					id: 0,
					properties: [
						{ name: "count", type: "int", value: 0 },
						{ name: "glow", type: "color", value: "#80ff0000" },
						{ name: "label", type: "string", value: "oak" },
						{ name: "open", type: "bool", value: false },
					],
				},
			],
		},
	],
	layers: [
		...SEEN.flatMap(([name, , given]) => {
			const seen = { visible: true, opacity: 1, ...given };
			const said = { visible: true, opacity: 1 };
			return [
				{
					name: `tile${name}`,
					type: "tilelayer",
					width: 2,
					height: 1,
					data: [1, 2],
					...seen,
				},
				{ name: `image${name}`, type: "imagelayer", ...image, ...seen },
				{
					name: `objects${name}`,
					type: "objectgroup",
					objects: [object(1, `in objects${name}`, said)],
					...seen,
				},
				{
					name: `one${name}`,
					type: "objectgroup",
					objects: [object(2, `object${name}`, seen)],
					...said,
				},
				{
					name: `group${name}`,
					type: "group",
					layers: [
						{
							name: "deep",
							type: "objectgroup",
							objects: [object(3, `in group${name}`, said)],
							...said,
						},
					],
					...seen,
				},
			];
		}),
		{
			name: "repeated",
			type: "imagelayer",
			...image,
			offsetx: 7,
			offsety: 9,
			parallaxx: 0.5,
			repeatx: true,
			repeaty: true,
			visible: true,
			opacity: 1,
		},
		{
			name: "colored",
			type: "tilelayer",
			width: 2,
			height: 1,
			data: [1, 2],
			visible: true,
			opacity: 1,
			properties: [{ name: "glow", type: "color", value: "#80ff0000" }],
		},
		{
			name: "custom",
			type: "objectgroup",
			visible: true,
			opacity: 1,
			objects: [
				object(4, "chest", {
					visible: true,
					properties: [
						{ name: "count", type: "int", value: 0 },
						{ name: "glow", type: "color", value: "#80ff0000" },
						{
							name: "glows",
							type: "list",
							value: [
								{ type: "color", value: "#80ff0000" },
								{ type: "int", value: 2 },
							],
						},
						{ name: "label", type: "string", value: "hi" },
						{ name: "noColor", type: "color", value: "" },
						{ name: "noFile", type: "file", value: "" },
						{ name: "numbered", type: "file", value: "12" },
						{ name: "opaque", type: "color", value: "#ff8040" },
						{ name: "open", type: "bool", value: false },
						{
							name: "stats",
							type: "class",
							propertytype: "Stats",
							value: { alive: false, hp: 3 },
						},
						{ name: "written", type: "string", value: "#80ff0000" },
					],
				}),
			],
		},
	],
};

let app;

beforeAll(async () => {
	boot();
	app = new Application(64, 64, {
		parent: "screen",
		renderer: video.CANVAS,
		consoleHeader: false,
	});
	await app.init();
	state.change(state.DEFAULT, true);
	app.reset();
	const canvas = document.createElement("canvas");
	canvas.width = 32;
	canvas.height = 16;
	canvas.getContext("2d").fillRect(0, 0, 32, 16);
	await new Promise((resolve) => {
		loader.preload(
			[{ name: "both-tiles", type: "image", src: canvas.toDataURL() }],
			resolve,
		);
	});
});

afterAll(() => {
	app.destroy();
});

describe.each([
	[
		"TMX",
		() => {
			return TMXUtils.parse(new DOMParser().parseFromString(TMX, "text/xml"))
				.map;
		},
	],
	[
		"JSON",
		() => {
			return structuredClone(JSON_MAP);
		},
	],
])("a Tiled map saved as %s", (format, read) => {
	let data;
	let map;
	let built;

	beforeAll(() => {
		data = read();
		map = new TileMap(`both-${format}`, data);
		built = [...map.getLayers(), ...map.getObjects(true)];
	});

	afterAll(() => {
		map.destroy();
	});

	const named = (name) => {
		const found = built.filter((child) => {
			return child.name === name;
		});
		expect(found, name).toHaveLength(1);
		return found[0];
	};

	const chest = () => {
		return map.objectGroups.find(({ name }) => {
			return name === "custom";
		}).objects[0];
	};

	describe.each([
		["a tile layer", "tile"],
		["an image layer", "image"],
		["the objects of an object layer", "in objects"],
		["an object", "object"],
		["what a group layer holds", "in group"],
	])("%s", (_, prefix) => {
		it.each(SEEN)(
			"%s: is as visible as in Tiled",
			(name, _tmx, _json, opacity) => {
				expect(named(prefix + name).getOpacity()).toBeCloseTo(opacity, 6);
			},
		);
	});

	it("places and repeats an image layer", () => {
		const layer = named("repeated");
		expect(layer.repeat).toBe("repeat");
		expect([layer.offset.x, layer.offset.y]).toEqual([7, 9]);
		expect([layer.ratio.x, layer.ratio.y]).toEqual([0.5, 1]);
	});

	it("reads the custom properties of an object, each as its type", () => {
		const expected = {
			count: 0,
			glow: RED_HALF,
			glows: [RED_HALF, 2],
			label: "hi",
			noColor: "",
			noFile: "",
			numbered: "12",
			opaque: "#ff8040",
			open: false,
			stats: { alive: false, hp: 3 },
			written: RED_HALF,
		};
		expect(chest().resolvedProperties()).toEqual(expected);
		// and as fields of the object
		expect(chest()).toMatchObject(expected);
	});

	it("reads the colors of a map, a layer and a tile alike", () => {
		expect(map.mapColor).toBe(RED_HALF);
		expect(named("colored").glow).toBe(RED_HALF);
		expect(map.tilesets.tilesets[0].getTileProperties(1)).toEqual({
			count: 0,
			glow: RED_HALF,
			label: "oak",
			open: false,
		});
	});

	it("reads the same properties when the map is loaded again", () => {
		const again = new TileMap(`both-again-${format}`, data);
		again.getObjects(true);
		expect(again.mapColor).toBe(RED_HALF);
		const custom = again.objectGroups.find(({ name }) => {
			return name === "custom";
		});
		expect(custom.objects[0].resolvedProperties()).toEqual(
			chest().resolvedProperties(),
		);
		again.destroy();
	});
});
