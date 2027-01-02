import { userEvent } from "vitest/browser";

/**
 * Click the page for real: a trusted click, which counts as the player's
 * gesture.
 *
 * Vitest looks for the frame of the spec file by its name, and in a busy run
 * it can find the one of the file before, on its way out: the click then fails
 * with "Frame was detached", before anything was clicked. It is tried again.
 */
export const clickPage = async () => {
	const end = performance.now() + 10000;
	for (;;) {
		try {
			await userEvent.click(document.body);
			return;
		} catch (error) {
			if (!/detached/.test(String(error)) || performance.now() > end) {
				throw error;
			}
			await new Promise((resolve) => {
				setTimeout(resolve, 100);
			});
		}
	}
};
