/**
 * melonJS — Aseprite animation playback example.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { event } from "melonjs";
import { type CSSProperties, useEffect, useState } from "react";
import { createExampleComponent } from "../utils";
import { getTags } from "./atlas";
import { createGame } from "./game";
import { FIRST_ANIMATION, playScreen } from "./play";

const Game = createExampleComponent(createGame);

const controlStyle: CSSProperties = {
	padding: "6px 12px",
	fontSize: 14,
	background: "#1a1a1a",
	color: "#e0e0e0",
	border: "1px solid #444",
	borderRadius: 4,
};

/** The animations of the file to choose from, and buttons to look at one closely. */
const Controls = () => {
	const [names, setNames] = useState<string[]>([]);
	const [paused, setPaused] = useState(false);

	useEffect(() => {
		// they are known once the file is loaded
		const list = () => {
			setNames(
				getTags().map((tag) => {
					return tag.name;
				}),
			);
		};
		list();
		event.on(event.LOADER_COMPLETE, list);
		return () => {
			event.off(event.LOADER_COMPLETE, list);
		};
	}, []);

	if (names.length === 0) {
		return null;
	}
	return (
		// float above the fixed #screen overlay (see index.css), like the
		// tiledMapLoader / spine selectors — in normal flow the game surface
		// paints over the controls
		<div
			style={{
				position: "absolute",
				top: 44,
				left: "calc(16px + var(--notch-left, 0px))",
				zIndex: 1000,
				display: "flex",
				alignItems: "center",
				gap: 8,
			}}
		>
			<label htmlFor="animation_name">Animation:</label>
			<select
				name="animation_name"
				id="animation_name"
				defaultValue={FIRST_ANIMATION}
				style={controlStyle}
				onChange={(change) => {
					playScreen.play(change.target.value);
				}}
			>
				{names.map((name) => {
					return (
						<option key={name} value={name}>
							{name}
						</option>
					);
				})}
			</select>
			<button
				type="button"
				style={controlStyle}
				onClick={() => {
					playScreen.setPaused(!paused);
					setPaused(!paused);
				}}
			>
				{paused ? "Play" : "Pause"}
			</button>
			<button
				type="button"
				style={{ ...controlStyle, opacity: paused ? 1 : 0.4 }}
				disabled={!paused}
				onClick={() => {
					playScreen.step();
				}}
			>
				Next frame
			</button>
		</div>
	);
};

export const ExampleAseprite = () => {
	return (
		<>
			<Game />
			<Controls />
		</>
	);
};
