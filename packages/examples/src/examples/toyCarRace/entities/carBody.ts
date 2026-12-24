/**
 * Toy Car Race: what a car is made of for the physics: how heavy it is, its shapes, and
 * its wheels.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type BodyDefinition, Box3d, Capsule3d } from "melonjs";
import { COLLISION } from "../../racing/collision";
import { type CarModel, UNIT } from "../constants";

/**
 * How heavy each car is, as a truck shoves a racer aside, and how far its sides
 * are from its middle.
 */
const BUILD: Record<CarModel, { weight: number; side: number }> = {
	"vehicle-racer": { weight: 1, side: 0.27 * UNIT },
	"vehicle-speedster": { weight: 1.1, side: 0.27 * UNIT },
	"vehicle-truck": { weight: 1.7, side: 0.27 * UNIT },
	"vehicle-monster-truck": { weight: 2.4, side: 0.31 * UNIT },
};

const HEIGHT = 0.52 * UNIT;
const MIDDLE_Y = -0.31 * UNIT;
/** the radius of its corners, and how far in front of its middle they are */
const CORNER = 0.13 * UNIT;
const CORNER_Z = 0.31 * UNIT;

/**
 * How high it carries its weight: about as high as other cars hit it. A hit at
 * that height pushes a car, one above it tips it over.
 */
export const WEIGHT_Y = -0.23 * UNIT;

/** the kit names the wheels of all its cars alike */
export const WHEELS = [
	{ node: "wheel-fl", steering: true },
	{ node: "wheel-fr", steering: true },
	{ node: "wheel-bl", traction: true },
	{ node: "wheel-br", traction: true },
];

/**
 * A box between its sides, and a capsule standing at each corner: round, to
 * glance off the walls, and upright, so that no car slides under another.
 * @param model - which car it is
 * @param drag - the share of its speed it loses each second
 */
export const carBody = (model: CarModel, drag: number): BodyDefinition => {
	const { weight, side } = BUILD[model];
	const x = side - CORNER;
	return {
		type: "dynamic",
		...COLLISION.car,
		shapes: [
			new Box3d(0, MIDDLE_Y, 0, 2 * side, HEIGHT, 2 * CORNER_Z),
			new Capsule3d(-x, MIDDLE_Y, CORNER_Z, CORNER, HEIGHT),
			new Capsule3d(x, MIDDLE_Y, CORNER_Z, CORNER, HEIGHT),
			new Capsule3d(-x, MIDDLE_Y, -CORNER_Z, CORNER, HEIGHT),
			new Capsule3d(x, MIDDLE_Y, -CORNER_Z, CORNER, HEIGHT),
		],
		density: weight,
		friction: 0.05,
		// cars bounce off each other, as toys do
		restitution: 0.5,
		frictionAir: drag,
	};
};
