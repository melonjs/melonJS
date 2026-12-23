/**
 * A wheel that is a part of the car's own glTF model: where the model has it,
 * how large it is, and how it is drawn.
 */
import type * as RAPIER from "@dimforge/rapier3d-compat";
import {
	GLTFModel,
	Matrix3d,
	Mesh,
	Quaternion,
	type Renderable,
	TriangleMesh3d,
	Vector3d,
} from "melonjs";

const _pose = new Matrix3d();
const _turn = new Quaternion();
const _point = new Vector3d();

export class WheelNode {
	/** the wheel's centre as the model has it, from the body's origin */
	readonly place = new Vector3d();
	/** the radius of the parts under the node */
	readonly radius: number;

	private readonly model: GLTFModel;
	private readonly name: string;
	/** the node as it was modelled, about its own centre, in the body's axes */
	private readonly rest = new Matrix3d();
	/** from the body's axes to the model's */
	private readonly inModel: Matrix3d;

	/**
	 * @param renderable - the vehicle, which has to be a `GLTFModel`
	 * @param body - its body
	 * @param base - the transform the model had when its body was made
	 * @param name - the node's name
	 */
	constructor(
		renderable: Renderable,
		body: RAPIER.RigidBody,
		base: Matrix3d,
		name: string,
	) {
		if (!(renderable instanceof GLTFModel)) {
			throw new Error(
				`@melonjs/rapier3d-adapter: the wheel "${name}" names a node, so the vehicle has to be a GLTFModel; give the wheel its place and its radius instead.`,
			);
		}
		this.model = renderable;
		this.name = name;
		this.inModel = base.clone().invert();
		this.rest.copy(base).multiply(renderable.getNodePose(name, _pose));
		const { val } = this.rest;
		this.place.set(val[12], val[13], val[14]);
		val[12] = 0;
		val[13] = 0;
		val[14] = 0;
		this.radius = this.measure(body);
	}

	/**
	 * How far the node's parts reach from their axle, which runs along X.
	 * @param body - the vehicle's body
	 * @returns the radius, in pixels, or 0 for a node with no part
	 */
	private measure(body: RAPIER.RigidBody): number {
		const { x, y, z, w } = body.rotation();
		// the parts are turned as the body is: undone, to measure in its axes
		_turn.set(-x, -y, -z, w);
		let radius = 0;
		for (const part of this.model.getChildByName(this.name)) {
			if (part instanceof Mesh) {
				const { vertices } = TriangleMesh3d.fromMesh(part);
				for (let i = 0; i < vertices.length; i += 3) {
					_point.set(vertices[i], vertices[i + 1], vertices[i + 2]);
					_turn.apply(_point);
					radius = Math.max(radius, Math.hypot(_point.y, _point.z));
				}
			}
		}
		return radius;
	}

	/**
	 * Place, steer and roll the node.
	 * @param place - the wheel's centre, from the body's origin
	 * @param turn - its turn, in the body
	 */
	draw(place: Vector3d, turn: Quaternion): void {
		this.model.setNodePose(
			this.name,
			_pose
				.copy(this.inModel)
				.translate(place.x, place.y, place.z)
				.rotate(turn)
				.multiply(this.rest),
		);
	}
}
