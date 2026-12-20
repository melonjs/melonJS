import { shortcutList } from "../../input/keyboardController.ts";
import type { Cell } from "../../util/store.ts";
import type { InspectorCommands } from "../commands.ts";
import { Button } from "../widgets/button.tsx";
import { useCell } from "../widgets/hooks.ts";
import type { ToolbarState } from "./toolbar.tsx";

/**
 * The inspector's keys, listed over the view: what `?` shows, and the
 * toolbar's button. Escape, `?` again or its close button put it away.
 * @param props - the list
 * @param props.shown - whether it shows
 * @param props.toolbar - what the toolbar shows, for the key that opens and
 * closes the inspector, which a game may change
 * @param props.commands - what puts it away
 */
export function ShortcutsSheet(props: {
	shown: Cell<boolean>;
	toolbar: Cell<ToolbarState>;
	commands: InspectorCommands;
}) {
	const shown = useCell(props.shown);
	const { toggleKey } = useCell(props.toolbar);
	if (!shown) {
		return null;
	}
	return (
		<div
			className="mji-shortcuts"
			role="dialog"
			aria-label="Keyboard shortcuts"
		>
			<div className="mji-shortcuts-head">
				<span className="mji-shortcuts-title">Keyboard shortcuts</span>
				<Button
					className="mji-icon-button"
					title="Put the list away (Esc)"
					label="Put the list away"
					onClick={() => {
						props.commands.toggleShortcuts(false);
					}}
				>
					✕
				</Button>
			</div>
			<dl className="mji-shortcuts-list">
				{shortcutList(toggleKey).map((shortcut) => (
					<div className="mji-shortcut" key={shortcut.does}>
						<dt>
							{shortcut.keys.map((key) => (
								<kbd key={key}>{key}</kbd>
							))}
						</dt>
						<dd>{shortcut.does}</dd>
					</div>
				))}
			</dl>
			<div className="mji-shortcuts-foot">
				They work while the inspector has the view, the game paused; while it
				runs, the keyboard is the game's.
			</div>
		</div>
	);
}
