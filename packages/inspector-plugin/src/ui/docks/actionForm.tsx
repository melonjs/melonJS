import { useRef } from "react";
import type { UserAction, UserActions } from "../../actions/userActions.ts";
import { Button } from "../widgets/button.tsx";
import { CodeField } from "../widgets/codeField.tsx";
import { useLocal, useStore } from "../widgets/hooks.ts";
import { TextField } from "../widgets/textField.tsx";

/**
 * The form an action is written in, in the Actions tab: a name, the
 * heading to list it under, and the JavaScript it runs. It keeps nothing
 * itself: Save hands what was typed to the store, which says why when it
 * does not take it.
 * @param props - the form
 * @param props.user - where the action is kept
 * @param props.editing - the action being changed, or `null` for a new one
 * @param props.onDone - called once it is saved, or given up
 */
export function ActionForm(props: {
	user: UserActions;
	editing: UserAction | null;
	onDone: () => void;
}) {
	const { editing, onDone } = props;
	// drawn again when the game adds or removes an action: a clash may come or go
	const user = useStore(props.user);
	const name = useRef<HTMLInputElement>(null);
	const group = useRef<HTMLInputElement>(null);
	const code = useRef<HTMLTextAreaElement>(null);
	const [label, setLabel] = useLocal(editing?.label ?? "");
	const [error, setError] = useLocal<string | null>(null);

	const save = (): void => {
		const snippet = code.current?.value ?? "";
		const unread = user.check(snippet);
		if (unread !== null) {
			setError(`The code cannot be read: ${unread}`);
			return;
		}
		const refused = user.set(
			{
				label: name.current?.value ?? "",
				group: group.current?.value ?? "",
				code: snippet,
			},
			editing?.label,
		);
		if (refused !== null) {
			setError(refused);
			return;
		}
		onDone();
	};

	return (
		<div className="mji-action-form">
			<TextField
				label="Name"
				field={name}
				initial={editing?.label ?? ""}
				onInput={setLabel}
			/>
			<TextField
				label="Group (optional)"
				field={group}
				initial={editing?.group ?? ""}
			/>
			<CodeField
				label="JavaScript"
				field={code}
				initial={editing?.code ?? ""}
				language="javascript"
			/>
			<div className="mji-action-hint">
				The body of a function: <code>$me</code> is the selected node (or
				undefined), <code>inspector</code> the plugin. Tab indents, Escape
				leaves the field. Kept by this browser, for this page.
			</div>
			{user.isShadowed(label.trim()) && (
				<div className="mji-action-note" role="status">
					The game has an action of this name: its own is the one listed and
					run. This one is kept, and runs once the game's is removed.
				</div>
			)}
			{error !== null && (
				<div className="mji-action-error" role="alert">
					{error}
				</div>
			)}
			<div className="mji-action-form-buttons">
				<Button className="mji-action-save" onClick={save}>
					Save
				</Button>
				<Button className="mji-action-cancel" onClick={onDone}>
					Cancel
				</Button>
			</div>
		</div>
	);
}
