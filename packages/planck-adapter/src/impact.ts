/** A body as it moves when it hits something: planck's own units, all along. */
export interface MovingBody {
	/** its centre of mass */
	x: number;
	y: number;
	/** how fast it moves, and turns in radians */
	vx: number;
	vy: number;
	spin: number;
	/** 1 / its mass, and 1 / its inertia: 0 for one that does not give way */
	invMass: number;
	invInertia: number;
}

/**
 * How hard two bodies hit each other, worked out before the hit is resolved:
 * Box2D reports a contact first and solves it after. It is the equation its
 * solver has for that one contact: the push along the normal that stops the
 * two from closing in on each other, and sends them back by their restitution.
 * @param a - the first body
 * @param b - the second one
 * @param normal - the unit direction from `a` to `b`
 * @param normal.x - its part across
 * @param normal.y - its part down
 * @param points - where they touch: one or two points
 * @param restitution - the share of a closing speed they bounce back with, given that speed
 * @returns the impulse, 0 when they are not closing in
 */
export function hitImpulse(
	a: MovingBody,
	b: MovingBody,
	{ x: nx, y: ny }: { x: number; y: number },
	points: readonly { x: number; y: number }[],
	restitution: (closing: number) => number,
): number {
	const straight = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
	const contacts = points.map(({ x, y }) => {
		// how much a push here turns each body
		const leverA = (x - a.x) * ny - (y - a.y) * nx;
		const leverB = (x - b.x) * ny - (y - b.y) * nx;
		// how fast they part here: below 0, they close in
		const parting = straight + b.spin * leverB - a.spin * leverA;
		const wanted =
			parting < 0 ? -parting * (1 + restitution(-parting)) : -parting;
		return { leverA, leverB, wanted };
	});
	type Contact = (typeof contacts)[number];
	// how much a push at one point changes the speed at another
	const effect = (p: Contact, q: Contact) => {
		return (
			a.invMass +
			b.invMass +
			a.invInertia * p.leverA * q.leverA +
			b.invInertia * p.leverB * q.leverB
		);
	};

	if (contacts.length === 2) {
		const [p, q] = contacts;
		const pp = effect(p, p);
		const qq = effect(q, q);
		const pq = effect(p, q);
		const determinant = pp * qq - pq * pq;
		// two points on top of each other count as one
		if (determinant > 1e-6 * pp * qq) {
			const atP = (p.wanted * qq - q.wanted * pq) / determinant;
			const atQ = (q.wanted * pp - p.wanted * pq) / determinant;
			if (atP >= 0 && atQ >= 0) {
				return atP + atQ;
			}
		}
	}
	// a contact pushes and never pulls: one point takes the whole of it
	let impulse = 0;
	for (const p of contacts) {
		const share = effect(p, p);
		if (share > 0) {
			impulse = Math.max(impulse, p.wanted / share);
		}
	}
	return impulse;
}
