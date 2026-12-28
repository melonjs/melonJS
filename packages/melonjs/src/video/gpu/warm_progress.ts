/**
 * How far a renderer is with the shaders it compiles ahead of their first
 * draw (see `Renderer#prewarm`), for the loader to show in its progress.
 *
 * A warm-up can start while an earlier one is still running, and waits for
 * what is left of it: so each adds its share of the work to one count, and
 * a watcher is told how much is done of what was left when it began.
 * @ignore
 */
export default class WarmProgress {
	/** the work asked for, one unit for each shader */
	private total = 0;
	/** the work done, in the same units */
	private done = 0;
	private readonly watchers = new Set<() => void>();

	/**
	 * Add work to do.
	 * @param units - how much of it: one for each shader
	 * @returns to call with the share of it that is done, from 0 to 1
	 */
	add(units: number): (share: number) => void {
		let reached = 0;
		if (units > 0) {
			this.total += units;
			this.tell();
		}
		return (share) => {
			const next = Math.min(share, 1) * units;
			if (next > reached) {
				this.done += next - reached;
				reached = next;
				this.tell();
			}
		};
	}

	/**
	 * Add work already under way: one unit for each promise, done as it
	 * settles.
	 * @param work - the promises, none of which rejects. One listed twice
	 * counts once
	 */
	follow(work: Promise<unknown>[]) {
		const pending = new Set(work);
		const advance = this.add(pending.size);
		let settled = 0;
		for (const one of pending) {
			void one.then(() => {
				settled++;
				advance(settled / pending.size);
			});
		}
	}

	/**
	 * Follow the work from now on.
	 * @param report - called with the share done of what was left to do now,
	 * and of what is added after: from 0 to 1, and only if there is any
	 * @returns to call to stop
	 */
	watch(report: (share: number) => void): () => void {
		const from = this.done;
		const watcher = () => {
			report((this.done - from) / (this.total - from));
		};
		this.watchers.add(watcher);
		return () => {
			this.watchers.delete(watcher);
		};
	}

	private tell() {
		for (const watcher of this.watchers) {
			watcher();
		}
	}
}
