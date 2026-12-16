import type { ActionList, ActionOutcome } from "../../actions/actionList.ts";
import { button } from "../widgets/button.ts";
import { el } from "../widgets/dom.ts";

/** what the Actions panel needs from outside */
export interface ActionsPanelOptions {
	/** the actions the game added */
	actions: ActionList;
	/** called once an action is done, whatever became of it: the game changed */
	onRan: () => void;
}

/**
 * The Actions panel: a button for each action the game added, under the
 * heading it was given. A click runs it, and the panel says what became of
 * it: one that failed keeps its error under its button until it is run
 * again. It runs what it is given and knows nothing of what an action does.
 */
export class ActionsPanel {
	/** the panel, to put in a dock */
	readonly element: HTMLElement;
	private readonly options: ActionsPanelOptions;
	private readonly list: HTMLElement;
	/** what became of each action when it was last run, by label */
	private readonly outcomes = new Map<string, ActionOutcome>();
	/** the actions that are running: one that returned a promise */
	private readonly running = new Set<string>();
	private readonly stopListening: () => void;

	/** @param options - the actions to list */
	constructor(options: ActionsPanelOptions) {
		this.options = options;
		this.element = el("div", "mji-body mji-actions");
		this.list = el("div", "mji-scroll mji-actions-list");
		this.element.append(this.list);
		this.stopListening = options.actions.onChange(() => {
			this.render();
		});
		this.render();
	}

	/** stop listening */
	destroy(): void {
		this.stopListening();
		this.element.remove();
	}

	private render(): void {
		const actions = this.options.actions.entries;
		if (actions.length === 0) {
			const hint = el(
				"div",
				"mji-empty",
				"No action yet. A game adds buttons of its own here, to reach a state without playing up to it:",
			);
			hint.append(
				el(
					"code",
					"mji-actions-sample",
					'inspector.addAction("Give 100 coins", () => { game.coins += 100; });',
				),
			);
			this.list.replaceChildren(hint);
			return;
		}
		// under their headings, in the order each was first given; those
		// with none first
		const groups = new Map<string, HTMLElement[]>([["", []]]);
		for (const action of actions) {
			const rows = groups.get(action.group) ?? [];
			groups.set(action.group, rows);
			rows.push(this.row(action.label));
		}
		const nodes: HTMLElement[] = [];
		for (const [group, rows] of groups) {
			if (rows.length === 0) {
				continue;
			}
			if (group !== "") {
				nodes.push(el("div", "mji-actions-group", group));
			}
			nodes.push(...rows);
		}
		this.list.replaceChildren(...nodes);
	}

	private row(label: string): HTMLElement {
		const row = el("div", "mji-action");
		const outcome = this.outcomes.get(label);
		const running = this.running.has(label);
		const run = button({
			className: "mji-action-button",
			text: label,
			title: `Run "${label}"`,
			onClick: () => {
				this.run(label);
			},
		});
		run.disabled = running;
		const mark = el("span", "mji-action-mark");
		if (running) {
			mark.textContent = "…";
			mark.title = "Running";
		} else if (outcome !== undefined) {
			mark.textContent = outcome.ran ? "✓" : "✕";
			mark.title = outcome.ran ? "It ran" : "It failed";
			mark.classList.add(outcome.ran ? "mji-true" : "mji-action-failed");
		}
		const line = el("div", "mji-action-line");
		line.append(run, mark);
		row.append(line);
		if (!running && outcome !== undefined && !outcome.ran) {
			const error = el("div", "mji-action-error", outcome.error ?? "");
			error.setAttribute("role", "alert");
			row.append(error);
		}
		return row;
	}

	private run(label: string): void {
		this.running.add(label);
		this.outcomes.delete(label);
		// shown as running only if it takes time: one that returns at once
		// is done before the page is drawn again
		this.render();
		void this.options.actions.run(label).then((outcome) => {
			this.running.delete(label);
			this.outcomes.set(label, outcome);
			this.render();
			this.options.onRan();
		});
	}
}
