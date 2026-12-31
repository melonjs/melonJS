import { Renderable } from "melonjs";
import { registeredName } from "./classNames.ts";
import { NodePath } from "./nodePath.ts";

/** what a vector looks like, whichever class it is */
interface VectorLike {
	x: number;
	y: number;
	z?: number;
}

/** what a color looks like */
interface ColorLike {
	toHex8: () => string;
	toHex: () => string;
}

/** what a box looks like: a `Bounds` or a `Rect` */
interface BoxLike {
	left: number;
	top: number;
	width: number;
	height: number;
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

/**
 * Whether a value is a color, shown with a swatch.
 * @param value - any value
 */
export function isColor(value: unknown): value is ColorLike {
	return (
		isObject(value) &&
		typeof value.toHex8 === "function" &&
		typeof value.toHex === "function"
	);
}

/**
 * Whether a value is a box, shown as a corner and a size.
 * @param value - any value
 */
export function isBox(value: unknown): value is BoxLike {
	return (
		isObject(value) &&
		typeof value.left === "number" &&
		typeof value.top === "number" &&
		typeof value.width === "number" &&
		typeof value.height === "number"
	);
}

function isVector(value: unknown): value is VectorLike {
	return (
		isObject(value) &&
		typeof value.x === "number" &&
		typeof value.y === "number"
	);
}

/**
 * Whether a value reads well on one line: what the inspector lists among a
 * renderable's own fields.
 * @param value - any value
 */
export function isSimple(value: unknown): boolean {
	return (
		typeof value === "number" ||
		typeof value === "string" ||
		typeof value === "boolean" ||
		isColor(value) ||
		isVector(value)
	);
}

/**
 * A number to three decimals at most: short enough to read and to send.
 * @param value - the number
 * @returns it, rounded
 */
export function thousandths(value: number): number {
	return Math.round(value * 1000) / 1000;
}

/**
 * A number as short as it can be read: three decimals at most, none it does
 * not need.
 * @param value - the number
 */
export function formatNumber(value: number): string {
	if (!Number.isFinite(value)) {
		return String(value);
	}
	return String(thousandths(value));
}

/**
 * A figure that changes while it is watched, always as wide: so many
 * decimals, kept when they are zeros (`0.40`, not `0.4`), so that its digits
 * stay where they are from one reading to the next.
 * @param value - the number
 * @param decimals - how many decimals, always
 * @returns it, written
 */
export function fixed(value: number, decimals: number): string {
	return Number.isFinite(value) ? value.toFixed(decimals) : "–";
}

/**
 * A count, whole, its thousands apart: `12,480`.
 * @param value - the number
 * @returns it, written
 */
export function count(value: number): string {
	return Number.isFinite(value)
		? Math.round(value).toLocaleString("en-US")
		: "–";
}

/**
 * A number rounded to so many decimals, as short as it can be read.
 * @param value - the number
 * @param decimals - how many decimals to keep at most
 */
export function rounded(value: number, decimals: number): string {
	const unit = 10 ** decimals;
	return formatNumber(Math.round(value * unit) / unit);
}

/**
 * A size, as it is written everywhere: `320 × 200`, `10 × 4 tiles`.
 * @param width - the width
 * @param height - the height
 * @param unit - what is counted, written after
 * @returns the size, or `undefined` when either side is not a number
 */
export function formatSize(
	width: unknown,
	height: unknown,
	unit = "",
): string | undefined {
	if (
		typeof width !== "number" ||
		typeof height !== "number" ||
		!Number.isFinite(width) ||
		!Number.isFinite(height)
	) {
		return undefined;
	}
	const size = `${formatNumber(width)} × ${formatNumber(height)}`;
	return unit === "" ? size : `${size} ${unit}`;
}

/**
 * An angle kept in radians, in degrees: `45°`, two decimals at most.
 * @param radians - the angle
 */
export function formatDegrees(radians: number): string {
	return `${rounded((radians * 180) / Math.PI, 2)}°`;
}

/**
 * A time in seconds: `1.25 s`, two decimals at most.
 * @param seconds - the time
 */
export function formatSeconds(seconds: number): string {
	return `${rounded(seconds, 2)} s`;
}

/**
 * A size in bytes, as a person reads one.
 * @param bytes - the size
 */
export function formatBytes(bytes: number): string {
	if (bytes < 1024) {
		return `${String(bytes)} B`;
	}
	// the unit is picked after rounding: 1048575 bytes read 1 MB, not 1024 kB
	if (Math.round((bytes / 1024) * 10) < 10240) {
		return `${rounded(bytes / 1024, 1)} kB`;
	}
	return `${rounded(bytes / 1048576, 1)} MB`;
}

/**
 * The name of the class an object was made from.
 * @param value - any object
 */
export function className(value: object): string {
	const constructor = value.constructor as { name?: string } | undefined;
	// a registered name first: a minified build leaves the class a letter;
	// then its own, less what a bundler adds to one it moves (`_Container`)
	const name =
		(constructor === undefined ? undefined : registeredName(constructor)) ??
		constructor?.name?.replace(/^_+/, "");
	return name === undefined || name === "" ? "Object" : name;
}

/**
 * A value as the inspector shows it.
 * @param value - any value
 */
export function formatValue(value: unknown): string {
	switch (typeof value) {
		case "number":
			return formatNumber(value);
		case "string":
			return value;
		case "boolean":
			return value ? "true" : "false";
		case "undefined":
			return "";
		case "function":
			return "function";
		case "bigint":
		case "symbol":
			return value.toString();
		default:
			break;
	}
	if (typeof value !== "object") {
		return "";
	}
	if (value === null) {
		return "none";
	}
	if (isColor(value)) {
		return value.toHex8();
	}
	if (value instanceof NodePath) {
		return value.text;
	}
	if (value instanceof Renderable) {
		// which one, not the box it takes: it has the fields of one
		const name: unknown = value.name;
		return typeof name === "string" && name !== ""
			? `${className(value)} "${name}"`
			: className(value);
	}
	if (isBox(value)) {
		return `${formatNumber(value.left)}, ${formatNumber(value.top)}  ${formatNumber(value.width)} × ${formatNumber(value.height)}`;
	}
	if (isVector(value)) {
		const parts = [formatNumber(value.x), formatNumber(value.y)];
		if (typeof value.z === "number") {
			parts.push(formatNumber(value.z));
		}
		return parts.join(", ");
	}
	if (Array.isArray(value)) {
		return `${value.length} item${value.length === 1 ? "" : "s"}`;
	}
	return className(value);
}
