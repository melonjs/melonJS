import { Container, type Renderable } from "melonjs";
import { className } from "../util/format.ts";

/** what one class of renderable costs, a frame */
export interface CostRow {
	/** the class */
	name: string;
	/** how many of them there are */
	count: number;
	/** their own update time a frame, in milliseconds */
	update: number;
	/** their own draw time a frame, in milliseconds */
	draw: number;
}

const KEYS = ["update", "draw"] as const;
type Key = (typeof KEYS)[number];

/** one method of a renderable, while it is listened in on */
interface Wrapped {
	/** what the renderable had of its own under that name, if anything */
	own: PropertyDescriptor | undefined;
	/** what was put in its place */
	wrapper: unknown;
}

/** what was put on a renderable, to be taken off again */
type Saved = Partial<Record<Key, Wrapped>>;

interface Totals {
	count: number;
	update: number;
	draw: number;
}

type Method = (this: Renderable, ...args: unknown[]) => unknown;

/**
 * Measures where a game's time goes: how long the `update` and the `draw`
 * of every renderable take, summed by class. The time is each one's own:
 * what a container spends in its children is theirs, not its.
 *
 * It listens in on each renderable's two methods while recording, which
 * costs a little, so it is something to turn on to look and off again: it
 * puts every method back when it stops. The clock a page is given is coarse
 * (a tenth of a millisecond in most browsers), so a figure is an average
 * over many calls, good for telling what is expensive from what is not.
 */
export class CostRecorder {
	private readonly saved = new Map<Renderable, Saved>();
	private readonly totals = new Map<string, Totals>();
	/** the time spent in the children of each call in progress */
	private readonly inner: number[] = [];
	private frames = 0;
	private recording = false;

	/** whether it is recording */
	get isRecording(): boolean {
		return this.recording;
	}

	/** how many frames went by since the figures were last taken */
	get frameCount(): number {
		return this.frames;
	}

	/**
	 * Start recording everything under a container.
	 * @param root - the container, usually `app.world`
	 */
	start(root: Container): void {
		this.recording = true;
		this.reset();
		this.include(root);
	}

	/** stop recording, and give every renderable its own methods back */
	stop(): void {
		this.recording = false;
		for (const target of this.saved.keys()) {
			this.release(target);
		}
		this.reset();
	}

	/**
	 * Take in what was added to the tree since, and let go of what left it:
	 * called now and then while recording, since a game keeps making things.
	 * @param root - the container that is recorded
	 */
	include(root: Container): void {
		if (!this.recording) {
			return;
		}
		const present = new Set<Renderable>();
		const visit = (target: Renderable): void => {
			present.add(target);
			if (!this.saved.has(target)) {
				this.listen(target);
			}
			if (target instanceof Container) {
				for (const child of target.getChildren()) {
					visit(child);
				}
			}
		};
		visit(root);
		for (const target of this.saved.keys()) {
			if (!present.has(target)) {
				this.release(target);
			}
		}
	}

	/** a frame went by: what the figures are divided by */
	frame(): void {
		if (this.recording) {
			this.frames++;
		}
	}

	/**
	 * What each class cost a frame since the last call, the dearest first.
	 * @returns one row a class, or none before a frame has gone by
	 */
	take(): CostRow[] {
		if (!this.recording || this.frames === 0) {
			return [];
		}
		// how many of each there are now, whether or not they were called: none
		// of a class that was, and is all gone
		const counts = new Map<string, number>();
		for (const name of this.totals.keys()) {
			counts.set(name, 0);
		}
		for (const target of this.saved.keys()) {
			const name = className(target);
			counts.set(name, (counts.get(name) ?? 0) + 1);
		}
		const rows: CostRow[] = [];
		for (const [name, count] of counts) {
			const totals = this.totals.get(name);
			rows.push({
				name,
				count,
				update: (totals?.update ?? 0) / this.frames,
				draw: (totals?.draw ?? 0) / this.frames,
			});
		}
		this.reset();
		return rows.sort((a, b) => b.update + b.draw - (a.update + a.draw));
	}

	private reset(): void {
		this.totals.clear();
		this.frames = 0;
		this.inner.length = 0;
	}

	private listen(target: Renderable): void {
		const saved: Saved = {};
		this.saved.set(target, saved);
		for (const key of KEYS) {
			try {
				const wrapped = this.wrap(target, key);
				if (wrapped !== undefined) {
					saved[key] = wrapped;
				}
			} catch {
				// a renderable that cannot be listened in on (frozen): its
				// time counts as its container's
			}
		}
	}

	// give a renderable its own methods back, and forget it
	private release(target: Renderable): void {
		const saved = this.saved.get(target);
		for (const key of KEYS) {
			const wrapped = saved?.[key];
			if (wrapped !== undefined) {
				this.restore(target, key, wrapped);
			}
		}
		this.saved.delete(target);
	}

	// Put a timer round a method of one renderable: on the renderable itself,
	// so that its class, and the others of its class, are untouched.
	private wrap(target: Renderable, key: Key): Wrapped | undefined {
		const fields = target as unknown as Record<string, unknown>;
		const original = fields[key];
		if (typeof original !== "function") {
			return undefined;
		}
		const own = Object.getOwnPropertyDescriptor(target, key);
		const name = className(target);
		const { inner, totals: byClass } = this;
		const wrapper = function (this: Renderable, ...args: unknown[]): unknown {
			const start = performance.now();
			inner.push(0);
			try {
				return (original as Method).apply(this, args);
			} finally {
				const elapsed = performance.now() - start;
				const inside = inner.pop() ?? 0;
				// this call's time belongs to whoever called it, as its
				// children's; what is left of its own is its class's
				const depth = inner.length;
				if (depth > 0) {
					inner[depth - 1] += elapsed;
				}
				let totals = byClass.get(name);
				if (totals === undefined) {
					totals = { count: 0, update: 0, draw: 0 };
					byClass.set(name, totals);
				}
				totals[key] += Math.max(elapsed - inside, 0);
			}
		};
		Object.defineProperty(target, key, {
			configurable: true,
			writable: true,
			enumerable: false,
			value: wrapper,
		});
		return { own, wrapper };
	}

	private restore(target: Renderable, key: Key, wrapped: Wrapped): void {
		// a method the game put there since is the game's: it is left alone
		if (
			Object.getOwnPropertyDescriptor(target, key)?.value !== wrapped.wrapper
		) {
			return;
		}
		if (wrapped.own === undefined) {
			Reflect.deleteProperty(target, key);
		} else {
			Object.defineProperty(target, key, wrapped.own);
		}
	}
}
