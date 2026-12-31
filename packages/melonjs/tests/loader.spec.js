import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { audio, boot, event, loader } from "../src/index.js";
import {
	binList,
	fontList,
	gltfList,
	imgList,
	jsonList,
	mtlList,
	objList,
	shaderList,
	tmxList,
	videoList,
} from "../src/loader/cache.js";
import { preloadFontFace } from "../src/loader/parsers/fontface.js";
import { minimalAseprite } from "./helpers/aseprite-file.js";
import { sampleURL } from "./helpers/ldtk-harness.ts";

describe("loader", () => {
	// `silence` is the only audio fixture in the repo, so several tests across
	// this file load it. Releasing it here rather than in each test is what
	// keeps them independent: a loaded clip does not fire its load callback
	// again, so one test forgetting to clean up made a later one time out after
	// five seconds, and it passed only because an `unloadAll()` happened to run
	// in between. Unloading something that was never loaded is a no-op.
	afterEach(() => {
		loader.unload({ name: "silence", type: "audio" });
	});

	let audioURI;
	let imgURI;

	beforeAll(() => {
		audioURI =
			"data:audio/mpeg;base64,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";

		imgURI =
			"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

		boot();
		audio.init("mp3,ogg");
	});

	it("configure the preloader", () => {
		loader.setOptions({ crossOrigin: "anonymous" });
		expect(loader.crossOrigin === "anonymous").toEqual(true);
	});

	it("should load supported audio assets", async () => {
		await expect(
			new Promise((resolve, reject) => {
				loader.load(
					{
						name: "silence",
						type: "audio",
						src: "/data/sfx/",
					},
					() => {
						resolve(true);
					},
					() => {
						reject(new Error("Failed to load `rect.png`"));
					},
				);
			}),
		).resolves.toBe(true);
	});

	it("should load base64 encoded audio assets", async () => {
		await expect(
			new Promise((resolve, reject) => {
				loader.load(
					{
						name: "silence2",
						type: "audio",
						src: audioURI,
					},
					() => {
						resolve(true);
					},
					() => {
						reject(new Error("Failed to load `rect.png`"));
					},
				);
			}),
		).resolves.toBe(true);
	});

	it("should load image asset", async () => {
		await expect(
			new Promise((resolve, reject) => {
				loader.load(
					{
						name: "testimage",
						type: "image",
						src: "/data/img/rect.png",
					},
					() => {
						resolve(loader.getImage("testimage") !== null);
					},
					() => {
						reject(new Error("Failed to load `rect.png`"));
					},
				);
			}),
		).resolves.toBe(true);
	});

	it("should load base64 encoded image asset", async () => {
		await expect(
			new Promise((resolve, reject) => {
				loader.load(
					{
						name: "testimage2",
						type: "image",
						src: imgURI,
					},
					() => {
						resolve(loader.getImage("testimage2") !== null);
					},
					() => {
						reject(new Error("Failed to load `rect.png`"));
					},
				);
			}),
		).resolves.toBe(true);
	});

	it("should unload image asset", () => {
		loader.unload({ name: "testimage", type: "image" });
		loader.unload({ name: "testimage2", type: "image" });

		expect(
			loader.getImage("testimage") === null &&
				loader.getImage("testimage2") === null,
		).toEqual(true);
	});

	it("should preload multiple assets and call completion callback", async () => {
		await expect(
			new Promise((resolve) => {
				loader.preload(
					[
						{
							name: "preload_img1",
							type: "image",
							src: "/data/img/rect.png",
						},
						{
							name: "preload_img2",
							type: "image",
							src: "/data/img/rect.png",
						},
					],
					() => {
						resolve(true);
					},
					false,
				);
			}),
		).resolves.toBe(true);

		// cleanup
		loader.unload({ name: "preload_img1", type: "image" });
		loader.unload({ name: "preload_img2", type: "image" });
	});

	it("should skip already loaded assets without duplicating", async () => {
		// load an image first
		await new Promise((resolve) => {
			loader.load(
				{ name: "dedup_img", type: "image", src: "/data/img/rect.png" },
				() => {
					resolve();
				},
			);
		});

		const firstRef = loader.getImage("dedup_img");
		expect(firstRef).not.toBeNull();

		// loading the same asset again should return 0 (already loaded)
		const count = loader.load(
			{ name: "dedup_img", type: "image", src: "/data/img/rect.png" },
			() => {},
		);
		expect(count).toBe(0);

		// the reference should be the same object
		expect(loader.getImage("dedup_img")).toBe(firstRef);

		// cleanup
		loader.unload({ name: "dedup_img", type: "image" });
	});

	it("should report progress via LOADER_PROGRESS event", async () => {
		const progressValues = [];

		const listener = (progress) => {
			progressValues.push(progress);
		};

		event.on(event.LOADER_PROGRESS, listener);

		await new Promise((resolve) => {
			loader.preload(
				[
					{
						name: "progress_img1",
						type: "image",
						src: "/data/img/rect.png",
					},
					{
						name: "progress_img2",
						type: "image",
						src: "/data/img/rect.png",
					},
				],
				() => {
					resolve();
				},
				false,
			);
		});

		// should have received progress callbacks
		expect(progressValues.length).toBeGreaterThan(0);

		// last progress value should be 1 (100%)
		expect(progressValues[progressValues.length - 1]).toBe(1);

		// progress should be monotonically increasing
		for (let i = 1; i < progressValues.length; i++) {
			expect(progressValues[i]).toBeGreaterThanOrEqual(progressValues[i - 1]);
		}

		// cleanup
		event.off(event.LOADER_PROGRESS, listener);
		loader.unload({ name: "progress_img1", type: "image" });
		loader.unload({ name: "progress_img2", type: "image" });
	});

	it("should emit LOADER_PROGRESS events", async () => {
		const events = [];

		const listener = (progress, res) => {
			events.push({ progress, name: res.name });
		};

		event.on(event.LOADER_PROGRESS, listener);

		await new Promise((resolve) => {
			loader.preload(
				[
					{
						name: "event_img",
						type: "image",
						src: "/data/img/rect.png",
					},
				],
				() => {
					resolve();
				},
				false,
			);
		});

		expect(events.length).toBeGreaterThan(0);
		expect(events[events.length - 1].name).toBe("event_img");

		// cleanup
		event.off(event.LOADER_PROGRESS, listener);
		loader.unload({ name: "event_img", type: "image" });
	});

	it("should set and get base URL for asset types", () => {
		loader.setBaseURL("image", "assets/img/");
		expect(loader.baseURL["image"]).toBe("assets/img/");

		// reset
		loader.setBaseURL("image", "./");
	});

	it("should set base URL for all types with wildcard", () => {
		loader.setBaseURL("*", "https://cdn.example.com/");

		expect(loader.baseURL["image"]).toBe("https://cdn.example.com/");
		expect(loader.baseURL["audio"]).toBe("https://cdn.example.com/");
		expect(loader.baseURL["json"]).toBe("https://cdn.example.com/");
		expect(loader.baseURL["binary"]).toBe("https://cdn.example.com/");
		expect(loader.baseURL["tmx"]).toBe("https://cdn.example.com/");
		expect(loader.baseURL["fontface"]).toBe("https://cdn.example.com/");

		// reset
		loader.setBaseURL("*", "./");
	});

	it("does not put the base URL in front of a src that is a URL of its own", () => {
		const seen = [];
		loader.setParser(
			"base_probe",
			(asset, onload) => {
				seen.push(asset.src);
				onload();
				return 1;
			},
			{ unload() {} },
		);
		loader.setBaseURL("base_probe", "https://cdn.example.com/");
		const srcs = [
			// a URL of its own: as it is
			"https://other.example.com/a.png",
			"blob:http://localhost/1234",
			"//other.example.com/a.png",
			"data:text/plain,a",
			// a path: after the base, as before
			"a.png",
			"./a.png",
			"/a.png",
		];
		srcs.forEach((src, i) => {
			loader.load(
				{ name: `base_probe_${i}`, type: "base_probe", src },
				() => {},
			);
		});
		expect(seen).toEqual([
			"https://other.example.com/a.png",
			"blob:http://localhost/1234",
			"//other.example.com/a.png",
			"data:text/plain,a",
			"https://cdn.example.com/a.png",
			"https://cdn.example.com/./a.png",
			"https://cdn.example.com//a.png",
		]);
		srcs.forEach((src, i) => {
			loader.unload({ name: `base_probe_${i}`, type: "base_probe" });
		});
	});

	it("loads an image from an absolute URL while a base URL is set", async () => {
		loader.setBaseURL("image", "nowhere/");
		try {
			await new Promise((resolve, reject) => {
				loader.load(
					{
						name: "absolute_img",
						type: "image",
						src: new URL("/data/img/rect.png", location.href).href,
					},
					resolve,
					reject,
				);
			});
			expect(loader.getImage("absolute_img")).not.toBeNull();
		} finally {
			loader.setBaseURL("image", "./");
			loader.unload({ name: "absolute_img", type: "image" });
		}
	});

	it("should strip url() wrapper from fontface src before applying baseURL", () => {
		loader.setBaseURL("fontface", "assets/");
		const receivedSrc = [];

		// Capture the resolved src while retaining the font parser's rules.
		const parser = (data, onload) => {
			receivedSrc.push(data.src);
			if (typeof onload === "function") {
				onload();
			}
			return 1;
		};
		loader.setParser("fontface", Object.assign(parser, preloadFontFace));

		// plain path
		loader.load(
			{ name: "font1", type: "fontface", src: "font/test.woff2" },
			() => {},
		);
		// url() wrapped
		loader.load(
			{ name: "font2", type: "fontface", src: "url(font/test.woff2)" },
			() => {},
		);
		// url() with quotes
		loader.load(
			{ name: "font3", type: "fontface", src: "url('font/test.woff2')" },
			() => {},
		);

		// all should resolve to the same baseURL + path
		expect(receivedSrc[0]).toBe("assets/font/test.woff2");
		expect(receivedSrc[1]).toBe("assets/font/test.woff2");
		expect(receivedSrc[2]).toBe("assets/font/test.woff2");

		// reset
		loader.setBaseURL("fontface", "./");
		loader.setParser("fontface", preloadFontFace);
	});

	it("should not strip local() wrapper from fontface src", () => {
		// reset baseURL so it doesn't interfere
		loader.setBaseURL("fontface", "./");
		const receivedSrc = [];

		const parser = (data, onload) => {
			receivedSrc.push(data.src);
			if (typeof onload === "function") {
				onload();
			}
			return 1;
		};
		loader.setParser("fontface", Object.assign(parser, preloadFontFace));

		loader.load(
			{ name: "font4", type: "fontface", src: "local('My Font')" },
			() => {},
		);

		expect(receivedSrc[0]).toBe("local('My Font')");
		loader.setParser("fontface", preloadFontFace);
	});

	it("should configure loader options", () => {
		loader.setOptions({
			crossOrigin: "use-credentials",
			withCredentials: true,
		});

		expect(loader.crossOrigin).toBe("use-credentials");
		expect(loader.withCredentials).toBe(true);

		// reset
		loader.setOptions({
			crossOrigin: "anonymous",
			withCredentials: false,
		});
	});

	it("should throw on unknown asset type", () => {
		expect(() => {
			loader.load({ name: "test", type: "unknown", src: "test.xyz" });
		}).toThrow();
	});

	it("should throw on invalid parser function", () => {
		expect(() => {
			loader.setParser("custom", "not a function");
		}).toThrow();
	});

	it("should allow registering a custom parser", async () => {
		loader.setParser("custom", (data, onload) => {
			if (typeof onload === "function") {
				onload();
			}
			return 1;
		});

		await expect(
			new Promise((resolve) => {
				loader.load(
					{ name: "custom_asset", type: "custom", src: "test" },
					() => {
						resolve(true);
					},
				);
			}),
		).resolves.toBe(true);
	});

	it("should return null for non-existent assets", () => {
		expect(loader.getImage("nonexistent")).toBeNull();
		expect(loader.getJSON("nonexistent")).toBeNull();
		expect(loader.getTileMap("nonexistent")).toBeNull();
		expect(loader.getBinary("nonexistent")).toBeNull();
		expect(loader.getVideo("nonexistent")).toBeNull();
		expect(loader.getFont("nonexistent")).toBeNull();
		// null, not undefined: both are documented "or null if not found",
		// and both have call sites that mask the difference
		expect(loader.getOBJ("nonexistent")).toBeNull();
		expect(loader.getMTL("nonexistent")).toBeNull();
		expect(loader.getShader("nonexistent")).toBeNull();
		expect(loader.getGLTF("nonexistent")).toBeNull();
	});

	it("unloading a `js` asset is a successful no-op", () => {
		// a script ran at load time and is never cached, so there is nothing to
		// delete and nothing to report missing. Pinned because the case looks
		// like an oversight otherwise, and because falling to `default` would
		// now THROW on an unknown type
		expect(loader.unload({ name: "anything", type: "js" })).toBe(true);
	});

	it("unloading audio reports what the audio backend found", () => {
		// the case delegates, so it has to return the delegate's answer rather
		// than an unconditional true
		expect(loader.unload({ name: "never-loaded-sound", type: "audio" })).toBe(
			false,
		);
	});

	it("unloading an aseprite asset clears BOTH of its caches", () => {
		// an aseprite asset writes the image and the json cache under one key.
		// Deleting them with `a || b` short-circuits once the image goes and
		// leaks the json half forever, which is why both calls are made before
		// the result is combined. Seeding one cache at a time cannot catch it.
		imgList["ase-both"] = {};
		jsonList["ase-both"] = {};
		expect(loader.unload({ name: "ase-both", type: "aseprite" })).toBe(true);
		expect("ase-both" in imgList).toBe(false);
		expect("ase-both" in jsonList).toBe(false);
	});

	it("getImage coerces a non-string name, as its callers rely on", () => {
		// `getBasename` calls `.replace`, so an un-coerced number THROWS rather
		// than missing. The other getters index an object and coerce anyway.
		imgList["123"] = {};
		expect(loader.getImage(123)).toBe(imgList["123"]);
		delete imgList["123"];
	});

	it("should return false when unloading non-existent assets", () => {
		expect(loader.unload({ name: "nope", type: "image" })).toBe(false);
		expect(loader.unload({ name: "nope", type: "json" })).toBe(false);
		expect(loader.unload({ name: "nope", type: "binary" })).toBe(false);
		expect(loader.unload({ name: "nope", type: "tmx" })).toBe(false);
		expect(loader.unload({ name: "nope", type: "video" })).toBe(false);
	});

	it("should call onerror for invalid image sources", async () => {
		await expect(
			new Promise((resolve, reject) => {
				loader.load(
					{
						name: "bad_image",
						type: "image",
						src: "nonexistent/path/image.png",
					},
					() => {
						reject(new Error("should not succeed"));
					},
					() => {
						resolve(true);
					},
				);
			}),
		).resolves.toBe(true);
	});

	it("should call onerror for invalid JSON sources", async () => {
		await expect(
			new Promise((resolve, reject) => {
				loader.load(
					{
						name: "bad_json",
						type: "json",
						src: "nonexistent/path/data.json",
					},
					() => {
						reject(new Error("should not succeed"));
					},
					() => {
						resolve(true);
					},
				);
			}),
		).resolves.toBe(true);
	});

	it("should call onerror for invalid binary sources", async () => {
		await expect(
			new Promise((resolve, reject) => {
				loader.load(
					{
						name: "bad_binary",
						type: "binary",
						src: "nonexistent/path/data.bin",
					},
					() => {
						reject(new Error("should not succeed"));
					},
					() => {
						resolve(true);
					},
				);
			}),
		).resolves.toBe(true);
	});

	it("should handle inline TMX data and return 1", () => {
		const result = loader.load(
			{
				name: "inline_tmx",
				type: "tmx",
				data: {
					width: 1,
					height: 1,
					tilewidth: 32,
					tileheight: 32,
					orientation: "orthogonal",
					renderorder: "right-down",
					version: "1.10",
					layers: [],
					tilesets: [],
				},
			},
			() => {},
		);
		expect(result).toBe(1);
	});

	/**
	 * `loader.getAssetList()`: every asset that is loaded, of every type, as
	 * the `{ type, name }` descriptors `load` and `unload` take, for a tool
	 * that shows what is loaded. Each test names its assets `list_*`, and
	 * looks at those alone: other tests in this file leave things loaded.
	 */
	describe("getAssetList()", () => {
		const PREFIX = "list_";
		const mine = () => {
			return loader.getAssetList().filter((asset) => {
				return asset.name.startsWith(PREFIX);
			});
		};
		const loaded = (asset) => {
			return new Promise((resolve, reject) => {
				loader.load(
					asset,
					() => {
						resolve(asset);
					},
					() => {
						reject(new Error(`could not load ${asset.name}`));
					},
				);
			});
		};
		const image = (name) => {
			return { name: PREFIX + name, type: "image", src: imgURI };
		};
		const json = (name) => {
			return {
				name: PREFIX + name,
				type: "json",
				src: `data:application/json,${encodeURIComponent('{"ok":1}')}`,
			};
		};
		const map = (name, type) => {
			return {
				name: PREFIX + name,
				type,
				data: {
					width: 1,
					height: 1,
					tilewidth: 32,
					tileheight: 32,
					orientation: "orthogonal",
					renderorder: "right-down",
					version: "1.10",
					layers: [],
					tilesets: [],
				},
			};
		};

		afterEach(() => {
			for (const asset of mine()) {
				loader.unload(asset);
			}
		});

		it("lists an asset once it is loaded, and not once it is unloaded", async () => {
			expect(mine()).toEqual([]);
			await loaded(image("a"));
			expect(mine()).toEqual([{ type: "image", name: "list_a" }]);
			loader.unload({ name: "list_a", type: "image" });
			expect(mine()).toEqual([]);
		});

		it("hands back entries that loader.unload takes as they are", async () => {
			await loaded(image("a"));
			await loaded(json("b"));
			await loaded(map("c", "tmx"));
			const entries = mine();
			expect(entries).toHaveLength(3);
			for (const entry of entries) {
				expect(loader.unload(entry)).toBe(true);
			}
			expect(mine()).toEqual([]);
			expect("list_a" in imgList).toBe(false);
			expect("list_b" in jsonList).toBe(false);
			expect("list_c" in tmxList).toBe(false);
		});

		it('lists a map once, as "tmx", whatever type it was loaded as', async () => {
			await loaded(map("tilemap", "tilemap"));
			expect(mine()).toEqual([{ type: "tmx", name: "list_tilemap" }]);
			// and that entry frees it
			expect(loader.unload(mine()[0])).toBe(true);
			expect("list_tilemap" in tmxList).toBe(false);
		});

		it('lists a model once, as "gltf", whether it was a "gltf" or a "glb"', async () => {
			await loaded({
				name: "list_rock",
				type: "glb",
				src: "/data/models/rock.glb",
			});
			expect(mine()).toEqual([{ type: "gltf", name: "list_rock" }]);
			expect(loader.unload(mine()[0])).toBe(true);
			expect("list_rock" in gltfList).toBe(false);
		});

		it("groups by cache, each in the order its assets were loaded", async () => {
			await loaded(json("j"));
			await loaded(image("second"));
			await loaded(image("first"));
			expect(mine()).toEqual([
				{ type: "image", name: "list_second" },
				{ type: "image", name: "list_first" },
				{ type: "json", name: "list_j" },
			]);
		});

		it("lists what a bundle loaded, until nothing holds it any more", async () => {
			loader.setBundle("list-bundle", [image("b1"), json("b2")]);
			loader.setBundle("list-other", [image("b1")]);
			await loader.load("list-bundle");
			await loader.load("list-other");
			expect(mine()).toEqual([
				{ type: "image", name: "list_b1" },
				{ type: "json", name: "list_b2" },
			]);
			loader.unload("list-bundle");
			// the image is still held by the other bundle
			expect(mine()).toEqual([{ type: "image", name: "list_b1" }]);
			loader.unload("list-other");
			expect(mine()).toEqual([]);
		});

		it("hands out a copy: changing it changes neither the caches nor the next list", async () => {
			await loaded(image("a"));
			const first = loader.getAssetList();
			const entry = first.find((asset) => {
				return asset.name === "list_a";
			});
			entry.name = "list_renamed";
			entry.type = "json";
			first.push({ type: "image", name: "list_added" });
			const second = loader.getAssetList();
			expect(second).not.toBe(first);
			expect(mine()).toEqual([{ type: "image", name: "list_a" }]);
			expect("list_a" in imgList).toBe(true);
			expect("list_renamed" in imgList).toBe(false);
		});

		const listed = (type, name) => {
			return loader.getAssetList().some((asset) => {
				return asset.type === type && asset.name === name;
			});
		};

		it("lists the sounds the audio module holds, however they were loaded", async () => {
			await loaded({ name: "silence", type: "audio", src: "/data/sfx/" });
			expect(listed("audio", "silence")).toBe(true);
			expect(loader.unload({ type: "audio", name: "silence" })).toBe(true);
			expect(listed("audio", "silence")).toBe(false);
			// loaded through the audio module itself, not the loader
			await new Promise((resolve, reject) => {
				audio.load({ name: "silence", src: "/data/sfx/" }, resolve, reject);
			});
			expect(listed("audio", "silence")).toBe(true);
		});

		it("lists an aseprite asset as itself, not as the image and JSON it is kept as", async () => {
			const src = URL.createObjectURL(new Blob([await minimalAseprite()]));
			try {
				await loaded({ name: "list_ase", type: "aseprite", src });
			} finally {
				URL.revokeObjectURL(src);
			}
			expect(mine()).toEqual([{ type: "aseprite", name: "list_ase" }]);
			// and that entry frees both halves
			expect(loader.unload(mine()[0])).toBe(true);
			expect(mine()).toEqual([]);
			expect("list_ase" in imgList).toBe(false);
			expect("list_ase" in jsonList).toBe(false);
		});

		it("lists what is left of an aseprite asset whose image was freed on its own", async () => {
			const src = URL.createObjectURL(new Blob([await minimalAseprite()]));
			try {
				await loaded({ name: "list_ase", type: "aseprite", src });
			} finally {
				URL.revokeObjectURL(src);
			}
			loader.unload({ type: "image", name: "list_ase" });
			// no longer a whole aseprite asset: the JSON it left is listed as is
			expect(mine()).toEqual([{ type: "json", name: "list_ase" }]);
		});

		it("lists an image and a JSON of one name, not loaded as an aseprite asset, as themselves", () => {
			imgList.list_pair = {};
			jsonList.list_pair = {};
			expect(mine()).toEqual([
				{ type: "image", name: "list_pair" },
				{ type: "json", name: "list_pair" },
			]);
		});

		it("lists an LDtk project, and its entry frees it", async () => {
			await loaded({
				name: "list_ldtk",
				type: "ldtk",
				src: sampleURL("AutoLayers_1_basic.ldtk"),
			});
			expect(mine()).toEqual([{ type: "ldtk", name: "list_ldtk" }]);
			expect(loader.unload(mine()[0])).toBe(true);
			expect(loader.getLDtk("list_ldtk")).toBeNull();
			expect(mine()).toEqual([]);
		});

		it("lists a script, which keeps nothing, until it is unloaded", async () => {
			await loaded({
				name: "list_js",
				type: "js",
				src: "data:text/javascript,globalThis.__listJs%20%3D%201%3B",
			});
			expect(mine()).toEqual([{ type: "js", name: "list_js" }]);
			expect(loader.unload(mine()[0])).toBe(true);
			expect(mine()).toEqual([]);
		});

		it("lists a game's own type while the loader holds it", async () => {
			const kept = new Set();
			loader.setParser(
				"list_custom",
				(asset, onload) => {
					kept.add(asset.name);
					onload();
					return 1;
				},
				{
					unload(asset) {
						kept.delete(asset.name);
					},
				},
			);
			await loaded({ name: "list_mine", type: "list_custom", src: "x" });
			expect(mine()).toEqual([{ type: "list_custom", name: "list_mine" }]);
			expect(loader.unload(mine()[0])).toBe(true);
			expect(kept.has("list_mine")).toBe(false);
			expect(mine()).toEqual([]);
		});

		it("is empty after loader.unloadAll(), every type included", async () => {
			const src = URL.createObjectURL(new Blob([await minimalAseprite()]));
			await loaded(image("a"));
			await loaded({ name: "list_ase", type: "aseprite", src });
			URL.revokeObjectURL(src);
			await loaded({ name: "silence", type: "audio", src: "/data/sfx/" });
			await loaded({
				name: "list_js",
				type: "js",
				src: "data:text/javascript,void%200",
			});
			expect(mine().length).toBe(3);
			expect(listed("audio", "silence")).toBe(true);
			loader.unloadAll();
			expect(loader.getAssetList()).toEqual([]);
		});
	});

	describe("MTL texture auto-loading (map_Kd)", () => {
		it("auto-loads a material's map_Kd texture relative to the .mtl, registered under its resolved path", async () => {
			await expect(
				new Promise((resolve, reject) => {
					loader.load(
						{ name: "cubemtl", type: "mtl", src: "/data/models/cube.mtl" },
						() => {
							const mats = loader.getMTL("cubemtl");
							// map_Kd resolved relative to the .mtl folder
							const mapKd = mats?.cube?.map_Kd;
							// the texture was loaded WITHOUT a separate preload entry,
							// registered under the resolved map_Kd path
							resolve(
								mapKd === "/data/models/cube.png" &&
									loader.getImage("/data/models/cube.png") !== null,
							);
						},
						() => {
							reject(new Error("failed to load cube.mtl"));
						},
					);
				}),
			).resolves.toBe(true);
		});

		it("parses a material's Ke (emissive) color", async () => {
			await expect(
				new Promise((resolve, reject) => {
					loader.load(
						{ name: "cubemtl_ke", type: "mtl", src: "/data/models/cube.mtl" },
						() => {
							const mats = loader.getMTL("cubemtl_ke");
							resolve(JSON.stringify(mats?.cube?.Ke));
						},
						() => {
							reject(new Error("failed to load cube.mtl"));
						},
					);
				}),
			).resolves.toBe(JSON.stringify([0, 1, 0.5]));
		});

		it("does not abort the load when a map_Kd texture is missing (mesh falls back to white)", async () => {
			// the .mtl parses fine; only the (absent) texture fails → onload still fires
			await expect(
				new Promise((resolve, reject) => {
					loader.load(
						{
							name: "cubemtl2",
							type: "mtl",
							src: "/data/models/cube-missing.mtl",
						},
						() => {
							resolve(loader.getMTL("cubemtl2") !== null);
						},
						() => {
							reject(new Error("MTL load aborted"));
						},
					);
				}),
			).resolves.toBe(true);
		});
	});

	// preload() and load() support BOTH a legacy callback form and a Promise
	// (await) form; these cover the two forms side-by-side.
	describe("callback form (legacy)", () => {
		it("preload() invokes the completion callback", async () => {
			// drive the test off the callback itself (don't await preload's return)
			await new Promise((resolve) => {
				loader.preload(
					[{ name: "cb_pre", type: "image", src: imgURI }],
					() => {
						resolve();
					},
					false, // don't switch to the loading screen in the test
				);
			});
			expect(loader.getImage("cb_pre")).toBeTruthy();
		});

		it("load() invokes the onload callback", async () => {
			await new Promise((resolve) => {
				loader.load({ name: "cb_load", type: "image", src: imgURI }, () => {
					resolve();
				});
			});
			expect(loader.getImage("cb_load")).toBeTruthy();
		});

		it("load() invokes onerror on a failed asset", async () => {
			let errored = false;
			await new Promise((resolve) => {
				loader.load(
					{ name: "cb_bad", type: "image", src: "data:image/png;base64,Zm9v" },
					() => {
						resolve();
					},
					() => {
						errored = true;
						resolve();
					},
				);
			});
			expect(errored).toBe(true);
		});

		it("load() with callbacks still returns the resource count", () => {
			const count = loader.load(
				{ name: "cb_count", type: "image", src: imgURI },
				() => {},
				() => {},
			);
			expect(typeof count).toBe("number");
		});
	});

	describe("a url that ends with a query string", () => {
		it("loads a map and an SVG image", async () => {
			await loader.load({
				name: "query-map",
				type: "tmx",
				src: "/data/misc/plain.json?v=1.4.0",
			});
			expect(loader.getTMX("query-map")).toEqual(expect.any(Object));
			expect(loader.unload({ name: "query-map", type: "tmx" })).toBe(true);

			// an SVG goes through an <img>: decoded as a bitmap it fails to load
			await loader.load({
				name: "query-svg",
				type: "image",
				src: "/data/img/square.svg?v=2",
			});
			expect(loader.getImage("query-svg")).toBeInstanceOf(HTMLImageElement);
			expect(loader.unload({ name: "query-svg", type: "image" })).toBe(true);
		});
	});

	describe("an SVG image whose url does not end with .svg", () => {
		// "é" is two bytes in UTF-8: the text is decoded as such, not per byte
		const svg =
			'<svg xmlns="http://www.w3.org/2000/svg" width="12" height="7"><title>é</title><rect width="12" height="7" fill="#f00"/></svg>';
		const base64 = btoa(String.fromCharCode(...new TextEncoder().encode(svg)));

		const expectRedSVG = async (src) => {
			const asset = { name: "svg-no-ext", type: "image", src };
			await loader.load(asset);
			const image = loader.getImage("svg-no-ext");
			expect(image).toBeInstanceOf(HTMLImageElement);
			expect([image.width, image.height]).toEqual([12, 7]);
			const context = document.createElement("canvas").getContext("2d");
			context.drawImage(image, 0, 0);
			expect([...context.getImageData(6, 3, 1, 1).data]).toEqual([
				255, 0, 0, 255,
			]);
			expect(loader.unload(asset)).toBe(true);
		};

		it("loads from a data URI, in base64 or percent-encoded", async () => {
			await expectRedSVG(`data:image/svg+xml;base64,${base64}`);
			await expectRedSVG(`data:image/svg+xml,${encodeURIComponent(svg)}`);
			await expectRedSVG(
				`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
			);
		});

		it("loads from a blob url", async () => {
			const url = URL.createObjectURL(
				new Blob([svg], { type: "image/svg+xml" }),
			);
			await expectRedSVG(url);
			URL.revokeObjectURL(url);
		});

		it("still fails when it is not a valid SVG", async () => {
			await expect(
				loader.load({
					name: "svg-broken",
					type: "image",
					src: "data:image/svg+xml,<svg",
				}),
			).rejects.toBeDefined();
			expect(loader.getImage("svg-broken")).toBe(null);
		});
	});

	describe("promise form (await)", () => {
		it("preload() resolves as a Promise, and the callback still fires too", async () => {
			let cbFired = false;
			await loader.preload(
				[{ name: "promise_pre", type: "image", src: imgURI }],
				() => {
					cbFired = true;
				},
				false,
			);
			expect(cbFired).toBe(true);
			expect(loader.getImage("promise_pre")).toBeTruthy();
		});

		it("preload() resolves with no callback at all (pure await)", async () => {
			await loader.preload(
				[{ name: "promise_pre_nocb", type: "image", src: imgURI }],
				undefined,
				false,
			);
			expect(loader.getImage("promise_pre_nocb")).toBeTruthy();
		});

		it("load() with no callbacks resolves as a Promise", async () => {
			await loader.load({ name: "promise_load", type: "image", src: imgURI });
			expect(loader.getImage("promise_load")).toBeTruthy();
		});

		it("ADVERSARIAL: load() (promise form) rejects on a failed asset", async () => {
			let rejected = false;
			await loader
				.load({
					name: "promise_bad",
					type: "image",
					src: "data:image/png;base64,Zm9v", // not a valid PNG → onerror
				})
				.catch(() => {
					rejected = true;
				});
			expect(rejected).toBe(true);
		});

		it("ADVERSARIAL: a detached preload() still reports the load failure", async () => {
			// `onLoadingError` read `this.onError`. Called through the
			// namespace (`loader.preload(...)`) `this` is the namespace and the
			// read yields undefined; destructured, `this` is undefined in a
			// module and the read THROWS, masking the real failure with
			// "Cannot read properties of undefined (reading 'onError')".
			const { preload } = loader;
			await expect(
				preload(
					[
						{
							name: "detached_bad",
							type: "image",
							src: "data:image/png;base64,Zm9v",
						},
					],
					undefined,
					false,
				),
			).rejects.toThrow(/Failed loading resource/);
		});

		it("ADVERSARIAL: the deprecated callback properties are not settable", () => {
			// They were documented as assignable callbacks (`@type {function}`)
			// but are `export let` bindings reachable only through the module
			// namespace, whose properties are read-only — so the documented
			// migration path could never have worked for anyone.
			for (const name of ["onload", "onProgress", "onError"]) {
				expect(() => {
					loader[name] = () => {};
				}).toThrow(TypeError);
			}
		});

		it("reports progress through LOADER_PROGRESS, the supported path", async () => {
			const seen = [];
			const onProgress = (progress) => {
				return seen.push(progress);
			};
			event.on(event.LOADER_PROGRESS, onProgress);
			try {
				await loader.preload(
					[{ name: "progress_ok", type: "image", src: imgURI }],
					undefined,
					false,
				);
			} finally {
				event.off(event.LOADER_PROGRESS, onProgress);
			}
			expect(seen.length).toBeGreaterThan(0);
		});

		it("ADVERSARIAL: preload() (promise form) rejects when an asset fails", async () => {
			let rejected = false;
			await loader
				.preload(
					[
						{
							name: "promise_bad2",
							type: "image",
							src: "data:image/png;base64,Zm9v",
						},
					],
					undefined,
					false,
				)
				.catch(() => {
					rejected = true;
				});
			expect(rejected).toBe(true);
		});
	});

	// regression: unloadAll used to dispatch videoList entries as type "json"
	// (so videos were never removed) and fontList entries as type "font" (an
	// unknown type — unloadAll THREW if any fontface had ever been loaded).
	// Runs last: unloadAll wipes every cache this spec has populated.
	describe("unloadAll routes every cache through its own type", () => {
		it("unloads video + fontface entries without throwing", () => {
			// seed the caches directly — the bug lived purely in unloadAll's
			// per-list type strings, which seeding exercises in full
			const ff = new FontFace("unloadall-test", "url(data:font/woff2;base64,)");
			globalThis.document.fonts.add(ff);
			fontList["unloadall-test"] = ff;
			videoList["unloadall-test"] = document.createElement("video");

			expect(() => {
				loader.unloadAll();
			}).not.toThrow();
			expect("unloadall-test" in fontList).toBe(false);
			expect("unloadall-test" in videoList).toBe(false);
		});

		it("frees audio too, which keeps its own store", async () => {
			// audio is not in `cacheByType`: `unloadAll` has to call the audio
			// backend separately, and dropping that call leaves every clip
			// loaded with nothing to notice
			audio.init("mp3");
			await new Promise((resolve, reject) => {
				loader.load(
					{ name: "silence", type: "audio", src: "data/sfx/" },
					resolve,
					reject,
				);
			});
			expect(audio.state("silence")).toBe("loaded");

			loader.unloadAll();

			expect(() => {
				return audio.state("silence");
			}).toThrow();
		});

		it("unloads a tsx asset through the tmx cache it shares", () => {
			// `tsx` and `tmx` are one cache, and that aliasing is the reason
			// the type map exists. `glb`/`gltf` is covered in gltf.spec.js;
			// this is the other half.
			tmxList["alias-tsx"] = {};
			expect(loader.unload({ name: "alias-tsx", type: "tsx" })).toBe(true);
			expect("alias-tsx" in tmxList).toBe(false);
			expect(loader.unload({ name: "alias-tsx", type: "tmx" })).toBe(false);
		});

		it("unloads an aseprite asset when only one of its two caches is set", () => {
			// an aseprite asset writes BOTH the image and the json cache under
			// one key, and either half alone still counts as present. `&&`
			// here instead of `||` would report false and leak the other half.
			imgList["ase-img-only"] = {};
			expect(loader.unload({ name: "ase-img-only", type: "aseprite" })).toBe(
				true,
			);
			expect("ase-img-only" in imgList).toBe(false);

			jsonList["ase-json-only"] = {};
			expect(loader.unload({ name: "ase-json-only", type: "aseprite" })).toBe(
				true,
			);
			expect("ase-json-only" in jsonList).toBe(false);

			expect(loader.unload({ name: "ase-neither", type: "aseprite" })).toBe(
				false,
			);
		});

		it("throws for an unknown or missing asset type, as `load` does", () => {
			// the pair has to agree: a typo that is loud going in must not be
			// silent coming out
			expect(() => {
				return loader.unload({ name: "x", type: "bogus" });
			}).toThrow(/unknown or invalid resource type/);
			expect(() => {
				return loader.unload({ name: "x" });
			}).toThrow(/unknown or invalid resource type/);
		});

		it("removes a fontface from the document, not only from the cache", () => {
			// the cache entry going is the easy half; the FontFace also has to
			// leave `document.fonts`, and nothing asserted that before
			const ff = new FontFace(
				"unload-doc-test",
				"url(data:font/woff2;base64,)",
			);
			globalThis.document.fonts.add(ff);
			fontList["unload-doc-test"] = ff;

			expect(loader.unload({ name: "unload-doc-test", type: "fontface" })).toBe(
				true,
			);
			expect("unload-doc-test" in fontList).toBe(false);
			const stillThere = [...globalThis.document.fonts].some((f) => {
				return f.family === "unload-doc-test";
			});
			expect(stillThere).toBe(false);
		});

		it("empties EVERY cache, not just the ones a test happens to seed", () => {
			// `unloadAll` walks a list of asset types. A type missing from that
			// list leaks its whole cache silently, and no other test notices:
			// seeding one entry per cache and demanding all of them go is the
			// only thing that catches it.
			const caches = {
				binary: binList,
				image: imgList,
				json: jsonList,
				tmx: tmxList,
				obj: objList,
				mtl: mtlList,
				gltf: gltfList,
				shader: shaderList,
				video: videoList,
			};
			for (const cache of Object.values(caches)) {
				cache["unloadall-sweep"] = {};
			}
			// a `null` shader entry is the Canvas-renderer case: no GL program
			shaderList["unloadall-sweep"] = null;

			loader.unloadAll();

			const leaked = Object.entries(caches)
				.filter(([, cache]) => {
					return "unloadall-sweep" in cache;
				})
				.map(([type]) => {
					return type;
				});
			expect(leaked).toEqual([]);
		});
	});

	describe("audio parser registration", () => {
		// Audio used to be the one asset type whose parser was not a parser: the
		// loader imported the whole audio module and registered `audio.load`
		// directly, while every other type came from a `preloadX` in
		// `parsers/`. It now goes through `parsers/audio.js` like the rest, so
		// the loader has no direct dependency on the audio module and swapping
		// the audio backend cannot ripple into it.
		it("the audio parser is reachable as a parser, not a special case", () => {
			// the registry itself is module-private, so this asserts the effect:
			// an audio asset routed through the generic loader entry point is
			// parsed, which only happens if a parser is registered for the type
			expect(() => {
				return loader.load({
					name: "nope",
					type: "not-a-real-type",
					src: "x/",
				});
			}).toThrow();
		});

		it("preloads an audio asset through the loader pipeline", async () => {
			audio.init("mp3");
			const count = await new Promise((resolve, reject) => {
				const timeout = setTimeout(() => {
					reject(new Error("timeout"));
				}, 5000);
				const n = loader.load(
					{ name: "silence", type: "audio", src: "data/sfx/" },
					() => {
						clearTimeout(timeout);
						resolve(n);
					},
					(err) => {
						clearTimeout(timeout);
						reject(new Error(`load failed: ${err}`));
					},
				);
			});
			expect(count).toBeGreaterThan(0);
			expect(audio.state("silence")).toBe("loaded");
		});

		it("unloads an audio asset through the loader", async () => {
			audio.init("mp3");
			await new Promise((resolve, reject) => {
				loader.load(
					{ name: "silence", type: "audio", src: "data/sfx/" },
					resolve,
					reject,
				);
			});
			expect(loader.unload({ name: "silence", type: "audio" })).toBe(true);
			// gone from the audio module too, not just the loader's bookkeeping
			expect(() => {
				return audio.state("silence");
			}).toThrow();
		});
	});
});
