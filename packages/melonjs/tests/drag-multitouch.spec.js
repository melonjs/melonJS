import {
	afterAll,
	afterEach,
	beforeAll,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import {
	Application,
	boot,
	Draggable,
	DraggableSprite,
	DropTarget,
	input,
	Renderable,
	Sprite,
	UIBaseElement,
	video,
} from "../src/index.js";

/**
 * Dragging with more than one finger on the screen.
 *
 * What is dragged listens to every pointer move, and followed all of them: a
 * second finger moving anywhere, on a joystick or on another object, pulled
 * the first object to it. It follows the finger that grabbed it only.
 */
describe("dragging with several fingers", () => {
	let app;
	const added = [];

	beforeAll(async () => {
		boot();
		app = new Application(800, 600, {
			parent: "screen",
			scale: "auto",
			renderer: video.CANVAS,
		});
		await app.init();
	});

	afterAll(() => {
		app?.destroy();
	});

	afterEach(() => {
		for (const child of added.splice(0)) {
			app.world.removeChildNow(child);
		}
		app.world.update(16);
	});

	const add = (child) => {
		child.anchorPoint.set(0, 0);
		added.push(app.world.addChild(child));
		app.world.update(16);
		return child;
	};

	const send = (type, id, x, y) => {
		app.world.update(16);
		const canvas = app.renderer.getCanvas();
		const rect = canvas.getBoundingClientRect();
		canvas.dispatchEvent(
			new PointerEvent(type, {
				clientX: rect.left + (x * rect.width) / canvas.width,
				clientY: rect.top + (y * rect.height) / canvas.height,
				button: type === "pointermove" ? -1 : 0,
				buttons: type === "pointerup" ? 0 : 1,
				pointerId: id,
				pointerType: "touch",
				width: 1,
				height: 1,
				isPrimary: id === 1,
				bubbles: true,
			}),
		);
	};

	const at = ({ pos }) => {
		return [Math.round(pos.x), Math.round(pos.y)];
	};

	class UIToken extends UIBaseElement {
		constructor(x, y, w, h) {
			super(x, y, w, h);
			this.isDraggable = true;
			this.floating = false;
		}
	}

	class SpriteToken extends DraggableSprite {
		constructor(x, y, w, h) {
			const image = globalThis.document.createElement("canvas");
			image.width = w;
			image.height = h;
			super(x, y, { image });
		}
	}

	describe.each([
		["a Draggable", Draggable],
		["a DraggableSprite", SpriteToken],
		["a draggable UI element", UIToken],
	])("%s", (_, Token) => {
		it("does not follow a finger that is elsewhere", () => {
			const token = add(new Token(100, 100, 50, 50));
			send("pointerdown", 1, 110, 110);
			send("pointerdown", 2, 500, 400);
			send("pointermove", 2, 520, 420);
			expect(at(token)).toEqual([100, 100]);
			send("pointermove", 1, 130, 140);
			expect(at(token)).toEqual([120, 130]);
			send("pointerup", 2, 520, 420);
			send("pointermove", 1, 140, 150);
			expect(at(token)).toEqual([130, 140]);
			send("pointerup", 1, 140, 150);
		});

		it("two of them are dragged at once, one finger each", () => {
			const left = add(new Token(100, 100, 50, 50));
			const right = add(new Token(500, 100, 50, 50));
			send("pointerdown", 1, 110, 110);
			send("pointerdown", 2, 510, 110);
			send("pointermove", 1, 110, 210);
			send("pointermove", 2, 510, 310);
			expect(at(left)).toEqual([100, 200]);
			expect(at(right)).toEqual([500, 300]);
			send("pointerup", 1, 110, 210);
			send("pointermove", 2, 510, 330);
			expect(at(left)).toEqual([100, 200]);
			expect(at(right)).toEqual([500, 320]);
			send("pointerup", 2, 510, 330);
		});

		it("a second finger on it takes the drag over, without a jump", () => {
			const token = add(new Token(100, 100, 50, 50));
			send("pointerdown", 1, 110, 110);
			send("pointerdown", 2, 140, 140);
			send("pointermove", 1, 115, 115);
			expect(at(token)).toEqual([100, 100]);
			send("pointermove", 2, 150, 150);
			expect(at(token)).toEqual([110, 110]);
			send("pointerup", 2, 150, 150);
			send("pointerup", 1, 115, 115);
		});

		it("is dragged again by a new finger when the last release was lost", () => {
			const token = add(new Token(100, 100, 50, 50));
			send("pointerdown", 1, 110, 110);
			send("pointerdown", 3, 110, 110);
			send("pointermove", 3, 120, 110);
			expect(at(token)).toEqual([110, 100]);
			send("pointerup", 3, 120, 110);
			send("pointerup", 1, 120, 110);
		});
	});

	it("is dropped when the finger dragging it lifts, not another one", () => {
		const dropped = [];
		class Slot extends DropTarget {
			drop(draggable) {
				dropped.push(draggable);
			}
		}
		add(new Slot(80, 80, 200, 200));
		const token = add(new Draggable(100, 100, 50, 50));
		send("pointerdown", 1, 110, 110);
		// this one takes the drag over, and the first lifts
		send("pointerdown", 2, 140, 140);
		send("pointerup", 1, 110, 110);
		expect(dropped).toEqual([]);
		expect(token.dragging).toBe(true);
		send("pointerup", 2, 140, 140);
		expect(dropped).toEqual([token]);
		expect(token.dragging).toBe(false);
	});

	it("is dropped once when the finger dragging it lifts first", () => {
		const dropped = [];
		class Slot extends DropTarget {
			drop(draggable) {
				dropped.push(draggable);
			}
		}
		add(new Slot(80, 80, 200, 200));
		const token = add(new Draggable(100, 100, 50, 50));
		send("pointerdown", 1, 110, 110);
		send("pointerdown", 2, 140, 140);
		send("pointerup", 2, 140, 140);
		expect(dropped).toEqual([token]);
		// the other finger was still on it, and drags nothing
		send("pointerup", 1, 110, 110);
		expect(dropped).toEqual([token]);
	});

	it("is not dropped with another one let go over it", () => {
		const dropped = [];
		class Slot extends DropTarget {
			drop(draggable) {
				dropped.push(draggable);
			}
		}
		add(new Slot(200, 200, 200, 200));
		const resting = add(new Draggable(220, 220, 50, 50));
		const token = add(new Draggable(20, 20, 50, 50));
		// a hover callback: the region is told of the release over it
		input.registerPointerEvent("pointerenter", resting, () => {});
		send("pointerdown", 1, 30, 30);
		send("pointermove", 1, 235, 235);
		send("pointerup", 1, 235, 235);
		expect(dropped).toEqual([token]);
		expect(at(resting)).toEqual([220, 220]);
		input.releasePointerEvent("pointerenter", resting);
	});

	it("is not moved while nothing drags it", () => {
		let moves = 0;
		class Counted extends Draggable {
			dragMove(e) {
				moves++;
				super.dragMove(e);
			}
		}
		add(new Counted(100, 100, 50, 50));
		send("pointermove", 1, 300, 300);
		expect(moves).toBe(0);
		send("pointerdown", 1, 110, 110);
		send("pointermove", 1, 120, 120);
		send("pointerup", 1, 120, 120);
		expect(moves).toBe(1);
		send("pointermove", 1, 300, 300);
		expect(moves).toBe(1);
	});

	it("is picked up alone from a pile", () => {
		const low = add(new Draggable(100, 100, 50, 50));
		const top = add(new Draggable(110, 110, 50, 50));
		send("pointerdown", 1, 130, 130);
		expect([low.dragging, top.dragging]).toEqual([false, true]);
		send("pointermove", 1, 330, 330);
		expect(at(low)).toEqual([100, 100]);
		expect(at(top)).toEqual([310, 310]);
		send("pointerup", 1, 330, 330);
	});

	it("lets the press go to the one under it when it is not picked up", () => {
		class Locked extends Draggable {
			dragStart() {
				return undefined;
			}
		}
		const low = add(new Draggable(100, 100, 50, 50));
		const top = add(new Locked(110, 110, 50, 50));
		send("pointerdown", 1, 130, 130);
		expect([low.dragging, top.dragging]).toEqual([true, false]);
		send("pointerup", 1, 130, 130);
	});

	it("is let go under something drawn over it", () => {
		const dropped = [];
		class Slot extends DropTarget {
			drop(draggable) {
				dropped.push(draggable);
			}
		}
		add(new Slot(300, 300, 200, 200));
		const token = add(new Draggable(100, 100, 50, 50));
		const cover = add(new Renderable(300, 300, 200, 200));
		cover.isKinematic = false;
		for (const type of ["pointermove", "pointerup"]) {
			input.registerPointerEvent(type, cover, () => {
				return false;
			});
		}
		send("pointerdown", 1, 110, 110);
		send("pointermove", 1, 350, 350);
		send("pointerup", 1, 350, 350);
		expect(token.dragging).toBe(false);
		expect(dropped).toEqual([token]);
		for (const type of ["pointermove", "pointerup"]) {
			input.releasePointerEvent(type, cover);
		}
	});

	it("is let go outside the canvas", () => {
		const token = add(new Draggable(100, 100, 50, 50));
		send("pointerdown", 1, 110, 110);
		globalThis.dispatchEvent(
			new PointerEvent("pointerup", {
				clientX: -50,
				clientY: -50,
				pointerId: 1,
				pointerType: "touch",
			}),
		);
		expect(token.dragging).toBe(false);
	});

	describe("a DraggableSprite", () => {
		const sprite = (x, y, size = 50) => {
			const token = new SpriteToken(x, y, size, size);
			added.push(app.world.addChild(token));
			app.world.update(16);
			return token;
		};

		it("is a sprite, and keeps its anchor point under the pointer", () => {
			const token = sprite(100, 100);
			expect(token).toBeInstanceOf(Sprite);
			expect([token.anchorPoint.x, token.anchorPoint.y]).toEqual([0.5, 0.5]);
			// its top left corner is at 75, 75
			send("pointerdown", 1, 80, 80);
			expect(token.dragging).toBe(true);
			send("pointermove", 1, 180, 280);
			expect(at(token)).toEqual([200, 300]);
			send("pointerup", 1, 180, 280);
			expect(token.dragging).toBe(false);
			expect(at(token)).toEqual([200, 300]);
		});

		it("is touched where it is drawn once scaled", () => {
			const token = sprite(200, 200);
			send("pointerdown", 1, 240, 240);
			expect(token.dragging).toBe(false);
			send("pointerup", 1, 240, 240);
			token.scale(2);
			send("pointerdown", 1, 240, 240);
			expect(token.dragging).toBe(true);
			send("pointermove", 1, 340, 240);
			expect(at(token)).toEqual([300, 200]);
			send("pointerup", 1, 340, 240);
		});

		it("is dropped on a target, once, in either order of creation", () => {
			const dropped = [];
			class Slot extends DropTarget {
				drop(draggable) {
					dropped.push([this.name, draggable]);
				}
			}
			const before = add(new Slot(280, 280, 100, 100));
			before.name = "before";
			const token = sprite(100, 100);
			const after = add(new Slot(280, 280, 100, 100));
			after.name = "after";
			send("pointerdown", 1, 100, 100);
			send("pointermove", 1, 330, 330);
			expect(dropped).toEqual([]);
			send("pointerup", 1, 330, 330);
			expect(dropped).toEqual([
				["before", token],
				["after", token],
			]);
		});

		it("stays in place when dragStart() refuses", () => {
			const token = sprite(100, 100);
			token.dragStart = () => {
				return undefined;
			};
			const under = add(new Draggable(80, 80, 50, 50));
			app.world.moveToBottom(under);
			send("pointerdown", 1, 100, 100);
			expect([token.dragging, under.dragging]).toEqual([false, true]);
			send("pointerup", 1, 100, 100);
		});

		it("hears nothing more once removed in the middle of a drag", () => {
			const token = sprite(100, 100);
			const moves = vi.spyOn(token, "dragMove");
			const ends = vi.spyOn(token, "dragEnd");
			send("pointerdown", 1, 100, 100);
			send("pointermove", 1, 120, 100);
			expect(moves).toHaveBeenCalledTimes(1);
			app.world.removeChildNow(added.pop());
			send("pointermove", 1, 140, 100);
			send("pointerup", 1, 140, 100);
			expect(moves).toHaveBeenCalledTimes(1);
			expect(ends).not.toHaveBeenCalled();
		});
	});
});
