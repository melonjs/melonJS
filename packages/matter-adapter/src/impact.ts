import type * as Matter from "matter-js";

/** a closing speed under which matter settles a hit, in pixels a step */
const RESTING = 2;

// what matter's own types leave out
type PairWithContacts = Matter.Pair & {
	contacts: { vertex: Matter.Vector }[];
	contactCount: number;
};
type MovingBody = Matter.Body & {
	positionPrev: Matter.Vector;
	anglePrev: number;
};

/**
 * How hard the two bodies of a pair hit each other, worked out before the hit
 * is resolved: matter reports a pair first and solves it after. It goes
 * through the passes `Resolver.solveVelocity` is about to make on the pair,
 * friction aside, as with two contact points they do not add up to what a
 * plain formula gives.
 * @param pair - the pair, as it starts
 * @param passes - the engine's `velocityIterations`
 * @param timeScale - the length of the step, as a share of matter's own
 * @returns the impulse, in the unit of `applyImpulse`
 */
export function hitImpulse(
	pair: Matter.Pair,
	passes: number,
	timeScale: number,
): number {
	const { contacts, contactCount } = pair as PairWithContacts;
	const { x: nx, y: ny } = pair.collision.normal;
	const a = pair.bodyA.parent as MovingBody;
	const b = pair.bodyB.parent as MovingBody;
	// matter keeps a body's speed as the way it came in the last step
	const straight =
		(a.position.x - a.positionPrev.x - b.position.x + b.positionPrev.x) * nx +
		(a.position.y - a.positionPrev.y - b.position.y + b.positionPrev.y) * ny;
	const spinA = a.angle - a.anglePrev;
	const spinB = b.angle - b.anglePrev;
	const points = contacts.slice(0, contactCount).map(({ vertex }) => {
		return {
			// how much a push here turns each body
			leverA: (vertex.x - a.position.x) * ny - (vertex.y - a.position.y) * nx,
			leverB: (vertex.x - b.position.x) * ny - (vertex.y - b.position.y) * nx,
			settled: 0,
		};
	});

	let total = 0;
	// what the pushes so far add to each body's spin
	let turnA = 0;
	let turnB = 0;
	const invMass = a.inverseMass + b.inverseMass;
	for (let pass = 0; pass < passes; pass++) {
		// read once a pass, not again after each point
		const closing = straight + total * invMass;
		const turningA = spinA + turnA;
		const turningB = spinB + turnB;
		for (const point of points) {
			const { leverA, leverB } = point;
			// how fast they part here: below 0, they close in
			const parting = closing + turningA * leverA - turningB * leverB;
			const share =
				contactCount *
				(invMass +
					a.inverseInertia * leverA * leverA +
					b.inverseInertia * leverB * leverB);
			let push = (-(1 + pair.restitution) * parting) / share;
			if (parting < -RESTING * timeScale) {
				point.settled = 0;
			} else {
				// a slow hit is pushed until it stands still, and never pulled
				const before = point.settled;
				point.settled = Math.max(0, before + push);
				push = point.settled - before;
			}
			total += push;
			turnA += push * leverA * a.inverseInertia;
			turnB -= push * leverB * b.inverseInertia;
		}
	}
	return Math.max(0, total) / timeScale;
}
