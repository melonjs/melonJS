/**
 * The gallery's filters. The cards are already in the page: this shows the
 * ones that match, in the chosen order, and keeps the filters in the address
 * (`?type=Game&tag=3D&tag=Physics&q=joint&sort=new`) so a filtered view can be
 * shared.
 */
import { TAG_GROUPS } from "../catalog/tags";

interface Entry {
	slug: string;
	title: string;
	description: string;
	tags: string[];
	added: string;
}

const data: Entry[] = JSON.parse(
	document.getElementById("catalog")?.textContent ?? "[]",
);
const TYPES: readonly string[] = TAG_GROUPS[0].tags;
const grid = document.getElementById("grid") as HTMLElement;
const empty = document.getElementById("empty") as HTMLElement;
const search = document.getElementById("q") as HTMLInputElement;
const sortSelect = document.getElementById("sort") as HTMLSelectElement;
const filters = document.getElementById("filters") as HTMLElement;
const typeSeg = document.getElementById("type-seg") as HTMLElement;
const clear = document.getElementById("clear") as HTMLButtonElement;
const count = document.getElementById("count") as HTMLElement;
const cards = new Map(
	[...grid.querySelectorAll<HTMLElement>(".card")].map((c) => [
		c.dataset.slug ?? "",
		c,
	]),
);

// the filter group each tag belongs to, read from the page
const groupOf = new Map<string, string>();
for (const fieldset of filters.querySelectorAll("fieldset")) {
	const name = fieldset.querySelector("legend")?.textContent ?? "";
	for (const chip of fieldset.querySelectorAll<HTMLElement>(".chip")) {
		groupOf.set(chip.dataset.tag ?? "", name);
	}
}

const state = {
	q: "",
	type: "",
	tags: new Set<string>(),
	sort: "games",
};

const words = () => state.q.toLowerCase().split(/\s+/).filter(Boolean);

/** whether an example matches every filter but those of `skip` */
const matches = (e: Entry, skip?: string) => {
	const ws = words();
	if (ws.length) {
		const text =
			`${e.title} ${e.description} ${e.tags.join(" ")}`.toLowerCase();
		if (!ws.every((w) => text.includes(w))) {
			return false;
		}
	}
	if (skip !== "Type" && state.type && !e.tags.includes(state.type)) {
		return false;
	}
	const chosen = new Map<string, string[]>();
	for (const t of state.tags) {
		const g = groupOf.get(t) ?? "";
		chosen.set(g, [...(chosen.get(g) ?? []), t]);
	}
	for (const [g, tags] of chosen) {
		if (g !== skip && !tags.some((t) => e.tags.includes(t))) {
			return false;
		}
	}
	return true;
};

const order = (list: Entry[]) => {
	const typeIndex = (e: Entry) => TYPES.findIndex((t) => e.tags.includes(t));
	const byDate = (a: Entry, b: Entry) => b.added.localeCompare(a.added);
	const byTitle = (a: Entry, b: Entry) => a.title.localeCompare(b.title);
	return [...list].sort((a, b) =>
		state.sort === "az"
			? byTitle(a, b)
			: state.sort === "new"
				? byDate(a, b) || byTitle(a, b)
				: typeIndex(a) - typeIndex(b) || byDate(a, b) || byTitle(a, b),
	);
};

const setCount = (el: Element, n: number) => {
	const span = el.querySelector(".n");
	if (span) {
		span.textContent = String(n);
	}
};

