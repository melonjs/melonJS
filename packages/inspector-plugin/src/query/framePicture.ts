import { type Application, WebGPURenderer } from "melonjs";

// the WebGPU flags, by value: `GPUBufferUsage.COPY_DST | MAP_READ` and
// `GPUMapMode.READ`, which this package's type library does not name
const COPY_DST = 0x0008;
const MAP_READ = 0x0001;
const READ = 0x0001;

// a PNG of a frame's pixels, in base64
async function encode(pixels: ImageData): Promise<string> {
	const canvas = new OffscreenCanvas(pixels.width, pixels.height);
	const context = canvas.getContext("2d");
	if (context === null) {
		throw new Error("No 2D canvas to write the picture with.");
	}
	context.putImageData(pixels, 0, 0);
	const blob = await canvas.convertToBlob({ type: "image/png" });
	const bytes = new Uint8Array(await blob.arrayBuffer());
	let text = "";
	for (let i = 0; i < bytes.length; i += 0x8000) {
		text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return btoa(text);
}

// the frame a WebGPU renderer has just drawn, copied out of its canvas texture
// before the browser presents it, which ends the texture's life
async function readGPU(
	device: GPUDevice,
	context: GPUCanvasContext,
	width: number,
	height: number,
): Promise<ImageData> {
	const texture = context.getCurrentTexture();
	const bytesPerRow = Math.ceil((width * 4) / 256) * 256;
	const buffer = device.createBuffer({
		size: bytesPerRow * height,
		usage: COPY_DST | MAP_READ,
	});
	const encoder = device.createCommandEncoder();
	encoder.copyTextureToBuffer(
		{ texture },
		{ buffer, bytesPerRow },
		{ width, height },
	);
	device.queue.submit([encoder.finish()]);
	await buffer.mapAsync(READ);
	const raw = new Uint8Array(buffer.getMappedRange());
	const bgra = texture.format.startsWith("bgra");
	const out = new Uint8ClampedArray(width * height * 4);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const i = y * bytesPerRow + x * 4;
			const o = (y * width + x) * 4;
			out[o] = raw[i + (bgra ? 2 : 0)];
			out[o + 1] = raw[i + 1];
			out[o + 2] = raw[i + (bgra ? 0 : 2)];
			out[o + 3] = raw[i + 3];
		}
	}
	buffer.unmap();
	buffer.destroy();
	return new ImageData(out, width, height);
}

/**
 * The game's frame as its renderer draws it: one frame drawn now and read
 * at once, in the task that drew it, since a GPU canvas holds a frame only
 * until the browser shows it. Its own pixels, at the renderer's size: not
 * the canvas as the page shows it (larger or smaller, smoothed), and without
 * the inspector's overlays, which are drawn over the canvas, not in it.
 * @param app - the application
 * @returns a PNG, in base64
 */
export async function framePicture(app: Application): Promise<string> {
	const renderer = app.renderer;
	const canvas = renderer.getCanvas();
	const { width, height } = canvas;
	app.repaint();
	app.draw();
	renderer.flush?.();
	if (renderer instanceof WebGPURenderer) {
		const device = renderer.device;
		if (device === undefined) {
			throw new Error("The WebGPU renderer has no device yet.");
		}
		return encode(await readGPU(device, renderer.context, width, height));
	}
	// WebGL and Canvas: copied through a 2D canvas while the frame is there
	const copy = new OffscreenCanvas(width, height);
	const context = copy.getContext("2d");
	if (context === null) {
		throw new Error("No 2D canvas to copy the frame with.");
	}
	context.drawImage(canvas, 0, 0);
	return encode(context.getImageData(0, 0, width, height));
}
