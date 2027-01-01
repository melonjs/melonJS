import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import {
	Application,
	Body,
	boot,
	Camera2d,
	Camera3d,
	Container,
	Rect,
	Renderable,
	Stage,
	state,
	video,
	World,
} from "../src/index.js";
import { depthSortCapacity } from "../src/renderable/container.js";

describe("Container", () => {
	let container;

	beforeEach(() => {
		container = new Container(0, 0, 100, 100, true);
	});

	describe("isAttachedToRoot", () => {
		let secondContainer;
		beforeAll(() => {
			secondContainer = new Container(0, 0, 100, 100);
		});

		it("should return true", () => {
			expect(container.isAttachedToRoot()).toEqual(true);
		});

		it("a new container should not be root", () => {
			expect(secondContainer.isAttachedToRoot()).toEqual(false);
		});

		it("a new container when attached to game world should find root", () => {
			container.addChild(secondContainer);
			expect(secondContainer.isAttachedToRoot()).toEqual(true);
		});
	});

	describe("object absolute position in containers", () => {
		it("should return 50,50 for renderable container", () => {
			const renderable = new Renderable(50, 50, 100, 100);

			expect(container.getAbsolutePosition().x).toEqual(0);
			expect(container.getAbsolutePosition().y).toEqual(0);

			container.addChild(renderable);

			expect(renderable.getAbsolutePosition().x).toEqual(50);
			expect(renderable.getAbsolutePosition().y).toEqual(50);
		});

		it("should return proper position and bounds for object in nested containers", () => {
			const secondContainer = new Container(10, 10, 100, 100);
			const thirdContainer = new Container(10, 10, 100, 100);
			const renderable = new Renderable(50, 50, 100, 100);

			// enable child bounds update
			secondContainer.enableChildBoundsUpdate = true;
			thirdContainer.enableChildBoundsUpdate = true;

			container.addChild(secondContainer);
			secondContainer.addChild(thirdContainer);
			thirdContainer.addChild(renderable);

			const absPos = renderable.getAbsolutePosition();
			expect(absPos.x).toEqual(70);
			expect(absPos.y).toEqual(70);

			const bounds = renderable.getBounds();
			// 20 because default anchor point is (0.5, 0.5)
			expect(bounds.x).toEqual(20);
			expect(bounds.y).toEqual(20);
		});
	});

	describe("Container bounds test", () => {
		it("Container bounds return default assigned size", () => {
			const bounds = container.getBounds();
			expect(bounds.x).toEqual(0);
			expect(bounds.y).toEqual(0);
			expect(bounds.width).toEqual(100);
			expect(bounds.height).toEqual(100);
		});

		it("Container bounds return the union of all child bounds if enabled", () => {
			container.enableChildBoundsUpdate = true;
			container.addChild(new Renderable(50, 50, 100, 100));
			container.addChild(new Renderable(100, 100, 100, 100));

			const bounds = container.getBounds();
			expect(bounds.x).toEqual(0); // because of default 0.5 anchor point
			expect(bounds.y).toEqual(0); // because of default 0.5 anchor point
			expect(bounds.width).toEqual(150); // because of default 0.5 anchor point
			expect(bounds.height).toEqual(150); // because of default 0.5 anchor point
		});
	});

	describe("Container utility function", () => {
		it("forEach iterate through all children", () => {
			let counter = 0;
			container.addChild(new Renderable(50, 50, 100, 100));
			container.addChild(new Renderable(100, 100, 100, 100));
			container.forEach((child) => {
				if (child.ancestor === container) {
					counter++;
				}
			});
			expect(counter).toEqual(2);
		});
		it("onChildChange callback", () => {
			let counter = 0;
			container.onChildChange = function () {
				// just count how many times this one is called
				counter++;
			};
			container.addChild(new Renderable(50, 50, 100, 100));
			container.addChild(new Renderable(100, 100, 100, 100));
			container.removeChildNow(container.getChildAt(0));
			expect(counter).toEqual(3);
		});
	});

	describe("addChildAt", () => {
		it("should add a child at the specified index", () => {
			const child1 = new Renderable(0, 0, 10, 10);
			const child2 = new Renderable(10, 10, 10, 10);
			const child3 = new Renderable(20, 20, 10, 10);
			container.addChild(child1);
			container.addChild(child2);
			container.addChildAt(child3, 1);
			expect(container.getChildAt(1)).toEqual(child3);
		});

		it("should trigger onChildChange with the correct index", () => {
			let receivedIndex = -1;
			const child1 = new Renderable(0, 0, 10, 10);
			const child2 = new Renderable(10, 10, 10, 10);
			container.addChild(child1);
			container.addChild(child2);
			container.onChildChange = function (index) {
				receivedIndex = index;
			};
			const child3 = new Renderable(20, 20, 10, 10);
			container.addChildAt(child3, 0);
			expect(receivedIndex).toEqual(0);
		});

		it("should throw an error for out of bounds index", () => {
			const child1 = new Renderable(0, 0, 10, 10);
			container.addChild(child1);
			const child2 = new Renderable(10, 10, 10, 10);
			expect(() => {
				container.addChildAt(child2, 99);
			}).toThrow();
		});

		it("should set the ancestor on the added child", () => {
			const child1 = new Renderable(0, 0, 10, 10);
			container.addChild(child1);
			const child2 = new Renderable(10, 10, 10, 10);
			container.addChildAt(child2, 0);
			expect(child2.ancestor).toEqual(container);
		});
	});

	describe("swapChildren", () => {
		it("should swap the z-index of two children", () => {
			container.autoSort = false;
			const child1 = new Renderable(0, 0, 10, 10);
			const child2 = new Renderable(10, 10, 10, 10);
			container.addChild(child1);
			container.addChild(child2);
			const z1 = child1.pos.z;
			const z2 = child2.pos.z;
			container.swapChildren(child1, child2);
			expect(child1.pos.z).toEqual(z2);
			expect(child2.pos.z).toEqual(z1);
		});

		it("should swap the positions in the children array", () => {
			container.autoSort = false;
			const child1 = new Renderable(0, 0, 10, 10);
			const child2 = new Renderable(10, 10, 10, 10);
			container.addChild(child1);
			container.addChild(child2);
			const idx1 = container.getChildIndex(child1);
			const idx2 = container.getChildIndex(child2);
			container.swapChildren(child1, child2);
			expect(container.getChildIndex(child1)).toEqual(idx2);
			expect(container.getChildIndex(child2)).toEqual(idx1);
		});

		it("should throw if a child does not belong to the container", () => {
			const child1 = new Renderable(0, 0, 10, 10);
			const orphan = new Renderable(10, 10, 10, 10);
			container.addChild(child1);
			expect(() => {
				container.swapChildren(child1, orphan);
			}).toThrow();
		});
	});

	describe("getChildAt", () => {
		it("should return the child at the given index", () => {
			const child1 = new Renderable(0, 0, 10, 10);
			const child2 = new Renderable(10, 10, 10, 10);
			container.addChild(child1);
			container.addChild(child2);
			expect(container.getChildAt(0)).toBeDefined();
			expect(container.getChildAt(1)).toBeDefined();
		});

		it("should throw for a negative index", () => {
			container.addChild(new Renderable(0, 0, 10, 10));
			expect(() => {
				container.getChildAt(-1);
			}).toThrow();
		});

		it("should throw for an index >= children length", () => {
			container.addChild(new Renderable(0, 0, 10, 10));
			expect(() => {
				container.getChildAt(5);
			}).toThrow();
		});
	});

	describe("getChildIndex", () => {
		it("should return the index of a child in the container", () => {
			container.autoSort = false;
			const child1 = new Renderable(0, 0, 10, 10);
			const child2 = new Renderable(10, 10, 10, 10);
			container.addChild(child1);
			container.addChild(child2);
			expect(container.getChildIndex(child1)).toEqual(0);
			expect(container.getChildIndex(child2)).toEqual(1);
		});

		it("should return -1 for a child not in the container", () => {
			const orphan = new Renderable(0, 0, 10, 10);
			expect(container.getChildIndex(orphan)).toEqual(-1);
		});
	});

	describe("hasChild", () => {
		it("should return true if the container has the child", () => {
			const child = new Renderable(0, 0, 10, 10);
			container.addChild(child);
			expect(container.hasChild(child)).toEqual(true);
		});

		it("should return false if the container does not have the child", () => {
			const orphan = new Renderable(0, 0, 10, 10);
			expect(container.hasChild(orphan)).toEqual(false);
		});

		it("should return false after the child is removed", () => {
			const child = new Renderable(0, 0, 10, 10);
			container.addChild(child);
			container.removeChildNow(child);
			expect(container.hasChild(child)).toEqual(false);
		});
	});

	describe("getChildByProp", () => {
		it("should find children by a string property", () => {
			const child1 = new Renderable(0, 0, 10, 10);
			child1.name = "player";
			const child2 = new Renderable(10, 10, 10, 10);
			child2.name = "enemy";
			container.addChild(child1);
			container.addChild(child2);
			const result = container.getChildByProp("name", "player");
			expect(result.length).toEqual(1);
			expect(result[0]).toEqual(child1);
		});

		it("should find children by a RegExp property", () => {
			const child1 = new Renderable(0, 0, 10, 10);
			child1.name = "redCoin";
			const child2 = new Renderable(10, 10, 10, 10);
			child2.name = "blueCoin";
			const child3 = new Renderable(20, 20, 10, 10);
			child3.name = "gem";
			container.addChild(child1);
			container.addChild(child2);
			container.addChild(child3);
			const result = container.getChildByProp("name", /coin/i);
			expect(result.length).toEqual(2);
		});

		it("should return an empty array when no match is found", () => {
			const child = new Renderable(0, 0, 10, 10);
			child.name = "something";
			container.addChild(child);
			const result = container.getChildByProp("name", "nonexistent");
			expect(result.length).toEqual(0);
		});

		it("should search recursively in nested containers", () => {
			const nested = new Container(0, 0, 50, 50);
			const child = new Renderable(0, 0, 10, 10);
			child.name = "deepChild";
			nested.addChild(child);
			container.addChild(nested);
			const result = container.getChildByProp("name", "deepChild");
			expect(result.length).toEqual(1);
			expect(result[0]).toEqual(child);
		});
	});

	describe("getChildByType", () => {
		it("should return children matching the given class type", () => {
			const child = new Renderable(0, 0, 10, 10);
			const nested = new Container(0, 0, 50, 50);
			container.addChild(child);
			container.addChild(nested);
			const renderables = container.getChildByType(Renderable);
			// Container extends Renderable, so both match
			expect(renderables.length).toBeGreaterThanOrEqual(2);
		});

		it("should return only Container types when filtering by Container", () => {
			const child = new Renderable(0, 0, 10, 10);
			const nested = new Container(0, 0, 50, 50);
			container.addChild(child);
			container.addChild(nested);
			const containers = container.getChildByType(Container);
			expect(containers.length).toEqual(1);
			expect(containers[0]).toEqual(nested);
		});

		it("should search recursively in nested containers", () => {
			const nested = new Container(0, 0, 50, 50);
			const deepChild = new Renderable(0, 0, 10, 10);
			nested.addChild(deepChild);
			container.addChild(nested);
			const renderables = container.getChildByType(Renderable);
			// nested (Renderable), deepChild (Renderable) - both are Renderable instances
			expect(renderables.length).toBeGreaterThanOrEqual(2);
		});
	});

	describe("getChildByProp deep nesting", () => {
		it("should find children across 3 levels of nesting", () => {
			const level1 = new Container(0, 0, 50, 50);
			const level2 = new Container(0, 0, 50, 50);
			const deepChild = new Renderable(0, 0, 10, 10);
			deepChild.name = "deep";
			level2.addChild(deepChild);
			level1.addChild(level2);
			container.addChild(level1);

			const result = container.getChildByProp("name", "deep");
			expect(result.length).toEqual(1);
			expect(result[0]).toEqual(deepChild);
		});

		it("should collect matches from multiple levels", () => {
			const child1 = new Renderable(0, 0, 10, 10);
			child1.name = "coin";
			container.addChild(child1);

			const nested = new Container(0, 0, 50, 50);
			const child2 = new Renderable(0, 0, 10, 10);
			child2.name = "coin";
			nested.addChild(child2);
			container.addChild(nested);

			const deepNested = new Container(0, 0, 50, 50);
			const child3 = new Renderable(0, 0, 10, 10);
			child3.name = "coin";
			deepNested.addChild(child3);
			nested.addChild(deepNested);

			const result = container.getChildByProp("name", "coin");
			expect(result.length).toEqual(3);
			expect(result).toContain(child1);
			expect(result).toContain(child2);
			expect(result).toContain(child3);
		});

		it("should return results in depth-first order", () => {
			const child1 = new Renderable(0, 0, 10, 10);
			child1.name = "item";
			container.addChild(child1);

			const nested = new Container(0, 0, 50, 50);
			const child2 = new Renderable(0, 0, 10, 10);
			child2.name = "item";
			nested.addChild(child2);
			container.addChild(nested);

			const child3 = new Renderable(0, 0, 10, 10);
			child3.name = "item";
			container.addChild(child3);

			const result = container.getChildByProp("name", "item");
			expect(result.length).toEqual(3);
			// depth-first: child1 (level 0), child2 (nested, level 1), child3 (level 0)
			expect(result[0]).toEqual(child1);
			expect(result[1]).toEqual(child2);
			expect(result[2]).toEqual(child3);
		});

		it("should return empty array when nothing matches in deep tree", () => {
			const level1 = new Container(0, 0, 50, 50);
			const level2 = new Container(0, 0, 50, 50);
			const child = new Renderable(0, 0, 10, 10);
			child.name = "exists";
			level2.addChild(child);
			level1.addChild(level2);
			container.addChild(level1);

			const result = container.getChildByProp("name", "nonexistent");
			expect(result.length).toEqual(0);
		});
	});

	describe("getChildByType deep nesting", () => {
		it("should find all Containers across nested levels", () => {
			const level1 = new Container(0, 0, 50, 50);
			const level2 = new Container(0, 0, 50, 50);
			level1.addChild(level2);
			container.addChild(level1);

			const result = container.getChildByType(Container);
			expect(result.length).toEqual(2);
			expect(result).toContain(level1);
			expect(result).toContain(level2);
		});

		it("should collect Renderables from all nesting levels", () => {
			const r1 = new Renderable(0, 0, 10, 10);
			container.addChild(r1);

			const nested = new Container(0, 0, 50, 50);
			const r2 = new Renderable(0, 0, 10, 10);
			nested.addChild(r2);
			container.addChild(nested);

			const deepNested = new Container(0, 0, 50, 50);
			const r3 = new Renderable(0, 0, 10, 10);
			deepNested.addChild(r3);
			nested.addChild(deepNested);

			const result = container.getChildByType(Renderable);
			// r1, nested (is Renderable), r2, deepNested (is Renderable), r3
			expect(result.length).toEqual(5);
			expect(result).toContain(r1);
			expect(result).toContain(r2);
			expect(result).toContain(r3);
		});

		it("should return results in depth-first order", () => {
			const nested = new Container(0, 0, 50, 50);
			const deepNested = new Container(0, 0, 50, 50);
			nested.addChild(deepNested);
			container.addChild(nested);

			const result = container.getChildByType(Container);
			expect(result.length).toEqual(2);
			// depth-first: nested first, then deepNested
			expect(result[0]).toEqual(nested);
			expect(result[1]).toEqual(deepNested);
		});
	});

	describe("getChildByName", () => {
		it("should find children by name", () => {
			const child1 = new Renderable(0, 0, 10, 10);
			child1.name = "hero";
			const child2 = new Renderable(10, 10, 10, 10);
			child2.name = "villain";
			container.addChild(child1);
			container.addChild(child2);
			const result = container.getChildByName("hero");
			expect(result.length).toEqual(1);
			expect(result[0]).toEqual(child1);
		});

		it("should support RegExp matching", () => {
			const child1 = new Renderable(0, 0, 10, 10);
			child1.name = "enemy_01";
			const child2 = new Renderable(10, 10, 10, 10);
			child2.name = "enemy_02";
			container.addChild(child1);
			container.addChild(child2);
			const result = container.getChildByName(/enemy/);
			expect(result.length).toEqual(2);
		});
	});

	describe("getChildren", () => {
		it("should return an empty array for a new container", () => {
			const result = container.getChildren();
			expect(result).toBeInstanceOf(Array);
			expect(result.length).toEqual(0);
		});

		it("should return all children after adding", () => {
			container.addChild(new Renderable(0, 0, 10, 10));
			container.addChild(new Renderable(10, 10, 10, 10));
			container.addChild(new Renderable(20, 20, 10, 10));
			expect(container.getChildren().length).toEqual(3);
		});
	});

	describe("setChildsProperty", () => {
		it("should set the given property on all children", () => {
			const child1 = new Renderable(0, 0, 10, 10);
			const child2 = new Renderable(10, 10, 10, 10);
			container.addChild(child1);
			container.addChild(child2);
			container.setChildsProperty("alpha", 0.5);
			expect(child1.alpha).toEqual(0.5);
			expect(child2.alpha).toEqual(0.5);
		});

		it("should set property recursively when recursive is true", () => {
			const nested = new Container(0, 0, 50, 50);
			const deepChild = new Renderable(0, 0, 10, 10);
			nested.addChild(deepChild);
			container.addChild(nested);
			container.setChildsProperty("alpha", 0.25, true);
			expect(deepChild.alpha).toEqual(0.25);
			expect(nested.alpha).toEqual(0.25);
		});

		it("should not set property recursively when recursive is false", () => {
			const nested = new Container(0, 0, 50, 50);
			const deepChild = new Renderable(0, 0, 10, 10);
			deepChild.alpha = 1.0;
			nested.addChild(deepChild);
			container.addChild(nested);
			container.setChildsProperty("alpha", 0.25, false);
			expect(deepChild.alpha).toEqual(1.0);
			expect(nested.alpha).toEqual(0.25);
		});
	});

	describe("moveUp", () => {
		it("should move the child one step forward in the children array", () => {
			container.autoSort = false;
			const child1 = new Renderable(0, 0, 10, 10);
			const child2 = new Renderable(10, 10, 10, 10);
			const child3 = new Renderable(20, 20, 10, 10);
			container.addChild(child1);
			container.addChild(child2);
			container.addChild(child3);
			const originalIndex = container.getChildIndex(child2);
			container.moveUp(child2);
			expect(container.getChildIndex(child2)).toEqual(originalIndex - 1);
		});

		it("should not move the child if already at the top", () => {
			container.autoSort = false;
			const child1 = new Renderable(0, 0, 10, 10);
			const child2 = new Renderable(10, 10, 10, 10);
			container.addChild(child1);
			container.addChild(child2);
			container.moveUp(child1);
			expect(container.getChildIndex(child1)).toEqual(0);
		});
	});

	describe("moveDown", () => {
		it("should move the child one step backward in the children array", () => {
			container.autoSort = false;
			const child1 = new Renderable(0, 0, 10, 10);
			const child2 = new Renderable(10, 10, 10, 10);
			const child3 = new Renderable(20, 20, 10, 10);
			container.addChild(child1);
			container.addChild(child2);
			container.addChild(child3);
			const originalIndex = container.getChildIndex(child2);
			container.moveDown(child2);
			expect(container.getChildIndex(child2)).toEqual(originalIndex + 1);
		});

		it("should not move the child if already at the bottom", () => {
			container.autoSort = false;
			const child1 = new Renderable(0, 0, 10, 10);
			const child2 = new Renderable(10, 10, 10, 10);
			container.addChild(child1);
			container.addChild(child2);
			container.moveDown(child2);
			expect(container.getChildIndex(child2)).toEqual(1);
		});
	});

	describe("moveToTop", () => {
		it("should move the child to the top of the children array", () => {
			container.autoSort = false;
			const child1 = new Renderable(0, 0, 10, 10);
			const child2 = new Renderable(10, 10, 10, 10);
			const child3 = new Renderable(20, 20, 10, 10);
			container.addChild(child1);
			container.addChild(child2);
			container.addChild(child3);
			container.moveToTop(child3);
			expect(container.getChildIndex(child3)).toEqual(0);
		});

		it("should not change position if already at the top", () => {
			container.autoSort = false;
			const child1 = new Renderable(0, 0, 10, 10);
			const child2 = new Renderable(10, 10, 10, 10);
			container.addChild(child1);
			container.addChild(child2);
			container.moveToTop(child1);
			expect(container.getChildIndex(child1)).toEqual(0);
		});
	});

	describe("moveToBottom", () => {
		it("should move the child to the bottom of the children array", () => {
			container.autoSort = false;
			const child1 = new Renderable(0, 0, 10, 10);
			const child2 = new Renderable(10, 10, 10, 10);
			const child3 = new Renderable(20, 20, 10, 10);
			container.addChild(child1);
			container.addChild(child2);
			container.addChild(child3);
			container.moveToBottom(child1);
			expect(container.getChildIndex(child1)).toEqual(2);
		});

		it("should not change position if already at the bottom", () => {
			container.autoSort = false;
			const child1 = new Renderable(0, 0, 10, 10);
			const child2 = new Renderable(10, 10, 10, 10);
			container.addChild(child1);
			container.addChild(child2);
			container.moveToBottom(child2);
			expect(container.getChildIndex(child2)).toEqual(1);
		});
	});

	// a child just added is sorted in on the next tick: moved before that, it
	// was put by the first one added, taken for the one at the top
	describe("moving children just added, before they are sorted", () => {
		const fill = () => {
			return ["a", "b", "c", "d"].map((name) => {
				const child = new Renderable(0, 0, 10, 10);
				child.name = name;
				return container.addChild(child);
			});
		};
		// from the top one down, once sorted
		const order = () => {
			container.sortNow();
			return container
				.getChildren()
				.map((child) => {
					return child.name;
				})
				.join("");
		};

		it("moveToTop puts it over all the others", () => {
			const [a, b] = fill();
			container.moveToTop(a);
			container.moveToTop(b);
			expect(order()).toEqual("badc");
		});

		it("moveToTop leaves the last one added on top", () => {
			const [, , , d] = fill();
			container.moveToTop(d);
			expect(order()).toEqual("dcba");
		});

		it("moveToBottom puts it under all the others", () => {
			const [, , , d] = fill();
			container.moveToBottom(d);
			expect(order()).toEqual("cbad");
		});

		it("moveUp puts it over the next one", () => {
			const [a] = fill();
			container.moveUp(a);
			expect(order()).toEqual("dcab");
		});

		it("moveDown puts it under the next one", () => {
			const [, , , d] = fill();
			container.moveDown(d);
			expect(order()).toEqual("cdba");
		});
	});

	// under a Camera3d the smaller depth is in front: a panel moved to the top
	// went behind its neighbours at the next sort
	describe("moveToTop and moveToBottom, sorted by distance", () => {
		const setup = () => {
			container.sortOn = "depth";
			const add = (z, floating) => {
				const child = new Renderable(0, 0, 10, 10);
				child.floating = floating;
				container.addChild(child, z);
				return child;
			};
			const hud = add(1, true);
			const panel = add(5, true);
			const crate = add(300, false);
			container.sortNow();
			return { hud, panel, crate };
		};

		it("a floating child stays on top once sorted", () => {
			const { hud, panel } = setup();
			container.moveToTop(panel);
			container.sortNow();
			expect(container.getChildIndex(panel)).toEqual(0);
			container.moveToTop(hud);
			container.sortNow();
			expect(container.getChildIndex(hud)).toEqual(0);
		});

		it("and at the bottom, behind the scene", () => {
			const { hud, crate } = setup();
			container.moveToBottom(hud);
			container.sortNow();
			expect(container.getChildIndex(hud)).toEqual(2);
			expect(container.getChildIndex(crate)).toEqual(1);
		});

		it("what stands in the scene is not moved in it", () => {
			const { crate } = setup();
			container.moveToTop(crate);
			expect(crate.pos.z).toEqual(300);
			container.moveToBottom(crate);
			expect(crate.pos.z).toEqual(300);
		});
	});

	describe("sort", () => {
		it("should sort children by z index by default", async () => {
			container.autoSort = false;
			const child1 = new Renderable(0, 0, 10, 10);
			child1.pos.z = 3;
			const child2 = new Renderable(10, 10, 10, 10);
			child2.pos.z = 1;
			const child3 = new Renderable(20, 20, 10, 10);
			child3.pos.z = 2;
			container.getChildren().push(child1, child2, child3);
			container.sort();
			// sort is deferred, wait for it
			await new Promise((resolve) => {
				setTimeout(resolve, 50);
			});
			// default sortOn is "z" and _sortZ sorts b.pos.z - a.pos.z (descending)
			expect(container.getChildAt(0).pos.z).toBeGreaterThanOrEqual(
				container.getChildAt(1).pos.z,
			);
			expect(container.getChildAt(1).pos.z).toBeGreaterThanOrEqual(
				container.getChildAt(2).pos.z,
			);
		});
	});

	describe("sort comparators", () => {
		it("_sortZ should sort descending by z", () => {
			const a = new Renderable(0, 0, 1, 1);
			const b = new Renderable(0, 0, 1, 1);
			a.pos.z = 5;
			b.pos.z = 10;
			expect(container._sortZ(a, b)).toBeGreaterThan(0); // b first
			expect(container._sortZ(b, a)).toBeLessThan(0); // b still first
		});

		it("_sortZ should return 0 for equal z", () => {
			const a = new Renderable(0, 0, 1, 1);
			const b = new Renderable(0, 0, 1, 1);
			a.pos.z = 5;
			b.pos.z = 5;
			expect(container._sortZ(a, b)).toBe(0);
		});

		it("_sortReverseZ should sort ascending by z", () => {
			const a = new Renderable(0, 0, 1, 1);
			const b = new Renderable(0, 0, 1, 1);
			a.pos.z = 5;
			b.pos.z = 10;
			expect(container._sortReverseZ(a, b)).toBeLessThan(0); // a first
			expect(container._sortReverseZ(b, a)).toBeGreaterThan(0); // a still first
		});

		// `_sortReverseZ` orders the FLAT list of pointer hit-test candidates,
		// so unlike `_sortZ` it has to cope with pairs from different
		// containers. `pos.z` is container-local, so raw z says nothing about
		// such a pair and it has to be resolved where `draw` resolves it:
		// between the two siblings whose order picks the subtree painted last.
		describe("_sortReverseZ across containers", () => {
			// root
			//  +- low  (z 1) -+- buried (z 9)
			//  +- high (z 2) -+- shallow (z 1)
			const build = () => {
				const root = new Container(0, 0, 100, 100, true);
				root.autoSort = false;
				const low = new Container(0, 0, 50, 50);
				const high = new Container(0, 0, 50, 50);
				root.addChild(low, 1);
				root.addChild(high, 2);
				const buried = new Renderable(0, 0, 1, 1);
				const shallow = new Renderable(0, 0, 1, 1);
				low.addChild(buried, 9);
				high.addChild(shallow, 1);
				return { root, low, high, buried, shallow };
			};

			it("a high container outranks a high-z child of a low one", () => {
				const { high, buried } = build();
				// raw z would put `buried` (9) above `high` (2)
				expect(high.pos.z).toBeLessThan(buried.pos.z);
				expect(container._sortReverseZ(buried, high)).toBeLessThan(0);
				expect(container._sortReverseZ(high, buried)).toBeGreaterThan(0);
			});

			it("a child of the high container outranks a child of the low one", () => {
				const { buried, shallow } = build();
				expect(container._sortReverseZ(buried, shallow)).toBeLessThan(0);
				expect(container._sortReverseZ(shallow, buried)).toBeGreaterThan(0);
			});

			it("a child outranks the container holding it", () => {
				const { low, buried } = build();
				expect(container._sortReverseZ(low, buried)).toBeLessThan(0);
				expect(container._sortReverseZ(buried, low)).toBeGreaterThan(0);
			});

			it("equal sibling z resolves by child order, lower index on top", () => {
				// `draw` sorts stably and walks the result backwards, so the
				// lower index is painted LAST and must be hit FIRST
				const { root, low, high, buried, shallow } = build();
				high.pos.z = low.pos.z;
				expect(root.getChildIndex(low)).toBeLessThan(root.getChildIndex(high));
				expect(container._sortReverseZ(high, low)).toBeLessThan(0);
				expect(container._sortReverseZ(low, high)).toBeGreaterThan(0);
				// and it carries through to their children
				expect(container._sortReverseZ(shallow, buried)).toBeLessThan(0);
				expect(container._sortReverseZ(buried, shallow)).toBeGreaterThan(0);
			});

			it("does not walk off the top for a renderable with no ancestor", () => {
				const { buried } = build();
				const orphan = new Renderable(0, 0, 1, 1);
				orphan.pos.z = 4;
				expect(() => {
					return container._sortReverseZ(orphan, buried);
				}).not.toThrow();
				expect(() => {
					return container._sortReverseZ(buried, orphan);
				}).not.toThrow();
			});

			it("stays a consistent total order over the whole tree", () => {
				const parts = build();
				const nodes = [parts.low, parts.high, parts.buried, parts.shallow];
				for (const x of nodes) {
					for (const y of nodes) {
						// summed rather than negated: -Math.sign(0) is -0, which
						// `toBe` (Object.is) would not match against 0
						expect(
							Math.sign(container._sortReverseZ(x, y)) +
								Math.sign(container._sortReverseZ(y, x)),
						).toBe(0);
						for (const z of nodes) {
							if (
								container._sortReverseZ(x, y) < 0 &&
								container._sortReverseZ(y, z) < 0
							) {
								expect(container._sortReverseZ(x, z)).toBeLessThan(0);
							}
						}
					}
				}
			});
		});

		it("_sortX should sort by z first, then by x", () => {
			const a = new Renderable(100, 0, 1, 1);
			const b = new Renderable(200, 0, 1, 1);
			a.pos.z = 5;
			b.pos.z = 5;
			// same z, should sort by x
			expect(container._sortX(a, b)).toBeGreaterThan(0); // b.x > a.x
			// different z, x ignored
			b.pos.z = 10;
			expect(container._sortX(a, b)).toBeGreaterThan(0); // b.z > a.z
		});

		it("_sortY should sort by z first, then by y", () => {
			const a = new Renderable(0, 100, 1, 1);
			const b = new Renderable(0, 200, 1, 1);
			a.pos.z = 5;
			b.pos.z = 5;
			// same z, should sort by y
			expect(container._sortY(a, b)).toBeGreaterThan(0); // b.y > a.y
			// different z, y ignored
			b.pos.z = 10;
			expect(container._sortY(a, b)).toBeGreaterThan(0); // b.z > a.z
		});

		it("sortOn setter should update the cached comparator", () => {
			container.sortOn = "y";
			expect(container._comparator).toBe(container._sortY);
			container.sortOn = "x";
			expect(container._comparator).toBe(container._sortX);
			container.sortOn = "z";
			expect(container._comparator).toBe(container._sortZ);
		});

		it("sortOn = 'depth' wires up the _sortDepth comparator", () => {
			container.sortOn = "depth";
			expect(container._sortOn).toBe("depth");
			expect(container._comparator).toBe(container._sortDepth);
		});

		it("sortOn accepts case-insensitive 'DEPTH'", () => {
			container.sortOn = "DEPTH";
			expect(container._sortOn).toBe("depth");
			expect(container._comparator).toBe(container._sortDepth);
		});

		it("sortOn rejects bogus values with a message naming the legal modes", () => {
			expect(() => {
				container.sortOn = "garbage";
			}).toThrow(/expected "x", "y", "z", or "depth"/);
		});

		it("_sortDepth returns 0 for two children identical to the cached camera (degenerate)", () => {
			container.sortOn = "depth";
			const a = new Renderable(0, 0, 1, 1);
			const b = new Renderable(0, 0, 1, 1);
			// no active stage → captureDepthCamera caches (0, 0, 0); both
			// children sit at the cached cam pos → distance² = 0 for both.
			expect(container._sortDepth(a, b)).toBe(0);
		});

		it("_sortDepth orders children by ascending distance from the cached camera (closer first)", () => {
			container.sortOn = "depth";
			const close = new Renderable(10, 0, 1, 1);
			const far = new Renderable(100, 0, 1, 1);
			// (0,0) cached → close: 100, far: 10000 → cmp < 0 → close first
			expect(container._sortDepth(close, far)).toBeLessThan(0);
			expect(container._sortDepth(far, close)).toBeGreaterThan(0);
		});

		it("_sortDepth includes pos.z in the distance computation", () => {
			container.sortOn = "depth";
			const flat = new Renderable(0, 0, 1, 1); // pos.z = 0
			const deep = new Renderable(0, 0, 1, 1);
			deep.pos.z = 50; // 2500 vs 0
			expect(container._sortDepth(flat, deep)).toBeLessThan(0);
		});

		it("_sortDepth uses WORLD positions, not local pos (PR #1464 review)", () => {
			// Regression: `_sortDepth` used to read `a.pos.x/y/z` directly,
			// which is the LOCAL position inside the container. The
			// cached camera position is in WORLD space, so the resulting
			// distance is meaningless for any container whose own
			// `pos` is non-zero (a particle emitter at world z=500, say).
			// The fix walks each child's absolute world position via
			// `getAbsolutePosition()`.
			//
			// Test: container at world x=100. Children at local x = ±10
			// (= world 110 and 90). Camera cached at (0, 0, 0) — siblings'
			// world distances differ (12100 vs 8100) so child B should
			// sort closer. Local-only math would give both d²=100 (10²
			// and (-10)²) and the comparator would return 0 — wrong.
			container.sortOn = "depth";
			container.autoDepth = false; // keep our explicit local pos
			container.pos.x = 100;
			const a = new Renderable(10, 0, 1, 1); // local 10 → world 110
			const b = new Renderable(0, 0, 1, 1);
			b.pos.x = -10; // local -10 → world 90
			container.addChild(a, 0);
			container.addChild(b, 0);
			// `_sortDepth` reads module-level `_depthCam*` + `_depthOffset*`
			// triples. The offsets are captured by `sortNow` (and `sort`)
			// before they invoke the comparator. Drive through `sortNow`
			// so the offset for this container is registered before our
			// direct `_sortDepth(a, b)` call below sees it.
			container.sortNow();
			// Local-only: |10|² == |-10|² == 100 → cmp = 0 (wrong order).
			// World: 110² (= 12100) > 90² (= 8100) → cmp(a,b) > 0 → b closer.
			expect(container._sortDepth(a, b)).toBeGreaterThan(0);
		});

		it("_sortDepth tolerates NaN coordinates without throwing", () => {
			container.sortOn = "depth";
			const ok = new Renderable(0, 0, 1, 1);
			const broken = new Renderable(0, 0, 1, 1);
			broken.pos.x = Number.NaN;
			// NaN propagates through arithmetic to NaN comparator output;
			// Array.sort with NaN is implementation-defined but must not
			// throw. We only assert no exception, not a specific order.
			expect(() => {
				container._sortDepth(ok, broken);
			}).not.toThrow();
		});

		it("sortNow sorts synchronously, no defer", () => {
			container.sortOn = "z";
			const a = new Renderable(0, 0, 1, 1);
			a.pos.z = 1;
			const b = new Renderable(0, 0, 1, 1);
			b.pos.z = 5;
			const c = new Renderable(0, 0, 1, 1);
			c.pos.z = 3;
			// Bypass addChild's autoSort: shove directly into the children
			// array so we can verify sortNow alone produces the order.
			container.children = [a, b, c];
			container.sortNow();
			// _sortZ is descending: [5, 3, 1]
			expect(
				container.children.map((x) => {
					return x.pos.z;
				}),
			).toEqual([5, 3, 1]);
		});

		it("sortNow sets isDirty when a sort actually happened", () => {
			container.sortOn = "z";
			const a = new Renderable(0, 0, 1, 1);
			const b = new Renderable(0, 0, 1, 1);
			container.children = [a, b];
			container.isDirty = false;
			container.sortNow();
			expect(container.isDirty).toBe(true);
		});

		it("sortNow is a no-op for single-child / empty containers (no isDirty flip)", () => {
			container.children = [];
			container.isDirty = false;
			container.sortNow();
			expect(container.isDirty).toBe(false);
			container.children = [new Renderable(0, 0, 1, 1)];
			container.isDirty = false;
			container.sortNow();
			expect(container.isDirty).toBe(false);
		});

		it("sortNow(true) recurses into sub-containers", () => {
			const sub = new Container(0, 0, 100, 100);
			sub.sortOn = "z";
			const a = new Renderable(0, 0, 1, 1);
			a.pos.z = 1;
			const b = new Renderable(0, 0, 1, 1);
			b.pos.z = 5;
			sub.children = [a, b];

			container.sortOn = "z";
			container.children = [sub];

			container.sortNow(true);
			// sub's children should now be sorted descending by z
			expect(
				sub.children.map((x) => {
					return x.pos.z;
				}),
			).toEqual([5, 1]);
		});

		it("sortNow(false) does NOT recurse — sub-container is left untouched", () => {
			const sub = new Container(0, 0, 100, 100);
			sub.sortOn = "z";
			const a = new Renderable(0, 0, 1, 1);
			a.pos.z = 1;
			const b = new Renderable(0, 0, 1, 1);
			b.pos.z = 5;
			sub.children = [a, b]; // intentionally out of order

			container.children = [sub];
			container.sortNow();
			expect(
				sub.children.map((x) => {
					return x.pos.z;
				}),
			).toEqual([1, 5]); // unchanged
		});

		it("sortNow with sortOn='depth' produces ascending camera-distance order", () => {
			container.sortOn = "depth";
			const close = new Renderable(5, 0, 1, 1);
			const mid = new Renderable(50, 0, 1, 1);
			const far = new Renderable(500, 0, 1, 1);
			container.children = [far, close, mid]; // intentionally unsorted
			container.sortNow();
			// no active stage → camera caches at (0, 0, 0) → ascending dist²
			expect(
				container.children.map((x) => {
					return x.pos.x;
				}),
			).toEqual([5, 50, 500]);
		});

		it("sortNow with sortOn='depth' on huge coordinates doesn't overflow into wrong order", () => {
			container.sortOn = "depth";
			const a = new Renderable(1e5, 0, 1, 1);
			const b = new Renderable(2e5, 0, 1, 1);
			// dist² = 1e10 vs 4e10 — well under Number.MAX_SAFE_INTEGER (≈9e15)
			container.children = [b, a];
			container.sortNow();
			expect(container.children).toEqual([a, b]);
		});

		it("sortOn='depth' on container with no children doesn't crash", () => {
			container.sortOn = "depth";
			expect(() => {
				container.sortNow();
			}).not.toThrow();
		});

		it("switching sortOn from 'depth' back to 'z' restores _sortZ", () => {
			container.sortOn = "depth";
			expect(container._comparator).toBe(container._sortDepth);
			container.sortOn = "z";
			expect(container._comparator).toBe(container._sortZ);
		});
	});

	describe("a depth sort", () => {
		// seeded, so a failure can be replayed
		const random = (seed) => {
			return () => {
				seed = (seed * 16807) % 2147483647;
				return seed / 2147483647;
			};
		};
		// whole coordinates in a small cube: many children end up at the
		// same distance, so the order kept between equals is checked too
		const make = (n, seed) => {
			const next = random(seed);
			const coord = () => {
				return Math.round(next() * 16) - 8;
			};
			return Array.from({ length: n }, (_, i) => {
				const r = new Renderable(0, 0, 1, 1);
				r.pos.set(coord(), coord(), coord());
				// a few on the screen, measured by their depth alone
				r.floating = i % 17 === 0;
				r.name = `child ${i}`;
				return r;
			});
		};
		const names = (list) => {
			return list.map((r) => {
				return r.name;
			});
		};
		// the order the comparator gives, which a depth sort used before
		// it computed each key once
		const byComparator = (start) => {
			return start.slice().sort((a, b) => {
				return container._sortDepth(a, b);
			});
		};
		// sortNow, counting the times it gave up on the insertion pass and
		// sorted the indices instead (a typed array, sorted by the shared
		// typed-array sort)
		const typedArray = Object.getPrototypeOf(Uint32Array.prototype);
		const sortNow = (start) => {
			container.children = start.slice();
			const indexSort = vi.spyOn(typedArray, "sort");
			try {
				container.sortNow();
				return indexSort.mock.calls.length;
			} finally {
				indexSort.mockRestore();
			}
		};

		beforeEach(() => {
			container.sortOn = "depth";
			container.autoSort = false;
		});

		it("gives the comparator's order, equals kept in place, whatever the starting order", () => {
			const shuffled = make(300, 7);
			// sortNow first: it captures the camera the comparator measures from
			sortNow(shuffled);
			const sorted = byComparator(shuffled);
			expect(names(container.children)).toEqual(names(sorted));

			// last frame's order, with a few neighbours swapped
			const nearly = sorted.slice();
			for (let i = 5; i < nearly.length - 1; i += 37) {
				[nearly[i], nearly[i + 1]] = [nearly[i + 1], nearly[i]];
			}
			sortNow(nearly);
			expect(names(container.children)).toEqual(names(byComparator(nearly)));

			// a camera cut: everything the other way round
			const reversed = sorted.slice().reverse();
			sortNow(reversed);
			expect(names(container.children)).toEqual(names(byComparator(reversed)));

			// all at the same distance: nothing moves
			const ring = [
				[5, 0, 0],
				[0, -5, 0],
				[3, 4, 0],
				[0, 0, 5],
				[-4, 0, 3],
			].map((p, i) => {
				const r = new Renderable(0, 0, 1, 1);
				r.pos.set(p[0], p[1], p[2]);
				r.name = `ring ${i}`;
				return r;
			});
			sortNow(ring);
			expect(names(container.children)).toEqual(names(ring));
		});

		it("moves only what changed places when the order is nearly right", () => {
			const sorted = byComparator(make(300, 11));
			sortNow(sorted);
			const nearly = container.children.slice();
			[nearly[10], nearly[40]] = [nearly[40], nearly[10]];
			expect(sortNow(nearly)).toEqual(0);
			expect(names(container.children)).toEqual(names(byComparator(nearly)));
		});

		it("sorts the indices instead when the order is far from right", () => {
			const sorted = byComparator(make(300, 13));
			sortNow(sorted);
			const reversed = container.children.slice().reverse();
			expect(sortNow(reversed)).toEqual(1);
			expect(names(container.children)).toEqual(names(byComparator(reversed)));
		});

		it("the deferred sort() gives the same order", () => {
			const shuffled = make(100, 17);
			sortNow(shuffled);
			const expected = names(byComparator(shuffled));
			container.children = shuffled.slice();
			vi.useFakeTimers();
			try {
				container.sort();
				vi.runAllTimers();
			} finally {
				vi.useRealTimers();
			}
			expect(names(container.children)).toEqual(expected);
		});

		it("sorts lists of none, one and two children", () => {
			for (const n of [0, 1, 2]) {
				const list = make(n, 29).reverse();
				sortNow(list);
				expect(names(container.children)).toEqual(names(byComparator(list)));
				// the deferred sort() takes any length, sortNow() only two and more
				container.children = list.slice();
				vi.useFakeTimers();
				try {
					container.sort();
					vi.runAllTimers();
				} finally {
					vi.useRealTimers();
				}
				expect(names(container.children)).toEqual(names(byComparator(list)));
			}
			// two at the same distance stay as they are, the other way round too
			const pair = [
				[3, 4, 0],
				[0, 0, 5],
			].map((p, i) => {
				const r = new Renderable(0, 0, 1, 1);
				r.pos.set(p[0], p[1], p[2]);
				r.name = `pair ${i}`;
				return r;
			});
			sortNow(pair);
			expect(names(container.children)).toEqual(["pair 0", "pair 1"]);
			sortNow(pair.slice().reverse());
			expect(names(container.children)).toEqual(["pair 1", "pair 0"]);
		});

		it("keeps its memory when a container is emptied, gives it back on a world reset", () => {
			// a camera cut, so both arrays grow: the keys and the indices
			const sorted = byComparator(make(300, 19));
			sortNow(sorted);
			expect(sortNow(sorted.slice().reverse())).toEqual(1);
			const held = depthSortCapacity();
			expect(held).toBeGreaterThanOrEqual(600);

			// emptied and destroyed containers, as particle emitters are all
			// the time: the next frame's sort finds its arrays as they were
			container.reset();
			const emitter = new Container(0, 0, 100, 100);
			emitter.sortOn = "depth";
			emitter.destroy();
			expect(depthSortCapacity()).toEqual(held);

			// a world reset, whatever the world sorts on: a stage with a 2D
			// camera has set it back to "z" by the time the world is reset
			const world = new World(0, 0, 100, 100);
			try {
				world.sortOn = "z";
				world.reset();
				expect(depthSortCapacity()).toEqual(0);

				// the next sort allocates again, at its own size
				const shuffled = make(50, 23);
				sortNow(shuffled);
				expect(depthSortCapacity()).toBeGreaterThanOrEqual(50);
				expect(depthSortCapacity()).toBeLessThan(held);
				expect(names(container.children)).toEqual(
					names(byComparator(shuffled)),
				);
			} finally {
				world.destroy();
			}
			// and a world's destroy
			expect(depthSortCapacity()).toEqual(0);
		});
	});

	describe("enableChildBoundsUpdate", () => {
		it("child bounds should reflect absolute position after being added", () => {
			container.enableChildBoundsUpdate = true;
			const child = new Renderable(50, 50, 20, 20);
			container.addChild(child);

			const bounds = child.getBounds();
			// absPos = (50, 50), anchor offset = (-10, -10)
			// bounds centered at absPos.x + (-10) + 10 = 50, absPos.y + (-10) + 10 = 50
			expect(bounds.x).toEqual(40);
			expect(bounds.y).toEqual(40);
			expect(bounds.width).toEqual(20);
			expect(bounds.height).toEqual(20);
		});

		it("child bounds should update when container position changes", () => {
			container.enableChildBoundsUpdate = true;
			const child = new Renderable(50, 50, 20, 20);
			container.addChild(child);

			// Move container
			container.pos.x = 100;
			container.pos.y = 100;
			container.updateBounds();

			const bounds = child.getBounds();
			// absPos = container(100,100) + child(50,50) = (150, 150)
			// bounds = (150 - 10, 150 - 10, 20, 20) = (140, 140, 20, 20)
			expect(bounds.x).toEqual(140);
			expect(bounds.y).toEqual(140);
			expect(bounds.width).toEqual(20);
			expect(bounds.height).toEqual(20);
		});

		it("container bounds should expand when child moves outward", () => {
			container.enableChildBoundsUpdate = true;
			const child = new Renderable(10, 10, 20, 20);
			container.addChild(child);

			// Move child far out
			child.pos.x = 200;
			child.pos.y = 200;
			container.updateBounds();

			const containerBounds = container.getBounds();
			const childBounds = child.getBounds();

			// Child absPos = (200, 200), bounds = (190, 190, 20, 20)
			expect(childBounds.x).toEqual(190);
			expect(childBounds.y).toEqual(190);

			// Root container frame starts at (0,0,100,100)
			// Union with child bounds (190, 190, 20, 20) => (0, 0) to (210, 210)
			expect(containerBounds.x).toEqual(0);
			expect(containerBounds.y).toEqual(0);
			expect(containerBounds.width).toEqual(210);
			expect(containerBounds.height).toEqual(210);
		});

		it("should update bounds for multiple children at different positions", () => {
			container.enableChildBoundsUpdate = true;
			const child1 = new Renderable(10, 10, 20, 20);
			const child2 = new Renderable(80, 80, 30, 30);
			container.addChild(child1);
			container.addChild(child2);

			const containerBounds = container.getBounds();

			// child1 bounds: absPos=(10,10), anchor=(-10,-10) => (0, 0, 20, 20)
			// child2 bounds: absPos=(80,80), anchor=(-15,-15) => (65, 65, 30, 30)
			// Root container frame: (0, 0, 100, 100)
			// Union: min(0,0,65)=0, max(100,20,95)=100 => (0,0) to (100,100)
			expect(containerBounds.x).toEqual(0);
			expect(containerBounds.y).toEqual(0);
			expect(containerBounds.width).toEqual(100);
			expect(containerBounds.height).toEqual(100);
		});

		it("nested containers should propagate bounds updates", () => {
			container.enableChildBoundsUpdate = true;
			const inner = new Container(30, 30, 50, 50);
			inner.enableChildBoundsUpdate = true;
			const child = new Renderable(20, 20, 10, 10);

			container.addChild(inner);
			inner.addChild(child);

			// child absPos = container(0,0) + inner(30,30) + child(20,20) = (50, 50)
			const childBounds = child.getBounds();
			expect(childBounds.x).toEqual(45); // 50 - 5
			expect(childBounds.y).toEqual(45); // 50 - 5
			expect(childBounds.width).toEqual(10);
			expect(childBounds.height).toEqual(10);
		});

		it("nested container child bounds should update when grandparent moves", () => {
			container.enableChildBoundsUpdate = true;
			const inner = new Container(30, 30, 50, 50);
			inner.enableChildBoundsUpdate = true;
			const child = new Renderable(20, 20, 10, 10);

			container.addChild(inner);
			inner.addChild(child);

			// Move root container
			container.pos.x = 100;
			container.pos.y = 100;
			container.updateBounds();

			// child absPos = container(100,100) + inner(30,30) + child(20,20) = (150, 150)
			const childBounds = child.getBounds();
			expect(childBounds.x).toEqual(145); // 150 - 5
			expect(childBounds.y).toEqual(145); // 150 - 5
		});

		it("nested container child bounds should update when middle container moves", () => {
			container.enableChildBoundsUpdate = true;
			const inner = new Container(30, 30, 50, 50);
			inner.enableChildBoundsUpdate = true;
			const child = new Renderable(20, 20, 10, 10);

			container.addChild(inner);
			inner.addChild(child);

			// Move inner container
			inner.pos.x = 60;
			inner.pos.y = 60;
			container.updateBounds();

			// child absPos = container(0,0) + inner(60,60) + child(20,20) = (80, 80)
			const childBounds = child.getBounds();
			expect(childBounds.x).toEqual(75); // 80 - 5
			expect(childBounds.y).toEqual(75); // 80 - 5
		});

		it("bounds should not include children when enableChildBoundsUpdate is false", () => {
			container.enableChildBoundsUpdate = false;
			const child = new Renderable(200, 200, 50, 50);
			container.addChild(child);
			container.updateBounds();

			const containerBounds = container.getBounds();
			// Should only be the container's own bounds, not expanded by child
			expect(containerBounds.width).toEqual(100);
			expect(containerBounds.height).toEqual(100);
		});

		it("three levels of nesting with position changes", () => {
			container.enableChildBoundsUpdate = true;

			const level1 = new Container(10, 10, 40, 40);
			level1.enableChildBoundsUpdate = true;

			const level2 = new Container(5, 5, 30, 30);
			level2.enableChildBoundsUpdate = true;

			const child = new Renderable(10, 10, 10, 10);

			container.addChild(level1);
			level1.addChild(level2);
			level2.addChild(child);

			// child absPos = (0+10+5+10) = 25, same for y
			let childBounds = child.getBounds();
			expect(childBounds.x).toEqual(20); // 25 - 5
			expect(childBounds.y).toEqual(20); // 25 - 5

			// Move root container by 50
			container.pos.x = 50;
			container.pos.y = 50;
			container.updateBounds();

			childBounds = child.getBounds();
			// child absPos = (50+10+5+10) = 75
			expect(childBounds.x).toEqual(70); // 75 - 5
			expect(childBounds.y).toEqual(70);

			// Also move level1
			level1.pos.x = 20;
			level1.pos.y = 20;
			container.updateBounds();

			childBounds = child.getBounds();
			// child absPos = (50+20+5+10) = 85
			expect(childBounds.x).toEqual(80); // 85 - 5
			expect(childBounds.y).toEqual(80);
		});

		it("child absolute position should match bounds center", () => {
			container.enableChildBoundsUpdate = true;
			const child = new Renderable(40, 60, 20, 30);
			container.addChild(child);

			const absPos = child.getAbsolutePosition();
			const bounds = child.getBounds();

			// absPos = (40, 60)
			expect(absPos.x).toEqual(40);
			expect(absPos.y).toEqual(60);

			// bounds should be centered around absPos minus anchor offset
			// anchor offset = (10, 15), so bounds = (30, 45, 20, 30)
			expect(bounds.x).toEqual(30);
			expect(bounds.y).toEqual(45);
			expect(bounds.x + bounds.width / 2).toEqual(absPos.x);
			expect(bounds.y + bounds.height / 2).toEqual(absPos.y);
		});

		it("moving a child should not affect sibling bounds", () => {
			container.enableChildBoundsUpdate = true;
			const child1 = new Renderable(10, 10, 20, 20);
			const child2 = new Renderable(50, 50, 20, 20);
			container.addChild(child1);
			container.addChild(child2);

			// Move child1 far away
			child1.pos.x = 300;
			container.updateBounds();

			// child2 bounds should remain correct
			const child2Bounds = child2.getBounds();
			// child2 absPos = (50, 50), bounds = (40, 40, 20, 20)
			expect(child2Bounds.x).toEqual(40);
			expect(child2Bounds.y).toEqual(40);
			expect(child2Bounds.width).toEqual(20);
			expect(child2Bounds.height).toEqual(20);
		});

		it("container bounds should shrink back when child moves closer", () => {
			container.enableChildBoundsUpdate = true;
			const child = new Renderable(200, 200, 20, 20);
			container.addChild(child);

			let containerBounds = container.getBounds();
			// Container expands to include child at (200,200)
			const initialWidth = containerBounds.width;

			// Move child back inside container
			child.pos.x = 10;
			child.pos.y = 10;
			container.updateBounds();

			containerBounds = container.getBounds();
			// Container bounds should be smaller now
			expect(containerBounds.width).toBeLessThan(initialWidth);
		});
	});

	describe("removeChild edge cases", () => {
		it("should throw when removing a child that does not belong to the container", () => {
			const orphan = new Renderable(0, 0, 10, 10);
			expect(() => {
				container.removeChild(orphan);
			}).toThrow("Child is not mine.");
		});

		it("removeChildNow should properly clear the ancestor", () => {
			const child = new Renderable(0, 0, 10, 10);
			container.addChild(child);
			expect(child.ancestor).toEqual(container);
			container.removeChildNow(child);
			expect(child.ancestor).toBeUndefined();
		});

		it("removeChildNow should reduce children count", () => {
			const child1 = new Renderable(0, 0, 10, 10);
			const child2 = new Renderable(10, 10, 10, 10);
			container.addChild(child1);
			container.addChild(child2);
			expect(container.getChildren().length).toEqual(2);
			container.removeChildNow(child1);
			expect(container.getChildren().length).toEqual(1);
		});

		it("removeChildNow with keepalive should not destroy the child", () => {
			const child = new Renderable(0, 0, 10, 10);
			let destroyed = false;
			child.destroy = function () {
				destroyed = true;
			};
			container.addChild(child);
			container.removeChildNow(child, true);
			expect(destroyed).toEqual(false);
		});

		// Regression: when an adapter-specific body (e.g. a Matter.Body
		// from @melonjs/matter-adapter) lives on a detached subtree, the
		// fallback path used to silently leak the body. Now it warns so
		// users notice in development.
		it("removeChildNow warns when an adapter-specific body has no reachable adapter", () => {
			const orphanContainer = new Container(0, 0, 100, 100);
			const child = new Renderable(0, 0, 10, 10);
			// adapter-specific handle (plain object, not a melonJS Body)
			child.body = { isAdapterHandle: true };
			orphanContainer.addChild(child);

			const warnings = [];
			const origWarn = console.warn;
			console.warn = (...args) => {
				warnings.push(args.join(" "));
			};
			try {
				orphanContainer.removeChildNow(child, true);
			} finally {
				console.warn = origWarn;
			}
			expect(warnings.length).toEqual(1);
			expect(warnings[0]).toMatch(/adapter-specific body/);
		});

		// Sister case: a legacy `Body` on a detached subtree should NOT
		// warn — it routes through the legacy `world.removeBody` fallback
		// (or just no-ops if root.removeBody is absent).
		it("removeChildNow does not warn for a legacy Body on a detached container", () => {
			const orphanContainer = new Container(0, 0, 100, 100);
			const child = new Renderable(0, 0, 10, 10);
			child.body = new Body(child, new Rect(0, 0, 10, 10));
			orphanContainer.addChild(child);

			const warnings = [];
			const origWarn = console.warn;
			console.warn = (...args) => {
				warnings.push(args.join(" "));
			};
			try {
				orphanContainer.removeChildNow(child, true);
			} finally {
				console.warn = origWarn;
			}
			expect(warnings.length).toEqual(0);
		});
	});

	// Integration: when a Renderable is removed from a container attached
	// to a World, `removeChildNow` must also evict it from the world's
	// broadphase. The broadphase is what powers pointer
	// hit-testing AND the narrow-phase collision query, so a stale
	// reference there would either crash (if the child was destroyed) or
	// silently surface a removed renderable to game code.
	describe("removeChildNow broadphase eviction", () => {
		let world;
		beforeEach(() => {
			world = new World(0, 0, 800, 600);
		});

		it("evicts a single renderable from the broadphase when removed from a world child", () => {
			const child = new Renderable(50, 50, 20, 20);
			child.anchorPoint.set(0, 0);
			child.isKinematic = false;
			world.addChild(child);

			// rebuild the broadphase from the container tree (what
			// `world.update()` does each frame)
			world.broadphase.clear();
			world.broadphase.insertContainer(world);
			expect(world.broadphase.retrieve(child)).toContain(child);

			world.removeChildNow(child, true);

			// the next pointer event / collision query that runs BEFORE
			// `world.update()` rebuilds the tree must not see the
			// removed renderable
			expect(world.broadphase.retrieve(child)).not.toContain(child);
		});

		it("recursively evicts every descendant when a nested container is removed", () => {
			const outer = new Container(0, 0, 800, 600);
			const inner = new Container(0, 0, 800, 600);
			const a = new Renderable(50, 50, 20, 20);
			a.anchorPoint.set(0, 0);
			a.isKinematic = false;
			const b = new Renderable(500, 400, 20, 20);
			b.anchorPoint.set(0, 0);
			b.isKinematic = false;

			inner.addChild(a);
			inner.addChild(b);
			outer.addChild(inner);
			world.addChild(outer);

			world.broadphase.clear();
			world.broadphase.insertContainer(world);
			expect(world.broadphase.retrieve(a)).toContain(a);
			expect(world.broadphase.retrieve(b)).toContain(b);

			// Use keepalive so the test doesn't depend on destroy ordering
			world.removeChildNow(outer, true);

			expect(world.broadphase.retrieve(a)).not.toContain(a);
			expect(world.broadphase.retrieve(b)).not.toContain(b);
			expect(world.broadphase.retrieve(inner)).not.toContain(inner);
		});

		it("retrieve never returns a destroyed renderable between removeChildNow and the next world.update()", () => {
			// Regression for the `_sortReverseZ` crash: deferred destroys
			// fired between two `world.update()` rebuilds left the
			// broadphase holding refs to renderables whose `pos` had been
			// nulled out by `destroy()`. Any caller that then iterated
			// the retrieve() result (pointer event handlers, sort
			// comparators) would dereference a destroyed object.
			const child = new Renderable(50, 50, 20, 20);
			child.anchorPoint.set(0, 0);
			child.isKinematic = false;
			world.addChild(child);

			world.broadphase.clear();
			world.broadphase.insertContainer(world);

			// trigger the destroy path (no keepalive) — broadphase must
			// be cleaned up BEFORE the child is destroyed
			world.removeChildNow(child);

			// any subsequent retrieve must not return the destroyed
			// child — iterating it would read freed state
			const probe = new Renderable(50, 50, 20, 20);
			probe.anchorPoint.set(0, 0);
			const results = world.broadphase.retrieve(probe);
			expect(results).not.toContain(child);
		});

		it("leaves siblings of the removed child intact in the broadphase", () => {
			const removed = new Renderable(50, 50, 20, 20);
			removed.anchorPoint.set(0, 0);
			removed.isKinematic = false;
			const kept = new Renderable(60, 60, 20, 20);
			kept.anchorPoint.set(0, 0);
			kept.isKinematic = false;
			world.addChild(removed);
			world.addChild(kept);

			world.broadphase.clear();
			world.broadphase.insertContainer(world);

			world.removeChildNow(removed, true);

			expect(world.broadphase.retrieve(kept)).toContain(kept);
			expect(world.broadphase.retrieve(removed)).not.toContain(removed);
		});

		it("evicts a renderable that also carries a legacy Body without leaking either side", () => {
			const child = new Renderable(50, 50, 20, 20);
			child.anchorPoint.set(0, 0);
			child.isKinematic = false;
			child.body = new Body(child, new Rect(0, 0, 20, 20));
			world.addChild(child);

			world.broadphase.clear();
			world.broadphase.insertContainer(world);
			expect(world.broadphase.retrieve(child)).toContain(child);

			world.removeChildNow(child, true);

			expect(world.broadphase.retrieve(child)).not.toContain(child);
			expect(world.bodies.has(child.body)).toEqual(false);
		});
	});

	describe("floating elements and multi-camera visibility", () => {
		it("floating children should be included in draw loop", () => {
			const floatingChild = new Renderable(0, 0, 10, 10);
			floatingChild.floating = true;
			container.addChild(floatingChild);

			// floating children are always included (inViewport || isFloating)
			const children = container.getChildren();
			const floating = children.filter((c) => {
				return c.floating === true;
			});
			expect(floating.length).toEqual(1);
			expect(floating[0]).toBe(floatingChild);
		});

		it("visibleInAllCameras defaults to false for floating children", () => {
			const floatingChild = new Renderable(0, 0, 10, 10);
			floatingChild.floating = true;
			container.addChild(floatingChild);
			expect(floatingChild.visibleInAllCameras).toEqual(false);
		});

		it("visibleInAllCameras can be set to true", () => {
			const child = new Renderable(0, 0, 10, 10);
			child.floating = true;
			child.visibleInAllCameras = true;
			container.addChild(child);
			expect(child.visibleInAllCameras).toEqual(true);
		});
	});

	// ---------------------------------------------------------------------
	// Regression: floating renderables under the DEFAULT camera must swap
	// to `viewport.screenProjection` before drawing.
	//
	// Why it broke: `Container.draw`'s floating-child branch used to
	// trigger the projection swap ONLY when `isNonDefaultCamera` was true,
	// because under Camera2d's default camera the projection IS the screen
	// ortho and the swap was a no-op. Under Camera3d's default camera the
	// projection is perspective — and projecting a world-z=0 floating
	// point through perspective produces `w = 0`, NaN'ing the screen
	// position. HUD Text was either invisible or in the wrong place.
	//
	// Fix: always swap to `viewport.screenProjection` for floating
	// children regardless of `isNonDefaultCamera`; Camera2d's
	// `_updateProjectionMatrix` mirrors `screenProjection` to
	// `projectionMatrix` so the swap is harmless on the 2D path.
	describe("floating-child projection swap (Camera3d HUD regression)", () => {
		// Minimal fake camera that mimics the Camera2d / Camera3d
		// surface Container.draw touches. `isDefault: true` exercises
		// the path the bug skipped.
		function makeFakeCamera({ isDefault } = { isDefault: true }) {
			return {
				isDefault,
				screenProjection: { __id: "screenProjection" },
				projectionMatrix: { __id: "projectionMatrix" },
				worldProjection: { __id: "worldProjection" },
				width: 800,
				height: 600,
				pos: { x: 0, y: 0 },
				colorMatrix: {
					isIdentity: () => {
						return true;
					},
				},
				isVisible: () => {
					return true;
				},
			};
		}

		// Minimal fake renderer that records every setProjection call.
		// All other methods are no-ops; Container.draw also calls
		// `clearColor`, `clipRect`, `save`, `restore`, `translate`,
		// `transform`, `resetTransform`, plus the renderable's own
		// pre/draw/post lifecycle.
		function makeFakeRenderer() {
			const calls = [];
			const noop = () => {};
			return {
				setProjection: vi.fn((p) => {
					return calls.push({ op: "setProjection", id: p.__id });
				}),
				save: vi.fn(() => {
					return calls.push({ op: "save" });
				}),
				restore: vi.fn(() => {
					return calls.push({ op: "restore" });
				}),
				resetTransform: noop,
				translate: noop,
				transform: noop,
				clearColor: noop,
				clipRect: noop,
				setColor: noop,
				clearMask: noop,
				setMask: noop,
				setBlendMode: noop,
				getBlendMode: () => {
					return "normal";
				},
				setTint: noop,
				clearTint: noop,
				setDepth: noop,
				setGlobalAlpha: noop,
				globalAlpha: () => {
					return 1;
				},
				getGlobalAlpha: () => {
					return 1;
				},
				setCustomShader: noop,
				clearCustomShader: noop,
				beginPostEffect: noop,
				endPostEffect: noop,
				currentTransform: {
					isIdentity: () => {
						return true;
					},
				},
				calls,
			};
		}

		it("swaps to screenProjection BEFORE drawing a floating child under the default camera (the regression)", () => {
			// Setup: a floating renderable inside a container, the
			// default camera as viewport.
			const c = new Container(0, 0, 800, 600, true);
			const floatingChild = new Renderable(0, 0, 10, 10);
			floatingChild.floating = true;
			c.addChild(floatingChild);
			const cam = makeFakeCamera({ isDefault: true });
			const r = makeFakeRenderer();

			c.draw(r, cam);

			// The swap MUST happen — under the default Camera3d this
			// is the only thing keeping HUD positions from NaN'ing.
			expect(r.setProjection).toHaveBeenCalledWith(cam.screenProjection);
		});

		it("restores the camera's drawing projection AFTER a floating child", () => {
			// After the floating child's postDraw, the projection must
			// flip back to whatever the camera was drawing with —
			// `projectionMatrix` for the default camera,
			// `worldProjection` for non-default cameras.
			const c = new Container(0, 0, 800, 600, true);
			const floatingChild = new Renderable(0, 0, 10, 10);
			floatingChild.floating = true;
			c.addChild(floatingChild);
			const cam = makeFakeCamera({ isDefault: true });
			const r = makeFakeRenderer();

			c.draw(r, cam);

			// On the default-camera path the restore target is
			// `projectionMatrix`; the swap must appear AFTER the
			// initial swap-to-screenProjection.
			const projCalls = r.calls.filter((c) => {
				return c.op === "setProjection";
			});
			expect(projCalls.length).toBeGreaterThanOrEqual(2);
			expect(projCalls[0].id).toBe("screenProjection");
			expect(projCalls[projCalls.length - 1].id).toBe("projectionMatrix");
		});

		it("uses worldProjection (not projectionMatrix) to restore on non-default cameras", () => {
			// Non-default cameras (split-screen, minimaps) draw the
			// world through `worldProjection` rather than the base
			// `projectionMatrix`. The restore after a floating child
			// has to use the same one.
			const c = new Container(0, 0, 800, 600, true);
			const floatingChild = new Renderable(0, 0, 10, 10);
			floatingChild.floating = true;
			// Non-default cameras default to NOT showing floating
			// elements; force visibility so the swap path runs.
			floatingChild.visibleInAllCameras = true;
			c.addChild(floatingChild);
			const cam = makeFakeCamera({ isDefault: false });
			const r = makeFakeRenderer();

			c.draw(r, cam);

			const projCalls = r.calls.filter((c) => {
				return c.op === "setProjection";
			});
			expect(projCalls[0].id).toBe("screenProjection");
			expect(projCalls[projCalls.length - 1].id).toBe("worldProjection");
		});

		it("does NOT touch the projection for non-floating children", () => {
			// Sanity: regular world-space children must NOT trigger
			// the screen-projection swap. A regression that always
			// swapped would invert the camera transform for everything.
			const c = new Container(0, 0, 800, 600, true);
			const normalChild = new Renderable(0, 0, 10, 10);
			c.addChild(normalChild);
			const cam = makeFakeCamera({ isDefault: true });
			const r = makeFakeRenderer();

			c.draw(r, cam);

			expect(r.setProjection).not.toHaveBeenCalled();
		});

		it("save() and restore() stay balanced across floating-child draws", () => {
			// The projection swap is paired with a renderer.save() /
			// restore() so the resetTransform() inside the floating
			// branch doesn't leak into siblings. Verify the bracket
			// stays balanced (Container's outer save + each Renderable's
			// preDraw save → so two save/restore pairs per child).
			const c = new Container(0, 0, 800, 600, true);
			const a = new Renderable(0, 0, 10, 10);
			const b = new Renderable(0, 0, 10, 10);
			a.floating = true;
			b.floating = true;
			c.addChild(a);
			c.addChild(b);
			const cam = makeFakeCamera({ isDefault: true });
			const r = makeFakeRenderer();

			c.draw(r, cam);

			// Same count both ways — an imbalance would be a regression
			// (leaks the projection / transform / scissor / blend stack
			// state to the next sibling or frame).
			expect(r.save.mock.calls.length).toBe(r.restore.mock.calls.length);
			// At least two pairs (one per floating child's outer bracket
			// in Container.draw).
			expect(r.save.mock.calls.length).toBeGreaterThanOrEqual(2);
		});
	});

	describe("default dimensions", () => {
		it("should default to Infinity when no dimensions are provided", () => {
			const c = new Container();
			expect(c.width).toEqual(Infinity);
			expect(c.height).toEqual(Infinity);
		});

		it("should default to (0, 0) position when no position is provided", () => {
			const c = new Container();
			expect(c.pos.x).toEqual(0);
			expect(c.pos.y).toEqual(0);
		});

		it("should use explicit dimensions when provided", () => {
			const c = new Container(10, 20, 200, 150);
			expect(c.pos.x).toEqual(10);
			expect(c.pos.y).toEqual(20);
			expect(c.width).toEqual(200);
			expect(c.height).toEqual(150);
		});

		it("should accept children when dimensions are Infinity", () => {
			const c = new Container();
			const child = new Renderable(50, 50, 32, 32);
			c.addChild(child);
			expect(c.getChildren().length).toEqual(1);
		});

		it("should not clip children when dimensions are Infinity", () => {
			const c = new Container();
			c.clipping = true;
			const farChild = new Renderable(99999, 99999, 10, 10);
			c.addChild(farChild);
			// draw() guards clipRect with bounds.isFinite(), so even with
			// clipping enabled, Infinity bounds prevent actual clipping
			const bounds = c.getBounds();
			expect(bounds.isFinite()).toEqual(false);
			// child bounds should still be valid and reachable
			const childBounds = farChild.getBounds();
			expect(childBounds.isFinite()).toEqual(true);
			expect(childBounds.left).toBeGreaterThan(0);
		});

		it("getBounds() should return valid bounds with Infinity dimensions", () => {
			const c = new Container();
			const bounds = c.getBounds();
			expect(bounds).toBeDefined();
			expect(typeof bounds.width).toEqual("number");
			expect(typeof bounds.height).toEqual("number");
		});

		it("getBounds() should grow to fit children with explicit dimensions", () => {
			const c = new Container(0, 0, 100, 100);
			c.enableChildBoundsUpdate = true;
			const child = new Renderable(10, 20, 50, 60);
			c.addChild(child);
			c.updateBounds();
			const bounds = c.getBounds();
			expect(bounds.width).toBeGreaterThanOrEqual(50);
			expect(bounds.height).toBeGreaterThanOrEqual(60);
		});

		it("getChildByName should work with Infinity-sized container", () => {
			const c = new Container();
			const child = new Renderable(0, 0, 32, 32);
			child.name = "testChild";
			c.addChild(child);
			const found = c.getChildByName("testChild");
			expect(found.length).toEqual(1);
			expect(found[0]).toBe(child);
		});

		it("sort should work with Infinity-sized container", () => {
			const c = new Container();
			c.autoSort = true;
			const child1 = new Renderable(0, 0, 10, 10);
			child1.pos.z = 5;
			const child2 = new Renderable(0, 0, 10, 10);
			child2.pos.z = 1;
			c.addChild(child1);
			c.addChild(child2);
			c.sort();
			expect(c.getChildAt(0).pos.z).toBeLessThanOrEqual(c.getChildAt(1).pos.z);
		});

		it("isFinite() should return false for Infinity-sized container", () => {
			const c = new Container();
			expect(c.isFinite()).toEqual(false);
		});

		it("isFinite() should return true for explicitly-sized container", () => {
			const c = new Container(0, 0, 100, 100);
			expect(c.isFinite()).toEqual(true);
		});

		it("getBounds().isFinite() should return false for Infinity-sized container", () => {
			const c = new Container();
			const bounds = c.getBounds();
			expect(bounds.isFinite()).toEqual(false);
		});

		it("getBounds().isFinite() should return true for explicitly-sized container", () => {
			const c = new Container(0, 0, 200, 150);
			const bounds = c.getBounds();
			expect(bounds.isFinite()).toEqual(true);
		});

		it("updateBounds should not produce NaN for Infinity-sized container", () => {
			const c = new Container();
			c.enableChildBoundsUpdate = true;
			const child = new Renderable(10, 10, 50, 50);
			c.addChild(child);
			const bounds = c.updateBounds();
			expect(Number.isNaN(bounds.width)).toEqual(false);
			expect(Number.isNaN(bounds.height)).toEqual(false);
		});

		it("updateBounds should return finite child bounds for Infinity container", () => {
			const c = new Container();
			c.enableChildBoundsUpdate = true;
			const child = new Renderable(10, 10, 50, 50);
			c.addChild(child);
			const bounds = c.updateBounds();
			expect(bounds.isFinite()).toEqual(true);
			expect(bounds.width).toBeGreaterThanOrEqual(50);
			expect(bounds.height).toBeGreaterThanOrEqual(50);
		});

		it("clipping should be skipped for Infinity-sized container", () => {
			const c = new Container();
			// clipping requires finite bounds — verify the guard condition
			expect(c.clipping).toEqual(false);
			c.clipping = true;
			const bounds = c.getBounds();
			// draw() checks bounds.isFinite() before clipping
			expect(bounds.isFinite()).toEqual(false);
		});

		it("clipping preconditions should be met for finite container", () => {
			const c = new Container(0, 0, 200, 150);
			c.clipping = true;
			const bounds = c.getBounds();
			// all three guard conditions in draw() should pass
			expect(c.root).toEqual(false);
			expect(c.clipping).toEqual(true);
			expect(bounds.isFinite()).toEqual(true);
			expect(bounds.width).toEqual(200);
			expect(bounds.height).toEqual(150);
		});

		it("clipping defaults to false", () => {
			expect(new Container().clipping).toEqual(false);
			expect(new Container(0, 0, 100, 100).clipping).toEqual(false);
		});

		it("nested Infinity containers should not produce NaN bounds", () => {
			const parent = new Container();
			const child = new Container();
			child.enableChildBoundsUpdate = true;
			const renderable = new Renderable(5, 5, 20, 20);
			child.addChild(renderable);
			parent.addChild(child);
			parent.enableChildBoundsUpdate = true;
			const bounds = parent.updateBounds();
			expect(Number.isNaN(bounds.width)).toEqual(false);
			expect(Number.isNaN(bounds.height)).toEqual(false);
		});

		it("anchorPoint should always be (0,0) for containers", () => {
			const infinite = new Container();
			expect(infinite.anchorPoint.x).toEqual(0);
			expect(infinite.anchorPoint.y).toEqual(0);

			const finite = new Container(0, 0, 200, 100);
			expect(finite.anchorPoint.x).toEqual(0);
			expect(finite.anchorPoint.y).toEqual(0);
		});
	});

	describe("a child that removes a sibling during update", () => {
		// `Container.update()` reads `state.current().cameras`, so unlike the
		// rest of this file these need a real application behind them
		beforeAll(async () => {
			boot();
			const app = new Application(400, 300, {
				parent: "screen",
				scale: "auto",
				renderer: video.CANVAS,
			});
			await app.init();
		});

		/**
		 * `Container.update()` walks its children in REVERSE over the live
		 * array. That makes SELF-removal safe (the shifted entries are all
		 * behind us, and `Particle` relies on it), but removing a child at a
		 * LOWER index shifts the current child down into the slot the loop is
		 * about to visit, so it is updated twice in one frame.
		 *
		 * Silent, and it double-steps whatever that child's update does:
		 * animation frames, physics integration, timers.
		 */
		const scene = () => {
			const parent = new Container(0, 0, 400, 300);
			const counts = new Map();
			const mk = (name) => {
				const r = new Renderable(0, 0, 8, 8);
				r.alwaysUpdate = true;
				counts.set(name, 0);
				r.update = () => {
					counts.set(name, counts.get(name) + 1);
					return false;
				};
				parent.addChild(r);
				return r;
			};
			return { parent, mk, counts };
		};

		it("updates each remaining child exactly once", () => {
			const { parent, mk, counts } = scene();
			const a = mk("a");
			const b = mk("b");
			// b is visited first (reverse order) and removes the lower-index a
			b.update = () => {
				counts.set("b", counts.get("b") + 1);
				parent.removeChildNow(a);
				return false;
			};
			parent.update(16);
			expect(counts.get("b")).toBe(1);
		});

		it("does not update the removed sibling", () => {
			const { parent, mk, counts } = scene();
			const a = mk("a");
			const b = mk("b");
			b.update = () => {
				parent.removeChildNow(a);
				return false;
			};
			parent.update(16);
			expect(counts.get("a")).toBe(0);
		});

		it("self-removal still works and does not double-update", () => {
			// the case `Particle` depends on — must not regress
			const { parent, mk, counts } = scene();
			mk("keeper");
			const doomed = mk("doomed");
			doomed.update = () => {
				counts.set("doomed", counts.get("doomed") + 1);
				parent.removeChildNow(doomed);
				return false;
			};
			parent.update(16);
			expect(counts.get("doomed")).toBe(1);
			expect(counts.get("keeper")).toBe(1);
		});

		it("removing several siblings at once leaves the rest updated once", () => {
			const { parent, mk, counts } = scene();
			const a = mk("a");
			const b = mk("b");
			const c = mk("c");
			c.update = () => {
				counts.set("c", counts.get("c") + 1);
				parent.removeChildNow(a);
				parent.removeChildNow(b);
				return false;
			};
			parent.update(16);
			expect(counts.get("c")).toBe(1);
			expect(counts.get("a")).toBe(0);
			expect(counts.get("b")).toBe(0);
		});

		it("an ordinary frame still updates every child exactly once", () => {
			// the control: no removal at all
			const { parent, mk, counts } = scene();
			mk("a");
			mk("b");
			mk("c");
			parent.update(16);
			expect([...counts.values()]).toEqual([1, 1, 1]);
		});
	});
	describe("updateWhenPaused on a container", () => {
		let app;
		// `Container.update()` reads `state.current().cameras` and the pause
		// flag lives on `state`, so these need a real application behind them
		beforeAll(async () => {
			boot();
			app = new Application(400, 300, {
				parent: "screen",
				scale: "auto",
				renderer: video.CANVAS,
			});
			await app.init();
		});

		afterEach(() => {
			// always end with the game running for subsequent tests
			if (state.isPaused()) {
				state.resume();
			}
		});

		/**
		 * A child whose `update` counts its calls.
		 *
		 * On screen, so that `inViewport` comes out true whenever the loop
		 * gets as far as computing it, and WITHOUT `alwaysUpdate`: the count
		 * then proves the visibility was computed as well as the step taken,
		 * which is the half of the loop a skipped child also loses. The
		 * negative cases pass `always` so that the pause gate is the only
		 * thing left that can stop them.
		 */
		const counting = (parent, always = false) => {
			const r = new Renderable(10, 10, 8, 8);
			r.alwaysUpdate = always;
			r.calls = 0;
			r.update = () => {
				r.calls++;
				return false;
			};
			parent.addChild(r);
			return r;
		};

		it("a child inherits the opt-in from the container above it", () => {
			const parent = new Container(0, 0, 400, 300);
			parent.updateWhenPaused = true;
			const child = counting(parent);
			state.pause();
			expect(state.isPaused()).toBe(true);
			parent.update(16);
			expect(child.calls).toBe(1);
			expect(child.inViewport).toBe(true);
		});

		it("the opt-in reaches a grandchild through a container that has no flag of its own", () => {
			// the shape of a pause menu: the menu is flagged, the card inside
			// it is a plain container, and the labels are inside the card.
			// A cascade that only looks one level up stops at the card.
			const menu = new Container(0, 0, 400, 300);
			menu.updateWhenPaused = true;
			const card = new Container(0, 0, 200, 100);
			menu.addChild(card);
			const label = counting(card);
			state.pause();
			menu.update(16);
			expect(label.calls).toBe(1);
			expect(label.inViewport).toBe(true);
		});

		it("without an opt-in anywhere above, a paused child is still skipped", () => {
			// `parent` stands in for the world here, which the application
			// steps unconditionally and which carries no flag of its own
			const parent = new Container(0, 0, 400, 300);
			const child = counting(parent, true);
			state.pause();
			parent.update(16);
			expect(child.calls).toBe(0);
			state.resume();
			parent.update(16);
			expect(child.calls).toBe(1);
		});

		it("the opt-in ends with its subtree and is not left raised for the next step", () => {
			// Stepped TWICE on purpose. Whether the subtree's opt-in is still
			// in force is read once at the top of `update`, so a sibling in
			// the SAME call could never see it however the loop is ordered:
			// the only way an opt-in left behind becomes visible is on a
			// later call, which is what the second step here is.
			const parent = new Container(0, 0, 400, 300);
			const plain = counting(parent, true);
			const menu = new Container(0, 0, 200, 100);
			menu.updateWhenPaused = true;
			parent.addChild(menu);
			const label = counting(menu);
			state.pause();

			parent.update(16);
			expect(label.calls).toBe(1);
			expect(plain.calls).toBe(0);

			parent.update(16);
			expect(label.calls).toBe(2);
			// the one that matters: still skipped on a step that began after
			// the flagged subtree had already been walked once
			expect(plain.calls).toBe(0);
		});

		it("a child that throws does not leave the world running through a pause", () => {
			// The bookkeeping brackets `obj.update`, so an exception escaping
			// it must not strand the opt-in. If it does, every container from
			// then on believes a pause has been opted out of and the whole
			// game steps through `state.pause()` for the rest of the session.
			const parent = new Container(0, 0, 400, 300);
			const menu = new Container(0, 0, 200, 100);
			menu.updateWhenPaused = true;
			parent.addChild(menu);
			const thrower = counting(menu);
			thrower.update = () => {
				throw new Error("boom");
			};
			state.pause();
			expect(() => {
				return parent.update(16);
			}).toThrow("boom");

			// The next FRAME, which is where the walk begins and where the
			// bookkeeping is zeroed. A world with no opt-in anywhere in it
			// must be paused again, not left running by the throw.
			const world = new Container(0, 0, 400, 300, true);
			const plain = counting(world, true);
			world.update(16);
			expect(plain.calls).toBe(0);
		});

		/**
		 * A camera can move or zoom while the game is paused (a photo mode, a
		 * map on the pause menu, an inspector). The update loop is where
		 * `inViewport` is worked out, and a paused child is skipped there, so
		 * it is still culled on its own (`cullFrozen`), and everything below
		 * it, without being updated. `Container.draw` only draws a child in
		 * view: kept as it was when the pause began, one that came into view
		 * was never drawn.
		 */
		describe("culling while paused", () => {
			let camera;

			beforeAll(() => {
				camera = state.current().cameras.get("default");
			});

			afterEach(() => {
				camera.pos.set(0, 0);
				camera.zoom = 1;
			});

			/** a child at (x, y) whose `update` counts its calls */
			const frozen = (parent, x, y) => {
				const r = new Renderable(x, y, 8, 8);
				r.calls = 0;
				r.update = () => {
					r.calls++;
					return false;
				};
				parent.addChild(r);
				return r;
			};
			const world = () => {
				return new Container(0, 0, 4000, 4000);
			};

			it("a paused child comes into view as the camera moves onto it, and is not updated", () => {
				const parent = world();
				const child = frozen(parent, 1000, 1000);
				parent.update(16);
				expect(child.inViewport).toBe(false);
				state.pause();
				camera.pos.set(900, 900);
				parent.update(16);
				expect(child.inViewport).toBe(true);
				expect(child.calls).toBe(0);
			});

			it("so does a grandchild inside a plain container", () => {
				// the container is skipped too, so its own loop never runs:
				// its children are culled from here
				const parent = world();
				const card = new Container(0, 0, 4000, 4000);
				parent.addChild(card);
				const label = frozen(card, 1000, 1000);
				parent.update(16);
				expect(label.inViewport).toBe(false);
				state.pause();
				camera.pos.set(900, 900);
				parent.update(16);
				expect(card.inViewport).toBe(true);
				expect(label.inViewport).toBe(true);
				expect(label.calls).toBe(0);
			});

			it("a paused child that leaves the view is out of it", () => {
				const parent = world();
				const child = frozen(parent, 10, 10);
				parent.update(16);
				expect(child.inViewport).toBe(true);
				state.pause();
				camera.pos.set(900, 900);
				parent.update(16);
				expect(child.inViewport).toBe(false);
				expect(child.calls).toBe(1);
			});

			it("a camera zooming out brings a paused child into view", () => {
				// 400 by 300 at zoom 1: (500, 400) is off it; at 0.5 it sees 800 by 600
				const parent = world();
				const child = frozen(parent, 500, 400);
				parent.update(16);
				expect(child.inViewport).toBe(false);
				state.pause();
				camera.zoom = 0.5;
				parent.update(16);
				expect(child.inViewport).toBe(true);
				expect(child.calls).toBe(0);
			});

			it("a floating child is culled in screen space", () => {
				const parent = world();
				const hud = frozen(parent, 10, 10);
				hud.floating = true;
				const offscreen = frozen(parent, 1000, 1000);
				offscreen.floating = true;
				state.pause();
				// far from the world's origin: a world-space test would lose
				// the first, and the second is off the screen wherever the
				// camera is
				camera.pos.set(900, 900);
				parent.update(16);
				expect(hud.inViewport).toBe(true);
				expect(offscreen.inViewport).toBe(false);
			});

			it("a floating container carries screen space down to its children", () => {
				const parent = world();
				const menu = new Container(0, 0, 400, 300);
				menu.floating = true;
				parent.addChild(menu);
				const label = frozen(menu, 10, 10);
				state.pause();
				camera.pos.set(900, 900);
				parent.update(16);
				expect(menu.inViewport).toBe(true);
				// at (10, 10) on the screen, not in the world
				expect(label.inViewport).toBe(true);
			});

			it("tells a paused child its visibility changed, once a change", () => {
				const parent = world();
				const child = frozen(parent, 1000, 1000);
				child.onVisibilityChange = vi.fn();
				parent.update(16);
				expect(child.onVisibilityChange).not.toHaveBeenCalled();
				state.pause();
				camera.pos.set(900, 900);
				parent.update(16);
				parent.update(16);
				expect(child.onVisibilityChange).toHaveBeenCalledTimes(1);
				expect(child.onVisibilityChange).toHaveBeenLastCalledWith(true);
				camera.pos.set(0, 0);
				parent.update(16);
				expect(child.onVisibilityChange).toHaveBeenCalledTimes(2);
				expect(child.onVisibilityChange).toHaveBeenLastCalledWith(false);
			});

			it("a container measured from its children is measured again before it is written off", () => {
				// its bounds were measured with the child far away; moved by
				// game code during the pause (an inspector dragging it), the
				// child is in view, and so is the container once re-measured.
				// (Of no size of its own: its bounds are its children's alone.)
				const parent = world();
				const group = new Container(0, 0, Infinity, Infinity);
				group.enableChildBoundsUpdate = true;
				parent.addChild(group);
				const child = frozen(group, 1000, 1000);
				group.updateBounds();
				parent.update(16);
				expect(group.inViewport).toBe(false);
				state.pause();
				child.pos.set(10, 10);
				parent.update(16);
				expect(group.inViewport).toBe(true);
				expect(child.inViewport).toBe(true);
			});

			it("walks into a container out of view only when it has alwaysUpdate, as its update would", () => {
				const parent = world();
				const group = new Container(1000, 1000, 10, 10);
				parent.addChild(group);
				// at (10, 10) in the world: a child's place is its container's
				const child = frozen(group, -990, -990);
				state.pause();
				parent.update(16);
				expect(group.inViewport).toBe(false);
				// not walked: left as it was
				expect(child.inViewport).toBe(false);
				group.alwaysUpdate = true;
				parent.update(16);
				expect(child.inViewport).toBe(true);
				expect(child.calls).toBe(0);
			});

			it("updates nothing below a paused container, even what opts in itself", () => {
				// the opt-in cascades down from a flagged container, and a
				// paused container never runs its loop: a flagged child inside
				// one is culled here, and stays paused as it always was
				const parent = world();
				const card = new Container(0, 0, 4000, 4000);
				parent.addChild(card);
				const label = frozen(card, 1000, 1000);
				label.updateWhenPaused = true;
				state.pause();
				camera.pos.set(900, 900);
				parent.update(16);
				expect(label.inViewport).toBe(true);
				expect(label.calls).toBe(0);
			});

			it("draws what came into view in the world, paused", () => {
				const child = frozen(app.world, 1000, 1000);
				child.draw = vi.fn();
				try {
					app.world.update(16);
					state.pause();
					camera.pos.set(900, 900);
					app.world.update(16);
					app.repaint();
					app.draw();
					expect(child.draw).toHaveBeenCalled();
					expect(child.calls).toBe(0);
				} finally {
					app.world.removeChildNow(child);
				}
			});
		});
	});

	describe("the depth sort across a state change", () => {
		const STAGE_3D = state.USER + 71;
		const STAGE_2D = state.USER + 72;
		let app;

		beforeAll(async () => {
			boot();
			app = new Application(320, 240, {
				parent: "screen",
				renderer: video.CANVAS,
				consoleHeader: false,
			});
			await app.init();
		});

		afterAll(() => {
			state.change(state.DEFAULT, true);
			app?.destroy();
		});

		it("gives its memory back when a 3D stage hands over to a 2D one", () => {
			state.set(
				STAGE_3D,
				new Stage({
					cameraClass: Camera3d,
					onResetEvent(game) {
						for (let i = 0; i < 300; i++) {
							game.world.addChild(new Renderable(i % 17, i % 13, 1, 1));
						}
					},
				}),
			);
			state.set(STAGE_2D, new Stage({ cameraClass: Camera2d }));
			state.setTransition(STAGE_3D, false);
			state.setTransition(STAGE_2D, false);

			state.change(STAGE_3D, true);
			expect(app.world.sortOn).toEqual("depth");
			app.world.sortNow();
			expect(depthSortCapacity()).toBeGreaterThanOrEqual(300);

			state.change(STAGE_2D, true);
			expect(app.world.sortOn).toEqual("z");
			expect(depthSortCapacity()).toEqual(0);
		});
	});
});
