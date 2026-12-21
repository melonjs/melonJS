import { GLTFModel, loader, Vector3d } from "melonjs";

// the axes it turns about
const UP = new Vector3d(0, 1, 0);
const ACROSS = new Vector3d(1, 0, 0);

/**
 * The model of data/model/cube.glb, loaded by manifest.ts.
 * @returns the model
 */
function model() {
	const data = loader.getGLTF("cube");
	if (data === null) {
		throw new Error('"cube" is not loaded: it is listed in manifest.ts');
	}
	return data;
}

// a cube, turning on itself
export default class Cube extends GLTFModel {
	/**
	 * @param x - where its middle is
	 * @param y - where its middle is: y goes down, so above the floor is less
	 * @param z - where its middle is: z goes away from the camera
	 */
	constructor(x: number, y: number, z: number) {
		super(model(), {
			// the model is 1 unit across: 1 unit is 120 pixels
			scale: 120,
			// shaded by the scene's lights (Light3d)
			lit: true,
			// a soft shadow on the floor under it
			castGroundShadow: true,
			shadowGroundY: 0,
		});
		this.setPosition(x, y, z);
	}

	// called each frame; dt is the time since the last one, in milliseconds
	override update(dt: number) {
		// about a turn every 6 seconds, tumbling more slowly
		this.rotate(dt * 0.001, UP);
		this.rotate(dt * 0.0004, ACROSS);
		super.update(dt);
		return true;
	}
}
