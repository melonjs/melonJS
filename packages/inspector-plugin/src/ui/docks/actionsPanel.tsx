import { memo } from "react";
import type { InspectorAction } from "../../actions/actionList.ts";
import { Button } from "../widgets/button.tsx";
import { classes } from "../widgets/classes.ts";
import { useStore } from "../widgets/hooks.ts";
import type { ActionRunner } from "./actionRunner.ts";

// an action: its button, what became of it, and its error if it failed
function ActionRow(props: { runner: ActionRunner; label: string }) {
	const { runner, label } = props;
	const outcome = runner.outcomeOf(label);
	const running = runner.isRunning(label);
	const done = !running && outcome !== undefined;
	// what became of it: running, done, failed, or nothing yet
	let mark: { text: string; title?: string } = { text: "" };
	if (running) {
		mark = { text: "…", title: "Running" };
	} else if (outcome !== undefined) {
		mark = outcome.ran
			? { text: "✓", title: "It ran" }
			: { text: "✕", title: "It failed" };
	}
	return (
		<div className="mji-action">
			<div className="mji-action-line">
				<Button
					className="mji-action-button"
					title={`Run "${label}"`}
					disabled={running}
					onClick={() => {
						runner.run(label);
					}}
				>
					{label}
				</Button>
				<span
					className={classes(
						"mji-action-mark",
						done && (outcome.ran ? "mji-true" : "mji-action-failed"),
					)}
					title={mark.title}
				>
					{mark.text}
				</span>
			</div>
			{done && !outcome.ran && (
				<div className="mji-action-error" role="alert">
					{outcome.error ?? ""}
				</div>
			)}
		</div>
	);
}

/**
 * The Actions panel: a button for each action the game added, under the
 * heading it was given. A click runs it, and the panel says what became of
 * it: one that failed keeps its error under its button until it is run
 * again. It runs what it is given and knows nothing of what an action does.
 * @param props - what it draws
 * @param props.runner - the actions, and what became of each
 * @param props.hidden - true while another tab of its dock is in front
 */
export const ActionsPanel = memo(function ActionsPanel(props: {
	runner: ActionRunner;
	hidden?: boolean;
}) {
	const runner = useStore(props.runner);
	const actions = runner.actions.entries;
	// under their headings, in the order each was first given; those with
	// none first
	const groups = new Map<string, InspectorAction[]>([["", []]]);
	for (const action of actions) {
		const rows = groups.get(action.group) ?? [];
		groups.set(action.group, rows);
		rows.push(action);
	}
	return (
		<div className="mji-body mji-actions" hidden={props.hidden}>
			<div className="mji-scroll mji-actions-list">
				{actions.length === 0 && (
					<div className="mji-empty">
						No action yet. A game adds buttons of its own here, to reach a state
						without playing up to it:
						<code className="mji-actions-sample">
							{
								'inspector.addAction("Give 100 coins", () => { game.coins += 100; });'
							}
						</code>
					</div>
				)}
				{Array.from(groups, ([group, rows]) =>
					rows.length === 0
						? null
						: [
								group !== "" && (
									<div key={`group ${group}`} className="mji-actions-group">
										{group}
									</div>
								),
								...rows.map((action) => (
									<ActionRow
										key={`action ${action.label}`}
										runner={runner}
										label={action.label}
									/>
								)),
							],
				)}
			</div>
		</div>
	);
});
