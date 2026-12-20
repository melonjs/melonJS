import { memo, type ReactNode, useEffect } from "react";
import type { UserActions } from "../../actions/userActions.ts";
import { Button } from "../widgets/button.tsx";
import { classes } from "../widgets/classes.ts";
import { CodeText } from "../widgets/codeText.tsx";
import { useLocal, useStore } from "../widgets/hooks.ts";
import { ActionForm } from "./actionForm.tsx";
import type { ActionRunner } from "./actionRunner.ts";

/** how long a deleted action can be put back, in milliseconds */
const UNDO_TIME = 10000;

/** what a row of the panel is drawn from */
interface Listed {
	label: string;
	group: string;
}

// an action: its button, what became of it, and its error if it failed
function ActionRow(props: {
	runner: ActionRunner;
	label: string;
	/** for one that cannot be run now: why */
	disabled?: string | undefined;
	/** what comes after its mark: the buttons of one written in the tab */
	children?: ReactNode;
}) {
	const { runner, label } = props;
	const outcome = runner.outcomeOf(label);
	const running = runner.isRunning(label);
	const done =
		props.disabled === undefined && !running && outcome !== undefined;
	// what became of it: running, done, failed, or nothing yet
	let mark: { text: string; title?: string } = { text: "" };
	if (running) {
		mark = { text: "…", title: "Running" };
	} else if (done) {
		mark = outcome.ran
			? { text: "✓", title: "It ran" }
			: { text: "✕", title: "It failed" };
	}
	return (
		<div className="mji-action">
			<div className="mji-action-line">
				<Button
					className="mji-action-button"
					title={props.disabled ?? `Run "${label}"`}
					disabled={running || props.disabled !== undefined}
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
				{props.children}
			</div>
			{done && !outcome.ran && (
				<div className="mji-action-error" role="alert">
					{outcome.error ?? ""}
				</div>
			)}
		</div>
	);
}

// Actions under their headings, in the order each heading was first
// given; those with none first.
function Grouped<T extends Listed>(props: {
	actions: readonly T[];
	row: (action: T) => ReactNode;
}) {
	const groups = new Map<string, T[]>([["", []]]);
	for (const action of props.actions) {
		const rows = groups.get(action.group) ?? [];
		groups.set(action.group, rows);
		rows.push(action);
	}
	return Array.from(groups, ([group, rows]) =>
		rows.length === 0
			? null
			: [
					group !== "" && (
						<div key={`group ${group}`} className="mji-actions-group">
							{group}
						</div>
					),
					...rows.map((action) => props.row(action)),
				],
	);
}

// The actions written here: each with what changes it and what lets it go,
// and the form one is written in.
function UserSection(props: { runner: ActionRunner; user: UserActions }) {
	const { runner } = props;
	const user = useStore(props.user);
	// the label of the one being changed, an empty string for a new one,
	// `null` while the form is put away
	const [editing, setEditing] = useLocal<string | null>(null);
	// the label of one just deleted, while its deletion can be undone
	const [deleted, setDeleted] = useLocal<string | null>(null);
	const close = (): void => {
		setEditing(null);
	};
	// a deletion can be undone for a while, then the line goes
	useEffect(() => {
		if (deleted === null) {
			return undefined;
		}
		const timer = setTimeout(() => {
			setDeleted(null);
		}, UNDO_TIME);
		return () => {
			clearTimeout(timer);
		};
	}, [deleted, setDeleted]);
	return (
		<div className="mji-actions-user">
			<div className="mji-actions-head">
				<span className="mji-actions-title">Written here</span>
				<Button
					className="mji-actions-new"
					title="Write an action: a name, and the JavaScript it runs"
					disabled={editing !== null}
					onClick={() => {
						setEditing("");
					}}
				>
					+ New action
				</Button>
			</div>
			{editing !== null && (
				<ActionForm
					key={editing}
					user={user}
					editing={user.get(editing) ?? null}
					onDone={close}
				/>
			)}
			<Grouped
				actions={user.entries}
				row={(action) => (
					<ActionRow
						key={`action ${action.label}`}
						runner={runner}
						label={action.label}
						disabled={
							user.isShadowed(action.label)
								? "The game has an action of this name: its own is the one that runs"
								: undefined
						}
					>
						<Button
							className="mji-icon-button mji-action-edit"
							title="Change it"
							label={`Change ${action.label}`}
							onClick={() => {
								setEditing(action.label);
							}}
						>
							✎
						</Button>
						<Button
							className="mji-icon-button mji-action-delete"
							title="Delete it"
							label={`Delete ${action.label}`}
							onClick={() => {
								if (editing === action.label) {
									close();
								}
								if (user.remove(action.label)) {
									setDeleted(action.label);
								}
							}}
						>
							✕
						</Button>
					</ActionRow>
				)}
			/>
			{deleted !== null && user.lastRemoved === deleted && (
				<div className="mji-action-undo" role="status">
					<span className="mji-action-undo-text">{`Deleted "${deleted}".`}</span>
					<Button
						className="mji-action-undo-button"
						title="Put it back where it was"
						onClick={() => {
							user.undoRemove();
							setDeleted(null);
						}}
					>
						Undo
					</Button>
				</div>
			)}
		</div>
	);
}

/**
 * The Actions panel: a button for each action the game added, under the
 * heading it was given, then those written here, which can be changed and
 * deleted, with the form to write one. A click runs an action, and the
 * panel says what became of it: one that failed keeps its error under its
 * button until it is run again. It runs what it is given and knows nothing
 * of what an action does.
 * @param props - what it draws
 * @param props.runner - the actions, and what became of each
 * @param props.user - the actions written here; left out, none can be
 * @param props.hidden - true while another tab of its dock is in front
 */
export const ActionsPanel = memo(function ActionsPanel(props: {
	runner: ActionRunner;
	user?: UserActions;
	hidden?: boolean;
}) {
	const runner = useStore(props.runner);
	const { user } = props;
	const all = runner.actions.entries;
	// the game's own; those written here have their own part of the panel
	const registered =
		user === undefined ? all : all.filter((action) => action.origin === "code");
	return (
		<div className="mji-body mji-actions" hidden={props.hidden}>
			<div className="mji-scroll mji-actions-list">
				{all.length === 0 &&
					(user === undefined || user.entries.length === 0) && (
						<div className="mji-empty">
							No action yet. A game adds buttons of its own here, to reach a
							state without playing up to it:
							<code className="mji-actions-sample">
								<CodeText
									source={
										'inspector.addAction("Give 100 coins", () => { game.coins += 100; });'
									}
									language="javascript"
								/>
							</code>
						</div>
					)}
				<Grouped
					actions={registered}
					row={(action) => (
						<ActionRow
							key={`action ${action.label}`}
							runner={runner}
							label={action.label}
						/>
					)}
				/>
				{user !== undefined && <UserSection runner={runner} user={user} />}
			</div>
		</div>
	);
});
