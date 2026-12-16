import { Color } from "melonjs";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Button } from "../../src/ui/widgets/button.tsx";
import { classes } from "../../src/ui/widgets/classes.ts";
import { FilterInput } from "../../src/ui/widgets/filterInput.tsx";
import { useCell } from "../../src/ui/widgets/hooks.ts";
import { SectionTitle } from "../../src/ui/widgets/sectionTitle.tsx";
import { prepareSurface } from "../../src/ui/widgets/surface.ts";
import { twisty } from "../../src/ui/widgets/twisty.ts";
import { PropertyRow, ValueCell } from "../../src/ui/widgets/valueCell.tsx";
import { Cell } from "../../src/util/store.ts";
import { type Mounted, mount } from "../helpers/mount.ts";

describe("the inspector's own widgets", () => {
	let mounted: Mounted[] = [];
	// draw something on its own, and give back the first element drawn
	const draw = (tree: ReactNode): HTMLElement => {
		const view = mount(tree);
		mounted.push(view);
		return view.element.firstElementChild as HTMLElement;
	};
	afterEach(() => {
		for (const view of mounted) {
			view.unmount();
		}
		mounted = [];
	});

	it("joins the classes that apply", () => {
		expect(classes("mji-row", false, undefined, "", "mji-selected")).toBe(
			"mji-row mji-selected",
		);
		expect(classes()).toBe("");
	});

	it("makes a button that acts, then gives the keyboard back", () => {
		let clicks = 0;
		const node = draw(
			<Button
				className="mji-run"
				title="Close the inspector (I)"
				label="Close the inspector"
				onClick={() => clicks++}
			>
				✕
			</Button>,
		) as HTMLButtonElement;
		expect(node.type).toBe("button");
		expect(node.className).toBe("mji-button mji-run");
		expect(node.textContent).toBe("✕");
		expect(node.title).toBe("Close the inspector (I)");
		// a sign says nothing read aloud: the label does
		expect(node.getAttribute("aria-label")).toBe("Close the inspector");
		expect(node.hasAttribute("aria-pressed")).toBe(false);
		node.focus();
		expect(document.activeElement).toBe(node);
		node.click();
		expect(clicks).toBe(1);
		expect(document.activeElement).not.toBe(node);

		const plain = draw(<Button onClick={() => undefined} />);
		expect(plain.className).toBe("mji-button");
		expect(plain.hasAttribute("aria-label")).toBe(false);
		expect(plain.title).toBe("");
		// one that turns something on and off says which
		const on = draw(<Button pressed={true} onClick={() => undefined} />);
		expect(on.getAttribute("aria-pressed")).toBe("true");
		const off = draw(<Button pressed={false} onClick={() => undefined} />);
		expect(off.getAttribute("aria-pressed")).toBe("false");
		// and one that opens a menu, whether it is open
		const menu = draw(<Button menu={false} onClick={() => undefined} />);
		expect(menu.getAttribute("aria-haspopup")).toBe("true");
		expect(menu.getAttribute("aria-expanded")).toBe("false");
	});

	it("makes the heading of a section that opens and closes", () => {
		expect(twisty(true)).not.toBe(twisty(false));
		const clicked: string[] = [];
		const open = draw(
			<SectionTitle
				title="Transform"
				collapsed={false}
				onToggle={() => clicked.push("Transform")}
			/>,
		);
		expect(open.textContent).toBe(`${twisty(true)}Transform`);
		expect(open.getAttribute("aria-expanded")).toBe("true");
		expect(open.dataset.section).toBe("Transform");
		const closed = draw(
			<SectionTitle
				title="Images"
				collapsed={true}
				name="image"
				onToggle={() => clicked.push("image")}
			>
				<span className="mji-count">3</span>
			</SectionTitle>,
		);
		expect(closed.textContent).toBe(`${twisty(false)}Images3`);
		expect(closed.getAttribute("aria-expanded")).toBe("false");
		expect(closed.dataset.section).toBe("image");

		// a click anywhere in it is a click on it
		open.click();
		(closed.lastElementChild as HTMLElement).click();
		expect(clicked).toEqual(["Transform", "image"]);
		// one a filter left nothing of is out of sight
		const hidden = draw(
			<SectionTitle
				title="Body"
				collapsed={false}
				hidden={true}
				onToggle={() => undefined}
			/>,
		);
		expect(hidden.hidden).toBe(true);
	});

	it("makes a filter whose keys stay in it", () => {
		const typed: string[] = [];
		function Filter() {
			return (
				<FilterInput
					placeholder="Filter nodes"
					className="mji-wide"
					onInput={(text) => typed.push(text)}
				/>
			);
		}
		const filter = draw(<Filter />) as HTMLInputElement;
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
		// a value a script wrote is heard as one that was typed
		filter.value = "p";
		filter.dispatchEvent(new Event("input"));
		expect(typed).toEqual(["p"]);
		// done typing
		filter.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);
		expect(document.activeElement).not.toBe(filter);
		expect(heard).toEqual([]);
		globalThis.removeEventListener("keydown", listen);
		globalThis.removeEventListener("keyup", listen);
		expect(
			draw(<FilterInput placeholder="Filter" onInput={() => undefined} />)
				.className,
		).toBe("mji-filter");
	});

	it("shows in a filter what it is set to from elsewhere", () => {
		const filter = draw(
			<FilterInput
				placeholder="Filter nodes"
				value="Sprite"
				onInput={() => undefined}
			/>,
		) as HTMLInputElement;
		expect(filter.value).toBe("Sprite");
	});

	it("shows a value in its cell, as what it is", () => {
		const value = new Cell<unknown>(1.23456);
		// drawn again when the value is another, as a row of a dock is
		function Row() {
			return (
				<PropertyRow label="Position" className="mji-watch-row">
					<ValueCell value={useCell(value)} />
				</PropertyRow>
			);
		}
		const row = draw(<Row />);
		const cell = row.querySelector(".mji-prop-value") as HTMLElement;
		expect(row.className).toBe("mji-prop mji-watch-row");
		const label = row.querySelector<HTMLElement>(".mji-prop-label");
		expect(Array.from(row.children)).toEqual([label, cell]);
		expect(label?.textContent).toBe("Position");
		// a label cut short by a narrow dock is still read
		expect(label?.title).toBe("Position");

		expect(cell.textContent).toBe("1.235");
		expect(cell.title).toBe("1.235");
		value.set(2);
		expect(cell.textContent).toBe("2");
		expect(cell.title).toBe("2");

		value.set(true);
		expect(cell.querySelector(".mji-true")?.textContent).toBe("true");
		value.set(false);
		expect(cell.querySelector(".mji-false")?.textContent).toBe("false");
		expect(cell.querySelector(".mji-true")).toBeNull();

		const red = new Color(255, 0, 0);
		value.set(red);
		const swatch = cell.querySelector<HTMLElement>(".mji-swatch");
		expect(swatch?.style.background).toContain("rgb(255, 0, 0)");
		expect(cell.textContent).toBe(red.toHex8());
		value.set("plain");
		expect(cell.querySelector(".mji-swatch")).toBeNull();
		expect(draw(<PropertyRow label="Name" />).className).toBe("mji-prop");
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
