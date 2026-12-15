import { registeredName } from "./classNames.ts";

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

function isBox(value: unknown): value is BoxLike {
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
 * A number as short as it can be read: three decimals at most, none it does
 * not need.
 * @param value - the number
 */
export function formatNumber(value: number): string {
	if (!Number.isFinite(value)) {
		return String(value);
	}
	return String(Math.round(value * 1000) / 1000);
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
