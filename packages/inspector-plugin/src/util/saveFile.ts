/**
 * Have the browser save data as a JSON file, as a download is.
 * @param name - what to call the file
 * @param data - what to put in it
 */
export function saveJson(name: string, data: unknown): void {
	const url = URL.createObjectURL(
		new Blob([JSON.stringify(data, null, "\t")], { type: "application/json" }),
	);
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	link.click();
	// not at once: the browser reads it after the click
	setTimeout(() => {
		URL.revokeObjectURL(url);
	}, 10_000);
}
