/**
 * Say that a texture source has new pixels: the same canvas, painted again.
 *
 * Whatever keeps a copy of a source keeps the `version` it was made from, and
 * makes it again when the two differ. The number is on the source, not on a
 * renderer or a batcher, because each copy is compared there on its own: the
 * textures of the quads, the meshes and the sky, the normal maps and the
 * effects' textures on the GPU, and the tinted images on Canvas.
 * @param {object} source - the canvas painted again
 * @ignore
 * @internal
 */
export function markContentChanged(source) {
	source.version = (source.version ?? 0) + 1;
}
