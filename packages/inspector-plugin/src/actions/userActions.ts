import { Store } from "../util/store.ts";
import type { ActionList } from "./actionList.ts";

/**
 * An action written in the Actions tab: a few lines of JavaScript behind a
 * button, kept by the browser for the page it was written on.
 * @category Inspector
 */
export interface UserAction {
	/** what its button says, and what it is run by */
	label: string;
	/** the heading it is listed under; an empty string for none */
	group: string;
	/**
	 * What it does: the body of a function given `$me`, the selected
	 * renderable (`undefined` for none), and `inspector`, the plugin.
	 */
	code: string;
}

/**
 * Where the actions written in the Actions tab are kept from one load of
 * the page to the next.
 * @category Inspector
 */
export interface UserActionStorage {
	/** what was kept */
	load: () => UserAction[];
	/** keep these, in place of what was kept */
	save: (actions: readonly UserAction[]) => void;
}

/** what the actions written in the tab are made from */
export interface UserActionsOptions {
	/** the list they are run from, with the game's own */
	actions: ActionList;
	/** what is selected now: a snippet's `$me` */
	selected: () => unknown;
	/** the plugin: a snippet's `inspector` */
	inspector: unknown;
	/** where they are kept; left out, they last as long as the page */
	storage?: UserActionStorage;
}

function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

// A snippet as a function: its body, given the two names it may use. It is
// the developer's own code, typed in the developer's own page.
function compile(code: string): (...args: unknown[]) => unknown {
	// eslint-disable-next-line @typescript-eslint/no-implied-eval
	return new Function("$me", "inspector", code) as (
		...args: unknown[]
	) => unknown;
}

/**
 * The actions written in the Actions tab, beside those the game registered
 * with `inspector.addAction()`: a name, a heading, and a few lines of
 * JavaScript that run as the body of a function given `$me` (the selected
 * renderable, or `undefined`) and `inspector` (the plugin).
 *
 * It keeps them, puts each in the {@link ActionList} to be run as any
 * other (a click, `query.runAction()`), and stores them for the page. A
 * snippet is compiled when it is run: one that cannot be read, or that
 * throws, is a failed action, reported as the list reports any.
 *
 * An action the game registered under the same label wins: the one written
 * here is kept, and runs again once the game's own is removed.
 * @category Inspector
 */
export class UserActions extends Store {
	private readonly list: ActionList;
	private readonly selected: () => unknown;
	private readonly inspector: unknown;
	private readonly storage: UserActionStorage | undefined;
	private readonly kept: UserAction[];
	/** the last one let go of, and where it was: what `undoRemove()` puts back */
	private removed: { action: UserAction; at: number } | null = null;
	/** what each was put in the list as, by label: how its own are told */
	private readonly runs = new Map<string, () => unknown>();
	private readonly stopListening: () => void;
	private syncing = false;

	/** @param options - the list to add to, and what a snippet is given */
	constructor(options: UserActionsOptions) {
		super();
		this.list = options.actions;
		this.selected = options.selected;
		this.inspector = options.inspector;
		this.storage = options.storage;
		this.kept = [];
		for (const action of this.storage?.load() ?? []) {
			// what was kept is only text, which anything may have written
			if (action.label !== "" && this.indexOf(action.label) === -1) {
				this.kept.push({ ...action });
			}
		}
		this.stopListening = this.list.onChange(() => {
			this.sync();
			this.changed();
		});
		this.sync();
	}

	/** the actions written in the tab, in the order they were */
	get entries(): readonly UserAction[] {
		return this.kept;
	}

	/**
	 * The action of a label.
	 * @param label - its label
	 * @returns the action, or `undefined` when none was written under it
	 */
	get(label: string): UserAction | undefined {
		return this.kept[this.indexOf(label)];
	}

	/**
	 * Whether the game registered an action under this label: its own is
	 * the one listed and run, and the one written here waits.
	 * @param label - the label
	 */
	isShadowed(label: string): boolean {
		return this.list.get(label)?.origin === "code";
	}

