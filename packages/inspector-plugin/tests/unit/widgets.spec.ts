import { Color } from "melonjs";
import { describe, expect, it } from "vitest";
import { button, setPressed } from "../../src/ui/widgets/button.ts";
import { el } from "../../src/ui/widgets/dom.ts";
import { filterInput } from "../../src/ui/widgets/filterInput.ts";
import {
	sectionOf,
	sectionTitle,
	twisty,
} from "../../src/ui/widgets/sectionTitle.ts";
import { prepareSurface } from "../../src/ui/widgets/surface.ts";
import { propertyRow, renderValue } from "../../src/ui/widgets/valueCell.ts";

describe("the inspector's own widgets", () => {
	it("makes an element with its class and its text", () => {
		const node = el("span", "mji-name", "hero");
		expect(node.tagName).toBe("SPAN");
		expect(node.className).toBe("mji-name");
		expect(node.textContent).toBe("hero");
		expect(el("div", "").textContent).toBe("");
	});

	it("makes a button that acts, then gives the keyboard back", () => {
		let clicks = 0;
		const node = button({
			className: "mji-run",
			text: "✕",
			title: "Close the inspector (I)",
			label: "Close the inspector",
			onClick: () => clicks++,
		});
		document.body.append(node);
		expect(node.type).toBe("button");
		expect(node.className).toBe("mji-button mji-run");
		expect(node.title).toBe("Close the inspector (I)");
		// a sign says nothing read aloud: the label does
		expect(node.getAttribute("aria-label")).toBe("Close the inspector");
		node.focus();
		expect(document.activeElement).toBe(node);
		node.click();
		expect(clicks).toBe(1);
		expect(document.activeElement).not.toBe(node);
		node.remove();
		const plain = button({ onClick: () => undefined });
		expect(plain.className).toBe("mji-button");
		expect(plain.hasAttribute("aria-label")).toBe(false);
		expect(plain.title).toBe("");
		setPressed(plain, true);
		expect(plain.getAttribute("aria-pressed")).toBe("true");
		setPressed(plain, false);
		expect(plain.getAttribute("aria-pressed")).toBe("false");
	});

	it("makes the heading of a section that opens and closes", () => {
		expect(twisty(true)).not.toBe(twisty(false));
		const open = sectionTitle("Transform", false);
		expect(open.textContent).toBe(`${twisty(true)}Transform`);
		expect(open.getAttribute("aria-expanded")).toBe("true");
		const closed = sectionTitle("Images", true, "image");
		expect(closed.textContent).toBe(`${twisty(false)}Images`);
		expect(closed.getAttribute("aria-expanded")).toBe("false");

		// whoever lists the sections finds which was clicked
		const list = el("div", "");
		const row = el("div", "mji-prop", "a row");
		list.append(open, closed, row);
		document.body.append(list);
		const clicked: (string | undefined)[] = [];
		list.addEventListener("click", (event) => {
			clicked.push(sectionOf(event));
		});
		open.click();
		(closed.lastElementChild as HTMLElement).click();
		row.click();
		expect(clicked).toEqual(["Transform", "image", undefined]);
		list.remove();
	});

	it("makes a filter whose keys stay in it", () => {
		let inputs = 0;
		const filter = filterInput("Filter nodes", () => inputs++, "mji-wide");
		document.body.append(filter);
		expect(filter.type).toBe("search");
		expect(filter.className).toBe("mji-filter mji-wide");
		expect(filter.placeholder).toBe("Filter nodes");
		expect(filter.getAttribute("aria-label")).toBe("Filter nodes");
		const heard: string[] = [];
		const listen = (event: Event): void => {
			heard.push(event.type);
		};
		globalThis.addEventListener("keydown", listen);
		globalThis.addEventListener("keyup", listen);
		filter.focus();
		filter.dispatchEvent(
			new KeyboardEvent("keydown", { key: "p", bubbles: true }),
		);
		filter.dispatchEvent(
			new KeyboardEvent("keyup", { key: "p", bubbles: true }),
		);
		expect(heard).toEqual([]);
		expect(document.activeElement).toBe(filter);
		filter.value = "p";
		filter.dispatchEvent(new Event("input"));
		expect(inputs).toBe(1);
		// done typing
		filter.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);
		expect(document.activeElement).not.toBe(filter);
		expect(heard).toEqual([]);
		globalThis.removeEventListener("keydown", listen);
		globalThis.removeEventListener("keyup", listen);
		filter.remove();
		expect(filterInput("Filter", () => undefined).className).toBe("mji-filter");
	});

	it("writes a value into its cell, only when what it reads as changed", () => {
		const { row, label, cell } = propertyRow("Position", "mji-watch-row");
		expect(row.className).toBe("mji-prop mji-watch-row");
		expect(Array.from(row.children)).toEqual([label, cell]);
		expect(label.textContent).toBe("Position");
		// a label cut short by a narrow dock is still read
		expect(label.title).toBe("Position");

		renderValue(cell, 1.23456);
		expect(cell.textContent).toBe("1.235");
		expect(cell.title).toBe("1.235");
		const written = cell.firstChild;
		renderValue(cell, 1.2349);
		expect(cell.firstChild).toBe(written);
		renderValue(cell, 2);
		expect(cell.firstChild).not.toBe(written);
		expect(cell.textContent).toBe("2");

		renderValue(cell, true);
		expect(cell.querySelector(".mji-true")?.textContent).toBe("true");
		renderValue(cell, false);
		expect(cell.querySelector(".mji-false")?.textContent).toBe("false");
		expect(cell.querySelector(".mji-true")).toBeNull();

		const red = new Color(255, 0, 0);
		renderValue(cell, red);
		const swatch = cell.querySelector<HTMLElement>(".mji-swatch");
		expect(swatch?.style.background).toContain("rgb(255, 0, 0)");
		expect(cell.textContent).toBe(red.toHex8());
		renderValue(cell, "plain");
		expect(cell.querySelector(".mji-swatch")).toBeNull();
		expect(propertyRow("Name").row.className).toBe("mji-prop");
	});

	it("readies a canvas to be drawn on in CSS pixels, at the screen's density", () => {
		const canvas = document.createElement("canvas");
		document.body.append(canvas);
		const ratio = globalThis.devicePixelRatio || 1;
		const surface = prepareSurface(canvas, { width: 40, height: 20 });
		expect(surface).not.toBeNull();
		expect(surface).toMatchObject({ width: 40, height: 20, ratio });
		expect(canvas.style.width).toBe("40px");
		expect(canvas.style.height).toBe("20px");
		expect(canvas.width).toBe(Math.round(40 * ratio));
		expect(canvas.height).toBe(Math.round(20 * ratio));
		// a unit drawn is a CSS pixel, whatever the density
		const context = surface?.context as CanvasRenderingContext2D;
		context.fillStyle = "#ff0000";
		context.fillRect(0, 0, 40, 20);
		const last = context.getImageData(
			canvas.width - 1,
			canvas.height - 1,
			1,
			1,
		);
		expect(Array.from(last.data)).toEqual([255, 0, 0, 255]);
		// readied again, it is cleared
		prepareSurface(canvas, { width: 40, height: 20 });
		expect(Array.from(context.getImageData(0, 0, 1, 1).data)).toEqual([
			0, 0, 0, 0,
		]);

		// without a size, the room the page gives it
		canvas.style.width = "64px";
		canvas.style.height = "32px";
		expect(prepareSurface(canvas)).toMatchObject({ width: 64, height: 32 });
		// one that has no room is not drawn on
		canvas.style.display = "none";
		expect(prepareSurface(canvas)).toBeNull();
		expect(prepareSurface(canvas, { width: 0, height: 10 })).toBeNull();
		canvas.remove();
	});
});
