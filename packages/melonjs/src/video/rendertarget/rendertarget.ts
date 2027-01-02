import type { Color } from "../../math/color.ts";

/**
 * The base class of an offscreen render target: a surface the engine can
 * draw into, clear, resize and read back, whatever the renderer.
 *
 * The one to create yourself is {@link CanvasRenderTarget}, a 2D canvas:
 * draw something into it once (a texture, a background, a fog map) and
 * reuse it every frame. The WebGL and WebGPU renderers keep render targets
 * of their own for post effects (a framebuffer, a GPU texture); those are
 * internal.
 * @category Rendering
 */
export default abstract class RenderTarget {
	/**
	 * The width of this render target in pixels.
	 */
	declare width: number;

	/**
	 * The height of this render target in pixels.
	 */
	declare height: number;

	/**
	 * Bind this render target as the active draw destination.
	 * All subsequent draw calls will render into this target until {@link unbind} is called.
	 * No-op by default: only the GPU renderers' own targets override it.
	 */
	bind(): void {}

	/**
	 * Unbind this render target, restoring the default (screen) output.
	 * No-op by default: only the GPU renderers' own targets override it.
	 */
	unbind(): void {}

	/**
	 * Resize the render target's backing storage to the given dimensions.
	 * @param width - new width in pixels
	 * @param height - new height in pixels
	 */
	resize(width: number, height: number): void {
		throw new Error(
			`${this.constructor.name} does not implement resize(${width}, ${height})`,
		);
	}

	/**
	 * Clear the whole render target: what it holds is replaced by the color.
	 * @param [color] - the color to clear to, transparent when left out
	 */
	clear(color?: Color | string): void {
		throw new Error(
			`${this.constructor.name} does not implement clear(${typeof color === "string" ? color : (color?.toHex() ?? "")})`,
		);
	}

	/**
	 * Release all resources held by this render target.
	 * The target must not be used after calling destroy.
	 */
	destroy(): void {
		throw new Error(`${this.constructor.name} does not implement destroy()`);
	}

	/**
	 * Read back pixel data from this render target.
	 *
	 * The portable form, and the one anything backend-agnostic should use.
	 * Synchronous readback is NOT portable: WebGPU can only map a buffer
	 * asynchronously, so its render targets cannot answer until a frame has
	 * been awaited. A {@link CanvasRenderTarget} also offers
	 * {@link CanvasRenderTarget#getImageData}, which answers at once.
	 *
	 * The colors are not multiplied by their opacity, as in any `ImageData`.
	 * @param x - x coordinate of the top-left corner (default 0)
	 * @param y - y coordinate of the top-left corner (default 0)
	 * @param width - width of the area to read (default full width)
	 * @param height - height of the area to read (default full height)
	 * @returns the pixel data
	 */
	toImageData(
		x?: number,
		y?: number,
		width?: number,
		height?: number,
	): Promise<ImageData> {
		return Promise.reject(
			new Error(
				`${this.constructor.name} does not implement toImageData(${x}, ${y}, ${width}, ${height})`,
			),
		);
	}

	/**
	 * Creates a Blob object representing the image contained in this render target.
	 * @param type - a string indicating the image format (default "image/png")
	 * @param quality - a number between 0 and 1 for lossy formats (e.g. image/jpeg)
	 * @returns a Promise resolving to a Blob
	 */
	async toBlob(type = "image/png", quality?: number): Promise<Blob> {
		const imageData = await this.toImageData();
		if (typeof OffscreenCanvas !== "undefined") {
			const canvas = new OffscreenCanvas(this.width, this.height);
			const ctx = canvas.getContext("2d");
			if (!ctx) {
				return Promise.reject(new Error("Failed to get 2d context"));
			}
			ctx.putImageData(imageData, 0, 0);
			const options: { type: string; quality?: number } = { type };
			if (typeof quality !== "undefined") {
				options.quality = quality;
			}
			return canvas.convertToBlob(options);
		}
		const canvas = document.createElement("canvas");
		canvas.width = this.width;
		canvas.height = this.height;
		const ctx = canvas.getContext("2d");
		if (!ctx) {
			return Promise.reject(new Error("Failed to get 2d context"));
		}
		ctx.putImageData(imageData, 0, 0);
		return new Promise((resolve, reject) => {
			canvas.toBlob(
				(blob) => {
					if (blob) {
						resolve(blob);
					} else {
						reject(new Error(`toBlob failed for type "${type}"`));
					}
				},
				type,
				quality,
			);
		});
	}

	/**
	 * Creates an ImageBitmap object from the current contents of this render target.
	 * @returns a Promise resolving to an ImageBitmap
	 */
	async toImageBitmap(): Promise<ImageBitmap> {
		const imageData = await this.toImageData();
		return globalThis.createImageBitmap(imageData);
	}

	/**
	 * Returns a data URL containing a representation of the current contents.
	 * @param type - a string indicating the image format (default "image/png")
	 * @param quality - a number between 0 and 1 for lossy formats (e.g. image/jpeg)
	 * @returns a Promise resolving to a data URL string
	 */
	toDataURL(type = "image/png", quality?: number): Promise<string> {
		return this.toBlob(type, quality).then((blob) => {
			const reader = new FileReader();
			return new Promise<string>((resolve, reject) => {
				reader.onload = () => {
					resolve(reader.result as string);
				};
				reader.onerror = () => {
					reject(new Error(reader.error?.message ?? "FileReader failed"));
				};
				reader.onabort = () => {
					reject(new Error("FileReader aborted"));
				};
				reader.readAsDataURL(blob);
			});
		});
	}
}
