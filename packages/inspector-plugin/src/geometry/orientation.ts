/** one of the world's three axes */
export type Axis = "x" | "y" | "z";

/**
 * Where one world axis points, as the view shows it: across the screen
 * (`x` to the right, `y` down, each from -1 to 1) and into it (`depth`,
 * positive away from the viewer).
 */
export interface AxisDirection {
	x: number;
	y: number;
	depth: number;
}

/** where the three world axes point in the view */
export type Orientation = Record<Axis, AxisDirection>;
