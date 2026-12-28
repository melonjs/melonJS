import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Application, boot, Mesh, video } from "../src/index.js";

/** an image: red | blue over green | white, or two flat halves */
const quarters = (size) => {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = size;
	const context = canvas.getContext("2d");
	const half = size / 2;
	["#ff0000", "#0000ff", "#00ff00", "#ffffff"].forEach((color, i) => {
		context.fillStyle = color;
		context.fillRect((i % 2) * half, i < 2 ? 0 : half, half, half);
	});
	return canvas;
};

const square = (z) => {
	return [-1, -1, z, 1, -1, z, 1, 1, z, -1, 1, z];
};
const FACES = [0, 1, 2, 0, 2, 3];

/** one square with the whole image on it */
const picture = (settings = {}) => {
	return new Mesh(0, 0, {
		vertices: new Float32Array(square(0)),
		uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
		indices: new Uint16Array(FACES),
		texture: quarters(32),
		width: 40,
		height: 40,
		cullBackFaces: false,
		...settings,
	});
};

/** two squares one behind the other, the red one listed first */
const pair = (redZ, blueZ) => {
	const flat = (u) => {
		return [u, 0.1, u + 0.2, 0.1, u + 0.2, 0.3, u, 0.3];
	};
	return picture({
		vertices: new Float32Array([...square(redZ), ...square(blueZ)]),
		uvs: new Float32Array([...flat(0.1), ...flat(0.7)]),
		indices: new Uint16Array([
			...FACES,
			...FACES.map((i) => {
				return i + 4;
			}),
		]),
	});
};

const pixel = (canvas, x, y) => {
	return Array.from(canvas.getContext("2d").getImageData(x, y, 1, 1).data);
};
/** its four quarters, in reading order */
const corners = (canvas) => {
	return [
		[10, 10],
		[30, 10],
		[10, 30],
		[30, 30],
	].map(([x, y]) => {
		return pixel(canvas, x, y).join();
	});
};

const RED = "255,0,0,255";
const BLUE = "0,0,255,255";
const GREEN = "0,255,0,255";
const WHITE = "255,255,255,255";

describe("Mesh#toCanvas", () => {
	let app;
	beforeAll(async () => {
		boot();
		app = new Application(64, 64, {
			parent: "screen",
			renderer: video.CANVAS,
		});
		await app.init();
	});
	afterAll(() => {
		app?.destroy();
	});

	it("is a canvas of the size of the mesh", () => {
		const canvas = picture({ width: 40, height: 24 }).toCanvas();
		expect(canvas).toBeInstanceOf(HTMLCanvasElement);
		expect([canvas.width, canvas.height]).toEqual([40, 24]);
	});

	it("takes a mesh of no size", () => {
		const mesh = picture();
		mesh.width = mesh.height = 0;
		expect(mesh.toCanvas().width).toBe(0);
	});

	it("draws the texture where the UVs put it", () => {
		expect([...corners(picture().toCanvas())].sort()).toEqual(
			[RED, BLUE, GREEN, WHITE].sort(),
		);
	});

	it("draws the mesh the same wherever it is, and does not move it", () => {
		const here = corners(picture().toCanvas());
		const mesh = picture();
		mesh.pos.set(300, 200);
		expect(corners(mesh.toCanvas())).toEqual(here);
		expect([mesh.pos.x, mesh.pos.y]).toEqual([300, 200]);
	});

	it("leaves out the faces seen from behind, when the mesh culls them", () => {
		const seen = [FACES, [...FACES].reverse()].map((indices) => {
			const mesh = picture({
				indices: new Uint16Array(indices),
				cullBackFaces: true,
			});
			return pixel(mesh.toCanvas(), 10, 10)[3];
		});
		expect(seen.sort()).toEqual([0, 255]);
	});

	it("fills a face whose UVs are one point with the color there", () => {
		const mesh = picture({
			uvs: new Float32Array([0.75, 0.25, 0.75, 0.25, 0.75, 0.25, 0.75, 0.25]),
		});
		expect(corners(mesh.toCanvas())).toEqual([BLUE, BLUE, BLUE, BLUE]);
	});

	it("smooths a texture it enlarges", () => {
		const canvas = picture({ texture: quarters(2) }).toCanvas();
		// across the edge between two colors: something in between
		const row = Array.from({ length: 40 }, (_, x) => {
			return pixel(canvas, x, 10)[0];
		});
		expect(
			row.some((red) => {
				return red > 40 && red < 215;
			}),
		).toBe(true);
	});

	it("leaves the screen alone", () => {
		const context = app.renderer.getContext();
		context.setTransform(1, 0, 0, 1, 0, 0);
		context.fillStyle = "#123456";
		context.fillRect(0, 0, 64, 64);
		picture().toCanvas();
		expect(pixel(app.renderer.getCanvas(), 10, 10)).toEqual([18, 52, 86, 255]);
	});

	it("draws what is in front over what is behind, whatever their order", () => {
		const seen = [pair(1, -1), pair(-1, 1)].map((mesh) => {
			return pixel(mesh.toCanvas(), 20, 15).join();
		});
		expect(seen.sort()).toEqual([BLUE, RED]);
	});

	it("shows the same one in front as the screen does", () => {
		for (const [red, blue] of [
			[1, -1],
			[-1, 1],
		]) {
			const mesh = pair(red, blue);
			const context = app.renderer.getContext();
			context.setTransform(1, 0, 0, 1, 0, 0);
			context.clearRect(0, 0, 64, 64);
			mesh._projectVertices(0, 0, 1000);
			app.renderer.drawMesh(mesh);
			expect(pixel(mesh.toCanvas(), 20, 15)).toEqual(
				pixel(app.renderer.getCanvas(), 20, 15),
			);
		}
	});

	it("has the tint of the mesh", () => {
		const mesh = picture();
		mesh.tint.setColor(255, 0, 0);
		expect(corners(mesh.toCanvas()).sort()).toEqual(
			["0,0,0,255", "0,0,0,255", RED, RED].sort(),
		);
	});
});
