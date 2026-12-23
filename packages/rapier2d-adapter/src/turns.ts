/**
 * How a body's turn is drawn: on top of the transform its renderable had when
 * the body was made, so a sprite scaled, flipped or turned beforehand (a tile
 * object of a Tiled map) stays that way.
 */
import type { Matrix3d, Renderable } from "melonjs";

export class Turns {
	/** how each renderable stood when its body was made, unless it was plain */
	private readonly stood = new Map<Renderable, Matrix3d>();
	/** the same for one whose body is gone, and how that body left it */
	private readonly left = new WeakMap<
		Renderable,
		{ stood: Matrix3d | undefined; drawn: Matrix3d }
	>();

	/**
	 * A renderable's body is made: its turn adds to how the renderable stands.
	 * @param renderable - the renderable
	 */
	begin(renderable: Renderable): void {
		const now = renderable.currentTransform;
		const before = this.left.get(renderable);
		this.left.delete(renderable);
		let stood = now.isIdentity() ? undefined : now.clone();
		if (before?.drawn.equals(now)) {
			// a second body: what the first one turned is not how it stands
			stood = before.stood;
		}
		if (stood !== undefined) {
			this.stood.set(renderable, stood);
		}
	}

	/**
	 * A renderable's body is taken out.
	 * @param renderable - the renderable
	 */
	end(renderable: Renderable): void {
		const stood = this.stood.get(renderable);
		this.stood.delete(renderable);
		const now = renderable.currentTransform as Matrix3d | undefined;
		if (now !== undefined && (stood !== undefined || !now.isIdentity())) {
			this.left.set(renderable, { stood, drawn: now.clone() });
		}
	}

	/**
	 * Draw a renderable as its body is turned.
	 * @param renderable - the renderable
	 * @param angle - the body's angle, in radians
	 * @param x - the point it turns about, from the renderable's `pos`
	 * @param y - the same, down
	 */
	draw(renderable: Renderable, angle: number, x: number, y: number): void {
		const transform = renderable.currentTransform;
		transform.identity();
		// `preDraw` turns about `pos`, and a body about its own origin
		transform.translate(x, y);
		transform.rotate(angle);
		transform.translate(-x, -y);
		const stood = this.stood.get(renderable);
		if (stood !== undefined) {
			transform.multiply(stood);
		}
	}

	/** Forget them all: the adapter is destroyed. */
	clear(): void {
		this.stood.clear();
	}
}
