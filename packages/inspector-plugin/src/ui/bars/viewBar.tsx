import { useLayoutEffect, useRef } from "react";
import type { OverlayName } from "../../geometry/sceneOverlays.ts";
import type { Cell } from "../../util/store.ts";
import type { CameraHold } from "../../view/cameraHold.ts";
import type { InspectorCommands } from "../commands.ts";
import { Button } from "../widgets/button.tsx";
import { useCell, useLocal } from "../widgets/hooks.ts";

/** what the viewport header shows */
export interface ViewBarState {
	/**
	 * how far in the view is, as its control words it; `null` while the
	 * game runs and the camera is its own, which hides the zoom controls
	 */
	readout: string | null;
	/** which overlays are drawn */
	overlays: Record<OverlayName, boolean>;
	/** whether the selection is outlined */
	outline: boolean;
}

/** the overlays, as the menu lists them */
const OVERLAYS: { name: OverlayName; label: string; hint: string }[] = [
	{ name: "bounds", label: "Bounding boxes", hint: "B" },
	{ name: "shapes", label: "Collision shapes", hint: "C" },
	{ name: "velocity", label: "Velocity", hint: "V" },
	{ name: "lights", label: "Lights", hint: "L" },
];

// a line of the menu: a box to tick, what it draws, and its key
function MenuItem(props: {
	label: string;
	hint: string;
	checked: boolean;
	onChange: (checked: boolean) => void;
}) {
	return (
		<label className="mji-menu-item" title={`${props.label} (${props.hint})`}>
			<input
				type="checkbox"
				checked={props.checked}
				onChange={(event) => {
					const box = event.currentTarget;
					props.onChange(box.checked);
					box.blur();
				}}
			/>
			<span className="mji-menu-label">{props.label}</span>
			<span className="mji-menu-hint">{props.hint}</span>
		</label>
	);
}

/**
 * The header of the viewport, as editors have over theirs: on the left the
 * view (closer, further, back to the game's), then an Overlays menu of what
 * is drawn over the scene, the selection's own outline first. It holds no
 * camera and no overlay: it draws the state it is given and reports its
 * controls.
 * @param props - the header
 * @param props.state - what to show
 * @param props.commands - what its controls ask of the inspector
 * @param props.camera - the view, which its first two buttons move
 */
export function ViewBar(props: {
	state: Cell<ViewBarState>;
	commands: InspectorCommands;
	camera: CameraHold;
}) {
	const state = useCell(props.state);
	const { commands, camera } = props;
	// one notch closer, or further
	const step = (closer: boolean): void => {
		camera.move((view) => {
			view.step(closer);
		});
	};
	const [menuOpen, setMenuOpen] = useLocal(false);
	const anchor = useRef<HTMLDivElement>(null);

	// A click anywhere else closes the menu. Heard on the window, where a
	// click on the game is heard too: it goes no further than that.
	const close = useRef(setMenuOpen);
	close.current = setMenuOpen;
	useLayoutEffect(() => {
		if (!menuOpen) {
			return undefined;
		}
		const onOutside = (event: PointerEvent): void => {
			if (
				event.target instanceof Node &&
				anchor.current?.contains(event.target) !== true
			) {
				close.current(false);
			}
		};
		globalThis.addEventListener("pointerdown", onOutside, true);
		return () => {
			globalThis.removeEventListener("pointerdown", onOutside, true);
		};
	}, [menuOpen]);

	// the button says how many are on, so a closed menu still tells; the
	// outline and the lights are not counted: they are on unless turned off
	const on = OVERLAYS.filter(
		(overlay) => overlay.name !== "lights" && state.overlays[overlay.name],
	).length;
	return (
		<div className="mji-viewbar">
			<div className="mji-viewbar-group" hidden={state.readout === null}>
				<Button
					title="Further (−)"
					label="Further"
					onClick={() => {
						step(false);
					}}
				>
					−
				</Button>
				<Button
					className="mji-viewbar-readout"
					title="Back to the game's view (Home)"
					onClick={() => {
						commands.resetView();
					}}
				>
					{state.readout ?? ""}
				</Button>
				<Button
					title="Closer (+)"
					label="Closer"
					onClick={() => {
						step(true);
					}}
				>
					+
				</Button>
			</div>
			<div className="mji-viewbar-group mji-menu-anchor" ref={anchor}>
				<Button
					title="What is drawn over the scene"
					menu={menuOpen}
					onClick={() => {
						setMenuOpen(!menuOpen);
					}}
				>
					{on === 0 ? "Overlays ▾" : `Overlays (${String(on)}) ▾`}
				</Button>
				<div className="mji-menu" hidden={!menuOpen}>
					{/* the selection's own, then what is drawn over the whole scene */}
					<MenuItem
						label="Selection outline"
						hint="O"
						checked={state.outline}
						onChange={(checked) => {
							commands.toggleOutline(checked);
						}}
					/>
					<div className="mji-menu-line" />
					{OVERLAYS.map((overlay) => (
						<MenuItem
							key={overlay.name}
							label={overlay.label}
							hint={overlay.hint}
							checked={state.overlays[overlay.name]}
							onChange={(checked) => {
								commands.toggleOverlay(overlay.name, checked);
							}}
						/>
					))}
				</div>
			</div>
		</div>
	);
}
