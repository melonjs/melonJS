import { describe, expect, it } from "vitest";
import { utils } from "../src/index.js";

describe("utils", () => {
	/*
    describe("TMX Parsing", function () {

        it("correctly decodes single-line csv", function () {
            var decodedString = me.TMXUtils.decodeCSV("1, 2");
            expect(decodedString).toEqual([1, 2]);

            decodedString = me.TMXUtils.decodeCSV("1,2");
            expect(decodedString).toEqual([1, 2]);

            decodedString = me.TMXUtils.decodeCSV("1,          2");
            expect(decodedString).toEqual([1, 2]);
        });

        it("only processes numbers", function () {
            var decodedString = me.TMXUtils.decodeCSV("1, value, 3");
            expect(decodedString).toEqual([1, NaN, 3]);
        });

        //ToDo I think this is a bug, next line should be treated as a comma, not as a space, since csv line doesn't end
        // with a comma by itself
        xit("correctly decodes multiple-line csv", function () {
            var decodedString = me.TMXUtils.decodeCSV("1, 2\n3, 4");
            expect(decodedString).toEqual([1, 2, 3, 4]);
        });

    });
    */

	describe("Array", () => {
		const arr = ["foo", "bar", "baz"];

		it("base", () => {
			expect(utils.array.remove(arr, "foo").includes("foo")).toEqual(false);
		});

		it("shuffle keeps every element, in the same array", () => {
			const deck = Array.from({ length: 52 }, (_, i) => {
				return i;
			});
			const shuffled = utils.array.shuffle(deck);
			expect(shuffled).toBe(deck);
			expect(
				shuffled.slice().sort((a, b) => {
					return a - b;
				}),
			).toEqual(
				Array.from({ length: 52 }, (_, i) => {
					return i;
				}),
			);
			expect(utils.array.shuffle([])).toEqual([]);
			expect(utils.array.shuffle(["a"])).toEqual(["a"]);
		});

		it("shuffle gives each order as often as the others", () => {
			const seen = {};
			for (let i = 0; i < 60000; i++) {
				const order = utils.array.shuffle(["a", "b", "c"]).join("");
				seen[order] = (seen[order] ?? 0) + 1;
			}
			expect(Object.keys(seen)).toHaveLength(6);
			for (const count of Object.values(seen)) {
				// 10000 each, give or take six standard deviations
				expect(Math.abs(count - 10000)).toBeLessThan(550);
			}
		});
	});

	describe("Function", () => {
		// `defer` is public API and load-bearing: `state`, `Container`, `timer`,
		// `level.load` and `Trigger` all schedule through it. Nothing pinned its
		// contract before.

		it("does not run the callback synchronously", () => {
			let ran = false;
			utils.function.defer(() => {
				ran = true;
			}, null);
			expect(ran).toBe(false);
		});

		it("defers past the microtask queue, onto a macrotask", async () => {
			// the property `level.load` depends on: a macrotask cannot run
			// inside another, so the callback lands after the current frame
			// whatever that frame does
			let ran = false;
			utils.function.defer(() => {
				ran = true;
			}, null);
			for (let i = 0; i < 10; i++) {
				await Promise.resolve();
			}
			expect(ran).toBe(false);
			await new Promise((resolve) => {
				setTimeout(resolve, 0);
			});
			expect(ran).toBe(true);
		});

		it("binds thisArg and forwards the extra arguments", async () => {
			const context = { tag: "ctx" };
			let seen = null;
			utils.function.defer(
				function (a, b) {
					seen = { tag: this.tag, a, b };
				},
				context,
				1,
				2,
			);
			await new Promise((resolve) => {
				setTimeout(resolve, 0);
			});
			expect(seen).toEqual({ tag: "ctx", a: 1, b: 2 });
		});

		it("returns a handle that cancels the call", async () => {
			// `Container.pendingSort` keeps the handle for exactly this
			let ran = false;
			const handle = utils.function.defer(() => {
				ran = true;
			}, null);
			clearTimeout(handle);
			await new Promise((resolve) => {
				setTimeout(resolve, 0);
			});
			expect(ran).toBe(false);
		});

		it("surfaces a throw as an uncaught error, not a rejection", async () => {
			// This is why the fire-and-forget level load schedules through
			// `defer` rather than a promise: a failure has to stay reachable
			// from `window.onerror`, which never sees an unhandled rejection.
			const seen = [];
			const onError = (e) => {
				seen.push("uncaught-error");
				e.preventDefault();
			};
			const onRejection = (e) => {
				seen.push("unhandled-rejection");
				e.preventDefault();
			};
			window.addEventListener("error", onError);
			window.addEventListener("unhandledrejection", onRejection);
			utils.function.defer(() => {
				throw new Error("deferred boom");
			}, null);
			await new Promise((resolve) => {
				setTimeout(resolve, 60);
			});
			window.removeEventListener("error", onError);
			window.removeEventListener("unhandledrejection", onRejection);
			expect(seen).toEqual(["uncaught-error"]);
		});
	});

	describe("File", () => {
		const filename = "/src/bar/foo.bar-test.bar.baz";

		it("file basename", () => {
			expect(utils.file.getBasename(filename)).toEqual("foo.bar-test.bar");
		});

		it("file extension", () => {
			expect(utils.file.getExtension(filename)).toEqual("baz");
		});

		it("file extension of a url with a query string", () => {
			expect(utils.file.getExtension("map/level.tmj?v=2")).toEqual("tmj");
			expect(utils.file.getExtension("intro.mp4?v=1.4.0")).toEqual("mp4");
			expect(utils.file.getExtension(`${filename}?token=a.b/c`)).toEqual("baz");
			expect(utils.file.getExtension("get.php?file=level.tmj")).toEqual("tmj");
		});

		it("file extension of a url with a fragment", () => {
			expect(utils.file.getExtension("intro.mp4#t=10,20.5")).toEqual("mp4");
			expect(utils.file.getExtension("map/level.tmj?v=2#top")).toEqual("tmj");
		});

		it("file extension without a query string, as before", () => {
			expect(utils.file.getExtension("model.3ds")).toEqual("3ds");
			expect(utils.file.getExtension("../a.b/IMAGE.PNG")).toEqual("PNG");
			expect(utils.file.getExtension("noextension")).toEqual("noextension");
			expect(utils.file.getExtension("")).toEqual("");
		});

		it("file basename of a url with a query string or a fragment", () => {
			expect(utils.file.getBasename("map/level.tmj?v=2")).toEqual("level");
			expect(utils.file.getBasename("intro.mp4?v=1.4.0")).toEqual("intro");
			expect(utils.file.getBasename("intro.mp4#t=10,20.5")).toEqual("intro");
			expect(utils.file.getBasename(`${filename}?token=a.b/c`)).toEqual(
				"foo.bar-test.bar",
			);
		});

		it("file basename of a name that is not a url, as before", () => {
			expect(utils.file.getBasename("what?")).toEqual("what?");
			expect(utils.file.getBasename("tile#2")).toEqual("tile#2");
			expect(utils.file.getBasename("hero~2")).toEqual("hero~2");
			expect(utils.file.getBasename("rock.3ds")).toEqual("rock");
		});
	});

	describe("String", () => {
		it("capitalize", () => {
			expect(utils.string.capitalize("capitalize")).toEqual("Capitalize");
		});

		it("isNumeric", () => {
			expect(utils.string.isNumeric("123")).toEqual(true);
			expect(utils.string.isNumeric(" 123")).toEqual(true);
			expect(utils.string.isNumeric("123 ")).toEqual(true);
			expect(utils.string.isNumeric("")).toEqual(false);
			expect(utils.string.isNumeric(null)).toEqual(false);
			expect(utils.string.isNumeric(undefined)).toEqual(false);
			expect(utils.string.isNumeric("12 3")).toEqual(false);
			expect(utils.string.isNumeric("ab2c")).toEqual(false);
			expect(utils.string.isNumeric("12-3")).toEqual(false);
			expect(utils.string.isNumeric("12.3")).toEqual(true);
			expect(utils.string.isNumeric(".3")).toEqual(true);
			expect(utils.string.isNumeric("12,3")).toEqual(false);
			expect(utils.string.isNumeric("-123")).toEqual(true);
			expect(utils.string.isNumeric("+123")).toEqual(true);
		});

		it("toHex", () => {
			expect(utils.string.toHex("melon")).toEqual("6d656c6f6e");
			// with one digit each, these two read as "a9", a copyright sign
			expect(utils.string.toHex("\n\t")).toEqual("0a09");
			expect(utils.string.toHex("\0")).toEqual("00");
			expect(utils.string.toHex("")).toEqual("");
		});

		it("isDataUrl", () => {
			// valid urls
			expect(
				utils.string.isDataUrl(
					"data:application/font-woff2;charset=utf-8;base64,d09GMgABAAAAAByYABAAAAAAixgAAB",
				),
			).toEqual(true);

			expect(
				utils.string.isDataUrl(
					"data:audio/mpeg;base64,//PAxAAAAAAAAAAAAEluZm8AAAAPAAAAEwAAIKYADQ0ND",
				),
			).toEqual(true);

			expect(
				utils.string.isDataUrl(
					"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAMAAABrrFhUAAAA8FBMVEUgICBrqDHRZVtqp",
				),
			).toEqual(true);

			expect(
				utils.string.isDataUrl(
					"data:video/mpeg;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAMAAABrrFhUAAAA8FBMVEUgICBrqDHRZVtqp",
				),
			).toEqual(true);

			// invalid urls
			expect(
				utils.string.isDataUrl(
					"data:image/png;iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAMAAABrrFhUAAAA8FBMVEUgICBrqDHRZVtqp",
				),
			).toEqual(false);
			expect(
				utils.string.isDataUrl(
					"data:iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAMAAABrrFhUAAAA8FBMVEUgICBrqDHRZVtqp",
				),
			).toEqual(false);
			expect(
				utils.string.isDataUrl(
					"iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAMAAABrrFhUAAAA8FBMVEUgICBrqDHRZVtqp",
				),
			).toEqual(false);
		});
	});

	describe("UriFragment", () => {
		const url1 = "http://www.example.com/index.html";
		const url2 =
			"http://www.example.com/index.html#debug&hitbox=true&mytag=value";

		it("empty arguments", () => {
			const params = utils.getUriFragment(url1);
			expect(Object.entries(params).length).toEqual(0);
		});

		it("extract arguments", () => {
			const params = utils.getUriFragment(url2);
			expect(params.debug).toEqual(true);
			expect(params.hitbox).toEqual("true");
			expect(params.mytag).toEqual("value");
		});
	});

	describe("checkVersion", () => {
		it("version match", () => {
			// > 0 if the first string is greater,
			// < 0 if the second string is greater
			// === 0 if the strings are equal
			expect(utils.checkVersion("15.13.0", "15.12.0") > 0).toEqual(true);
			expect(utils.checkVersion("15.13", "15.12.0") > 0).toEqual(true);
			expect(utils.checkVersion("16", "15.12.0") > 0).toEqual(true);
			expect(utils.checkVersion("16", "15") > 0).toEqual(true);
			expect(utils.checkVersion("7.0.0", "15.5.0") < 0).toEqual(true);
			expect(utils.checkVersion("15.12.0", "15.12.0") === 0).toEqual(true);
			expect(utils.checkVersion("15.12.0", "15.12") === 0).toEqual(true);
			expect(utils.checkVersion("15.0.0", "15.0") === 0).toEqual(true);
			expect(utils.checkVersion("15.0.0", "15") === 0).toEqual(true);
			expect(utils.checkVersion("15.12.1", "16.1.1") < 0).toEqual(true);
			expect(utils.checkVersion("15.12.1", "16.1") < 0).toEqual(true);
			expect(utils.checkVersion("15.12.1", "16") < 0).toEqual(true);
			expect(utils.checkVersion("15", "16") < 0).toEqual(true);
		});
	});
});
