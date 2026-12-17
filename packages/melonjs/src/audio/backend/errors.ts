/**
 * Why a clip could not load or play, read from the error the browser gave.
 *
 * Every failure the backend reports (`loaderror`, `playerror`,
 * `resumeerror`) carries that error as its third argument, and this is the
 * one place that reads it, so what to do next is decided from the cause
 * rather than from a message:
 * - `blocked`: the autoplay policy refused it; it can play after a gesture
 * - `interrupted`: the start was cut short (the element was reset or unloaded)
 * - `unsupported`: no codec, or no audio at all; trying again cannot help
 * - `decode`: the bytes arrived but are not audio; trying again cannot help
 * - `network`: the file could not be fetched, which may pass
 * - `unknown`: anything else
 */
export type AudioFailure =
	| "blocked"
	| "interrupted"
	| "unsupported"
	| "decode"
	| "network"
	| "unknown";

/**
 * An error for a failure the backend finds itself, named as the browser
 * would name it. A plain `Error`, since not every runtime has `DOMException`.
 * @param name - the `DOMException` name it stands for
 * @param message - what went wrong
 * @returns the error
 */
export function audioError(name: string, message: string): Error {
	const error = new Error(message);
	error.name = name;
	return error;
}

/**
 * Whether the error is an element's `MediaError`, which has a code and no
 * name.
 * @param error - the error
 * @returns true for a `MediaError`
 */
const isMediaError = (error: unknown): error is MediaError => {
	return typeof MediaError !== "undefined" && error instanceof MediaError;
};

/**
 * What kind of failure an error is.
 * @param error - the error given with `loaderror`, `playerror` or
 * `resumeerror`
 * @returns its kind
 */
export function failureOf(error: unknown): AudioFailure {
	if (isMediaError(error)) {
		switch (error.code) {
			case 1: // MEDIA_ERR_ABORTED
				return "interrupted";
			case 3: // MEDIA_ERR_DECODE
				return "decode";
			default:
				// MEDIA_ERR_NETWORK, and MEDIA_ERR_SRC_NOT_SUPPORTED: the codec
				// was checked before the source was chosen, so an element
				// refusing it is a missing file or a refused fetch
				return "network";
		}
	}
	const name =
		typeof error === "object" && error !== null && "name" in error
			? error.name
			: undefined;
	switch (name) {
		case "NotAllowedError":
			return "blocked";
		case "AbortError":
			return "interrupted";
		case "NotSupportedError":
			return "unsupported";
		case "EncodingError":
			return "decode";
		case "NetworkError":
			return "network";
		default:
			return "unknown";
	}
}

/**
 * The error in one line, for a message.
 * @param error - the error
 * @returns its name and message
 */
export function describeAudioError(error: unknown): string {
	if (isMediaError(error)) {
		return `MediaError ${error.code}${error.message ? `: ${error.message}` : ""}`;
	}
	if (error instanceof Error) {
		return error.message ? `${error.name}: ${error.message}` : error.name;
	}
	return String(error);
}
