/**
 * Pocket Racers: the circuit. `circuit.tmj` is a Tiled map: what stands on it
 * is told apart by the class of its tile, and the middle of the road is a
 * polygon of the class "Road".
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	Curve2d,
	Ellipse,
	Rect,
	Renderable,
	registerObjectClass,
	registerObjectFactory,
	type Sprite,
	type TMXObject,
	Vector2d,
	type World,
} from "melonjs";
import { COLLISION } from "../racing/collision";
import type { Circuit } from "../racing/Race";

export type Place = { x: number; y: number; heading: number };

/** The middle of the road, all the way round: there is nothing to see. */
class Road extends Renderable {
	readonly line: Curve2d;

	constructor(x: number, y: number, settings: TMXObject) {
		super(x, y, 0, 0);
		this.line = new Curve2d(
			(settings.points ?? []).map((point) => {
				return { x: x + point.x, y: y + point.y };
			}),
			{ closed: true },
		);
	}
}

/**
 * The picture of a thing, where it stands on the map, as tall as its tile
 * says: `tall`, `taper` and `elevation` are properties of the tile in Tiled.
 */
const pictureOf = (settings: TMXObject) => {
	if (!settings.tile) {
		throw new Error("This class is for an object placed from a tile.");
	}
	const picture = settings.tile.getRenderable(settings) as Sprite;
	// placed by its middle, as the cars are, to be sorted with them
	const { x, y, z, width, height, rotation } = settings;
	const middle = new Vector2d(width / 2, height / 2).rotate(rotation);
	picture.anchorPoint.set(0.5, 0.5);
	picture.setPosition(x + middle.x, y + middle.y, z);
	const { tall, taper, elevation } = settings.resolvedProperties();
	if (tall) {
		picture.extrusion = { height: tall, taper, elevation };
	}
	return picture;
};

/** a circle in the middle of a picture, as a share of the thing's width */
const circle = (picture: Sprite, { width }: TMXObject, share: number) => {
	const size = width * share;
	return new Ellipse(picture.width / 2, picture.height / 2, size, size);
};

/** the whole of a thing, turned with it, in the middle of its picture */
const box = (picture: Sprite, { width, height, rotation }: TMXObject) => {
	const middle = new Vector2d(picture.width / 2, picture.height / 2);
	return new Rect(middle.x - width / 2, middle.y - height / 2, width, height)
		.toPolygon()
		.rotate(rotation, middle);
};

/** What each class of thing is. */
export const registerCircuit = () => {
	registerObjectClass("Road", Road);
	// painted on the road: a picture, and no body
	registerObjectFactory("Paint", pictureOf);
	// a stand, a tent, a barrier, a rock: all of it is in the way
	registerObjectFactory("Solid", (settings) => {
		const thing = pictureOf(settings);
		thing.bodyDef = {
			type: "static",
			...COLLISION.scenery,
			shapes: [box(thing, settings)],
		};
		return thing;
	});
	// cars drive under its leaves, and into its trunk
	registerObjectFactory("Tree", (settings) => {
		const tree = pictureOf(settings);
		tree.bodyDef = {
			type: "static",
			...COLLISION.scenery,
			shapes: [circle(tree, settings, 0.25)],
		};
		return tree;
	});
	// cones, tyres and barrels: a car sends them flying
	registerObjectFactory("Loose", (settings) => {
		const thing = pictureOf(settings);
		thing.bodyDef = {
			type: "dynamic",
			...COLLISION.loose,
			shapes: [circle(thing, settings, 0.9)],
			density: 0.15,
			restitution: 0.6,
			frictionAir: 2.5,
		};
		return thing;
	});
	registerObjectFactory("Oil", (settings) => {
		const oil = pictureOf(settings);
		oil.name = "oil";
		oil.bodyDef = {
			type: "static",
			...COLLISION.item,
			isSensor: true,
			shapes: [circle(oil, settings, 0.6)],
		};
		return oil;
	});
};

export class Track implements Circuit {
	/** the middle of the road, from the start line */
	readonly road: Curve2d;
	/** how far round each puddle is, and how far to the right of the middle */
	readonly hazards: { offset: number; aside: number }[];

	/** @param world - the world, once the map is loaded into it */
	constructor(readonly world: World) {
		const [road] = world.getChildByType(Road);
		this.road = road.line;
		this.hazards = world.getChildByName("oil").map((oil) => {
			const { centerX: x, centerY: y } = oil.getBounds();
			const offset = this.road.getClosestOffset({ x, y });
			return { offset, aside: this.asideOf(x, y, offset) };
		});
	}

	/** Which way the road goes, how far round it: 0 is up, as a car is drawn. */
	headingAt(offset: number) {
		const { x, y } = this.road.sampleDirection(offset);
		return Math.atan2(x, -y);
	}

	/** A place on the road: how far round it, and how far to its right. */
	place(offset: number, aside: number): Place {
		const { x, y } = this.road.sample(offset);
		const heading = this.headingAt(offset);
		return {
			x: x + Math.cos(heading) * aside,
			y: y + Math.sin(heading) * aside,
			heading,
		};
	}

	/** How far a point is to the right of the middle of the road. */
	asideOf(x: number, y: number, offset: number) {
		const place = this.place(offset, 0);
		return (
			(x - place.x) * Math.cos(place.heading) +
			(y - place.y) * Math.sin(place.heading)
		);
	}
}
