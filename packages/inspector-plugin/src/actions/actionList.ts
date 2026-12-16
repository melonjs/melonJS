import { Store } from "../util/store.ts";

/**
 * Where an action comes from: `"code"` for one the game registered with
 * `inspector.addAction()`, `"user"` for one written in the Actions tab.
 * @category Inspector
 */
export type ActionOrigin = "code" | "user";

/**
 * A button a game adds to the inspector for its own use: a shortcut to a
 * state that takes time to reach by playing.
 * @category Inspector
 */
export interface InspectorAction {
	/** what the button says, and what the action is run and removed by */
	label: string;
	/** the heading it is listed under; an empty string for none */
	group: string;
	/** what it does; a promise is waited for */
	run: () => unknown;
	/** whether the game registered it, or someone wrote it in the Actions tab */
	origin: ActionOrigin;
}

/**
 * What became of running an action.
 * @category Inspector
 */
export interface ActionOutcome {
	/** whether it ran to its end: false when it threw, or there is no such action */
	ran: boolean;
	/** why it did not, in words; `null` when it ran */
	error: string | null;
}

function messageOf(error: unknown): string {
	if (error instanceof Error) {
		return error.message === "" ? error.name : error.message;
	}
	return String(error);
}

/**
 * The actions a game added: its own debug buttons ("Give 100 coins", "Skip
 * to level 3"), shown in the Actions tab and run by a click, by
 * `inspector.query.runAction()` or by an assistant's `run_action` tool.
 *
 * It holds the list and runs what it is asked to; it draws nothing. An
 * action that throws is the game's own error: it is caught and reported,
 * and the inspector carries on.
 * @category Inspector
 */
export class ActionList extends Store {
	private readonly actions: InspectorAction[] = [];

	/** the actions, in the order they were added */
	get entries(): readonly InspectorAction[] {
		return this.actions;
	}

	/**
	 * Add an action. One of the same label takes the place of the first.
	 * @param label - what its button says
	 * @param run - what it does
	 * @param [group] - the heading it is listed under
	 * @param [origin] - where it comes from: the game's code unless said
	 */
	add(
		label: string,
		run: () => unknown,
		group = "",
		origin: ActionOrigin = "code",
	): void {
		const action = { label, group, run, origin };
		const index = this.indexOf(label);
		if (index === -1) {
			this.actions.push(action);
		} else {
			this.actions[index] = action;
		}
		this.changed();
	}

	/**
	 * The action of a label.
	 * @param label - its label
	 * @returns the action, or `undefined` when there is none
	 */
	get(label: string): InspectorAction | undefined {
		return this.actions[this.indexOf(label)];
	}

	/**
	 * Take an action away.
	 * @param label - its label
	 * @returns whether there was one
	 */
	remove(label: string): boolean {
		const index = this.indexOf(label);
		if (index === -1) {
			return false;
		}
		this.actions.splice(index, 1);
		this.changed();
		return true;
	}

	/** take every action away */
	clear(): void {
		if (this.actions.length > 0) {
			this.actions.length = 0;
			this.changed();
		}
	}

	/**
	 * Run an action, whatever it does: one that throws, or whose promise is
	 * rejected, is reported and not thrown again.
	 * @param label - its label
	 * @returns what became of it, once it is done
	 */
	async run(label: string): Promise<ActionOutcome> {
		const action = this.get(label);
		if (action === undefined) {
			return { ran: false, error: `There is no action "${label}".` };
		}
		try {
			await action.run();
			return { ran: true, error: null };
		} catch (error) {
			return { ran: false, error: messageOf(error) };
		}
	}

	/**
	 * Listen to the list changing.
	 * @param listener - called after an action is added or removed
	 * @returns a function that stops listening
	 */
	onChange(listener: () => void): () => void {
		return this.subscribe(listener);
	}

	private indexOf(label: string): number {
		return this.actions.findIndex((action) => action.label === label);
	}
}
