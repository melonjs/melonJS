/**
 * Pocket Racers: the picture of a thing placed on the map in Tiled. How tall it stands is
 * set on its tile, with the properties `tall`, `taper` and `elevation`.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Sprite, type TMXObject, Vector2d } from "melonjs";

/** The middle of a thing, from its top left corner, turned as it is. */
const middleOf = ({ width, height, rotation }: TMXObject) => {
	return new Vector2d(width / 2, height / 2).rotate(rotation);
};

/**
 * @param settings - the thing, as the map has it
 * @returns its picture, placed by its middle as the cars are, to be sorted
 * with them
 */
export const createPicture = (settings: TMXObject) => {
	if (!settings.tile) {
		throw new Error("This class is for an object placed from a tile.");
	}
	const picture = settings.tile.getRenderable(settings) as Sprite;
	const middle = middleOf(settings);
	picture.anchorPoint.set(0.5, 0.5);
	picture.setPosition(settings.x + middle.x, settings.y + middle.y, settings.z);

	const { tall, taper, elevation } = settings.resolvedProperties();
	if (tall) {
		picture.extrusion = { height: tall, taper, elevation };
	}
	return picture;
};

/**
 * What a thing collides as: the shapes drawn on its tile in Tiled's collision
 * editor, or its whole box.
 * @param settings - the thing, as the map has it
 * @param picture - its picture
 * @returns the shapes, moved from its top left corner to its middle
 */
export const shapesOf = (settings: TMXObject, picture: Sprite) => {
	const middle = middleOf(settings);
	return (settings.shapes ?? []).map((shape) => {
		return shape.translate(
			picture.width / 2 - middle.x,
			picture.height / 2 - middle.y,
		);
	});
};