	/**
	 * Whether a snippet can be read as JavaScript, without running it.
	 * @param code - the snippet
	 * @returns what is wrong with it, in words, or `null` when it reads
	 */
	check(code: string): string | null {
		try {
			compile(code);
			return null;
		} catch (error) {
			return messageOf(error);
		}
	}

	/**
	 * Keep an action: a new one, or one in place of another.
	 * @param action - the action; its label and heading lose the spaces
	 * around them
	 * @param [replacing] - the label of the one it takes the place of, when
	 * it was edited
	 * @returns why it was not kept, in words (no name, a name another one
	 * written here has), or `null` when it was
	 */
	set(action: UserAction, replacing?: string): string | null {
		const label = action.label.trim();
		if (label === "") {
			return "An action needs a name.";
		}
		const at = replacing === undefined ? -1 : this.indexOf(replacing);
		const same = this.indexOf(label);
		if (same !== -1 && same !== at) {
			return `There is already an action "${label}" here.`;
		}
		const next = { label, group: action.group.trim(), code: action.code };
		if (at === -1) {
			this.kept.push(next);
		} else {
			this.forget(this.kept[at].label);
			this.kept[at] = next;
		}
		// the one of before is run no more, were its code the same
		this.forget(label);
		this.settle();
		return null;
	}

	/**
	 * Let go of an action written here.
	 * @param label - its label
	 * @returns whether there was one
	 */
	remove(label: string): boolean {
		const index = this.indexOf(label);
		if (index === -1) {
			return false;
		}
		this.removed = { action: { ...this.kept[index] }, at: index };
		this.kept.splice(index, 1);
		this.forget(label);
		this.settle();
		return true;
	}

	/** the label of the action `undoRemove()` would put back, or `null` */
	get lastRemoved(): string | null {
		return this.removed?.action.label ?? null;
	}

	/**
	 * Put back the last action let go of, where it was in the list: a
	 * deletion undone.
	 * @returns whether it was put back: not when there is none, or one of
	 * the same name was written since
	 */
	undoRemove(): boolean {
		const removed = this.removed;
		if (removed === null || this.indexOf(removed.action.label) !== -1) {
			return false;
		}
		this.removed = null;
		this.kept.splice(Math.min(removed.at, this.kept.length), 0, removed.action);
		this.settle();
		return true;
	}

	/** stop following the list; what was written stays stored */
	destroy(): void {
		this.stopListening();
		this.forgetListeners();
	}

	// stored, in the list, and told
	private settle(): void {
		this.storage?.save(this.kept);
		this.sync();
		this.changed();
	}

	// take the one put in the list under a label out of it
	private forget(label: string): void {
		const run = this.runs.get(label);
		this.runs.delete(label);
		if (run !== undefined && this.list.get(label)?.run === run) {
			this.syncing = true;
			try {
				this.list.remove(label);
			} finally {
				this.syncing = false;
			}
		}
	}

	// Each action kept is in the list, unless the game has one of its
	// label: that one wins. Told of every change to the list, so that an
	// action the game removes gives its place back.
	private sync(): void {
		if (this.syncing) {
			return;
		}
		this.syncing = true;
		try {
			for (const action of this.kept) {
				const listed = this.list.get(action.label);
				if (listed?.origin === "code") {
					continue;
				}
				let run = this.runs.get(action.label);
				if (listed !== undefined && listed.run === run) {
					continue;
				}
				run ??= this.runner(action.code);
				this.runs.set(action.label, run);
				this.list.add(action.label, run, action.group, "user");
			}
		} finally {
			this.syncing = false;
		}
	}

	// What an action does: compiled when it is run, so that a snippet that
	// cannot be read fails as one that throws does, where it is reported.
	private runner(code: string): () => unknown {
		return () => compile(code)(this.selected() ?? undefined, this.inspector);
	}

	private indexOf(label: string): number {
		return this.kept.findIndex((action) => action.label === label);
	}
}
