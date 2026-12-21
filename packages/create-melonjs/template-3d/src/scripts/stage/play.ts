import {
	type Application,
	BitmapText,
	Camera3d,
	Light3d,
	Mesh,
	Stage,
	Vector3d,
} from "melonjs";
import Cube from "../renderables/cube";

// In 3D, y goes DOWN and z goes away from the camera: the floor is at y = 0,
// and what stands above it has a negative y.

// the game itself: state.change(state.PLAY) shows it
export default class PlayScreen extends Stage {
	// called each time the screen is shown: build it here
	override onResetEvent(app: Application) {
		// the screen's camera, made by the Application's cameraClass
		const camera = app.viewport;
		if (!(camera instanceof Camera3d)) {
			throw new Error(
				"PlayScreen is 3D: the Application needs cameraClass: Camera3d",
			);
		}

		// a gray background
		app.world.backgroundColor.parseCSS("#202020");

		// a sun, overhead: a light shines where its direction points, so
		// down is +y. And a soft light everywhere, or the shaded sides are black
		app.world.addChild(
			new Light3d({
				type: "directional",
				direction: [-0.4, 1, 0.3],
				intensity: 0.8,
			}),
		);
		app.world.addChild(new Light3d({ type: "ambient", intensity: 0.3 }));

		// the floor: a square made in code, 800 pixels across. Its points are
		// written y up, as a model's are
		const floor = new Mesh(0, 0, {
			vertices: [-400, 0, -400, 400, 0, -400, 400, 0, 400, -400, 0, 400],
			normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
			uvs: [0, 0, 1, 0, 1, 1, 0, 1],
			indices: [0, 1, 2, 0, 2, 3],
			// its points are pixels as they are
			normalize: false,
			scale: 1,
			cullBackFaces: false,
			lit: true,
		});
		floor.setTint("#6BA831");
		// the second argument is its depth
		app.world.addChild(floor, 0);

		// the cube, its middle 120 pixels above the floor
		app.world.addChild(new Cube(0, -120, 0), 0);

		// the camera, in front of the cube and above it, looking down at it:
		// orbit(the point it looks at, turn, tilt, distance)
		camera.setClipPlanes(10, 5000);
		camera.orbit(new Vector3d(0, -80, 0), 0, -0.45, 800);

		// a text over the scene, in the bitmap font loaded by manifest.ts.
		// `floating`: placed in screen pixels, not in the scene. Under a
		// Camera3d the smallest depth is the nearest: 1 is in front
		const text = new BitmapText(app.viewport.width / 2, 60, {
			font: "PressStart2P",
			size: 3.0,
			textBaseline: "middle",
			textAlign: "center",
			text: "Hello World!",
		});
		text.floating = true;
		app.world.addChild(text, 1);
	}
}
