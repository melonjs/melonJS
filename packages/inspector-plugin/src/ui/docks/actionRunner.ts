import type { ActionList, ActionOutcome } from "../../actions/actionList.ts";
import { Store } from "../../util/store.ts";

/** what the Actions panel needs from outside */
export interface ActionRunnerOptions {
	/** the actions the game added */
	actions: ActionList;
	/** called once an action is done, whatever became of it: the game changed */
	onRan: () => void;
}

/**
 * What the Actions panel shows beside each button: whether the action is
 * running, and what became of it when it was last run. It runs what it is
 * asked to and keeps the outcome; a component draws it.
 */
export class ActionRunner extends Store {
	/** the actions the game added */
	readonly actions: ActionList;
	private readonly onRan: () => void;
	/** what became of each action when it was last run, by label */
	private readonly outcomes = new Map<string, ActionOutcome>();
	/** the actions that are running: one that returned a promise */
	private readonly running = new Set<string>();
	private readonly stopListening: () => void;

	/** @param options - the actions to run */
	constructor(options: ActionRunnerOptions) {
		super();
		this.actions = options.actions;
		this.onRan = options.onRan;
		this.stopListening = options.actions.onChange(() => {
			this.changed();
		});
	}

	/**
	 * Whether an action is running.
	 * @param label - its label
	 */
	isRunning(label: string): boolean {
		return this.running.has(label);
	}

	/**
	 * What became of an action when it was last run.
	 * @param label - its label
	 * @returns the outcome, or `undefined` for one that was not run
	 */
	outcomeOf(label: string): ActionOutcome | undefined {
		return this.outcomes.get(label);
	}

	/**
	 * Run an action, and keep what became of it.
	 * @param label - its label
	 */
	run(label: string): void {
		this.running.add(label);
		this.outcomes.delete(label);
		// shown as running only if it takes time: one that returns at once
		// is done before the page is drawn again
		this.changed();
		void this.actions.run(label).then((outcome) => {
			this.running.delete(label);
			this.outcomes.set(label, outcome);
			this.changed();
			this.onRan();
		});
	}

	/** stop listening */
	destroy(): void {
		this.stopListening();
		this.forgetListeners();
	}
}
