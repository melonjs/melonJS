/**
 * melonJS — Aseprite animation playback example.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */

/** the four directions a tag can play in, as Aseprite names them in its file */
export const DIRECTIONS = [
	{ direction: "forward", label: "Forward", color: "#7fd4ff" },
	{ direction: "reverse", label: "Reverse", color: "#ff9d7f" },
	{ direction: "pingpong", label: "Ping-pong", color: "#a8e07a" },
	{
		direction: "pingpong_reverse",
		label: "Ping-pong reverse",
		color: "#e0a3ff",
	},
] as const;

export type Direction = (typeof DIRECTIONS)[number]["direction"];
