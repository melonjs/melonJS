/**
 * The side panels of an example's page, one open at a time: "About", and
 * "Show Code", where each source file is a page of its own, highlighted at
 * build time, fetched when its tab is chosen. And the button that brings the
 * bar in, on a phone held sideways.
 */
const panel = document.getElementById("code-panel");
const body = panel?.querySelector<HTMLElement>(".editor-body");
const tabs = [
	...(panel?.querySelectorAll<HTMLButtonElement>(".editor-tab") ?? []),
];
const cache = new Map<string, Promise<string>>();

const fetchFile = (file: string) => {
	let html = cache.get(file);
	if (!html) {
		html = fetch(`${panel?.dataset.code}${file}/`)
			.then((r) => {
				if (!r.ok) {
					throw new Error(`${r.status}`);
				}
				return r.text();
			})
			.then(
				(text) =>
					new DOMParser()
						.parseFromString(text, "text/html")
						.querySelector("pre")?.outerHTML ?? "",
			);
		cache.set(file, html);
		html.catch(() => cache.delete(file));
	}
	return html;
};

const show = async (tab: HTMLButtonElement) => {
	for (const t of tabs) {
		t.setAttribute("aria-selected", String(t === tab));
	}
	if (!body || tab.dataset.file === undefined) {
		return;
	}
	const file = tab.dataset.file;
	body.dataset.file = file;
	body.textContent = "Loading…";
	try {
		const html = await fetchFile(file);
		// a later tab may have been chosen while this one loaded
		if (body.dataset.file === file) {
			body.innerHTML = html;
			body.scrollTop = 0;
		}
	} catch {
		body.textContent = "This file could not be loaded.";
	}
};

const toggles = [
	...document.querySelectorAll<HTMLButtonElement>("button[data-panel]"),
];
/** Open the panel of one of the buttons, or none, and close the others. */
const openPanel = (toggle?: HTMLButtonElement) => {
	for (const other of toggles) {
		const open = other === toggle;
		other.setAttribute("aria-expanded", String(open));
		const target = document.getElementById(other.dataset.panel ?? "");
		if (target) {
			target.hidden = !open;
		}
	}
};
for (const toggle of toggles) {
	toggle.addEventListener("click", () => {
		const opening = toggle.getAttribute("aria-expanded") !== "true";
		openPanel(opening ? toggle : undefined);
		// the code panel loads its first file when first opened
		const selected = tabs.find(
			(t) => t.getAttribute("aria-selected") === "true",
		);
		if (panel && !panel.hidden && selected && !body?.dataset.file) {
			void show(selected);
		}
	});
}
for (const tab of tabs) {
	tab.addEventListener("click", () => void show(tab));
}

const menu = document.querySelector<HTMLButtonElement>(".example-menu");
const setMenu = (open: boolean) => {
	menu?.setAttribute("aria-expanded", String(open));
	if (!open) {
		openPanel();
	}
};
menu?.addEventListener("click", () => {
	setMenu(menu.getAttribute("aria-expanded") !== "true");
});
// a tap beside the bar closes it, and does not reach the game
document
	.querySelector(".example-backdrop")
	?.addEventListener("click", () => setMenu(false));