const render = () => {
	// chips: how many examples each would leave, given the other groups
	for (const chip of filters.querySelectorAll<HTMLButtonElement>(".chip")) {
		const tag = chip.dataset.tag ?? "";
		const pool = data.filter((e) => matches(e, groupOf.get(tag)));
		const n = pool.filter((e) => e.tags.includes(tag)).length;
		const on = state.tags.has(tag);
		chip.setAttribute("aria-pressed", String(on));
		chip.disabled = n === 0 && !on;
		setCount(chip, n);
	}
	const typePool = data.filter((e) => matches(e, "Type"));
	for (const b of typeSeg.querySelectorAll<HTMLButtonElement>("button")) {
		const t = b.dataset.type ?? "";
		b.setAttribute("aria-pressed", String(state.type === t));
		setCount(
			b,
			t ? typePool.filter((e) => e.tags.includes(t)).length : typePool.length,
		);
	}
	// cards: the matching ones, in order, with the chosen tags lit
	const shown = order(data.filter((e) => matches(e)));
	const visible = new Set(shown.map((e) => e.slug));
	for (const [slug, card] of cards) {
		card.hidden = !visible.has(slug);
	}
	for (const e of shown) {
		const card = cards.get(e.slug);
		if (card) {
			grid.insertBefore(card, empty);
		}
	}
	for (const tag of grid.querySelectorAll<HTMLButtonElement>(".tag")) {
		tag.setAttribute(
			"aria-pressed",
			String(state.tags.has(tag.dataset.tag ?? "")),
		);
	}
	empty.hidden = shown.length > 0;
	count.textContent = `${shown.length} of ${data.length}`;
	clear.hidden = !(state.q || state.type || state.tags.size);
	// the address carries the filters
	const params = new URLSearchParams();
	if (state.q) {
		params.set("q", state.q);
	}
	if (state.type) {
		params.set("type", state.type);
	}
	for (const t of state.tags) {
		params.append("tag", t);
	}
	if (state.sort !== "games") {
		params.set("sort", state.sort);
	}
	const query = params.toString();
	history.replaceState(
		null,
		"",
		`${location.pathname}${query ? `?${query}` : ""}`,
	);
};

const toggleTag = (tag: string) => {
	if (!groupOf.has(tag)) {
		return;
	}
	if (state.tags.has(tag)) {
		state.tags.delete(tag);
	} else {
		state.tags.add(tag);
	}
	render();
};

const clearAll = () => {
	state.q = "";
	state.type = "";
	state.tags.clear();
	search.value = "";
	render();
};

// start from the address
const params = new URLSearchParams(location.search);
state.q = params.get("q") ?? "";
state.type = TYPES.includes(params.get("type") ?? "")
	? (params.get("type") ?? "")
	: "";
for (const t of params.getAll("tag")) {
	if (groupOf.has(t)) {
		state.tags.add(t);
	}
}
const sort = params.get("sort") ?? "";
state.sort = ["new", "az"].includes(sort) ? sort : "games";
search.value = state.q;
sortSelect.value = state.sort;

filters.addEventListener("click", (ev) => {
	const chip = (ev.target as Element).closest<HTMLButtonElement>(".chip");
	if (chip && !chip.disabled) {
		toggleTag(chip.dataset.tag ?? "");
	}
});
typeSeg.addEventListener("click", (ev) => {
	const b = (ev.target as Element).closest<HTMLButtonElement>("button");
	if (b) {
		const t = b.dataset.type ?? "";
		state.type = state.type === t ? "" : t;
		render();
	}
});
grid.addEventListener("click", (ev) => {
	const target = ev.target as Element;
	const tag = target.closest<HTMLButtonElement>(".tag");
	if (tag) {
		toggleTag(tag.dataset.tag ?? "");
	} else if (target.closest("[data-clear]")) {
		clearAll();
	}
});
search.addEventListener("input", () => {
	state.q = search.value.trim();
	render();
});
sortSelect.addEventListener("change", () => {
	state.sort = sortSelect.value;
	render();
});
clear.addEventListener("click", clearAll);

// on a narrow screen the filters fold away behind a button
const toggle = document.getElementById("filters-toggle") as HTMLButtonElement;
const narrow = matchMedia("(max-width: 860px)");
const fold = () => {
	filters.hidden =
		narrow.matches && toggle.getAttribute("aria-expanded") !== "true";
};
toggle.addEventListener("click", () => {
	toggle.setAttribute(
		"aria-expanded",
		String(toggle.getAttribute("aria-expanded") !== "true"),
	);
	fold();
});
narrow.addEventListener("change", fold);

fold();
render();
