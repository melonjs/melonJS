/** the id of the style element, shared by every inspector on the page */
const STYLE_ID = "mji-style";

/** the height of the toolbar, and the widths of the docks, in CSS pixels */
export const TOOLBAR_HEIGHT = 34;
export const STATUS_HEIGHT = 24;
export const PROFILER_HEIGHT = 150;
export const SCENE_WIDTH = 260;
export const INSPECTOR_WIDTH = 300;

/**
 * The look of the inspector: a dark editor, a dock on each side of the game
 * and a toolbar over it. Every rule is under `.mji`, so nothing reaches the
 * page the game is on.
 */
const CSS = `
.mji {
	--mji-scene-width: ${String(SCENE_WIDTH)}px;
	--mji-inspector-width: ${String(INSPECTOR_WIDTH)}px;
	--mji-bottom: 0px;
	--mji-sheet-height: 0px;
	--mji-tabs-bottom: 0px;
	/* melonJS's colours: grays round its charcoal (#202020), and its red for
	   what is picked, pressed or in focus, the name in the title too */
	--mji-base: #2a2a2a;
	--mji-dark: #202020;
	--mji-raised: #3a3a3a;
	--mji-line: #161616;
	--mji-text: #d6d6d6;
	--mji-dim: #a5a5a5;
	--mji-brand: #d1655b;
	--mji-accent: var(--mji-brand);
	/* the brand's red and green as text, light enough to read at 4.5:1 or
	   more on the panels: red for links and what is on, green for running */
	--mji-accent-text: #e27b71;
	--mji-on-text: #80bf47;
	--mji-select: rgba(209, 101, 91, 0.3);
	/* what failed, or records: a pure red, apart from the brand's */
	--mji-error: #ff5252;
	--mji-hover: rgba(255, 255, 255, 0.06);
	--mji-guide: rgba(255, 255, 255, 0.14);
	position: fixed;
	inset: 0;
	z-index: 2147483000;
	pointer-events: none;
	color: var(--mji-text);
	font: 12px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
	user-select: none;
	-webkit-user-select: none;
}
.mji * { box-sizing: border-box; }
.mji[hidden], .mji [hidden] { display: none !important; }

.mji-toolbar, .mji-dock { pointer-events: auto; background: var(--mji-base); }

.mji-toolbar {
	position: absolute;
	top: 0; left: 0; right: 0;
	height: ${String(TOOLBAR_HEIGHT)}px;
	display: flex;
	align-items: center;
	gap: 4px;
	padding: 0 8px;
	border-bottom: 1px solid var(--mji-line);
}
.mji-title { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; margin-right: 8px; white-space: nowrap; }
.mji-logo { flex: none; width: 16px; height: 16px; }
.mji-title b { color: var(--mji-brand); font-weight: 600; }
.mji-version { color: var(--mji-dim); font-weight: 400; }
.mji-spacer { flex: 1; }

.mji-button {
	font: inherit;
	color: var(--mji-text);
	background: transparent;
	border: 1px solid transparent;
	border-radius: 4px;
	height: 24px;
	padding: 0 8px;
	cursor: pointer;
	white-space: nowrap;
}
.mji-button:hover:not(:disabled) { background: var(--mji-raised); }
.mji-button:disabled { color: var(--mji-dim); opacity: 0.5; cursor: default; }
.mji-button.mji-run { min-width: 74px; background: var(--mji-dark); border-color: var(--mji-line); }
.mji-button.mji-run[aria-pressed="true"] { color: var(--mji-on-text); }
.mji-button.mji-step { background: var(--mji-dark); border-color: var(--mji-line); }
/* who the pointer belongs to: lit while a click on the game selects */
.mji-button.mji-pick { background: var(--mji-dark); border-color: var(--mji-line); color: var(--mji-dim); }
.mji-button.mji-pick[aria-pressed="true"] { color: var(--mji-accent-text); border-color: var(--mji-accent); }
.mji-button.mji-icon-button { flex: none; padding: 0 5px; min-width: 24px; color: var(--mji-dim); }
/* what the keyboard is on: a ring in the brand's red, on what is reached
   with Tab (fields mark their own by their border) */
.mji :is(button, a, summary, select, [role="tab"], [role="treeitem"], [role="option"], [tabindex]):focus-visible {
	outline: 2px solid var(--mji-accent);
	outline-offset: 1px;
}
.mji-shortcuts {
	position: absolute;
	top: ${String(TOOLBAR_HEIGHT + 12)}px;
	left: 50%;
	transform: translateX(-50%);
	z-index: 20;
	width: min(440px, calc(100vw - 32px));
	max-height: calc(100vh - ${String(TOOLBAR_HEIGHT + 24)}px);
	pointer-events: auto;
	overflow: auto;
	padding: 10px 12px 12px;
	background: var(--mji-dark);
	border: 1px solid var(--mji-line);
	border-radius: 6px;
	box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
}
.mji-shortcuts-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
.mji-shortcuts-title { font-weight: 600; }
.mji-shortcuts-list { margin: 0; display: grid; gap: 3px; }
.mji-shortcut { display: grid; grid-template-columns: 128px 1fr; gap: 10px; align-items: baseline; }
.mji-shortcut dt { display: flex; flex-wrap: wrap; gap: 3px; margin: 0; }
.mji-shortcut dd { margin: 0; color: var(--mji-dim); }
.mji-shortcut kbd {
	min-width: 18px;
	padding: 0 5px;
	text-align: center;
	font-family: inherit;
	font-size: 11px;
	font-weight: 600;
	line-height: 18px;
	color: var(--mji-text);
	background: var(--mji-raised);
	border: 1px solid var(--mji-line);
	border-bottom-width: 2px;
	border-radius: 4px;
}
.mji-shortcuts-foot { margin-top: 8px; color: var(--mji-dim); font-size: 11px; }
.mji-action-undo { display: flex; align-items: center; gap: 8px; margin: 6px 2px 0; color: var(--mji-dim); font-size: 11px; }
.mji-action-undo-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mji-button.mji-action-undo-button { color: var(--mji-accent-text); }
.mji-button.mji-icon-button:hover { color: var(--mji-text); }

.mji-dock {
	position: absolute;
	top: ${String(TOOLBAR_HEIGHT)}px;
	bottom: 0;
	display: flex;
	flex-direction: column;
}
.mji-scene { left: 0; width: var(--mji-scene-width); border-right: 1px solid var(--mji-line); }
.mji-inspector { right: 0; width: var(--mji-inspector-width); border-left: 1px solid var(--mji-line); }
.mji-resize {
	position: absolute;
	top: ${String(TOOLBAR_HEIGHT)}px;
	bottom: 0;
	z-index: 1;
	width: 7px;
	cursor: col-resize;
	pointer-events: auto;
	touch-action: none;
}
.mji-resize:hover, .mji-resize:active { background: var(--mji-accent); opacity: 0.6; }
.mji-resize-scene { left: calc(var(--mji-scene-width) - 3px); }
.mji-resize-inspector { right: calc(var(--mji-inspector-width) - 3px); }
.mji-button[aria-pressed="false"].mji-dock-toggle { color: var(--mji-dim); }

.mji-tabs { display: flex; gap: 2px; margin: 6px 6px 0; }
.mji-dock-notice { display: flex; align-items: flex-start; gap: 6px; margin: 6px 6px 0; padding: 6px 8px; border: 1px solid #e0b050; border-radius: 4px; background: rgba(224, 176, 80, 0.12); color: #e0b050; font-size: 11px; line-height: 1.4; }
.mji-dock-notice span { flex: 1; min-width: 0; }
.mji-dock-notice-close { border: 0; background: none; color: inherit; cursor: pointer; padding: 0 2px; font: inherit; }
.mji-tab {
	font: inherit;
	font-weight: 600;
	color: var(--mji-dim);
	background: transparent;
	border: 0;
	padding: 3px 12px;
	border-radius: 4px 4px 0 0;
}
button.mji-tab { cursor: pointer; }
button.mji-tab:hover { color: var(--mji-text); }
.mji-tab[aria-pressed="true"] { color: var(--mji-text); background: var(--mji-dark); }
/* a dock's own tabs: the first has no rounded corner under it */
.mji-tabs + .mji-body, .mji-tabs ~ .mji-body { border-radius: 0 4px 4px 4px; }
.mji-body {
	flex: 1;
	min-height: 0;
	margin: 0 6px 6px;
	background: var(--mji-dark);
	border-radius: 0 4px 4px 4px;
	display: flex;
	flex-direction: column;
}
.mji-scroll { flex: 1; min-height: 0; overflow: auto; }
.mji-scroll::-webkit-scrollbar { width: 8px; height: 8px; }
.mji-scroll::-webkit-scrollbar-thumb { background: var(--mji-raised); border-radius: 4px; }

.mji-filter {
	font: inherit;
	color: var(--mji-text);
	background: var(--mji-base);
	border: 1px solid var(--mji-line);
	border-radius: 4px;
	margin: 6px;
	padding: 3px 8px;
	outline: none;
	user-select: text;
	-webkit-user-select: text;
}
.mji-filter:focus { border-color: var(--mji-accent); }
/* a filter with what acts on the list beside it */
.mji-dock-head { flex: none; display: flex; align-items: center; padding-right: 4px; }
.mji-dock-head .mji-filter { flex: 1; min-width: 0; margin-right: 2px; }
.mji-filter::placeholder { color: var(--mji-dim); }

.mji-row {
	display: flex;
	align-items: center;
	height: 22px;
	padding-right: 6px;
	white-space: nowrap;
	cursor: default;
}
.mji-row { padding-left: 4px; }
.mji-row:hover { background: var(--mji-hover); }
/* the indent of a row, a level at a time: each draws the line going by it,
   and the last the tick that leads to the row */
.mji-guide { flex: none; position: relative; align-self: stretch; width: 14px; }
.mji-guide-line::before, .mji-guide-tee::before, .mji-guide-end::before {
	content: "";
	position: absolute;
	left: 8px;
	top: 0;
	bottom: 0;
	border-left: 1px solid var(--mji-guide);
}
.mji-guide-end::before { bottom: 50%; }
.mji-guide-tee::after, .mji-guide-end::after {
	content: "";
	position: absolute;
	left: 8px;
	right: 0;
	top: 50%;
	border-top: 1px solid var(--mji-guide);
}
.mji-row.mji-selected { background: var(--mji-select); }
.mji-row.mji-faded .mji-name { color: var(--mji-dim); }
.mji-twisty {
	flex: none;
	/* 20 pixels across at least, and the row's height: a target as a
	   desktop wants it */
	width: 20px;
	align-self: stretch;
	display: flex;
	align-items: center;
	justify-content: center;
	color: var(--mji-dim);
	cursor: pointer;
}
.mji-icon { flex: none; width: 16px; text-align: center; margin-right: 4px; }
.mji-tone-node { color: #cccccc; }
.mji-tone-2d { color: #8da5f3; }
.mji-tone-3d { color: #b58cf2; }
.mji-tone-ui { color: #8eef97; }
.mji-tone-light { color: #f6d267; }
.mji-name { flex: 0 0 auto; max-width: 72%; overflow: hidden; text-overflow: ellipsis; }
/* the details give way before the name does */
.mji-class { flex: 0 100 auto; min-width: 0; color: var(--mji-dim); margin-left: 6px; overflow: hidden; text-overflow: ellipsis; }
.mji-count { color: var(--mji-dim); padding-left: 8px; font-variant-numeric: tabular-nums; }
/* the end of a row: what the node has, how many it holds, its star, its eye */
.mji-row-end { flex: none; display: flex; align-items: center; align-self: stretch; margin-left: auto; padding-left: 6px; }
.mji-badge {
	margin-left: 3px;
	padding: 0 3px;
	border: 1px solid var(--mji-guide);
	border-radius: 3px;
	color: var(--mji-dim);
	font-size: 10px;
	line-height: 12px;
	font-weight: 600;
}
.mji-eye, .mji-star {
	flex: none;
	display: flex;
	align-items: center;
	justify-content: center;
	align-self: stretch;
	min-width: 20px;
	padding-left: 2px;
	color: var(--mji-dim);
	cursor: pointer;
	visibility: hidden;
}
.mji-row:hover .mji-eye, .mji-hidden-node .mji-eye { visibility: visible; }
.mji-row:hover .mji-star, .mji-star.mji-starred { visibility: visible; }
.mji-eye:hover, .mji-star:hover { color: var(--mji-text); }
.mji-star.mji-starred { color: #f6d267; }
.mji-bookmarks { flex: none; max-height: 35%; overflow: auto; padding-bottom: 4px; border-top: 1px solid var(--mji-line); }
.mji-bookmarks .mji-group-title { margin-top: 4px; }
.mji-bookmarks .mji-count { font-weight: 400; }
.mji-bookmark {
	display: flex;
	align-items: center;
	height: 22px;
	padding: 0 6px 0 12px;
	white-space: nowrap;
	cursor: pointer;
}
.mji-bookmark:hover { background: var(--mji-hover); }
.mji-bookmark-name { flex: 0 0 auto; max-width: 72%; overflow: hidden; text-overflow: ellipsis; }
.mji-bookmark-remove { flex: none; padding: 0 4px; color: var(--mji-dim); font-size: 11px; }
.mji-bookmark-remove:hover { color: var(--mji-text); }
.mji-hidden-node .mji-eye { color: var(--mji-accent-text); }
.mji-hidden-node .mji-name, .mji-hidden-node .mji-icon { opacity: 0.45; }
.mji-more { color: var(--mji-dim); font-style: italic; }
.mji-asset-memory { flex: none; padding: 8px 8px 2px; }
.mji-asset-memory-head { display: flex; gap: 4px; color: var(--mji-dim); font-size: 11px; }
.mji-asset-memory-head b { color: var(--mji-text); font-variant-numeric: tabular-nums; }
.mji-asset-memory-bar { display: flex; gap: 1px; height: 6px; margin: 5px 0; border-radius: 3px; overflow: hidden; background: var(--mji-base); }
.mji-asset-memory-bar i { display: block; min-width: 2px; }
.mji-asset-memory-graph { display: block; width: 100%; height: 34px; background: var(--mji-base); border-radius: 3px; }
.mji-assets .mji-group-title .mji-count { margin-left: auto; font-weight: 400; }
.mji-asset {
	display: flex;
	align-items: center;
	height: 24px;
	padding: 0 6px 0 22px;
	white-space: nowrap;
	cursor: pointer;
}
.mji-asset:hover { background: var(--mji-hover); }
.mji-asset.mji-selected { background: var(--mji-select); }
.mji-asset-thumb {
	flex: none;
	margin-right: 7px;
	border-radius: 2px;
	background: repeating-conic-gradient(#3a3a3a 0% 25%, #2a2a2a 0% 50%) 50% / 8px 8px;
}
.mji-asset-nothumb { background: var(--mji-raised); opacity: 0.5; }
.mji-asset-name { flex: 0 0 auto; max-width: 70%; overflow: hidden; text-overflow: ellipsis; }
.mji-asset-preview {
	flex: none;
	max-height: 55%;
	overflow: auto;
	padding: 8px 8px 6px;
	border-top: 1px solid var(--mji-line);
}
.mji-asset-picture {
	display: block;
	margin-bottom: 6px;
	border-radius: 3px;
	background: repeating-conic-gradient(#3a3a3a 0% 25%, #2a2a2a 0% 50%) 50% / 14px 14px;
}
.mji-asset-preview .mji-prop { padding-left: 0; }
.mji-asset-preview .mji-prop-label { flex-basis: 34%; }
.mji-empty, .mji-nothing { color: var(--mji-dim); padding: 16px 12px; text-align: center; white-space: normal; }

.mji-head {
	display: flex;
	align-items: center;
	padding: 8px 8px 6px;
	font-weight: 600;
}
.mji-handle {
	font: 11px ui-monospace, Menlo, Consolas, monospace;
	font-weight: 400;
	color: var(--mji-dim);
	background: var(--mji-base);
	border-radius: 3px;
	padding: 1px 6px;
	user-select: text;
	-webkit-user-select: text;
}
.mji-group-title {
	display: flex;
	align-items: center;
	height: 24px;
	margin: 2px 4px 0;
	padding: 0 4px;
	background: var(--mji-raised);
	border-radius: 3px;
	font-weight: 600;
	cursor: pointer;
}
.mji-group-title .mji-twisty { cursor: inherit; }
.mji-prop {
	display: flex;
	align-items: center;
	min-height: 24px;
	padding: 1px 4px 1px 12px;
}
.mji-prop:nth-child(even) { background: rgba(255, 255, 255, 0.025); }
.mji-prop-label {
	flex: 0 0 42%;
	color: var(--mji-dim);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	padding-right: 6px;
}
.mji-prop-value {
	flex: 1;
	min-width: 0;
	display: flex;
	align-items: center;
	gap: 6px;
	background: var(--mji-base);
	border-radius: 3px;
	padding: 1px 6px;
	min-height: 20px;
	overflow: hidden;
	font-variant-numeric: tabular-nums;
	user-select: text;
	-webkit-user-select: text;
}
.mji-pin {
	flex: none;
	display: flex;
	align-items: center;
	justify-content: center;
	width: 22px;
	align-self: stretch;
	color: var(--mji-dim);
	cursor: pointer;
	visibility: hidden;
	font-size: 11px;
}
.mji-prop:hover .mji-pin, .mji-pin.mji-pinned { visibility: visible; }
.mji-pin:hover { color: var(--mji-text); }
.mji-pin.mji-pinned { color: var(--mji-accent-text); }
.mji-watch { flex: none; max-height: 45%; overflow: auto; padding-bottom: 4px; border-bottom: 1px solid var(--mji-line); }
.mji-watch-title { margin-top: 4px; }
.mji-watch-clear { font-weight: 400; font-size: 11px; color: var(--mji-dim); padding: 0 4px; }
.mji-watch-clear:hover { color: var(--mji-text); }
.mji-watch-row { cursor: pointer; }
.mji-watch-row .mji-prop-label { flex-basis: 52%; }
.mji-watch-row .mji-prop-label b { color: var(--mji-text); font-weight: 600; }
.mji-watch-row .mji-pin { color: var(--mji-dim); }
.mji-watch-gone .mji-prop-value { opacity: 0.5; font-style: italic; }
.mji-prop-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* a value that leads somewhere: the parts of a path, the arrow to a node,
   the mark that opens an object */
.mji-crumbs { display: flex; flex-wrap: wrap; white-space: normal; }
.mji-crumb { color: var(--mji-accent-text); cursor: pointer; }
.mji-crumb:hover { text-decoration: underline; }
.mji-crumb-sep { color: var(--mji-dim); padding: 0 4px; }
.mji-jump, .mji-expand { flex: none; color: var(--mji-dim); cursor: pointer; user-select: none; -webkit-user-select: none; }
.mji-jump { margin-left: auto; padding: 0 2px; color: var(--mji-accent-text); }
.mji-jump:hover, .mji-expand:hover { color: var(--mji-text); }
.mji-inner { margin: 0 4px 2px 20px; border-left: 1px solid var(--mji-guide); }
.mji-inner-row { min-height: 20px; padding-left: 8px; }
.mji-inner-row .mji-prop-value { margin-right: 22px; }
.mji-actions-list { padding: 6px; }
.mji-actions-group { margin: 8px 2px 2px; color: var(--mji-dim); font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; }
.mji-action { margin: 3px 0; }
.mji-action-line { display: flex; align-items: center; gap: 6px; }
.mji-button.mji-action-button {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	text-align: left;
	background: var(--mji-raised);
	border-color: var(--mji-line);
}
.mji-button.mji-action-button:hover:not(:disabled) { border-color: var(--mji-accent); }
.mji-action-mark { flex: none; width: 14px; text-align: center; }
.mji-action-failed { color: var(--mji-error); }
.mji-action-error { margin: 2px 20px 4px 2px; color: var(--mji-error); font-size: 11px; white-space: normal; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
.mji-actions-user { margin-top: 10px; padding-top: 4px; border-top: 1px solid var(--mji-line); }
.mji-actions-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.mji-actions-title { margin: 4px 2px; color: var(--mji-dim); font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; }
.mji-button.mji-actions-new { color: var(--mji-accent-text); }
.mji-action-form { display: flex; flex-direction: column; gap: 4px; margin: 4px 0 8px; padding: 6px; background: var(--mji-base); border: 1px solid var(--mji-line); border-radius: 4px; }
.mji-field {
	font: inherit;
	color: var(--mji-text);
	background: var(--mji-dark);
	border: 1px solid var(--mji-line);
	border-radius: 4px;
	padding: 4px 6px;
	min-width: 0;
	outline: none;
}
.mji-field:focus { border-color: var(--mji-accent); }
.mji-field::placeholder { color: var(--mji-dim); }
.mji-field-code { font: 11px ui-monospace, Menlo, Consolas, monospace; resize: vertical; min-height: 60px; white-space: pre; tab-size: 2; }
.mji-action-hint, .mji-action-note { color: var(--mji-dim); font-size: 11px; white-space: normal; }
.mji-action-note { color: #e0b050; }
.mji-action-hint code { color: var(--mji-text); }
.mji-action-form .mji-action-error { margin: 0; }
.mji-action-form-buttons { display: flex; gap: 6px; }
.mji-button.mji-action-save { background: var(--mji-raised); border-color: var(--mji-accent); }
.mji-button.mji-action-cancel { border-color: var(--mji-line); }
.mji-actions-sample {
	display: block;
	margin-top: 8px;
	padding: 6px 8px;
	background: var(--mji-base);
	border-radius: 4px;
	font: 11px ui-monospace, Menlo, Consolas, monospace;
	color: var(--mji-text);
	text-align: left;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
	user-select: text;
	-webkit-user-select: text;
}
.mji-swatch { flex: none; width: 12px; height: 12px; border-radius: 2px; border: 1px solid var(--mji-line); }
.mji-true { color: var(--mji-on-text); }
.mji-false { color: var(--mji-dim); }

.mji-viewbar {
	position: absolute;
	top: ${String(TOOLBAR_HEIGHT + 8)}px;
	left: calc(var(--mji-scene-width) + 8px);
	display: flex;
	gap: 6px;
	pointer-events: none;
}
.mji-viewbar-group {
	display: flex;
	pointer-events: auto;
	background: var(--mji-base);
	border: 1px solid var(--mji-line);
	border-radius: 5px;
	padding: 2px;
	box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
}
.mji-viewbar .mji-button { padding: 0 7px; min-width: 24px; }
.mji-menu-anchor { position: relative; }
.mji-menu {
	position: absolute;
	top: calc(100% + 4px);
	left: 0;
	min-width: 190px;
	padding: 4px;
	background: var(--mji-base);
	border: 1px solid var(--mji-line);
	border-radius: 5px;
	box-shadow: 0 6px 16px rgba(0, 0, 0, 0.45);
}
.mji-menu-item {
	display: flex;
	align-items: center;
	gap: 8px;
	height: 24px;
	padding: 0 6px;
	border-radius: 3px;
	cursor: pointer;
	white-space: nowrap;
}
.mji-menu-item:hover { background: var(--mji-raised); }
.mji-menu-item input { margin: 0; accent-color: var(--mji-accent); }
.mji-menu-label { flex: 1; }
.mji-menu-hint { color: var(--mji-dim); font-size: 11px; }
.mji-menu-line { height: 1px; margin: 4px 2px; background: var(--mji-line); }
/* a menu over the status bar, its right edge on its button's */
.mji-menu-up { top: auto; bottom: calc(100% + 4px); left: auto; right: 0; }
.mji-menu-title { padding: 2px 6px 4px; color: var(--mji-dim); font-size: 11px; }
.mji-menu-note { padding: 4px 6px 2px; color: var(--mji-dim); font-size: 11px; white-space: normal; }
button.mji-menu-item {
	width: 100%;
	border: none;
	background: none;
	color: inherit;
	font: inherit;
	text-align: left;
}
button.mji-menu-item:disabled { cursor: default; }
button.mji-menu-item:disabled:hover { background: none; }
button.mji-menu-item:disabled:not([aria-checked="true"]) { color: var(--mji-dim); }
/* one that cannot be had: its name faded, the word that says why kept legible */
button.mji-menu-item:disabled:not([aria-checked="true"]) .mji-menu-label { opacity: 0.5; }
.mji-menu-check { flex: none; width: 12px; color: var(--mji-accent-text); }

/* the button that opens the inspector, over the game's corner while it is
   closed: outside .mji, so its colours are its own */
.mji-launch {
	position: fixed;
	z-index: 2147483000;
	display: flex;
	align-items: center;
	gap: 7px;
	height: 30px;
	margin: 0;
	padding: 0 12px 0 10px;
	font: 600 12px/1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
	color: #d6d6d6;
	background: #202020;
	border: 1px solid #161616;
	border-radius: 999px;
	box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
	cursor: pointer;
	user-select: none;
	-webkit-user-select: none;
	touch-action: manipulation;
}
.mji-launch[hidden] { display: none; }
.mji-launch::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: #5b9dee; }
.mji-launch b { color: #5b9dee; font-weight: 700; }
.mji-launch-key { color: #a5a5a5; }
.mji-launch:hover { border-color: #5b9dee; }
.mji-launch:focus-visible { outline: 2px solid #5b9dee; outline-offset: 2px; }
/* a finger has no key to press, and wants a larger target */
@media (hover: none) {
	.mji-launch { height: 40px; padding: 0 16px 0 14px; font-size: 14px; }
	.mji-launch-key { display: none; }
}

.mji-status {
	position: absolute;
	left: var(--mji-scene-width);
	right: var(--mji-inspector-width);
	bottom: var(--mji-bottom);
	height: ${String(STATUS_HEIGHT)}px;
	display: flex;
	align-items: center;
	gap: 16px;
	padding: 0 10px;
	pointer-events: auto;
	background: var(--mji-base);
	border-top: 1px solid var(--mji-line);
	color: var(--mji-dim);
	font-size: 11px;
	white-space: nowrap;
	/* clipped across, not upward, where its renderer menu opens */
	overflow-x: clip;
	overflow-y: visible;
	container-type: inline-size;
}
/* Between two docks there may be no room for all of it: what is read
   elsewhere too gives way, so that the buttons at its end stay whole. */
.mji-status > * { flex: none; }
.mji-status > .mji-spacer { flex: 1 1 0; }
.mji-status > .mji-status-watch, .mji-status > .mji-status-notice { flex: 0 1 auto; min-width: 0; }
@container (max-width: 860px) { .mji-status > .mji-status-audio { display: none; } }
@container (max-width: 780px) { .mji-status > .mji-status-drawn { display: none; } }
@container (max-width: 660px) { .mji-status > .mji-wide-only:not(.mji-menu-anchor) { display: none; } }
@container (max-width: 480px) {
	.mji-status > .mji-wide-only { display: none; }
	.mji-status > .mji-status-item { margin-right: -4px; }
}
@container (max-width: 385px) { .mji-status > .mji-status-update { display: none; } }
@container (max-width: 310px) { .mji-status > .mji-status-item { display: none; } }
.mji-status-button { height: 20px; font-size: 11px; }
.mji-status-held { color: #e0b050; }
.mji-status-watch { overflow: hidden; text-overflow: ellipsis; }
.mji-status-notice { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: #e0b050; }
.mji-status-button[aria-pressed="true"] { color: var(--mji-accent-text); }
.mji-profiler {
	position: absolute;
	left: var(--mji-scene-width);
	right: var(--mji-inspector-width);
	bottom: calc(var(--mji-bottom) + ${String(STATUS_HEIGHT)}px);
	height: ${String(PROFILER_HEIGHT)}px;
	display: flex;
	gap: 8px;
	padding: 6px 8px;
	pointer-events: auto;
	background: var(--mji-base);
	border-top: 1px solid var(--mji-line);
}
.mji-events { flex-direction: column; gap: 4px; }
.mji-events-bar { display: flex; align-items: center; gap: 8px; flex: none; }
.mji-events-title { margin-right: 2px; }
.mji-events-filter { width: 180px; margin: 0; }
.mji-events-option {
	display: flex;
	align-items: center;
	gap: 4px;
	color: var(--mji-dim);
	cursor: pointer;
	white-space: nowrap;
}
.mji-events-list {
	flex: 1;
	min-height: 0;
	overflow-y: auto;
	background: var(--mji-raised);
	border-radius: 4px;
	padding: 2px 0;
}
.mji-event {
	display: flex;
	gap: 10px;
	padding: 1px 8px;
	font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	font-size: 11px;
	line-height: 17px;
	white-space: nowrap;
}
.mji-event:hover { background: rgba(255, 255, 255, 0.05); }
.mji-event-time { flex: none; width: 70px; text-align: right; color: var(--mji-dim); }
.mji-event-name { flex: none; min-width: 150px; color: var(--mji-accent-text); }
.mji-event-detail { flex: 1; overflow: hidden; text-overflow: ellipsis; }
.mji-event-count { flex: none; color: var(--mji-dim); }
.mji-shader { margin: 2px 4px; }
.mji-shader-head {
	display: flex;
	align-items: center;
	gap: 6px;
	width: 100%;
	height: 22px;
	padding: 0 4px;
	border: 0;
	background: none;
	color: inherit;
	font: inherit;
	text-align: left;
	cursor: pointer;
}
.mji-shader-head:hover { background: rgba(255, 255, 255, 0.05); }
.mji-shader-language {
	padding: 0 5px;
	border: 1px solid var(--mji-line);
	border-radius: 3px;
	font-size: 10px;
	color: var(--mji-dim);
}
.mji-shader-lines { margin-left: auto; color: var(--mji-dim); white-space: nowrap; }
.mji-shader-code {
	margin: 2px 0 6px;
	padding: 6px 8px;
	max-height: 320px;
	overflow: auto;
	background: var(--mji-raised);
	border-radius: 4px;
	font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	font-size: 11px;
	line-height: 15px;
	white-space: pre;
	user-select: text;
	tab-size: 2;
}
.mji-code-comment { color: #777777; font-style: italic; }
.mji-code-keyword { color: #c792ea; }
.mji-code-type { color: #6cc7e6; }
.mji-code-number { color: #f0a868; }
.mji-code-function { color: #e5c76b; }
.mji-code-engine { color: #8eef97; }
.mji-code-directive { color: #e58aa0; }
.mji-code-string { color: #ce9178; }
/* a field of code: the code drawn in its colors under a field whose own
   text is clear, both of one font, line, padding and scrollbar room, so they
   wrap a long line at the same place and stay aligned */
.mji-code-field { position: relative; }
.mji-code-field-shown, .mji-code-field-input {
	margin: 0;
	box-sizing: border-box;
	padding: 5px 7px;
	border: 1px solid transparent;
	border-radius: 4px;
	font: 11px/15px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
	letter-spacing: 0;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
	tab-size: 2;
	scrollbar-gutter: stable;
}
.mji-code-field-shown {
	position: absolute;
	inset: 0;
	overflow: hidden;
	pointer-events: none;
	color: var(--mji-text);
	background: var(--mji-dark);
}
.mji-code-field-input {
	position: relative;
	display: block;
	width: 100%;
	min-height: 104px;
	resize: vertical;
	overflow: hidden auto;
	color: transparent;
	caret-color: var(--mji-text);
	background: transparent;
	border-color: var(--mji-line);
	outline: none;
}
.mji-code-field-input:focus { border-color: var(--mji-accent); }
.mji-code-field-input::placeholder { color: var(--mji-dim); }
.mji-code-field-input::selection { color: transparent; background: var(--mji-select); }
.mji-anim { margin: 4px 4px 2px; }
.mji-anim-stage {
	display: flex;
	align-items: center;
	justify-content: center;
	height: 112px;
	border-radius: 4px;
	/* a checkerboard, to tell a clear pixel from a dark one */
	background-color: #2b2b2b;
	background-image:
		linear-gradient(45deg, #242424 25%, transparent 25%, transparent 75%, #242424 75%),
		linear-gradient(45deg, #242424 25%, transparent 25%, transparent 75%, #242424 75%);
	background-size: 16px 16px;
	background-position: 0 0, 8px 8px;
}
.mji-anim-canvas { image-rendering: pixelated; }
.mji-anim-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.mji-anim-chip {
	display: flex;
	align-items: center;
	gap: 5px;
	height: 20px;
	padding: 0 7px;
	border: 1px solid var(--mji-line);
	border-radius: 10px;
	background: none;
	color: inherit;
	font: inherit;
	cursor: pointer;
}
.mji-anim-chip:hover { border-color: var(--mji-accent); }
.mji-anim-chip.mji-selected { background: var(--mji-raised); border-color: var(--mji-accent); }
.mji-anim-chip.mji-playing::before {
	content: "";
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: #8eef97;
}
.mji-anim-chip-count { color: var(--mji-dim); }
.mji-anim-readout {
	margin-top: 6px;
	color: var(--mji-dim);
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
.mji-anim-controls { display: flex; align-items: center; gap: 4px; margin-top: 4px; }
.mji-anim-controls .mji-button[aria-pressed="true"] { color: var(--mji-accent-text); }
.mji-anim-scrub { flex: 1; min-width: 0; accent-color: var(--mji-accent); }
.mji-graph {
	flex: 1;
	min-width: 0;
	min-height: 0;
	display: flex;
	flex-direction: column;
	background: var(--mji-dark);
	border-radius: 4px;
	padding: 4px 6px 6px;
}
.mji-graph-warning {
	color: #e5b567;
	cursor: help;
}
.mji-graph-legend {
	display: flex;
	/* onto a second line where the panel is narrow, rather than cut */
	flex-wrap: wrap;
	gap: 0 12px;
	min-height: 18px;
	align-items: center;
	font-size: 11px;
	white-space: nowrap;
	font-variant-numeric: tabular-nums;
}
.mji-graph-key i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 5px; }
.mji-graph-note { color: var(--mji-dim); }
/* a figure that changes in place: the words after it stay still */
.mji-figure { display: inline-block; text-align: right; font-variant-numeric: tabular-nums; }
.mji-costs { flex: 0 1 30%; min-width: 230px; }
.mji-record, .mji-cost-button { flex: none; height: 18px; font-size: 11px; padding: 0 6px; }
.mji-record[aria-pressed="true"] { color: var(--mji-error); }
.mji-cost-length { height: 17px; }
.mji-costs .mji-graph-legend { flex-wrap: nowrap; gap: 4px; }
.mji-cost-rows { flex: 1; min-height: 0; overflow: auto; font-size: 11px; }
.mji-cost-hint { padding: 8px 2px; white-space: normal; }
.mji-cost-row {
	display: flex;
	align-items: center;
	gap: 6px;
	height: 17px;
	white-space: nowrap;
	cursor: pointer;
	font-variant-numeric: tabular-nums;
}
.mji-cost-row:hover { background: var(--mji-hover); }
.mji-cost-name { flex: 0 1 38%; overflow: hidden; text-overflow: ellipsis; }
.mji-cost-count { flex: none; width: 34px; color: var(--mji-dim); }
.mji-cost-bar { flex: 1; display: flex; height: 7px; background: var(--mji-base); border-radius: 2px; overflow: hidden; }
.mji-cost-bar i { display: block; height: 100%; }
.mji-cost-ms { flex: none; width: 62px; text-align: right; color: var(--mji-dim); }
.mji-graph-canvas { flex: 1; min-height: 0; width: 100%; display: block; }
.mji-status-item b { color: var(--mji-text); font-weight: 600; font-variant-numeric: tabular-nums; }
.mji-viewbar-readout { min-width: 62px !important; font-variant-numeric: tabular-nums; }

.mji-gizmo {
	position: absolute;
	top: ${String(TOOLBAR_HEIGHT + 10)}px;
	right: calc(var(--mji-inspector-width) + 10px);
	width: 92px;
	height: 92px;
	border-radius: 50%;
	pointer-events: auto;
	cursor: grab;
	touch-action: none;
	background: rgba(42, 42, 42, 0.55);
}
.mji-gizmo:hover { background: rgba(58, 58, 58, 0.8); }
.mji-gizmo:active { cursor: grabbing; }
.mji-gizmo svg { display: block; }
.mji-gizmo-end { cursor: pointer; }
.mji-gizmo-end:hover circle { stroke: #fff; stroke-width: 1.5; }

.mji-viewport { position: absolute; overflow: hidden; pointer-events: none; }
.mji-lines { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.mji-lines * { vector-effect: non-scaling-stroke; }
.mji-bounds path { fill: none; stroke: #49d17d; stroke-width: 1; opacity: 0.85; }
.mji-allshapes path { fill: none; stroke: #ff5b5b; stroke-width: 1; opacity: 0.9; }
.mji-velocity path { fill: none; stroke: #5bb8ff; stroke-width: 1.5; stroke-linejoin: round; }
.mji-shapes path { fill: rgba(255, 80, 80, 0.14); stroke: #ff5b5b; stroke-width: 1.5; }
.mji-gamecamera line, .mji-gamecamera polygon {
	fill: none;
	stroke: rgba(255, 255, 255, 0.8);
	stroke-width: 1;
	stroke-dasharray: 4 3;
}
.mji-gamecamera circle { fill: #fff; stroke: rgba(0, 0, 0, 0.6); stroke-width: 1; }
.mji-lightreach path { fill: none; stroke: #f6d267; stroke-width: 1; opacity: 0.9; }
.mji-light line { stroke-width: 1.5; stroke-linecap: round; }
.mji-light .mji-light-aim, .mji-light .mji-gizmo-sun-ray { stroke-width: 2; }
.mji-light-disc { stroke: rgba(0, 0, 0, 0.7); stroke-width: 1.5; }
.mji-light-ring { fill: none; stroke: #fff; stroke-width: 1.5; }
.mji-gameframe {
	position: absolute;
	left: 0; top: 0;
	will-change: transform;
	border: 1px dashed rgba(255, 255, 255, 0.75);
	box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.45);
}
.mji-gameframe-label {
	position: absolute;
	left: 0;
	top: 100%;
	margin-top: 2px;
	padding: 0 5px;
	background: rgba(0, 0, 0, 0.6);
	color: #fff;
	font-size: 11px;
	border-radius: 2px;
	white-space: nowrap;
}
.mji-outline {
	position: absolute;
	left: 0; top: 0;
	will-change: transform;
	border: 1.5px solid var(--mji-brand);
	box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.55);
	border-radius: 1px;
}
.mji-outline-label {
	position: absolute;
	left: -1.5px;
	bottom: 100%;
	margin-bottom: 2px;
	padding: 0 5px;
	background: var(--mji-brand);
	color: var(--mji-dark);
	font-size: 11px;
	font-weight: 600;
	border-radius: 2px;
	white-space: nowrap;
}

/* A narrow screen, a phone: no room for a dock on each side of the game.
   The docks share a sheet under it, behind a row of tabs, and everything
   that is pressed is made large enough for a finger. */
.mji-sheet-tabs {
	position: absolute;
	left: 0; right: 0;
	bottom: var(--mji-tabs-bottom);
	height: 36px;
	display: flex;
	align-items: center;
	gap: 4px;
	padding: 0 6px;
	pointer-events: auto;
	background: var(--mji-base);
	border-top: 1px solid var(--mji-line);
}
.mji-sheet-tab { height: 28px; padding: 0 14px; font-weight: 600; color: var(--mji-dim); }
.mji-sheet-tab[aria-pressed="true"] { color: var(--mji-text); background: var(--mji-dark); }
.mji-sheet-toggle { height: 28px; min-width: 36px; }
.mji-compact .mji-dock {
	top: auto;
	left: 0; right: 0;
	bottom: 0;
	width: auto;
	height: var(--mji-sheet-height);
	border: 0;
}
.mji-compact .mji-tabs { margin: 0 6px; }
.mji-compact .mji-tab { padding: 6px 14px; }
.mji-compact .mji-asset { height: 34px; }
.mji-compact .mji-body { margin: 0 6px 6px; border-radius: 4px; }
.mji-compact .mji-wide-only { display: none; }
.mji-compact .mji-toolbar { gap: 2px; padding: 0 6px; }
.mji-compact .mji-title { margin-right: 0; }
.mji-compact .mji-row { height: 32px; }
.mji-compact .mji-prop { min-height: 32px; }
.mji-compact .mji-group-title { height: 32px; }
.mji-compact .mji-filter { padding: 7px 10px; }
.mji-compact .mji-eye, .mji-compact .mji-star { visibility: visible; padding: 6px 4px 6px 10px; }
.mji-compact .mji-star { font-size: 15px; }
/* the lines follow the wider mark of a row made for a finger */
.mji-compact .mji-guide { width: 18px; }
.mji-compact .mji-guide::before, .mji-compact .mji-guide::after { left: 12px; }
.mji-compact .mji-bookmark { height: 32px; }
.mji-compact .mji-bookmark-remove { padding: 6px 8px; font-size: 13px; }
.mji-compact .mji-button.mji-icon-button { height: 30px; min-width: 32px; }
.mji-compact .mji-button.mji-action-button { height: 32px; }
.mji-compact .mji-jump, .mji-compact .mji-expand { padding: 4px 8px; }
.mji-compact .mji-crumb, .mji-compact .mji-crumb-here { padding: 4px 0; }
.mji-compact .mji-button.mji-pick { padding: 0 6px; }
.mji-compact .mji-pin { visibility: visible; width: 34px; }
.mji-compact .mji-twisty { width: 24px; }
.mji-compact .mji-viewbar .mji-button { height: 30px; min-width: 32px; }
.mji-compact .mji-menu-item { height: 34px; }
.mji-compact .mji-status { gap: 10px; }
.mji-compact .mji-status-watch { display: none; }
.mji-compact .mji-profiler { flex-direction: column; height: ${String(PROFILER_HEIGHT * 2 - 40)}px; }
.mji-compact .mji-events { flex-direction: column; }
.mji-compact .mji-profiler { gap: 6px; }
.mji-compact .mji-graph:first-child { flex: 1.3; }
.mji-compact .mji-events-filter { width: 110px; }
.mji-compact .mji-event-name { min-width: 0; }
.mji-compact .mji-anim-chip { height: 28px; }
.mji-compact .mji-record, .mji-compact .mji-cost-button { height: 26px; min-width: 32px; }
.mji-compact .mji-costs { flex: 1; min-width: 0; }
.mji-compact .mji-gizmo { transform: scale(0.82); transform-origin: top right; }

/* a pane in a window of its own: the window's body is the root, the pane
   fills it under a bar */
.mji-popout {
	margin: 0;
	pointer-events: auto;
	display: flex;
	flex-direction: column;
	background: var(--mji-base);
	overflow: hidden;
}
.mji-popout-bar {
	flex: none;
	display: flex;
	align-items: center;
	gap: 4px;
	height: ${String(TOOLBAR_HEIGHT)}px;
	padding: 0 8px;
	border-bottom: 1px solid var(--mji-line);
}
.mji-button.mji-popout-dock { background: var(--mji-dark); border-color: var(--mji-line); }
.mji-popout > .mji-body { margin: 6px; border-radius: 4px; }
.mji-popout > .mji-profiler { position: static; flex: 1; min-height: 0; height: auto; border-top: 0; }
.mji-popout .mji-watch { max-height: 45vh; }
.mji-popout .mji-bookmarks { max-height: 35vh; }
/* what moves a pane out: at the end of the row of tabs, or of a panel */
.mji-button.mji-popout-button { flex: none; padding: 0 5px; min-width: 22px; height: 20px; color: var(--mji-dim); }
.mji-button.mji-popout-button:hover { color: var(--mji-text); }
.mji-tabs .mji-popout-button { margin-left: auto; align-self: center; }
`;

/**
 * Add the inspector's style sheet to a page, once.
 * @param [page] - the document to add it to: the game's own unless given,
 * or that of a window a pane was moved to
 */
export function installTheme(page: Document = document): void {
	if (page.getElementById(STYLE_ID) !== null) {
		return;
	}
	const style = page.createElement("style");
	style.id = STYLE_ID;
	style.textContent = CSS;
	page.head.appendChild(style);
}
