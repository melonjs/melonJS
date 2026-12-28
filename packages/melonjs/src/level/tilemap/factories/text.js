import BitmapText from "../../../renderable/text/bitmaptext.js";
import Text from "../../../renderable/text/text.js";

/**
 * create a Text or BitmapText object from TMX settings
 * @param {object} settings - TMX object settings
 * @returns {Renderable} the created text object
 * @ignore
 * @internal
 */
export function createTextObject(settings) {
	if (typeof settings.text.anchorPoint === "undefined") {
		settings.text.anchorPoint = settings.anchorPoint;
	}
	// Tiled draws the text inside the object's box: a centered line is
	// centered on the box, not on its left edge, and a bottom aligned block
	// ends at the box's bottom, not above its top
	const { textAlign, textBaseline } = settings.text;
	const width = settings.width || 0;
	const height = settings.height || 0;
	const x =
		settings.x +
		(textAlign === "center" ? width / 2 : textAlign === "right" ? width : 0);
	const y =
		settings.y +
		(textBaseline === "middle"
			? height / 2
			: textBaseline === "bottom"
				? height
				: 0);
	const obj =
		settings.text.bitmap === true
			? new BitmapText(x, y, settings.text)
			: new Text(x, y, settings.text);
	obj.pos.z = settings.z;
	obj.name = settings.name;
	return obj;
}
