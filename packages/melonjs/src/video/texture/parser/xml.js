/**
 * Whether an atlas description is an XML file (see {@link loader.getXML})
 * rather than a JSON one.
 * @param {object} data - the atlas description
 * @returns {boolean} true for an XML document
 * @ignore
 * @internal
 */
export function isXMLAtlas(data) {
	return typeof data?.getElementsByTagName === "function";
}

/**
 * Read an XML atlas description, a `TextureAtlas` element with a `SubTexture`
 * for each frame, as the TexturePacker layout: one parser then reads both.
 *
 * The file does not say how large the sheet is, so the size comes from the
 * image.
 * @param {Document} xml - the parsed file
 * @param {function(string|undefined): object} getSheet - gives the image, from the name the file has for it
 * @returns {object} the description, as TexturePacker's JSON has it
 * @throws {Error} when the file holds no frame, or its image is not loaded
 * @ignore
 * @internal
 */
export function readXMLAtlas(xml, getSheet) {
	const root = xml.getElementsByTagName("TextureAtlas")[0];
	const entries = Array.from(root?.getElementsByTagName("SubTexture") ?? []);
	if (entries.length === 0) {
		throw new Error(
			"Unknown texture atlas format: an XML file with no TextureAtlas and SubTexture elements",
		);
	}

	const image = root.getAttribute("imagePath") ?? undefined;
	const sheet = getSheet(image);
	if (!sheet) {
		throw new Error("Atlas texture '" + image + "' not found");
	}

	const frames = entries.map((entry) => {
		const number = (name) => {
			return Number(entry.getAttribute(name) ?? 0);
		};
		// a frame stored turned gives the size it has in the sheet
		const rotated = entry.getAttribute("rotated") === "true";
		const w = number(rotated ? "height" : "width");
		const h = number(rotated ? "width" : "height");
		// the picture it was cut out of, with its empty border
		const trimmed = entry.hasAttribute("frameWidth");
		return {
			filename: entry.getAttribute("name"),
			frame: { x: number("x"), y: number("y"), w, h },
			rotated,
			trimmed,
			spriteSourceSize: {
				x: trimmed ? -number("frameX") : 0,
				y: trimmed ? -number("frameY") : 0,
				w,
				h,
			},
			sourceSize: trimmed
				? { w: number("frameWidth"), h: number("frameHeight") }
				: { w, h },
		};
	});

	return {
		frames,
		meta: { app: "xml", image, size: { w: sheet.width, h: sheet.height } },
	};
}
